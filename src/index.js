import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';

const resolver = new Resolver();

// Simple, conservative-by-default urgency keyword map.
// Day 1 skeleton: rule-based + guideline passage matching.
// When uncertain, always round up to the higher urgency.
const URGENCY_KEYWORDS = {
  high: ['pustular', 'erythroderma', 'systemic symptoms', 'rapid progression', 'joint involvement'],
  medium: ['widespread', 'treatment failure', 'quality of life', 'moderate'],
  low: ['localized', 'mild', 'stable'],
};

// Words that negate a clinical phrase immediately to its left, e.g.
// "no systemic symptoms", "denies joint involvement", "without rapid
// progression". This is intentionally simple (a short lookbehind window,
// not full NLP negation scoping), but it's enough to stop the classifier
// from treating an explicitly-ruled-out finding as a positive signal.
const NEGATION_WORDS = ['no', 'not', 'without', 'denies', 'denied', 'absence of', 'negative for', 'ruled out'];
const NEGATION_LOOKBEHIND_CHARS = 25;

// Returns true if `keyword` appears in `text` at least once *without* being
// immediately preceded by a negation word within NEGATION_LOOKBEHIND_CHARS.
// Checks every occurrence rather than just the first, so "no joint
// involvement, but pustular lesions with joint involvement elsewhere"
// still correctly matches on the second, non-negated occurrence.
function hasAffirmedKeyword(text, keyword) {
  let searchFrom = 0;
  for (;;) {
    const idx = text.indexOf(keyword, searchFrom);
    if (idx === -1) return false;

    const precedingWindow = text.slice(Math.max(0, idx - NEGATION_LOOKBEHIND_CHARS), idx);
    const isNegated = NEGATION_WORDS.some((neg) =>
      new RegExp(`\\b${neg}\\b\\s*[a-z]*\\s*$`, 'i').test(precedingWindow)
    );
    if (!isNegated) return true;

    searchFrom = idx + keyword.length;
  }
}

function scoreUrgency(text) {
  const lower = text.toLowerCase();
  for (const level of ['high', 'medium', 'low']) {
    const match = URGENCY_KEYWORDS[level].find((k) => hasAffirmedKeyword(lower, k));
    if (match) return { urgency: level, matchedKeyword: match };
  }
  // If unclear, be conservative: default to medium rather than low.
  return { urgency: 'medium', matchedKeyword: null };
}

async function searchGuidelines(matchedKeyword, fallbackText) {
  // Simple text search over Confluence pages tagged with the
  // "sentriage-guideline" label (Day 1: CQL text search; will be
  // expanded into real guideline-grounding by Day 4).
  //
  // Search on the matched clinical keyword itself (e.g. "pustular",
  // "localized"), not the raw issue summary: Confluence's `text ~ "..."`
  // operator matches a quoted multi-word value as a near-exact phrase,
  // so searching on the issue's own wording only works when that exact
  // wording happens to appear in the guideline page too. A single
  // clinical term is far more likely to actually appear in the relevant
  // guideline and is what we based the urgency call on anyway.
  const term = matchedKeyword || fallbackText.split(' ').slice(0, 3).join(' ');
  const cql = `label = "sentriage-guideline" AND text ~ "${term}"`;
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

resolver.define('getTriageAssessment', async (req) => {
  const key = req.context.extension.issue.key;

  const issueRes = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${key}?fields=summary,description`);
  const issue = await issueRes.json();

  const summary = issue.fields?.summary || '';
  const descriptionText = JSON.stringify(issue.fields?.description || '');
  const combinedText = `${summary} ${descriptionText}`;

  const { urgency, matchedKeyword } = scoreUrgency(combinedText);
  const guidelineMatches = await searchGuidelines(matchedKeyword, summary);

  return {
    issueKey: key,
    urgency,
    guidelineMatches,
    conflict: guidelineMatches.length > 1 && guidelineMatches[0].space !== guidelineMatches[1]?.space,
    note:
      guidelineMatches.length === 0
        ? 'No matching guideline passage was found in Confluence for this issue.'
        : null,
  };
});

export const handler = resolver.getDefinitions();
