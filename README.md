# Freight document chaser

An AI agent for freight brokers that reads paperwork from an inbox, tracks every load, and chases what's missing before carrier payment.

Built as a portfolio project with a made-up broker (Northwind Freight Brokerage), made-up carriers and fake loads.

![Load paperwork report](docs/screenshots/report.jpg)

## The problem

Carrier payables teams spend hours a day matching rate confirmations, bills of lading, proofs of delivery and invoices, then emailing carriers for whatever is missing. Mistakes cost money: paying a duplicate invoice, paying detention nobody approved, or paying before there is a signed POD.

## What it does

1. **Reads every attachment** in the inbox. Claude reads each PDF and returns structured fields: document type, load number, carrier, delivery date, linehaul, accessorials, total, invoice number and whether the POD is signed.
2. **Builds a ledger** of every load from its documents.
3. **Checks each load** against payables rules:

| Finding | Rule | Action |
|---|---|---|
| Missing POD | Delivered more than 48 hours ago, no POD | Drafts a chaser email to the carrier |
| Unsigned POD | POD received with a blank receiver signature | Asks for a signed copy |
| Invoice mismatch | Invoice total differs from the rate confirmation | Drafts a dispute naming the unapproved charges |
| Duplicate invoice | Same invoice number received twice | Flags it so it is paid once |
| No rate con | Paperwork for a load with no rate confirmation | Flags it for review |
| Missing BOL | Delivered with no bill of lading on file | Low priority note |
| Ready to pay | Rate con, signed POD and a matching invoice | Moves it to the pay list |

4. **Writes the results:** a one-page HTML report for the team, email drafts in `output/outbox`, and `loads.json` for any downstream system.
5. **Never nags.** A carrier is not emailed about the same load twice within 24 hours, so it is safe to run every hour.

## Sample run

```
19 documents read. As of 2026-12-15 9:00 AM Central

NW-10421  ready_to_pay
NW-10422  needs_action           MISSING_POD
NW-10423  needs_action           INVOICE_MISMATCH
NW-10424  in_transit_or_waiting  AWAITING_POD
NW-10425  needs_action           POD_UNSIGNED
NW-10426  needs_action           MISSING_BOL, DUPLICATE_INVOICE

3 emails drafted in output/outbox.
```

One of the drafted emails:

```
To: ops@redmesa.example
Subject: Invoice question on load NW-10423

Hello Red Mesa Trucking team,

We received your invoice for load NW-10423. Billed $3,350.00 vs agreed $3,100.00
(difference $250.00). Not on the rate confirmation: Detention (5 hrs) $250.00.
Charges that were not approved in writing on the rate confirmation cannot be paid.
Please send approval documentation or a corrected invoice.
```

## Design choices

- **Claude reads, code decides.** The model only extracts fields, into a fixed JSON schema. Every payment rule is plain code with unit tests, so the results are predictable and auditable.
- **Drafts, not sends.** Emails go to an outbox for a person to approve. Hooking them to Gmail drafts or auto-send is a small change once the team trusts the output.
- **Nothing is dropped.** Documents with no load number are listed separately for a person to match.
- **Runs offline too.** A rule-based PDF reader (`--mock`) runs the full pipeline with no API key, which is how the demo and tests run.

## Run it

```bash
npm install
npm run samples    # regenerate the fake inbox (19 emails with PDFs)
npm test           # rule tests
npm run demo       # full run with the rule-based reader, no API key
npm start          # full run with Claude reading the PDFs
```

`npm start` needs Anthropic credentials: set `ANTHROPIC_API_KEY`, or sign in once with `ant auth login`. Open `output/report.html` after any run.

## Files

| Path | What it is |
|---|---|
| `src/extract.js` | Claude PDF extraction with a strict schema, plus the offline reader |
| `src/rules.js` | Ledger and payables rules, no I/O |
| `src/run.js` | Reads the inbox, applies the rules, writes the outputs |
| `src/report.js` | The HTML report |
| `tools/make-samples.js` | Generates the fake inbox and PDFs |
| `test/rules.test.js` | Unit tests for every rule |

## Taking it to production

Swap the inbox folder for the Gmail or Outlook API, write `loads.json` to Google Sheets or the TMS, and run it on a schedule (cron, Cloud Run job or an n8n schedule trigger).
