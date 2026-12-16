# Sentriage

**Guideline-grounded referral triage for Jira Service Management.**

Built for [Atlassian Codegeist 2026](https://codegeist.devpost.com/) — Specialized Industries category (healthcare).

## What it does

Sentriage is an Atlassian Forge app that adds an issue panel to Jira Service Management requests. For a dermatology referral request, it:

1. Reads the issue's summary and description.
2. Scores an urgency level (`high` / `medium` / `low`) using a conservative, rule-based keyword classifier — when the signal is ambiguous, it always rounds up to the more urgent tier rather than the less urgent one.
3. Searches a connected Confluence space for clinical referral guidelines (pages tagged `sentriage-guideline`) that match the clinical term the classifier keyed off of, and surfaces the matching passage directly in the panel.
4. Flags when two matching guideline pages disagree, so the assessment is never presented as more settled than it actually is.

The goal is to give a triage agent a fast, defensible first read on urgency — grounded in an organization's own clinical guidelines in Confluence, not a black box — while leaving the final call to a human.

## Why

This builds on earlier work on SEDA, a psoriasis referral decision-support system, adapted here into a Jira Service Management / Confluence workflow that a dermatology clinic or referral triage team could plausibly run day to day on Atlassian's stack.

## Architecture

- **`manifest.yml`** — declares a `jira:issuePanel` module (`sentriage-triage-panel`) backed by a Forge function resolver, plus the scopes needed to read Jira issues and search/read Confluence content.
- **`src/index.js`** — the resolver. Exposes `getTriageAssessment`, which:
  - Fetches the issue's summary/description via `asUser()` (so it only ever sees what the requesting user can see).
  - Runs the keyword-based urgency classifier.
  - Searches Confluence via `asApp()` with a CQL query scoped to the `sentriage-guideline` label, built from the specific clinical term that was matched (not the raw issue text — see [Known limitations](#known-limitations)).
- **`static/hello-world/src/App.js`** — the custom UI React frontend rendered inside the issue panel. Calls `getTriageAssessment` via `@forge/bridge`, re-fetches on `JIRA_ISSUE_CHANGED`, and renders the urgency badge, any guideline conflict warning, and the matched guideline excerpt(s).

## Setup

```bash
npm install
cd static/hello-world && npm install && npm run build && cd ../..
forge deploy
forge install
```

In Confluence, create one or more pages describing referral criteria, tag each with the label `sentriage-guideline`. Sentriage will surface the ones that match an issue's urgency signal.

## Known limitations (Day 1)

Being upfront about where this stands, rather than overstating it:

- **Negation handling is simple, not full NLP.** A short lookbehind window catches common patterns ("no systemic symptoms", "denies joint involvement", "without rapid progression"), but it isn't scoped negation parsing and can miss more complex phrasing.
- **Guideline search is keyed off matched clinical keywords, not full semantic understanding.** It ORs together every clinical term the classifier matched (not just one), which is far more robust than a single term, but it's still keyword-based rather than a true semantic/guideline-grounded match — a guideline using entirely different terminology than the keyword list will still go unmatched.
- **Keyword list is small and illustrative**, not a validated clinical ruleset.

## Roadmap

- Replace the keyword classifier with an eval'd, guideline-grounded scoring approach (building on prior RAG evaluation work from SEDA).
- Rovo agent + Rovo MCP integration for conversational triage queries.
- Teamwork Graph integration to surface related past requests.
- Fuller negation/scope-aware text parsing.

## License

Built for Atlassian Codegeist 2026 by Mustafa Tıraş.
