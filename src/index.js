import Resolver from '@forge/resolver';
import { assessIssue } from './triage';

const resolver = new Resolver();

resolver.define('getTriageAssessment', async (req) => {
  const key = req.context.extension.issue.key;
  return assessIssue(key);
});

export const handler = resolver.getDefinitions();

// Rovo action backing `assess-referral-urgency` (used by both the
// sentriage-triage-agent Rovo agent and the sentriage-triage-mcp MCP
// module, so customer-built agents can call it as a tool too). Rovo
// passes action inputs in `payload`; this must return a plain object,
// never a string or a thrown error.
export async function assessReferralUrgency(payload) {
  return assessIssue(payload?.issueKey);
}
