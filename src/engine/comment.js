// Builds the Jira comment Sentriage posts when a clinician confirms a
// triage result, in Atlassian Document Format (ADF), the JSON format Jira
// Cloud's v3 REST API uses for rich text.
//
// Pure function, no dependencies, so its output can be checked in tests.

export const URGENCY_TEXT = {
  SAME_DAY: 'Same-day specialist assessment',
  PRIORITY: 'Priority',
  ROUTINE: 'Routine referral',
  NOT_INDICATED: 'Referral not indicated (primary care management)',
  CLINICIAN_REVIEW: 'Clinician review: guideline rules do not decide this case',
  INCOMPLETE: 'Incomplete referral: more information needed',
};

// ADF rejects empty text nodes, so text() returns null for '' and para()
// drops nulls.
const text = (t, marks) => (!t ? null : marks ? { type: 'text', text: t, marks } : { type: 'text', text: t });
const strong = (t) => text(t, [{ type: 'strong' }]);
const para = (...content) => ({ type: 'paragraph', content: content.filter(Boolean) });
const bulletList = (items) => ({
  type: 'bulletList',
  content: items.map((content) => ({ type: 'listItem', content: [para(...content)] })),
});

function citationText(citations) {
  return citations.map((c) => `${c.source} ${c.location}`).join('; ');
}

/**
 * @param {object} assessment  output of evaluateReferral()
 * @param {object} meta        { rulesSource, confirmedByAccountId, priorityApplied }
 * @returns {object} ADF document
 */
export function buildTriageComment(assessment, meta) {
  const content = [];

  content.push(para(strong(`Sentriage triage: ${URGENCY_TEXT[assessment.urgency] || assessment.urgency}`)));

  const matched = assessment.rules.filter((r) => r.outcome === true);
  if (matched.length > 0) {
    content.push(para(text('Rules that applied:')));
    content.push(
      bulletList(
        matched.map((r) => [
          strong(`${r.id} ${r.name}`),
          text(r.evidence.length ? `: ${r.evidence.join(', ')}` : ''),
          text(` (${citationText(r.citations)})`),
        ])
      )
    );
  }

  if (assessment.flags.length > 0) {
    content.push(para(text('For clinician review:')));
    content.push(bulletList(assessment.flags.map((f) => [text(f.message)])));
  }

  if (assessment.missingFields.length > 0) {
    content.push(para(text('Information needed from the referrer before this can be fully triaged:')));
    content.push(bulletList(assessment.missingFields.map((m) => [text(m.label)])));
  }

  const source = meta.rulesSource || {};
  const sourceLine =
    source.kind === 'confluence'
      ? `Rules: Confluence page "${source.title}", version ${source.version}${source.via === 'synced' ? ' (synced copy)' : ''}.`
      : `Rules: Sentriage built-in verified rule set. ${source.reason || ''}`.trim();
  content.push(para(text(sourceLine)));

  if (meta.priorityApplied) {
    content.push(para(text(`Jira priority set to ${meta.priorityApplied}.`)));
  }

  const who = meta.confirmedByAccountId
    ? [text('Confirmed by '), { type: 'mention', attrs: { id: meta.confirmedByAccountId } }, text('. ')]
    : [];
  content.push(
    para(
      ...who,
      text('This is a guideline-based prioritisation suggestion, not a diagnosis. The reviewing clinician makes the final decision.', [
        { type: 'em' },
      ])
    )
  );

  return { type: 'doc', version: 1, content };
}
