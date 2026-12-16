import Resolver from '@forge/resolver';
import { assessIssue, saveReferral, confirmTriage } from './triage';

const resolver = new Resolver();

// Issue panel: load the current assessment for the issue being viewed.
// The issue key comes from the Forge context, not from the browser, so a
// user can only ever assess the issue the panel is rendered on.
resolver.define('getTriageAssessment', async (req) => {
  return assessIssue(req.context.extension.issue.key, req.context.cloudId);
});

// Issue panel: save the triager's structured referral fields. Written
// with asUser(), so Jira enforces the user's own edit permission.
resolver.define('saveReferral', async (req) => {
  return saveReferral(req.context.extension.issue.key, req.payload?.fields, req.context.accountId);
});

// Issue panel: clinician confirms the result; writes comment, label,
// priority (if mapped) and the stored result back to the issue.
resolver.define('confirmTriage', async (req) => {
  return confirmTriage(req.context.extension.issue.key, req.context.accountId);
});

export const handler = resolver.getDefinitions();

// Confluence page-event trigger: keeps a validated copy of the rules page
// in app storage (see rulesSync.js for why).
export { onConfluencePageEvent } from './rulesSync';

// Rovo action backing `assess-referral-urgency`, used by the Sentriage
// Rovo agent and exposed as an MCP tool. Returns a compact, citation-first
// summary rather than the panel's full payload: a language model reporting
// the result needs the conclusion, the rules and sources behind it, and
// what's missing, not the form schema. Must return a plain object, never
// throw.
export async function assessReferralUrgency(payload, context) {
  const result = await assessIssue(payload?.issueKey, context?.cloudId ?? payload?.context?.cloudId);
  if (result.error) return { issueKey: result.issueKey, error: result.error };

  const a = result.assessment;
  return {
    issueKey: result.issueKey,
    hasReferralData: result.hasReferralData,
    urgency: a.urgency,
    couldEscalateTo: a.couldEscalateTo,
    severity: a.severity,
    appliedRules: a.rules
      .filter((r) => r.outcome === true)
      .map((r) => ({ id: r.id, name: r.name, evidence: r.evidence, sources: r.citations.map((c) => `${c.source} ${c.location}`) })),
    conflicts: a.rules
      .filter((r) => r.outcome === 'conflict')
      .map((r) => ({ id: r.id, name: r.name, bySource: r.bySource })),
    flags: a.flags.map((f) => f.message),
    missingInformation: a.missingFields.map((m) => m.label),
    numbersFoundInText: result.suggestions.map((s) => `${s.field}=${s.value} ("${s.snippet}"), not yet confirmed by the triager`),
    rulesSource:
      result.rulesSource.kind === 'confluence'
        ? `Confluence page "${result.rulesSource.title}" v${result.rulesSource.version}${result.rulesSource.via === 'synced' ? ` (synced ${result.rulesSource.syncedAt})` : ''}`
        : `built-in verified rules (${result.rulesSource.reason})`,
    lastConfirmed: result.lastConfirmed ? { urgency: result.lastConfirmed.urgency, at: result.lastConfirmed.confirmedAt } : null,
    similarConfirmedReferrals: result.similarReferrals.map((s) => ({ key: s.key, summary: s.summary, urgency: s.urgency, sharedRules: s.sharedRules })),
  };
}
