# Sentriage

**Guideline-based referral triage for Jira, with every rule kept and cited in Confluence.**

Built for [Atlassian Codegeist 2026](https://codegeist.devpost.com/), Specialized Industries (healthcare).

## The problem

A dermatology clinic's referral queue is a service queue: referrals arrive as free-text letters, someone has to decide which patients need to be seen today, which soon, and which can stay with their GP, and a large share arrive without the information needed to decide. The criteria for those decisions already exist in published guidelines, but they live in PDFs, and in practice each triager applies them from memory.

## What Sentriage does

Sentriage is an Atlassian Forge app for psoriasis referrals. On each Jira issue it:

1. **Evaluates the referral against explicit guideline rules**: same-day referral for generalised pustular psoriasis or erythroderma (NICE CG153 1.2.1.11), severity by PASI/BSA/DLQI and the upgrade criteria (TR2025 p.5, EuroGuiDerm 2025 p.23), referral indications (NICE CG153 1.2.1.10), systemic therapy candidacy (IPC criteria), biologic eligibility (TR2025 p.42) and psoriatic arthritis assessment (NICE CG153 1.2.2.1).
2. **Shows why**: every conclusion lists the rule, the patient values that triggered it, and the source and page it comes from.
3. **Never treats unknown as "no"**: if erythroderma status is unknown, a same-day referral can't be ruled out, so the result is *incomplete*, with only the missing information that could still change the urgency listed. That list is what the triager sends back to the referrer. A question extra data can't settle, such as two sources disagreeing, is reported as *clinician review* instead, never as missing information.
4. **Surfaces disagreements between guidelines instead of hiding them**: TR2025 states the IPC body-surface-area criterion as BSA ≥ 10, EuroGuiDerm as BSA > 10%. For a patient with BSA exactly 10, Sentriage shows both sources and their different answers.
5. **Says when the rules don't decide**: some score combinations fit neither the mild nor the moderate-to-severe definition. Sentriage reports *clinician review needed* rather than inventing a category.
6. **Keeps the rules in Confluence**: thresholds and criteria live in a table on the *Sentriage Triage Rules* page, each row with its source. Edit a threshold there and every assessment changes. Add a row with your clinic's own threshold next to the guideline's, and Sentriage shows where your policy and the guideline disagree for a patient. EuroGuiDerm itself invites national societies to define their own severity grading (p.24).
7. **Writes back on confirmation**: when the clinician confirms, Sentriage posts a comment listing the applied rules with their citations, sets a `sentriage-<urgency>` label, sets the Jira priority if the rules page maps one, and records the result on the issue.
8. **Finds past referrals triaged for the same reasons**, through the Teamwork Graph API (other work items in the project, filtered to those confirmed for the same rules).

It is also available as a **Rovo agent** ("Triage this referral", "What information is missing?") and as a **Rovo MCP tool**, both returning the same cited result.

Sentriage does not diagnose. It turns the guideline rules a clinic already uses into a consistent, explainable first read of each referral, and the clinician makes the decision.

## The rules and their sources

Every rule is documented, with its source, page and verification, in **[docs/CRITERIA.md](docs/CRITERIA.md)**. The sources:

| Code | Source | Used for |
|---|---|---|
| NICE CG153 | Psoriasis: assessment and management, NICE (UK) | Same-day and routine referral, children, psoriatic arthritis assessment |
| TR2025 | Türkiye Psoriasis Tedavi Kılavuzu 2025, TDD / PSOKİD | Severity definitions and upgrade criteria, IPC criteria, biologic eligibility |
| EG2025 | EuroGuiDerm Guideline for the Systemic Treatment of Psoriasis Vulgaris (2023, updated 2025) | Severity definitions, IPC criteria |

Two things are stated plainly rather than glossed over:

- **TR2025 and EuroGuiDerm are treatment guidelines and contain no referral-urgency rules.** Urgency rules come from NICE CG153. The sources come from different health systems; every result names its source, and a clinic replaces the rule set with its own pathway on the Confluence page.
- **The mapping from rule results to queue urgency is Sentriage's own policy**, documented in docs/CRITERIA.md, not something any guideline states.

## How it works

```
Jira issue ──► Sentriage panel ──► referral fields (issue property)
                                         │
Confluence "Sentriage Triage Rules" ─────┤  rule rows: rule, parameter, value, source, location
                                         ▼
                                  src/engine/evaluate.js  (pure, no I/O)
                                         │
             urgency · applied rules + citations · conflicts · missing info
                                         │
           panel / Rovo agent / MCP tool / confirmed comment, label, priority
```

- **`src/engine/`**: the triage engine, with no Forge dependency so it runs in plain Node for the eval.
  - `defaultRules.js`: the verified rule rows (identical to docs/CRITERIA.md) and the referral field list.
  - `evaluate.js`: three-valued logic (true / false / unknown) per rule; each rule is evaluated once per source and reported as a conflict when sources disagree; urgency mapping; missing-field reporting limited to fields that could change the urgency.
  - `parseRulesPage.js`: reads and validates the Confluence rules table. Validation is all-or-nothing: one invalid row and the built-in verified rules are used instead, with the errors shown, because a half-read rule set could silently drop the same-day rule.
  - `extract.js`: suggests explicitly labelled numbers from the referral text ("PASI 12", "VYA %6"), in English and Turkish. It never infers yes/no findings, and suggestions are never evaluated until the triager accepts them.
  - `comment.js`: the cited Jira comment, in Atlassian Document Format.
- **`src/triage.js`**: Forge integration. Loads the rules page by exact title through the Confluence REST v2 pages API (not the search index, so edits apply immediately), stores referral data as a Jira issue property with the user's own permissions, re-evaluates on the server before writing anything back, and queries Teamwork Graph.
- **`src/rulesSync.js`**: a trigger on Confluence page created/updated events that reads, validates and stores the rules page in Forge storage, shared by the app's Jira and Confluence installations. Jira falls back to this synced copy when it can't read Confluence directly; the result says which path was used.
- **`src/index.js`**: issue panel resolvers and the Rovo action.
- **`static/hello-world/`**: the issue panel (Custom UI, React).
- **`manifest.yml`**: `jira:issuePanel`, `rovo:agent`, `rovo:mcp`, the shared `action`, and scopes.

## Eval

```bash
npm run eval
```

Writes `eval/report.md` and `eval/clinician-review.csv`:

- **Specification conformance (42 cases)**: every rule, threshold boundaries (PASI and DLQI at 10, BSA 10 vs 11, age 18, PGA 2, one vs two nails), unknown-data behaviour, the BSA source conflict, and a clinic's own rows next to the guideline's (including a disputed same-day rule, which never yields a lower tier).
- **Rules page parsing (11 cases)**: including the markup Confluence's editor adds, and invalid pages that must be rejected whole.
- **Text prefill (6 cases)**: including numbers that must not be picked up.
- **Clinician review sheet**: 12 realistic, deliberately mixed vignettes (borderline scores, conflicting signals, missing information) with Sentriage's output and an empty column for a dermatologist's own urgency. Agreement is reported for the rows a clinician fills in.

What this does and doesn't show: the conformance cases were written from the catalogue by the same developer who wrote the engine, so they prove the engine implements the catalogue faithfully, not that the catalogue is clinically right for every patient. That second question needs the clinician sheet filled in, and it is open.

## Setup

```bash
npm install
cd static/hello-world && npm install --legacy-peer-deps && npm run build && cd ../..
forge deploy
forge install --product jira --site <your-site>.atlassian.net
forge install --product confluence --site <your-site>.atlassian.net
```

Sentriage is a Jira app with Confluence as an optional Atlassian app; it must be installed in both to read the rules page.

Then create a Confluence page titled **Sentriage Triage Rules** containing the rules table (the layout is in docs/CRITERIA.md; `renderRulesTable` in `src/engine/parseRulesPage.js` generates it from the built-in rules). Without the page, Sentriage uses its built-in rules and says so on every issue. Optionally add a second table with columns *Urgency* and *Jira priority* to have confirmations set the priority.

Testing the Rovo agent needs a site with Rovo enabled; a Forge demo site (`forge site provision`) works.

## Known limitations

- **One condition.** The rule set covers psoriasis referrals. The engine and rules-page format are generic, but other conditions would need their own rules and fields.
- **Not clinically validated.** See *Eval* above.
- **Mixed health systems.** The demo rule set combines UK referral rules with Turkish and European severity definitions, labelled throughout. A real deployment would use the clinic's own pathway.
- **Rule logic is in code; parameters are in Confluence.** Thresholds, feature lists and sources are editable on the page; the structure of each rule (which parameters combine with AND or OR) and the urgency mapping are versioned in code.
- **Prefill is numbers only**, by design.
- **Teamwork Graph is a preview API.** During development the similar-referrals query intermittently failed on Atlassian's side (`PERMISSION_RATE_LIMITED`, 503). Sentriage retries once and otherwise shows no similar referrals, without blocking the triage.

## License

Built for Atlassian Codegeist 2026 by Mustafa Tıraş.
