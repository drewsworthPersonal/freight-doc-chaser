// Pure business rules: build a ledger of loads from extracted documents and decide what needs action.
// No I/O here, so every rule is unit tested.

export const POD_GRACE_HOURS = 48;
export const RECHASE_HOURS = 24;

export function buildLedger(docs) {
  const loads = new Map();
  const get = (id) => {
    if (!loads.has(id)) loads.set(id, { load_number: id, ratecon: null, bol: null, pods: [], invoices: [] });
    return loads.get(id);
  };
  const unmatched = [];
  for (const d of docs) {
    if (!d.load_number) { unmatched.push(d); continue; }
    const l = get(d.load_number);
    if (d.doc_type === "rate_confirmation") l.ratecon = d;
    else if (d.doc_type === "bol") l.bol = d;
    else if (d.doc_type === "pod") l.pods.push(d);
    else if (d.doc_type === "invoice") l.invoices.push(d);
    else unmatched.push(d);
  }
  return { loads: [...loads.values()].sort((a, b) => a.load_number.localeCompare(b.load_number)), unmatched };
}

const usd = (n) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hoursBetween = (from, to) => (to.getTime() - from.getTime()) / 36e5;
// Delivery dates carry no time; count the grace period from the end of the delivery day.
const endOfDay = (ymd) => new Date(`${ymd}T23:59:00-06:00`);

export function review(load, asOf, chaseLog = {}) {
  const issues = [];
  const add = (code, severity, detail, action = null) => issues.push({ code, severity, detail, action });
  const rc = load.ratecon;
  const carrierEmail = rc?.carrier_email || load.invoices[0]?.carrier_email || "";
  const delivery = rc?.delivery_date || load.pods[0]?.delivery_date || load.bol?.delivery_date || "";
  const signedPod = load.pods.find((p) => p.pod_signed === true);
  const lastChase = chaseLog[load.load_number] ? new Date(chaseLog[load.load_number]) : null;
  const recentlyChased = Boolean(lastChase) && hoursBetween(lastChase, asOf) < RECHASE_HOURS;

  if (!rc) add("NO_RATE_CON", "high", "Paperwork received for a load with no rate confirmation on file.");

  if (delivery && !signedPod) {
    const hoursLate = hoursBetween(endOfDay(delivery), asOf);
    if (load.pods.length && !signedPod) {
      add("POD_UNSIGNED", "high", "POD received but the receiver signature is blank. A signed POD is needed before payment.",
        recentlyChased ? null : { type: "chase", to: carrierEmail, reason: "unsigned_pod" });
    } else if (hoursLate > POD_GRACE_HOURS) {
      add("MISSING_POD", "high", `Delivered ${delivery}; no POD after ${Math.floor(hoursLate)} hours.`,
        recentlyChased ? null : { type: "chase", to: carrierEmail, reason: "missing_pod" });
    } else if (hoursLate > -24) {
      add("AWAITING_POD", "info", `Delivered ${delivery}; POD not due until ${POD_GRACE_HOURS} hours after delivery.`);
    }
  }

  if (delivery && !load.bol && hoursBetween(endOfDay(delivery), asOf) > 0) {
    add("MISSING_BOL", "low", "No bill of lading on file.");
  }

  const seen = new Set();
  for (const inv of load.invoices) {
    if (seen.has(inv.invoice_number)) {
      add("DUPLICATE_INVOICE", "high", `Invoice ${inv.invoice_number} was received more than once. Pay it only once.`);
    }
    seen.add(inv.invoice_number);
  }

  const invoice = load.invoices[0];
  if (invoice && rc) {
    const agreed = rc.total ?? rc.linehaul;
    const billed = invoice.total;
    if (billed !== null && agreed !== null && Math.abs(billed - agreed) > 0.005) {
      const extras = invoice.accessorials.map((a) => `${a.label} ${usd(a.amount)}`).join(", ");
      add("INVOICE_MISMATCH", "high",
        `Billed ${usd(billed)} vs agreed ${usd(agreed)} (difference ${usd(billed - agreed)}).` +
        (extras ? ` Not on the rate confirmation: ${extras}.` : ""),
        recentlyChased ? null : { type: "dispute", to: carrierEmail, reason: "invoice_mismatch" });
    }
  }

  const blocking = issues.some((i) => i.severity === "high");
  const status = blocking ? "needs_action"
    : invoice && signedPod ? "ready_to_pay"
    : issues.some((i) => i.code === "AWAITING_POD") ? "in_transit_or_waiting"
    : !invoice ? "waiting_on_invoice"
    : "ok";
  return { load_number: load.load_number, carrier: rc?.carrier_name || invoice?.carrier_name || "", carrier_email: carrierEmail, delivery, status, issues };
}

export function chaseEmail(result, brokerName = "Northwind Freight Brokerage") {
  const issue = result.issues.find((i) => i.action);
  if (!issue) return null;
  const subjects = {
    missing_pod: `POD needed for load ${result.load_number}`,
    unsigned_pod: `Signed POD needed for load ${result.load_number}`,
    invoice_mismatch: `Invoice question on load ${result.load_number}`,
  };
  const bodies = {
    missing_pod: `Our records show load ${result.load_number} delivered on ${result.delivery}, and we have not received the proof of delivery yet. Please reply with the signed POD so we can process your payment.`,
    unsigned_pod: `Thanks for sending the POD for load ${result.load_number}. The receiver signature on it is blank. Please send a copy signed by the receiver so we can process your payment.`,
    invoice_mismatch: `We received your invoice for load ${result.load_number}. ${issue.detail} Charges that were not approved in writing on the rate confirmation cannot be paid. Please send approval documentation or a corrected invoice.`,
  };
  return {
    to: issue.action.to,
    subject: subjects[issue.action.reason],
    body: `Hello ${result.carrier} team,\n\n${bodies[issue.action.reason]}\n\nThank you,\nCarrier Payables\n${brokerName}\n`,
    reason: issue.action.reason,
  };
}
