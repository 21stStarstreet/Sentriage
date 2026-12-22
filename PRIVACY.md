# Sentriage privacy policy

Last updated: 22 December 2026

Sentriage is an Atlassian Forge app by Mustafa Tıraş (Nutreon Studio). It runs entirely on Atlassian's Forge platform. Its own code sends no data to servers operated by the developer or to third parties outside Atlassian.

## What Sentriage reads
- The text of the Jira issue you open, to suggest numbers that already appear in it.
- The Confluence page titled "Sentriage Triage Rules", if it exists.
- Other work items in the same project, through Teamwork Graph, to find referrals confirmed for the same rules.

## What Sentriage stores
In your own Jira site, as properties of the issue they belong to:
- the referral details entered in the panel: age, scores and yes/no findings. No names or patient identifiers are requested.
- the last confirmed result, with the rules that applied
- the Atlassian account ID of the person who saved or confirmed, and the time

When a triage is confirmed, Sentriage also adds a comment and a label to the issue and may set its priority.

In Forge app storage:
- a validated copy of the Confluence rules page. It contains rules, not patient data.

## Logs
Technical logs can contain error details, issue keys and rules page version numbers. Referral details are not deliberately logged.

## Rovo
If you use the Sentriage agent or MCP tool, the triage result is passed to Atlassian Rovo, or to the MCP client you connected. Their own terms apply to it.

## Deleting data
Deleting a Jira issue deletes the properties stored on it. Comments and labels can be removed in Jira. Data in Forge app storage is handled by Atlassian after the app is uninstalled.

## Clinical use
Do not enter names or other patient identifiers in the panel. Sentriage has not been clinically validated and does not diagnose. The reviewing clinician makes every decision.

## Contact
Open an issue at https://github.com/21StStarstreet/Sentriage/issues
