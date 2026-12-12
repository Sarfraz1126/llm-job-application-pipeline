# LLM-powered job application pipeline (n8n)

A daily n8n pipeline that finds working-student and internship ads in Germany, scores each one against a master CV, and for the best matches writes a tailored, ATS-friendly CV and cover letter as PDFs. It emails the kit for review and keeps a Google Sheets tracker up to date from the inbox.

**It never applies for you.** Every application is reviewed and sent by a human. This is deliberate (see [Design decisions](#design-decisions)).

![Sample CV, page 1](samples/cv-preview.png)

Sample output from fictional data: [CV](samples/Sample_CV.pdf) · [cover letter](samples/Sample_Cover_Letter.pdf)

## What it does

| Workflow | Trigger | Job |
|---|---|---|
| `01-daily-job-kit` | Daily, 07:17 Europe/Berlin | Collects new ads from five kinds of source, scores them, writes and fact-checks the CV and letter, renders PDFs, emails the kit, adds a tracker row |
| `02-mark-applied` | Webhook link in the email | One click marks a job as *Applied* in the tracker. It also has a one-off backfill path. |
| `03-inbox-watcher` | Gmail, every 30 min | Classifies replies from employers (confirmation, rejection, interview, offer), updates the matching tracker row, and labels everything else as ignored |

### Where the jobs come from

| Source | How | Full ad text? |
|---|---|---|
| Bundesagentur für Arbeit | Public Jobsuche API, one search per city and keyword | Yes |
| Arbeitnow | Public job-board API, no key | Yes |
| Company watchlist | Public careers-page feeds (Personio XML, Ashby, Recruitee, SmartRecruiters) of chosen companies | Yes |
| LinkedIn, Indeed, XING, StepStone | Their own job-alert emails, read from Gmail and parsed by an LLM | No, title only |
| University career portal (JobTeaser) | Alert emails forwarded from the university mailbox | No, title only |

## Architecture

```mermaid
flowchart TD
    A[Schedule 07:17] --> B[Settings: master CV, cities, keywords, limits]
    B --> C[Arbeitsagentur Jobsuche API<br/>Werkstudent + Praktikum]
    B --> C2[Arbeitnow API]
    B --> C3[Company watchlist feeds<br/>Personio / Ashby / Recruitee / SmartRecruiters]
    B --> D[Gmail: LinkedIn / Indeed / XING /<br/>StepStone / JobTeaser alert emails]
    D --> E[LLM: extract jobs from alerts]
    C --> F[Merge, city filter, cross-source dedupe,<br/>watchlist employers first, skip jobs already seen]
    C2 --> F
    C3 --> F
    E --> F
    F --> G[Fetch full job description<br/>keep ads first posted in the last 15 days]
    G --> H[LLM: score fit 0-10<br/>field, German level, role type,<br/>mandatory-internship flag, English OK?]
    H --> I{Hard filters<br/>score >= 7, or 6 for watchlist,<br/>German <= B1, field in target,<br/>no Pflichtpraktikum}
    I -- no --> J[(Log skipped job)]
    I -- yes --> K[Top 10 by score]
    K --> L[LLM: tailor CV + write letter<br/>master CV is the only source of facts]
    L --> M[LLM: fact-check against master CV]
    M --> N[Render HTML -> PDF.co -> PDFs]
    N --> O[Email kit for review]
    N --> P[(Data table)]
    N --> Q[(Google Sheets tracker)]
    O -. I applied link .-> R[02 Mark applied] --> Q
    S[Gmail: replies from employers] --> T[03 LLM: classify email] --> U[Fuzzy-match to tracker row] --> Q
```

## Design decisions

**No auto-apply.** Automated applying breaks the terms of most job boards, runs into CAPTCHAs and account bans, and sends text nobody checked to real recruiters. The bottleneck worth removing is tailoring, not clicking "submit". A person reads every kit before it goes out.

**Job-alert emails instead of scraping LinkedIn and Indeed.** Scraping both sites breaks their terms and stops working without warning. Their own job-alert emails arrive in Gmail anyway, so an LLM pulls title, company, location and link out of them. The trade-off: alert jobs have no description text, so those kits are tailored from the title only, and the email says so.

**The Arbeitsagentur API as the main source.** The Federal Employment Agency's public job search API (`rest.arbeitsagentur.de`, v6 search, `angebotsart=34` for internships and working-student roles) returns structured ads with full descriptions.

**A company watchlist built from public careers feeds.** Many companies publish their open jobs through their hiring system's public feed, the same one their own careers page reads (Personio's XML feed, Ashby's and Recruitee's job-board APIs, SmartRecruiters' postings API). The pipeline reads those feeds for a short list of chosen companies. Large corporations mostly run closed portals with no such feed, so they are covered differently: any job from a watchlist employer, whatever the source, goes to the front of the queue, passes at fit 6 instead of 7, and is marked ★ in the email subject. The watchlist was chosen from data: 30 days of Arbeitsagentur student ads grouped by employer, then checked against the six feed formats.

**Fresh ads only.** The Arbeitsagentur search counts a re-posted ad as new, so the pipeline reads each ad's first-publication date and drops anything older than 15 days. Alert-email jobs use the age the email shows.

**Language: flag, don't drop.** A first version kept only ads that said English was enough. It threw away good matches, because many German ads simply don't mention language. Now the scorer reports whether English is acceptable, ads that don't say so still get a kit, and the email subject starts with `[DE]` as a warning.

**Location and duplicates.** Alert emails include jobs from anywhere in Germany, so alert jobs must be in or near the target cities (or remote), except for watchlist employers. The same job often arrives from two sources (LinkedIn and XING, say), so jobs with the same employer and title, ignoring gender tags like (m/w/d), are kept once.

**A separate fact-check step.** During development the writing model added things that were not in the CV, such as copying the ad's wording ("production-ready", "radiology workflows") to describe the candidate. Changing the prompt reduced this but did not stop it. A second, cheaper model now compares every generated claim with the master CV and lists anything unsupported in the email. The prompt reduces the problem, and the check catches what gets through.

**The CV's facts live in code, not in the model's output.** Employers, job titles, dates, degrees and project names are fixed in the `CANDIDATE` block of the render node. The model only chooses, orders and rewords bullets for entries that exist, using ids from an enum in the output schema. It cannot invent an employer or change a date.

**Hard filters after the LLM score.** In testing, the scorer gave 8/10 to sales roles at medtech companies and to ads that only accept a mandatory internship (*Pflichtpraktikum*). The scorer now returns structured fields (`field`, `german_required`, `role_type`, `requires_mandatory_internship`), and a plain IF node rejects on those fields, whatever the score says.

**ATS-friendly layout.** One text column, real text (no text inside images), standard section headings, and the ad's own terms used only where the CV supports them. Fonts are Arial or Liberation Sans, which PDF converters embed as TrueType. A web font loaded through `@import` came out as Type 3 glyphs that some parsers read as gibberish, and letter-spaced headings were read as single letters, so both were removed after testing with `pdftotext` and `pdffonts`. Page 2 has proper top and bottom margins through a repeating table header and footer, a common print-CSS trick for HTML-to-PDF.

**Failures must not look like answers.** In December 2026 OpenAI retired the models the pipeline was built on, and every AI call started returning *model not found*. Two failures stayed silent: the email classifier's error was read as "not about a job", so a real rejection was labelled ignored, and the daily run logged every job it couldn't score as seen. Now a failed classification leaves the email untouched, a job whose scoring failed is logged under a separate id so the next run scores it again, and the inbox watcher has a manual *Re-check recent emails* path for catching up after an outage. The model names live in the four model nodes, so swapping them is a one-line change each.

**Alert emails that aren't alerts.** LinkedIn's "apply now to your saved jobs" reminders and "your application was sent" notices come from the same sender as its job alerts. Read as alerts, they fed back months-old postings and jobs already applied to, so the alert search now excludes them.

**Tracker statuses only move forward.** Kit sent < Applied < Interview < Rejected < Offer. A late "we received your application" email can't overwrite "Interview".

**Rate limits and cost.** All LLM nodes run in batches of one with a delay. The cheap model (gpt-5.4-mini) does scoring, extraction and fact-checking, and gpt-5.4 only writes the kits, with a daily cap (`max_kits_per_day`, currently 10). The company feeds and the Arbeitnow API cost nothing per call.

## Stack

n8n (cloud or self-hosted) · OpenAI (gpt-5.4, gpt-5.4-mini) via n8n LangChain nodes with structured output parsers · PDF.co (HTML to PDF) · Gmail · Google Sheets · n8n Data Tables · Bundesagentur für Arbeit Jobsuche API

## Setup

See [docs/SETUP.md](docs/SETUP.md). In short: import the three workflows, create four credentials, make the sheet and Gmail label, replace the `__PLACEHOLDER__` values, then put your own CV in the settings node and in the `CANDIDATE` block.

To preview the CV and letter design without n8n:

```bash
node scripts/preview-kit.js      # writes out/cv.html and out/letter.html
```

## Limits

- Built for the German market (Arbeitsagentur API, German language levels, *Werkstudent* rules). Other countries need a different job source.
- Kits from alert emails (LinkedIn, Indeed, XING, StepStone, JobTeaser) are tailored from the title only.
- Company feeds exist only for companies on Personio, Ashby, Recruitee or SmartRecruiters. Workday, SuccessFactors and similar portals are covered only through the watchlist boost on other sources.
- One run with 10 kits takes about 30 minutes, close to n8n's 40-minute limit per execution.
- The fact-check flags claims and doesn't fix them. Read the kit before you send it.
- The scorer's target fields (medtech, regulatory, data, imaging, Python/SQL) are written into its prompt and the `field` enum. Change them for other fields.
- PDF.co's free credits run out. Any HTML-to-PDF service, or a self-hosted Gotenberg, can take its place.

## How this was built

I designed and built this with an AI assistant (Anthropic's Claude), which wrote most of the workflow code, prompts and PDF template from my requirements. I decided the scope, tested it on real job ads, and ran the iterations that followed: adding the fact-check step, the hard filters and the no-auto-apply rule, replacing the English-only filter with a warning, fixing the PDF fonts after an ATS parsing test, and choosing the company watchlist from hiring data.

## License

MIT. See [LICENSE](LICENSE).
