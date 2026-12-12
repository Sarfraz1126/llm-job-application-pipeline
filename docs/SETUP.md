# Setup

Allow about an hour. You need an n8n instance (cloud or self-hosted, a recent 1.x or later with Data Tables and the LangChain nodes), a Google account, an OpenAI API key and a PDF.co API key.

## 1. Credentials in n8n

Create these under **Credentials**:

| Credential | Used by |
|---|---|
| OpenAI | All five model nodes (scoring, writing, fact-check, alert extraction, email classifier) |
| PDF.co | `CV to PDF`, `Letter to PDF` |
| Gmail OAuth2 | Sending the kit, reading alert emails, inbox watcher, labelling |
| Google Sheets OAuth2 | All tracker nodes |

The exported workflows contain no credentials. After importing, open every node that shows a warning and select your credential.

## 2. Google Sheet (tracker)

Create a sheet and put this header row in row 1, exactly as written:

```
Job ID | Date found | Company | Role | City | Source | Fit score | Status | Applied on | Last update | Last email | Job link | Apply link | Notes
```

Note two values:
- the **sheet ID**, the long string in the URL between `/d/` and `/edit`
- the **tab name**, for example `Sheet1`

## 3. Gmail labels

Create the labels `Job Tracker/Processed` and `Job Tracker/Ignored`. The inbox watcher searches with `-label:job-tracker-processed -label:job-tracker-ignored`, so the names matter. You need each label's API ID (for example `Label_5`), not its name. You can get it from the Gmail API's `users.labels.list`, or add a temporary Gmail node in n8n with *Label → Get Many* and read the `id`.

## 4. n8n Data Table

Create a data table called `job_applications` with these columns:

- `fit_score` and `keyword_match`: **number**
- all others: **string**: `refnr`, `title`, `employer`, `location`, `job_url`, `apply_url`, `role_type`, `german_required`, `fit_reason`, `status`, `missing_keywords`, `check_keywords`, `cv_html`, `cover_letter_html`, `language`, `found_on`, `unsupported_claims`

Copy its ID from the URL.

## 5. Import and replace placeholders

Import `workflows/01-daily-job-kit.json`, `02-mark-applied.json` and `03-inbox-watcher.json` (**Workflows → Import from file**). Then search each one for these placeholders and replace them:

| Placeholder | Replace with | Where |
|---|---|---|
| `__SHEET_ID__` | Your sheet ID | All Google Sheets nodes, and the "Open tracker" link in `Email me the kit` |
| `__SHEET_TAB__` | Your tab name | All Google Sheets nodes |
| `__DATA_TABLE_ID__` | Your data table ID | Data table nodes in 01 and 02 |
| `__GMAIL_LABEL_ID__` | The ID of `Job Tracker/Processed` | `Label email as processed` in 03 |
| `__GMAIL_IGNORED_LABEL_ID__` | The ID of `Job Tracker/Ignored` | `Label email as ignored` in 03 |
| `__N8N_URL__` | Your instance host, e.g. `yourname.app.n8n.cloud` | The "I applied" button in `Email me the kit` |
| `__TOKEN__` | A long random string you generate | The "I applied" button in 01 **and** `Valid link?` in 02. They must match. |

Generate the token with, for example, `openssl rand -base64 18 | tr '+/' '-_'`. It stops strangers who find the webhook URL from changing your tracker. It is not strong security, so don't reuse a password.

## 6. Put in your own CV

This takes two places, and both matter:

1. **`Your profile & settings`** (workflow 01): replace `master_cv` with your full CV as plain text. Tag each job and project with an id in brackets, e.g. `[hospital]`. This text is the only source of facts the AI may use. Also set `email_to`, `cities`, the keyword lists, `min_fit_score`, `max_kits_per_day` and `application_language` (`en` or `de`). `photo_url` is optional and takes a public image URL.
2. **`CANDIDATE` block** at the top of the `Build ATS CV & letter files` Code node: your name, contact lines, and the fixed facts for each job, project and degree (company, title, dates). The ids here must match the tags in `master_cv`.

Then update the ids in two more nodes:
- `Application kit schema`: the `enum` under `experience.id` must list your experience ids.
- `Write tailored CV & cover letter`: the system message names the experience ids in order (`hospital, software and intern`). Change it to yours.

If you're not targeting medtech, data or regulatory roles, also edit the target fields in the `Score fit with AI` system message, the `field` enum in `Fit score schema`, and the field check in `Good fit & German OK?`.

## 7. Job alerts (optional but recommended)

On LinkedIn, Indeed, XING and StepStone, create job alerts for your search, delivered by email to the Gmail account n8n reads. If your university uses JobTeaser and its alerts go to a university mailbox, set up a filter there that copies them to that Gmail account, and put the university address into the `Read job alert emails` search. Workflow 01 reads alerts from the last two days. If none arrive, it carries on with the API sources.

## 8. Company watchlist (optional)

Two lists, both in workflow 01:

- **`Fetch company watchlist feeds`**: the `FEEDS` array at the top. Each entry is a company name, its hiring system (`personio`, `ashby`, `recruitee` or `smartrecruiters`) and its slug, the company part of its careers URL (`acme` in `acme.jobs.personio.de`). To check a slug, open `https://<slug>.jobs.personio.de/xml`, `https://api.ashbyhq.com/posting-api/job-board/<slug>`, `https://<slug>.recruitee.com/api/offers/` or `https://api.smartrecruiters.com/v1/companies/<slug>/postings` in a browser. You should see that company's jobs.
- **`Combine all new jobs`**: the `WATCHLIST` string. Comma-separated, lowercase parts of employer names. A job whose employer contains one of them, from any source, goes first, passes at fit 6, and gets a ★ in the email subject.

## 9. Test, then activate

1. Lower `max_kits_per_day` to 1 and run workflow 01 manually. Check the email, both PDFs and the new tracker row.
2. Click the "I applied" button in the email. The tracker row should switch to *Applied*.
3. Activate (publish) all three workflows.

## Running costs

- **OpenAI.** Each run makes about one scoring call per new job (up to 40, gpt-5.4-mini), one extraction call per alert email (up to 20, gpt-5.4-mini), plus two calls per kit (gpt-5.4 to write, gpt-5.4-mini to check). The watcher makes one cheap call per matching email. Check your usage page after the first week instead of trusting an estimate.
- **PDF.co.** Two conversions per kit. The free tier is a one-time credit pot, not a monthly one.
- **n8n.** Three active workflows. On n8n Cloud, the inbox watcher's 30-minute polling uses executions, so lower the frequency if you're on a small plan.

## Troubleshooting

- **"Sheet with ID 0 not found"**: set the sheet node's *Sheet* field to *By name* and type the tab name.
- **"Unable to sign without access token"**: the Google credential exists but was never authorised. Open it and sign in.
- **Arbeitsagentur returns 403**: use the v6 search endpoint (`/pc/v6/jobs`) with the header `X-API-Key: jobboerse-jobsuche`. v4 search is blocked.
- **No kits for days**: look at `Log skipped job` entries in the data table. Often the hard filters (German level, mandatory internship, field) are doing their job.
- **Every AI step fails with "resource not found" or "model_not_found"**: OpenAI has retired the model. Pick a current one from your OpenAI account's model list and set it in the five model nodes (four in 01, one in 03). Then run *Re-check recent emails* in 03 to catch up on missed replies.
- **Run stopped after 40 minutes**: n8n Cloud stops an execution at its timeout. Lower `max_kits_per_day`.
