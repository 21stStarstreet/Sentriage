import api, { route } from '@forge/api';
import { DEFAULT_RULE_ROWS, REFERRAL_FIELDS } from './engine/defaultRules.js';
import { evaluateReferral } from './engine/evaluate.js';
import { parseRulesPage } from './engine/parseRulesPage.js';
import { adfToText, suggestNumericFields } from './engine/extract.js';
import { buildTriageComment } from './engine/comment.js';
import { RULES_PAGE_TITLE, readSyncedRules, pageInfoFromV2 } from './rulesSync.js';

// Jira issue property keys. Issue properties are key/value JSON stored on
// the issue itself, readable and writable through the Jira REST API with
// the user's own permissions.
const REFERRAL_PROPERTY = 'sentriage-referral'; // structured referral fields entered by the triager
const ASSESSMENT_PROPERTY = 'sentriage-assessment'; // last confirmed triage result

const LABEL_PREFIX = 'sentriage-';

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

/**
 * Loads the rule rows, trying in order:
 *   1. the Confluence page, read directly by exact title (content API, not
 *      the search index, so an edit applies immediately);
 *   2. the copy synced from Confluence by the page-event trigger (see
 *      rulesSync.js), used when the direct read isn't possible from Jira;
 *   3. the built-in verified rules.
 * The returned `source` always says which one was used and why, so the
 * panel, the Rovo answer and the Jira comment can show it.
 *
 * Uses asApp(): the rules page is shared configuration, not user data,
 * and every triager must see the same rule set regardless of their own
 * Confluence permissions.
 */
export async function loadRules() {
  const builtin = (reason, errors = []) => ({
    rows: DEFAULT_RULE_ROWS,
    priorityMapping: {},
    source: { kind: 'builtin', reason, errors },
  });
  const fromPage = (pageInfo, parsed, via, extra = {}) =>
    parsed.errors.length > 0
      ? { ...builtin(`The Confluence rules page (version ${pageInfo.version}) has errors, so the built-in rules were used instead.`, parsed.errors), page: pageInfo }
      : { rows: parsed.rows, priorityMapping: parsed.priorityMapping, source: { kind: 'confluence', via, ...pageInfo, ...extra } };

  // 1. Direct read.
  let directProblem;
  try {
    // Confluence REST v2; the v1 content endpoints answer 410 Gone.
    const res = await api
      .asApp()
      .requestConfluence(route`/wiki/api/v2/pages?title=${RULES_PAGE_TITLE}&body-format=storage&limit=5`);
    if (res.ok) {
      const data = await res.json();
      const pages = data.results || [];
      if (pages.length > 1) {
        return builtin(`More than one page is titled "${RULES_PAGE_TITLE}" (page IDs: ${pages.map((p) => p.id).join(', ')}); keep exactly one.`);
      }
      if (pages.length === 1) {
        const page = pages[0];
        return fromPage(pageInfoFromV2(page, data._links?.base), parseRulesPage(page.body?.storage?.value || ''), 'direct');
      }
      directProblem = `No Confluence page titled "${RULES_PAGE_TITLE}" was found.`;
    } else {
      directProblem = `Confluence returned status ${res.status} for the rules page lookup.`;
    }
  } catch (e) {
    console.warn('Rules page lookup failed', e);
    directProblem = 'Could not reach Confluence.';
  }

  // 2. Synced copy.
  let synced;
  try {
    synced = await readSyncedRules();
  } catch (e) {
    console.warn('Reading synced rules failed', e);
  }
  if (synced?.page) {
    const parsed = { rows: synced.rows, priorityMapping: synced.priorityMapping || {}, errors: synced.errors || [] };
    return fromPage(synced.page, parsed, 'synced', { syncedAt: synced.syncedAt });
  }

  // 3. Built-in.
  return builtin(`${directProblem} No synced copy of the rules page exists yet either; publish the page once to sync it.`);
}

// ---------------------------------------------------------------------------
// Referral data (issue property)
// ---------------------------------------------------------------------------

// Plausible ranges for numeric fields. Values outside are rejected rather
// than clamped, so a typo can't silently become a valid score.
const NUMERIC_RANGES = { age: [0, 120], pasi: [0, 72], bsa: [0, 100], dlqi: [0, 30], pga: [0, 6], nailsAffected: [0, 20] };

/**
 * Keeps only known referral fields, with the right types. Anything blank
 * or invalid becomes null (unknown). Returns { fields, errors }.
 */
export function sanitizeReferral(input) {
  const fields = {};
  const errors = [];
  for (const f of REFERRAL_FIELDS) {
    const raw = input ? input[f.key] : undefined;
    if (raw === undefined || raw === null || raw === '') {
      fields[f.key] = null;
    } else if (f.kind === 'number') {
      const n = Number(raw);
      const [min, max] = NUMERIC_RANGES[f.key] || [-Infinity, Infinity];
      if (Number.isNaN(n) || n < min || n > max) {
        errors.push(`${f.label}: "${raw}" is not a valid value (${min}-${max}).`);
        fields[f.key] = null;
      } else {
        fields[f.key] = n;
      }
    } else if (raw === true || raw === false) {
      fields[f.key] = raw;
    } else {
      errors.push(`${f.label}: expected yes, no or blank.`);
      fields[f.key] = null;
    }
  }
  return { fields, errors };
}

async function readIssueProperty(issueKey, propertyKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/properties/${propertyKey}`);
  if (res.status === 404) return null;
  if (!res.ok) {
    console.warn(`Reading ${propertyKey} on ${issueKey} failed`, res.status);
    return null;
  }
  return (await res.json()).value;
}

async function writeIssueProperty(issueKey, propertyKey, value) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/properties/${propertyKey}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
  return res.ok ? null : `Saving to the issue failed (status ${res.status}). You may not have permission to edit this issue.`;
}

/** Saves the triager's structured referral data on the issue. */
export async function saveReferral(issueKey, input, accountId) {
  const { fields, errors } = sanitizeReferral(input);
  if (errors.length > 0) return { ok: false, errors };
  const error = await writeIssueProperty(issueKey, REFERRAL_PROPERTY, {
    fields,
    savedBy: accountId || null,
    savedAt: new Date().toISOString(),
  });
  return error ? { ok: false, errors: [error] } : { ok: true };
}

// ---------------------------------------------------------------------------
// Similar confirmed referrals (Teamwork Graph)
// ---------------------------------------------------------------------------

/**
 * Finds other work items in the same project through the Teamwork Graph
 * API, then keeps those that have a confirmed Sentriage assessment sharing
 * at least one applied rule with the current one. That turns "other issues
 * in this project" into "past referrals triaged for the same reasons",
 * which is what a triager can actually use for consistency.
 *
 * Teamwork Graph is a preview API, so any failure yields an empty list
 * rather than blocking the assessment.
 */
export async function findSimilarReferrals(cloudId, projectId, currentIssueKey, appliedRuleIds) {
  if (!cloudId || !projectId || appliedRuleIds.length === 0) return [];

  const spaceAri = `ari:cloud:jira:${cloudId}:project/${projectId}`;
  const query = `
    query sentriage_related_referrals($spaceAri: ID!) {
      jiraSpaceWorkItems(spaceAri: $spaceAri, first: 25) {
        edges { node { ... on JiraWorkItem { key summary webUrl } } }
      }
    }`;

  // One retry after a short pause when Teamwork Graph marks its error as
  // retryable (we have seen "Permission checks are temporarily
  // unavailable", PERMISSION_RATE_LIMITED, 503, with retryable: true).
  const runQuery = async () => {
    const rawResult = await api.asUser().requestTeamworkGraph(query, { spaceAri });
    // The backend requestTeamworkGraph resolves to a fetch-style Response
    // (unlike the @forge/bridge frontend version, which resolves to the
    // parsed { data, errors }), so it must be read with .json().
    return typeof rawResult?.json === 'function' ? rawResult.json() : rawResult;
  };
  const isRetryable = (result) => (result?.errors || []).some((e) => e?.extensions?.retryable === true);

  let items;
  try {
    let result = await runQuery();
    if (isRetryable(result)) {
      await new Promise((resolve) => setTimeout(resolve, 800));
      result = await runQuery();
    }
    if (result?.errors?.length) console.warn('Teamwork Graph query returned errors', result.errors.map((e) => e.message));
    items = (result?.data?.jiraSpaceWorkItems?.edges || [])
      .map((e) => e.node)
      .filter((n) => n?.key && n.key !== currentIssueKey);
  } catch (e) {
    console.warn('Teamwork Graph query failed', e);
    return [];
  }

  const withAssessments = await Promise.all(
    items.map(async (item) => ({ ...item, assessment: await readIssueProperty(item.key, ASSESSMENT_PROPERTY) }))
  );

  const current = new Set(appliedRuleIds);
  return withAssessments
    .filter((i) => i.assessment?.appliedRules?.some((id) => current.has(id)))
    .map((i) => ({
      key: i.key,
      summary: i.summary,
      webUrl: i.webUrl,
      urgency: i.assessment.urgency,
      sharedRules: i.assessment.appliedRules.filter((id) => current.has(id)),
    }))
    .slice(0, 5);
}

// ---------------------------------------------------------------------------
// Assessment
// ---------------------------------------------------------------------------

async function readIssue(issueKey) {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description,project,labels,priority`);
  if (!res.ok) return { error: `Could not read issue ${issueKey} (status ${res.status}). It may not exist, or you may not have permission to view it.` };
  return { issue: await res.json() };
}

/**
 * Shared by the issue panel resolver and the Rovo action. Never throws:
 * Rovo action functions must return an object, so failures come back as
 * an `error` field.
 */
export async function assessIssue(issueKey, cloudId) {
  if (!issueKey) return { issueKey: null, error: 'No issue key was provided.' };

  const { issue, error } = await readIssue(issueKey);
  if (error) return { issueKey, error };

  const [referral, rules, lastConfirmed] = await Promise.all([
    readIssueProperty(issueKey, REFERRAL_PROPERTY),
    loadRules(),
    readIssueProperty(issueKey, ASSESSMENT_PROPERTY),
  ]);

  // With no saved referral data every field is unknown, which the engine
  // reports as INCOMPLETE with the list of what's needed. That is the
  // honest answer for a referral nobody has structured yet.
  const fields = referral?.fields || {};
  const assessment = evaluateReferral(fields, rules.rows);

  // Prefill suggestions from the free text, only for fields not yet saved.
  const text = `${issue.fields?.summary || ''}\n${adfToText(issue.fields?.description)}`;
  const suggestions = suggestNumericFields(text).filter((s) => fields[s.field] === null || fields[s.field] === undefined);

  const appliedRules = assessment.rules.filter((r) => r.outcome === true).map((r) => r.id);
  const similarReferrals = await findSimilarReferrals(cloudId, issue.fields?.project?.id, issueKey, appliedRules);

  return {
    issueKey,
    summary: issue.fields?.summary,
    hasReferralData: Boolean(referral),
    referral: fields,
    referralSavedAt: referral?.savedAt || null,
    suggestions,
    fieldSchema: REFERRAL_FIELDS,
    assessment,
    rulesSource: rules.source,
    priorityMapping: rules.priorityMapping,
    lastConfirmed,
    similarReferrals,
  };
}

// ---------------------------------------------------------------------------
// Confirm: write the result back to Jira
// ---------------------------------------------------------------------------

/**
 * Called when the clinician confirms the triage result. Re-evaluates on
 * the server from the saved referral data (never trusting a result sent
 * from the browser), then:
 *   1. posts a comment listing the applied rules with their citations,
 *   2. replaces any previous sentriage-* label with the new urgency label,
 *   3. sets the Jira priority, if the rules page maps this urgency to one,
 *   4. stores the confirmed result as an issue property (used by
 *      findSimilarReferrals on other issues).
 * Returns what was done, step by step, so the UI can report partial
 * failures honestly.
 */
export async function confirmTriage(issueKey, accountId) {
  const { issue, error } = await readIssue(issueKey);
  if (error) return { ok: false, steps: [{ step: 'read issue', ok: false, detail: error }] };

  const [referral, rules] = await Promise.all([readIssueProperty(issueKey, REFERRAL_PROPERTY), loadRules()]);
  const assessment = evaluateReferral(referral?.fields || {}, rules.rows);
  const steps = [];

  // 3 first, so the comment can say whether the priority was applied.
  let priorityApplied = null;
  const targetPriority = rules.priorityMapping?.[assessment.urgency];
  if (targetPriority) {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { priority: { name: targetPriority } } }),
    });
    if (res.ok) {
      priorityApplied = targetPriority;
      steps.push({ step: 'priority', ok: true, detail: `Priority set to ${targetPriority}.` });
    } else {
      steps.push({
        step: 'priority',
        ok: false,
        detail: `Could not set priority "${targetPriority}" (status ${res.status}). Check the priority name on the rules page matches this site.`,
      });
    }
  } else {
    steps.push({ step: 'priority', ok: true, detail: 'No priority mapping for this urgency; priority left unchanged.' });
  }

  // 1. Comment
  const commentBody = buildTriageComment(assessment, {
    rulesSource: rules.source,
    confirmedByAccountId: accountId,
    priorityApplied,
  });
  const commentRes = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: commentBody }),
  });
  steps.push({
    step: 'comment',
    ok: commentRes.ok,
    detail: commentRes.ok ? 'Triage comment added.' : `Adding the comment failed (status ${commentRes.status}).`,
  });

  // 2. Label: swap any previous sentriage-* label for the new one.
  const newLabel = `${LABEL_PREFIX}${assessment.urgency.toLowerCase().replace(/_/g, '-')}`;
  const oldLabels = (issue.fields?.labels || []).filter((l) => l.startsWith(LABEL_PREFIX) && l !== newLabel);
  const labelRes = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ update: { labels: [...oldLabels.map((l) => ({ remove: l })), { add: newLabel }] } }),
  });
  steps.push({
    step: 'label',
    ok: labelRes.ok,
    detail: labelRes.ok ? `Label ${newLabel} applied.` : `Updating labels failed (status ${labelRes.status}).`,
  });

  // 4. Stored result for similar-referral lookups.
  const appliedRules = assessment.rules.filter((r) => r.outcome === true).map((r) => r.id);
  const propError = await writeIssueProperty(issueKey, ASSESSMENT_PROPERTY, {
    urgency: assessment.urgency,
    severity: assessment.severity,
    appliedRules,
    rulesSource: rules.source.kind === 'confluence' ? { pageId: rules.source.pageId, version: rules.source.version } : { kind: 'builtin' },
    confirmedBy: accountId || null,
    confirmedAt: new Date().toISOString(),
  });
  steps.push({ step: 'record', ok: !propError, detail: propError || 'Result recorded on the issue.' });

  return { ok: steps.every((s) => s.ok), urgency: assessment.urgency, steps };
}
