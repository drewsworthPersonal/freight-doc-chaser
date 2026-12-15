// One-page HTML report for the payables team.
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const STATUS = {
  needs_action: ["Needs action", "#b42318", "#fef3f2"],
  ready_to_pay: ["Ready to pay", "#067647", "#ecfdf3"],
  in_transit_or_waiting: ["Waiting on POD", "#175cd3", "#eff8ff"],
  waiting_on_invoice: ["Waiting on invoice", "#475467", "#f2f4f7"],
  ok: ["OK", "#475467", "#f2f4f7"],
};

export function renderReport(results, drafts, unmatched, asOf, mock) {
  const count = (s) => results.filter((r) => r.status === s).length;
  const rows = results.map((r) => {
    const [label, fg, bg] = STATUS[r.status];
    const issues = r.issues.map((i) => `<li><b>${esc(i.code.replaceAll("_", " ").toLowerCase())}</b>: ${esc(i.detail)}</li>`).join("");
    return `<tr><td class="mono">${esc(r.load_number)}</td><td>${esc(r.carrier)}</td><td class="nowrap">${esc(r.delivery)}</td>
      <td><span class="pill" style="color:${fg};background:${bg}">${label}</span></td><td><ul>${issues || "<li>All paperwork in order</li>"}</ul></td></tr>`;
  }).join("");
  const mail = drafts.map((d) => `<details><summary><b>${esc(d.subject)}</b> to ${esc(d.to)}</summary><pre>${esc(d.body)}</pre></details>`).join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Load paperwork report</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body{font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;color:#101828;margin:0;background:#f9fafb}
main{max-width:1100px;margin:0 auto;padding:32px 24px}
h1{font-size:24px;margin:0 0 4px}.sub{color:#475467;margin:0 0 24px}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:24px}
.tile{background:#fff;border:1px solid #eaecf0;border-radius:10px;padding:14px 16px}.tile b{display:block;font-size:28px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #eaecf0;border-radius:10px;overflow:hidden}
th,td{text-align:left;padding:10px 12px;border-bottom:1px solid #eaecf0;vertical-align:top}th{background:#f2f4f7;font-size:13px;color:#475467}
td ul{margin:0;padding-left:18px}.mono{font-family:ui-monospace,Consolas,monospace}.nowrap,.mono{white-space:nowrap}
.pill{display:inline-block;padding:2px 10px;border-radius:999px;font-size:13px;font-weight:600;white-space:nowrap}
h2{font-size:18px;margin:32px 0 12px}details{background:#fff;border:1px solid #eaecf0;border-radius:8px;padding:10px 14px;margin-bottom:8px}
pre{white-space:pre-wrap;font:14px/1.5 system-ui,sans-serif;margin:10px 0 0}
@media (max-width:700px){.tiles{grid-template-columns:repeat(2,1fr)}}
</style></head><body><main>
<h1>Load paperwork report</h1>
<p class="sub">As of ${esc(asOf.toLocaleString("en-US", { timeZone: "America/Chicago", dateStyle: "long", timeStyle: "short" }))} Central. ${results.length} loads, documents read ${mock ? "with the rule-based reader" : "by Claude"}.</p>
<div class="tiles">
<div class="tile"><b>${count("needs_action")}</b>Need action</div>
<div class="tile"><b>${count("ready_to_pay")}</b>Ready to pay</div>
<div class="tile"><b>${count("in_transit_or_waiting")}</b>Waiting on POD</div>
<div class="tile"><b>${drafts.length}</b>Emails drafted</div>
</div>
<table><thead><tr><th>Load</th><th>Carrier</th><th>Delivery</th><th>Status</th><th>Findings</th></tr></thead><tbody>${rows}</tbody></table>
<h2>Drafted emails</h2>${mail || "<p>None.</p>"}
${unmatched.length ? `<h2>Documents with no load number</h2><ul>${unmatched.map((d) => `<li>${esc(d.file)} from ${esc(d.from)}</li>`).join("")}</ul>` : ""}
</main></body></html>`;
}
