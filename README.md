# Sentriage

**Guideline-grounded referral triage for Jira Service Management.**

Built for [Atlassian Codegeist 2026](https://codegeist.devpost.com/) — Specialized Industries category (healthcare).

## What it does

Sentriage is an Atlassian Forge app that assesses referral urgency for a dermatology triage queue, available both as a Jira issue panel and as a conversational Rovo agent (with the same assessment exposed as a Rovo MCP tool for other agents to call). For a given issue, it:

1. Reads the issue's summary and description.
2. Scores an urgency level (`high` / `medium` / `low`) using a conservative, negation-aware keyword classifier — when the signal is ambiguous, it always rounds up to the more urgent tier rather than the less urgent one.
3. Searches a connected Confluence space for clinical referral guidelines (pages tagged `sentriage-guideline`), OR-ing together every clinical term the classifier matched, and surfaces the matching passage(s) directly.
4. Flags when two matching guideline pages disagree, so the assessment is never presented as more settled than it actually is.
5. Looks up other work items in the same Jira project via the Teamwork Graph API and surfaces a short "related past referrals" list, so a reviewer can see at a glance whether similar requests have come through before.

The goal is to give a triage agent a fast, defensible first read on urgency — grounded in an organization's own clinical guidelines in Confluence, not a black box — while leaving the final call to a human. Every assessment (panel or Rovo) is explicit that this is a supporting, rule-based read, not a clinical diagnosis.

## Why

This builds on earlier work on SEDA, a psoriasis referral decision-support system, adapted here into a Jira Service Management / Confluence workflow that a dermatology clinic or referral triage team could plausibly run day to day on Atlassian's stack.

## Architecture

- **`manifest.yml`** — declares:
  - a `jira:issuePanel` module (`sentriage-triage-panel`) backed by a Forge function resolver;
  - a `rovo:agent` module (`sentriage-triage-agent`) for conversational triage queries in Rovo Chat;
  - a `rovo:mcp` module (`sentriage-triage-mcp`) exposing the same assessment as an MCP tool for other (including customer-built) Rovo agents;
  - one shared `action` module (`assess-referral-urgency`) that both the agent and the MCP module call;
  - the scopes needed to read Jira issues, search/read Confluence content, and (`read:chat:rovo`) expose the action to customer-created agents.
- **`src/triage.js`** — the shared assessment logic used by both entry points: fetches the issue via `asUser()` (so it only ever sees what the requesting user can see), runs the negation-aware keyword classifier, searches Confluence via `asApp()` with a CQL query scoped to the `sentriage-guideline` label, and queries the Teamwork Graph API (`read:graph:issue:jira`) for other work items in the same project. Never throws — always returns a plain object, with an `error` field on failure, since Rovo action functions must return an object rather than erroring. The Teamwork Graph lookup in particular is treated as a nice-to-have: any failure (missing cloudId/project, API error) just yields an empty related-referrals list rather than blocking the core assessment.
- **`src/index.js`** — two thin entry points over `triage.js`: the issue-panel resolver (`getTriageAssessment`) and the Rovo action handler (`assessReferralUrgency`). Both pass the Forge-provided `cloudId` through so the Teamwork Graph lookup can build the project's ARI.
- **`static/hello-world/src/App.js`** — the custom UI React frontend rendered inside the issue panel. Calls `getTriageAssessment` via `@forge/bridge`, re-fetches on `JIRA_ISSUE_CHANGED`, and renders the urgency badge, any guideline conflict warning, the matched guideline excerpt(s), and the related-past-referrals list.

## Setup

```bash
npm install
cd static/hello-world && npm install && npm run build && cd ../..
forge deploy
forge install
```

In Confluence, create one or more pages describing referral criteria, tag each with the label `sentriage-guideline`. Sentriage will surface the ones that match an issue's urgency signal, through either the issue panel or the Rovo agent/MCP tool.

Testing the Rovo agent requires a site with Rovo enabled (most free developer sites don't have it) — a Forge demo site (`forge site provision`) works well for this.

## Eval harness

`src/classifier.js` holds the urgency classifier on its own, with no `@forge/api` dependency, specifically so it can be exercised outside the Forge runtime:

```bash
npm run eval
```

This runs the classifier against 22 hand-labeled synthetic referral cases in `eval/cases.json` (clear-cut cases per tier, the negation-handling edge cases the classifier was built for, and a couple of deliberately ambiguous/multi-keyword cases), and writes a confusion matrix and per-level precision/recall to `eval/report.md`. Current result: **21/22 (95.5%)** — the one documented failure is a known, deliberate example of the negation-handling limitation below (a *postposed* negation, "Pustular ... were ruled out", which the lookbehind-only approach can't catch), left in on purpose as honest evidence rather than removed to inflate the score.

## Known limitations (Day 1)

Being upfront about where this stands, rather than overstating it:

- **Negation handling is simple, not full NLP.** A short lookbehind window catches common patterns ("no systemic symptoms", "denies joint involvement") where the negation word precedes the keyword, but it isn't full negation-scope parsing — it misses postposed negation ("pustular changes were ruled out") and other more complex phrasing. See the eval harness above for a concrete, documented example.
- **Guideline search is keyword-based, not semantic.** It ORs together every clinical term the classifier matched against the `sentriage-guideline` label, which is more robust than matching on a single term but still keyed off the same fixed keyword list rather than a true semantic/guideline-grounded match.
- **Keyword list is small and illustrative**, not a validated clinical ruleset.
- **Confluence search-index latency.** A newly created or newly labeled guideline page can take a few minutes to become searchable via CQL; a guideline added moments ago may briefly show as unmatched.

## Roadmap

- Replace the keyword classifier with an eval'd, guideline-grounded scoring approach (building on prior RAG evaluation work from SEDA).
- Marketplace listing.
- Fuller negation/scope-aware parsing (postposed negation, broader phrase coverage).

## License

Built for Atlassian Codegeist 2026 by Mustafa Tıraş.
