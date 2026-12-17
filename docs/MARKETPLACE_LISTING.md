# Marketplace listing: Sentriage

Copy for the Atlassian Marketplace submission form. Character counts were checked against the limits on Atlassian's "Build your presence on Marketplace" page (last updated 2020); check them against the live form when submitting.

For the Codegeist 2026 "Best Marketplace Published App" bonus, the listing must be published or submitted for listing; the listing link or the Marketplace review ticket link is accepted (Codegeist 2026 rules).

## App listing

**App name** (max 60): Sentriage: Guideline-Based Referral Triage

**Tagline** (max 130): Triage psoriasis referrals in Jira against cited guideline rules your clinic keeps and edits in Confluence.

**Summary** (max 250): Evaluates each referral in Jira against cited guideline rules kept in Confluence. Shows why, lists what is missing, flags where sources disagree, and writes the confirmed result back.

**More details** (max 1000):

Sentriage turns the referral criteria a dermatology clinic already uses into a consistent, explainable first read of every referral in Jira.

- Rules from NICE CG153, TR2025 and EuroGuiDerm 2025, each with its source and page
- Shows the rule, the patient values and the source behind every result
- Unknown is never treated as "no": missing information that could change the urgency is listed
- Surfaces disagreements between sources, or between your clinic's policy and a guideline
- Rules live in a Confluence table: edit a threshold and every assessment follows
- On confirmation, posts a cited comment and sets label and priority
- Rovo agent and MCP tool return the same cited result

Sentriage does not diagnose; the clinician decides.

## Highlights

### Highlight 1

- **Title** (max 50): Every result shows its rule and source
- **Summary** (max 220): Each urgency lists the rules that applied, the patient values that triggered them, and the guideline and page they come from, so a triager can check the reasoning in seconds.
- **Caption** (max 220): SENT-1: same-day assessment, from NICE CG153 1.2.1.11.

### Highlight 2

- **Title** (max 50): Your clinic's rules, kept in Confluence
- **Summary** (max 220): Thresholds and criteria sit in a Confluence table with a source on every row. Add your clinic's own threshold next to a guideline's and Sentriage shows where they disagree for a patient.
- **Caption** (max 220): A clinic's BSA 2% referral policy next to NICE's 10%: sources disagree, clinician review.

### Highlight 3

- **Title** (max 50): Says what's missing instead of guessing
- **Summary** (max 220): If erythroderma status is unknown, a same-day referral can't be ruled out, so the referral is marked incomplete and only the information that could change the urgency is requested.
- **Caption** (max 220): An incomplete referral, with exactly what to ask the referrer for.

Screenshots to take for the highlights (1840 x 900 high resolution, plus 580 x 330 cropped):

1. SENT-1 issue panel: same-day result with rule U1 and NICE CG153 1.2.1.11.
2. SENT-2 issue panel after adding the clinic row: "Sources disagree", NICE no vs Clinic policy yes; and the Confluence rules page showing that row.
3. An issue with partial referral data: incomplete result and the list of missing information.

## Release

**Release summary** (max 80): Guideline-cited psoriasis referral triage for Jira and Confluence.

**Release notes** (max 1000):

First release.
- Evaluates referrals against NICE CG153, TR2025 and EuroGuiDerm 2025 rules
- Rules editable in Confluence, with source disagreements surfaced
- Missing-information reporting, clinician confirmation with cited comment, label and priority
- Rovo agent and MCP tool

## Privacy and security tab

- **Where data is stored.** Sentriage stores two things in the customer's own Jira, as Jira issue properties on the issue they belong to: the structured referral fields a triager enters (scores and yes/no findings, no names or identifiers are requested), and the last confirmed triage result. It stores one thing in Forge app storage: a validated copy of the Confluence rules page. Nothing else is persisted.
- **No egress.** Sentriage makes no calls outside the customer's Atlassian site. It reads Jira and Confluence and calls the Teamwork Graph API, all within the Atlassian platform.
- **Permissions.** Referral data is read and written with the signed-in user's own Jira permissions (`asUser`). The rules page is read as the app, because it is shared configuration every triager must see identically.
- **Scopes.** read:jira-work, write:jira-work (comments, labels, priority, issue properties), read:page:confluence and read:confluence-content.summary (rules page), storage:app (rules page copy), read:graph:issue:jira (similar referrals), read:chat:rovo (Rovo agent).
- **Clinical use.** Sentriage is a prioritisation aid for clinical staff, not a diagnostic tool. Every result names the rules and sources behind it, and a clinician confirms before anything is written to the issue.

## Partner profile

Name, description and 144 x 144 logo are for Mustafa Tıraş to fill in with his own details.
