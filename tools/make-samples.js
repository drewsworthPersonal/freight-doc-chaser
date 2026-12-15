// Generates a fake inbox: emails with rate confirmations, BOLs, PODs and carrier invoices as PDFs.
// All companies, people and loads are made up. Usage: node tools/make-samples.js
import PDFDocument from "pdfkit";
import { createWriteStream, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const inbox = `${root}/data/inbox`;
rmSync(inbox, { recursive: true, force: true });
mkdirSync(`${inbox}/attachments`, { recursive: true });

const carriers = {
  ironhorse: { name: "Ironhorse Transport LLC", mc: "MC-884213", email: "dispatch@ironhorse.example" },
  bluewater: { name: "Bluewater Carriers Inc", mc: "MC-552190", email: "billing@bluewater.example" },
  redmesa: { name: "Red Mesa Trucking", mc: "MC-731006", email: "ops@redmesa.example" },
};

// Scenario as of December 15, 2026, 9:00 AM.
const loads = [
  { load: "NW-10421", carrier: "ironhorse", origin: "Dallas, TX", dest: "Memphis, TN", pickup: "2026-12-09", delivery: "2026-12-10", rate: 2400, docs: ["ratecon", "bol", "pod", "invoice"] },
  { load: "NW-10422", carrier: "bluewater", origin: "Laredo, TX", dest: "Atlanta, GA", pickup: "2026-12-10", delivery: "2026-12-12", rate: 1850, docs: ["ratecon", "bol"] },
  { load: "NW-10423", carrier: "redmesa", origin: "Phoenix, AZ", dest: "Denver, CO", pickup: "2026-12-10", delivery: "2026-12-11", rate: 3100, docs: ["ratecon", "bol", "pod", "invoice"], invoiceExtras: [{ label: "Detention (5 hrs)", amount: 250 }] },
  { load: "NW-10424", carrier: "ironhorse", origin: "Houston, TX", dest: "Little Rock, AR", pickup: "2026-12-14", delivery: "2026-12-14", rate: 1200, docs: ["ratecon", "bol"] },
  { load: "NW-10425", carrier: "bluewater", origin: "San Antonio, TX", dest: "Nashville, TN", pickup: "2026-12-08", delivery: "2026-12-10", rate: 2650, docs: ["ratecon", "bol", "pod"], podUnsigned: true },
  { load: "NW-10426", carrier: "redmesa", origin: "El Paso, TX", dest: "Oklahoma City, OK", pickup: "2026-12-09", delivery: "2026-12-10", rate: 1975, docs: ["ratecon", "pod", "invoice", "invoice"] },
];

function pdf(file, title, lines) {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: "LETTER", margin: 54, info: { Title: title, Author: "Sample data", Creator: "make-samples", Producer: "make-samples" } });
    const out = createWriteStream(`${inbox}/attachments/${file}`);
    doc.pipe(out);
    doc.fontSize(16).text(title).moveDown();
    doc.fontSize(11);
    for (const l of lines) doc.text(l);
    doc.end();
    out.on("finish", resolve);
  });
}

const emails = [];
let n = 0;
const sent = (date, hour) => `${date}T${String(hour).padStart(2, "0")}:15:00-06:00`;
const addDays = (d, k) => new Date(new Date(`${d}T12:00:00Z`).getTime() + k * 864e5).toISOString().slice(0, 10);

for (const l of loads) {
  const c = carriers[l.carrier];
  let invoiceCount = 0;
  for (const kind of l.docs) {
    n++;
    const file = `${l.load}-${kind}${kind === "invoice" ? `-${++invoiceCount}` : ""}.pdf`;
    if (kind === "ratecon") {
      await pdf(file, "RATE CONFIRMATION", [
        "Broker: Northwind Freight Brokerage", `Load #: ${l.load}`, `Carrier: ${c.name} (${c.mc})`, `Carrier contact: ${c.email}`,
        `Pickup: ${l.origin} on ${l.pickup}`, `Delivery: ${l.dest} on ${l.delivery}`, `Linehaul rate: $${l.rate.toLocaleString("en-US")}.00`,
        "Accessorials: none pre-approved. Detention must be approved in writing.", "Total: $" + l.rate.toLocaleString("en-US") + ".00",
      ]);
      emails.push({ from: "loads@northwind.example", subject: `Rate con ${l.load}`, received_at: sent(addDays(l.pickup, -1), 14), attachments: [file] });
    } else if (kind === "bol") {
      await pdf(file, "BILL OF LADING", [
        `BOL #: B-${l.load.slice(3)}`, `Reference / Load #: ${l.load}`, `Carrier: ${c.name}`, `Ship from: ${l.origin}`, `Ship to: ${l.dest}`,
        `Ship date: ${l.pickup}`, "Commodity: Palletized goods, 18 pallets, 36,000 lbs",
      ]);
      emails.push({ from: c.email, subject: `BOL for ${l.load}`, received_at: sent(l.pickup, 16), attachments: [file] });
    } else if (kind === "pod") {
      await pdf(file, "PROOF OF DELIVERY", [
        `Load #: ${l.load}`, `Carrier: ${c.name}`, `Delivered to: ${l.dest}`, `Delivery date: ${l.delivery}`,
        "Condition: Received in good order, 18 pallets",
        l.podUnsigned ? "Receiver signature: ________________ (blank)" : "Receiver signature: J. Alvarez (signed)",
      ]);
      emails.push({ from: c.email, subject: `POD ${l.load}`, received_at: sent(addDays(l.delivery, 1), 10), attachments: [file] });
    } else if (kind === "invoice") {
      const extras = l.invoiceExtras ?? [];
      const total = l.rate + extras.reduce((s, e) => s + e.amount, 0);
      await pdf(file, "CARRIER INVOICE", [
        `Invoice #: INV-${c.mc.slice(3)}-${l.load.slice(3)}`, `Bill to: Northwind Freight Brokerage`, `Load #: ${l.load}`, `From: ${c.name}`,
        `Linehaul: $${l.rate.toLocaleString("en-US")}.00`, ...extras.map((e) => `${e.label}: $${e.amount}.00`), `Amount due: $${total.toLocaleString("en-US")}.00`,
      ]);
      emails.push({ from: c.email, subject: `Invoice ${l.load}`, received_at: sent(addDays(l.delivery, 1 + invoiceCount), 11), attachments: [file] });
    }
  }
}

emails.sort((a, b) => a.received_at.localeCompare(b.received_at));
emails.forEach((e, i) => writeFileSync(`${inbox}/${String(i + 1).padStart(3, "0")}.json`, JSON.stringify(e, null, 2) + "\n"));
console.log(`Wrote ${emails.length} emails and ${n} PDFs to data/inbox`);
