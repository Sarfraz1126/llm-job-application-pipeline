# LLM-powered job application pipeline (n8n)

A daily n8n pipeline that finds working-student and internship ads in Germany, scores each one against a master CV, and for the best matches writes a tailored, ATS-friendly CV and cover letter as PDFs. It emails the kit for review and keeps a Google Sheets tracker up to date from the inbox.

**It never applies for you.** Every application is reviewed and sent by a human. This is deliberate (see [Design decisions](#design-decisions)).

![Sample CV, page 1](samples/cv-preview.png)

Sample output from fictional data: [CV](samples/Sample_CV.pdf) · [cover letter](samples/Sample_Cover_Letter.pdf)

## What it does

| Workflow | Trigger | Job |
|---|---|---|
| `01-daily-job-kit` | Daily, 07:17 Europe/Berlin | Collects new ads, scores them, writes and fact-checks the CV and letter, renders PDFs, emails the kit, adds a tracker row |
| `02-mark-applied` | Webhook link in the email | One click marks a job as *Applied* in the tracker. It also has a one-off backfill path. |
| `03-inbox-watcher` | Gmail, every 30 min | Classifies replies from employers (confirmation, rejection, interview, offer) and updates the matching tracker row |

## Architecture

```mermaid
flowchart TD
    A[Schedule 07:17] --> B[Settings: master CV, cities, keywords, limits]
    B --> C[Arbeitsagentur Jobsuche API<br/>Werkstudent + Praktikum]
    B --> D[Gmail: LinkedIn / Indeed<br/>job-alert emails]
    D --> E[LLM: extract jobs from alerts]
    C --> F[Merge + dedupe<br/>skip jobs already seen]
    E --> F
    F --> G[Fetch full job description]
    G --> H[LLM: score fit 0-10<br/>field, German level, role type,<br/>mandatory-internship flag]
    H --> I{Hard filters<br/>score >= 7, German <= B1,<br/>field in target, no Pflichtpraktikum}
    I -- no --> J[(Log skipped job)]
    I -- yes --> K[Top 5 by score]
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

**A separate fact-check step.** During development the writing model added things that were not in the CV, such as copying the ad's wording ("production-ready", "radiology workflows") to describe the candidate. Changing the prompt reduced this but did not stop it. A second, cheaper model now compares every generated claim with the master CV and lists anything unsupported in the email. The prompt reduces the problem, and the check catches what gets through.

**The CV's facts live in code, not in the model's output.** Employers, job titles, dates, degrees and project names are fixed in the `CANDIDATE` block of the render node. The model only chooses, orders and rewords bullets for entries that exist, using ids from an enum in the output schema. It cannot invent an employer or change a date.

**Hard filters after the LLM score.** In testing, the scorer gave 8/10 to sales roles at medtech companies and to ads that only accept a mandatory internship (*Pflichtpraktikum*). The scorer now returns structured fields (`field`, `german_required`, `role_type`, `requires_mandatory_internship`), and a plain IF node rejects on those fields, whatever the score says.

**ATS-friendly layout.** One text column, real text (no text inside images), standard section headings, and the ad's own terms used only where the CV supports them. Page 2 has proper top and bottom margins through a repeating table header and footer, a common print-CSS trick for HTML-to-PDF.

**Tracker statuses only move forward.** Kit sent < Applied < Interview < Rejected < Offer. A late "we received your application" email can't overwrite "Interview".

**Rate limits and cost.** All LLM nodes run in batches of one with a delay. The cheap model (gpt-5-mini) does scoring, extraction and fact-checking, and gpt-5 only writes the kits, with a cap of 5 per day.

## Stack

n8n (cloud or self-hosted) · OpenAI (gpt-5, gpt-5-mini) via n8n LangChain nodes with structured output parsers · PDF.co (HTML to PDF) · Gmail · Google Sheets · n8n Data Tables · Bundesagentur für Arbeit Jobsuche API

## Setup

See [docs/SETUP.md](docs/SETUP.md). In short: import the three workflows, create four credentials, make the sheet and Gmail label, replace the `__PLACEHOLDER__` values, then put your own CV in the settings node and in the `CANDIDATE` block.

To preview the CV and letter design without n8n:

```bash
node scripts/preview-kit.js      # writes out/cv.html and out/letter.html
```

## Limits

- Built for the German market (Arbeitsagentur API, German language levels, *Werkstudent* rules). Other countries need a different job source.
- Kits from LinkedIn and Indeed alerts are tailored from the title only.
- The fact-check flags claims and doesn't fix them. Read the kit before you send it.
- The scorer's target fields (medtech, regulatory, data, imaging, Python/SQL) are written into its prompt and the `field` enum. Change them for other fields.
- PDF.co's free credits run out. Any HTML-to-PDF service, or a self-hosted Gotenberg, can take its place.

## How this was built

I designed and built this with an AI assistant (Anthropic's Claude), which wrote most of the workflow code, prompts and PDF template from my requirements. I decided the scope, tested it on real job ads, and ran the iterations that followed: adding the fact-check step, the hard filters and the no-auto-apply rule.

## License

MIT. See [LICENSE](LICENSE).
