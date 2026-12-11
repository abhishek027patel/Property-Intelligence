# @pi/domain

The platform's vocabulary and rules, in plain TypeScript with no dependencies. One source for the customer apps, the staff app and the API; the Java port of the job workflow shares the same test cases.

```bash
pnpm --filter @pi/domain test        # node:test
pnpm --filter @pi/domain typecheck
```

| Import | What it holds |
|---|---|
| `trust` | The three trust dimensions (coverage, verification, issue lifecycle), confidence bands, INR ranges and formatting |
| `property` | Property workspace: report, findings, evidence, documents, costs, Passport, renovation scopes, assistant answers |
| `inspection` · `inspection-rules` | Jobs, checklists, drafts · completeness rules the inspector app and the API both enforce |
| `operations` · `job-workflow` | Jobs, payments, QA · the job state machine (payment, schedule, QA, approve, deliver, cancel, refund) |
| `report` · `publish` · `inspection-handoff` | Report readiness checks · turning an approved report into the customer's workspace · inspection → QA hand-off |
| `access` | Roles and per-action permissions for staff, inspectors and customers |
| `inspectors` · `metrics` | Capacity, leave, city checks · dashboard metrics |
| `support` · `documents` · `property-records` · `checklists` | Cases and dispute stages · SSOT 21 document statuses and what is missing · duplicates and merges · checklist versions |
| `analytics` · `settings` | Funnel, money, turnaround, AI usage and cost · prices, AI prices, policy versions |
| `privacy` | Consent per purpose, policy versions, the account-deletion plan (holds, erase, anonymise, keep) |
| `customer-views` | Next action per property, attention items, search index, comparison rows that say what is missing |
| `format` | Dates and times in Indian English, Asia/Kolkata |
| `sample` | The labelled sample property shown when nobody is signed in |

Rules that must never be broken are encoded here and tested: trust dimensions stay separate, "not assessed" never reads as healthy, confidence is a band with a basis, estimates are ranges, missing values are never zero.
