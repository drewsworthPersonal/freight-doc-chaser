import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLedger, review, chaseEmail } from "../src/rules.js";

const asOf = new Date("2026-12-15T09:00:00-06:00");
const ratecon = (load, delivery, total = 2000) => ({ doc_type: "rate_confirmation", load_number: load, carrier_name: "Test Carrier", carrier_email: "ops@carrier.example", delivery_date: delivery, linehaul: total, accessorials: [], total, invoice_number: "", pod_signed: null });
const pod = (load, signed = true) => ({ doc_type: "pod", load_number: load, carrier_name: "Test Carrier", carrier_email: "", delivery_date: "", linehaul: null, accessorials: [], total: null, invoice_number: "", pod_signed: signed });
const bol = (load) => ({ ...pod(load), doc_type: "bol", pod_signed: null });
const invoice = (load, total = 2000, num = "INV-1", accessorials = []) => ({ doc_type: "invoice", load_number: load, carrier_name: "Test Carrier", carrier_email: "", delivery_date: "", linehaul: 2000, accessorials, total, invoice_number: num, pod_signed: null });

const one = (docs, log) => review(buildLedger(docs).loads[0], asOf, log);
const codes = (r) => r.issues.map((i) => i.code);

test("complete, matching paperwork is ready to pay", () => {
  const r = one([ratecon("L1", "2026-12-10"), bol("L1"), pod("L1"), invoice("L1")]);
  assert.equal(r.status, "ready_to_pay");
  assert.deepEqual(codes(r), []);
});

test("no POD 48+ hours after delivery triggers a chase", () => {
  const r = one([ratecon("L1", "2026-12-12"), bol("L1")]);
  assert.deepEqual(codes(r), ["MISSING_POD"]);
  assert.equal(chaseEmail(r).to, "ops@carrier.example");
});

test("no POD inside the 48 hour window just waits", () => {
  const r = one([ratecon("L1", "2026-12-14"), bol("L1")]);
  assert.equal(r.status, "in_transit_or_waiting");
  assert.equal(chaseEmail(r), null);
});

test("unsigned POD asks for a signed copy", () => {
  const r = one([ratecon("L1", "2026-12-10"), bol("L1"), pod("L1", false)]);
  assert.deepEqual(codes(r), ["POD_UNSIGNED"]);
  assert.match(chaseEmail(r).subject, /Signed POD/);
});

test("a carrier is not chased twice within 24 hours", () => {
  const docs = [ratecon("L1", "2026-12-12"), bol("L1")];
  const r = one(docs, { L1: "2026-12-15T06:00:00-06:00" });
  assert.deepEqual(codes(r), ["MISSING_POD"]);
  assert.equal(chaseEmail(r), null);
  assert.ok(chaseEmail(one(docs, { L1: "2026-12-13T06:00:00-06:00" })));
});

test("unapproved accessorials are flagged with the amount", () => {
  const r = one([ratecon("L1", "2026-12-10", 3100), bol("L1"), pod("L1"), invoice("L1", 3350, "INV-1", [{ label: "Detention", amount: 250 }])]);
  const issue = r.issues.find((i) => i.code === "INVOICE_MISMATCH");
  assert.match(issue.detail, /\$3,350\.00 vs agreed \$3,100\.00/);
  assert.match(issue.detail, /Detention \$250\.00/);
  assert.equal(r.status, "needs_action");
});

test("an invoice dispute is not re-sent within 24 hours", () => {
  const docs = [ratecon("L1", "2026-12-10", 3100), bol("L1"), pod("L1"), invoice("L1", 3350)];
  assert.ok(chaseEmail(one(docs)));
  assert.equal(chaseEmail(one(docs, { L1: "2026-12-15T06:00:00-06:00" })), null);
});

test("the same invoice twice is caught", () => {
  const r = one([ratecon("L1", "2026-12-10"), bol("L1"), pod("L1"), invoice("L1"), invoice("L1")]);
  assert.ok(codes(r).includes("DUPLICATE_INVOICE"));
});

test("paperwork for a load with no rate con is flagged", () => {
  const r = one([pod("L9"), invoice("L9")]);
  assert.ok(codes(r).includes("NO_RATE_CON"));
});

test("documents with no load number are kept aside, not dropped", () => {
  const { unmatched } = buildLedger([{ ...pod(""), file: "scan.pdf" }]);
  assert.equal(unmatched.length, 1);
});
