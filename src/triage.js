import api, { route } from '@forge/api';

// The urgency classifier itself lives in ./classifier.js, kept free of any
// @forge/api import so eval/run-eval.mjs can exercise it with plain Node,
// outside the Forge runtime. Re-exported here so nothing else in the app
// needs to know the classifier moved.
export { URGENCY_KEYWORDS, hasAffirmedKeyword, scoreUrgency } from './classifier.js';
import { scoreUrgency } from './classifier.js';

export async function searchGuidelines(matchedKeywords, fallbackText) {
  // Simple text search over Confluence pages tagged with the
  // "sentriage-guideline" label (Day 1: CQL text search; will be
  // expanded into real guideline-grounding by Day 4).
  //
  // Search on the matched clinical keyword(s) themselves (e.g. "pustular",
  // "mild"), not the raw issue summary: Confluence's `text ~ "..."`
  // operator matches a quoted multi-word value as a near-exact phrase,
  // so searching on the issue's own wording only works when that exact
  // wording happens to appear in the guideline page too. A clinical term
  // is far more likely to actually appear in the relevant guideline and
  // is what we based the urgency call on anyway. We OR together every
  // matched keyword (not just one) since guideline pages don't all use
  // the same wording as each other.
  const terms = matchedKeywords && matchedKeywords.length > 0
    ? matchedKeywords
    : [fallbackText.split(' ').slice(0, 3).join(' ')];
  const textClause = terms.map((t) => `text ~ "${t}"`).join(' OR ');
  const cql = `label = "sentriage-guideline" AND (${textClause})`;
  // NOTE: the `route` tagged template already URL-encodes interpolated
  // values, so the cql string must be passed in raw (unencoded) here —
  // encoding it manually caused double-encoding and silently broken
  // searches (Confluence returned 0 results / non-OK responses).
  const res = await api.asApp().requestConfluence(
    route`/wiki/rest/api/content/search?cql=${cql}&limit=3&expand=body.view,space`
  );
  if (!res.ok) {
    console.warn('Confluence search failed', res.status);
    return [];
  }
  const data = await res.json();
  return (data.results || []).map((r) => ({
    title: r.title,
    space: r.space?.key,
    url: r._links?.webui,
    excerpt: (r.body?.view?.value || '').replace(/<[^>]+>/g, '').slice(0, 300),
  }));
}

// Looks up other work items in the same Jira project via the Teamwork
// Graph API, as a lightweight "related past referrals" signal: a triage
// agent reviewing a new referral can see at a glance whether similar
// requests have come through before. This is a Preview-phase Atlassian
// API, so every failure mode (missing scope consent, API shape changes,
// no cloudId/projectId available) is treated as "no related items" rather
// than surfaced as an error — this is a nice-to-have enrichment, never a
// blocker for the core urgency assessment.
export async function findRelatedReferrals(cloudId, projectId, currentIssueKey) {
  if (!cloudId || !projectId) return [];

  const spaceAri = `ari:cloud:jira:${cloudId}:project/${projectId}`;
  const query = `
    query sentriage_related_referrals($spaceAri: ID!) {
      jiraSpaceWorkItems(spaceAri: $spaceAri, first: 10) {
        edges {
          node {
            ... on JiraWorkItem {
              key
              summary
              webUrl
            }
          }
        }
      }
    }`;

  try {
    const rawResult = await api.asUser().requestTeamworkGraph(query, { spaceAri });
    // Unlike the @forge/bridge frontend version (which resolves directly to
    // { data, errors }), the backend api.asUser().requestTeamworkGraph(...)
    // resolves to a fetch-style Response object, same as requestJira /
    // requestConfluence — it must be read with .json() before the GraphQL
    // payload is available.
    const result = typeof rawResult?.json === 'function' ? await rawResult.json() : rawResult;
    if (result?.errors?.length) {
      console.warn('Teamwork Graph query returned errors', result.errors);
    }
    const edges = result?.data?.jiraSpaceWorkItems?.edges || [];
    return edges
      .map((e) => e.node)
      .filter((n) => n?.key && n.key !== currentIssueKey)
      .slice(0, 3);
  } catch (e) {
    console.warn('Teamwork Graph query failed', e);
    return [];
  }
}

// Shared by both the jira:issuePanel resolver and the assess-referral-urgency
// Rovo action: fetches the issue, scores urgency, finds the matching
// guideline(s), and looks up related past referrals via Teamwork Graph.
// Returns a plain, JSON-serializable object in both cases, and never
// throws — Rovo action functions must return an object rather than
// erroring, so an issue that can't be read comes back as an explicit error
// field instead of crashing the caller.
export async function assessIssue(issueKey, cloudId) {
  if (!issueKey) {
    return { issueKey: issueKey || null, error: 'No issue key was provided.' };
  }

  const issueRes = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description,project`);

  if (!issueRes.ok) {
    return {
      issueKey,
      error: `Could not read issue ${issueKey} (status ${issueRes.status}). It may not exist, or you may not have permission to view it.`,
    };
  }

  const issue = await issueRes.json();
  const summary = issue.fields?.summary || '';
  const descriptionText = JSON.stringify(issue.fields?.description || '');
  const combinedText = `${summary} ${descriptionText}`;

  const { urgency, matchedKeywords } = scoreUrgency(combinedText);
  const guidelineMatches = await searchGuidelines(matchedKeywords, summary);
  const relatedReferrals = await findRelatedReferrals(cloudId, issue.fields?.project?.id, issueKey);

  return {
    issueKey,
    urgency,
    guidelineMatches,
    relatedReferrals,
    conflict: guidelineMatches.length > 1 && guidelineMatches[0].space !== guidelineMatches[1]?.space,
    note:
      guidelineMatches.length === 0
        ? 'No matching guideline passage was found in Confluence for this issue.'
        : null,
  };
}
