// Pure, dependency-free urgency classifier logic — deliberately kept free of
// any @forge/api import so it can be unit-tested and eval'd with plain Node,
// outside the Forge runtime (see eval/run-eval.mjs). src/triage.js re-exports
// everything from here for the app code to use.

// Simple, conservative-by-default urgency keyword map.
// Day 1 skeleton: rule-based + guideline passage matching.
// When uncertain, always round up to the higher urgency.
export const URGENCY_KEYWORDS = {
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
export function hasAffirmedKeyword(text, keyword) {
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

export function scoreUrgency(text) {
  const lower = text.toLowerCase();
  for (const level of ['high', 'medium', 'low']) {
    // Collect every affirmed (non-negated) keyword in this tier, not just
    // the first: different guideline pages use different clinical wording,
    // so trying every matched term during the guideline search is far more
    // likely to actually find the relevant passage than betting on whichever
    // keyword happened to be listed first.
    const matches = URGENCY_KEYWORDS[level].filter((k) => hasAffirmedKeyword(lower, k));
    if (matches.length > 0) return { urgency: level, matchedKeywords: matches };
  }
  // If unclear, be conservative: default to medium rather than low.
  return { urgency: 'medium', matchedKeywords: [] };
}
