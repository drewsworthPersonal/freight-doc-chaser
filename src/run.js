// Reads the inbox, extracts every attachment, reviews every load and writes the results.
// Usage: node src/run.js [--mock] [--as-of 2026-12-15T09:00:00-06:00]
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { extractWithClaude, extractWithRules } from "./extract.js";
import { buildLedger, review, chaseEmail } from "./rules.js";
import { renderReport } from "./report.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const mock = args.includes("--mock");
const asOfArg = args[args.indexOf("--as-of") + 1];
const asOf = new Date(args.includes("--as-of") ? asOfArg : "2026-12-15T09:00:00-06:00");
const inbox = `${root}/data/inbox`;
const out = `${root}/output`;
mkdirSync(`${out}/outbox`, { recursive: true });

const extract = mock ? extractWithRules : extractWithClaude;
const docs = [];
for (const f of readdirSync(inbox).filter((f) => f.endsWith(".json")).sort()) {
  const email = JSON.parse(readFileSync(`${inbox}/${f}`, "utf8"));
  for (const a of email.attachments) {
    const fields = await extract(`${inbox}/attachments/${a}`);
    docs.push({ ...fields, file: a, from: email.from, received_at: email.received_at });
  }
}

const chaseLogPath = `${out}/chase-log.json`;
const chaseLog = existsSync(chaseLogPath) ? JSON.parse(readFileSync(chaseLogPath, "utf8")) : {};
const { loads, unmatched } = buildLedger(docs);
const results = loads.map((l) => review(l, asOf, chaseLog));

const drafts = [];
for (const r of results) {
  const email = chaseEmail(r);
  if (!email) continue;
  drafts.push({ load_number: r.load_number, ...email });
  writeFileSync(`${out}/outbox/${r.load_number} ${email.reason.replaceAll("_", " ")}.txt`, `To: ${email.to}\nSubject: ${email.subject}\n\n${email.body}`);
  chaseLog[r.load_number] = asOf.toISOString();
}

writeFileSync(chaseLogPath, JSON.stringify(chaseLog, null, 2));
writeFileSync(`${out}/documents.json`, JSON.stringify(docs, null, 2));
writeFileSync(`${out}/loads.json`, JSON.stringify(results, null, 2));
writeFileSync(`${out}/report.html`, renderReport(results, drafts, unmatched, asOf, mock));

const pad = (s, n) => String(s).padEnd(n);
console.log(`${docs.length} documents read${mock ? " (rule-based reader)" : " with Claude"}. As of ${asOf.toISOString()}\n`);
for (const r of results) {
  console.log(`${pad(r.load_number, 9)} ${pad(r.status, 22)} ${r.issues.map((i) => i.code).join(", ")}`);
}
console.log(`\n${drafts.length} emails drafted in output/outbox. Report: output/report.html`);
