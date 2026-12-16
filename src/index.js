import Resolver from '@forge/resolver';
import { assessIssue } from './triage';

const resolver = new Resolver();

resolver.define('getTriageAssessment', async (req) => {
  const key = req.context.extension.issue.key;
  return assessIssue(key, req.context.cloudId);
});

export const handler = resolver.getDefinitions();

// Rovo action backing `assess-referral-urgency` (used by both the
// sentriage-triage-agent Rovo agent and the sentriage-triage-mcp MCP
// module, so customer-built agents can call it as a tool too). Rovo
// passes action inputs in `payload`; this must return a plain object,
// never a string or a thrown error. `context` is the standard second
// Forge function argument and carries cloudId, needed for the Teamwork
// Graph lookup; payload.context.cloudId is a fallback since some Rovo
// invocation paths have been reported to populate one but not the other.
export async function assessReferralUrgency(payload, context) {
  return assessIssue(payload?.issueKey, context?.cloudId ?? payload?.context?.cloudId);
}
