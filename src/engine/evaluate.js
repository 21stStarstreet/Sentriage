// Sentriage triage engine: evaluates one structured referral against a set
// of guideline parameter rows (see defaultRules.js for the row format).
//
// No dependencies, no I/O: the same function runs inside the Forge resolver,
// the Rovo action, and the Node eval harness.
//
// Three design rules this file is built around:
//
// 1. Unknown is not "no". A referral field that is null/undefined is
//    unknown, and every check that depends on it evaluates to `null`
//    (undetermined) rather than false. Results built on undetermined checks
//    are reported as missing information, never as a negative finding.
//
// 2. Every conclusion carries its evidence and its citation. A matched rule
//    says which field values satisfied it ("DLQI 14 > 10") and which source
//    rows it was evaluated from ("TR2025 p.5 [PDF p.11]").
//
// 3. Disagreeing sources are surfaced, not resolved. When the same rule is
//    given by more than one source with different thresholds, the rule is
//    evaluated once per source; if the outcomes differ for this patient the
//    rule is reported as a conflict, with each source's outcome.

import { RULE_NAMES, REFERRAL_FIELDS } from './defaultRules.js';

// ---------------------------------------------------------------------------
// Tri-state logic helpers. Values are true, false, or null (unknown).
// ---------------------------------------------------------------------------

// OR: true if any input is true; false only if every input is false.
function anyOf(values) {
  if (values.some((v) => v === true)) return true;
  if (values.every((v) => v === false)) return false;
  return null;
}

// AND: false if any input is false; true only if every input is true.
function allOf(values) {
  if (values.some((v) => v === false)) return false;
  if (values.every((v) => v === true)) return true;
  return null;
}

function not(value) {
  return value === null ? null : !value;
}

function isKnown(value) {
  return value !== null && value !== undefined && value !== '';
}

// ---------------------------------------------------------------------------
// Parameter handling
// ---------------------------------------------------------------------------

// A parameter name is a "dimension" plus an optional comparator suffix:
// "bsaAbove" -> dimension "bsa", comparator "Above". Two rows describe the
// same dimension when they constrain the same quantity, even with different
// comparators: that is exactly how TR2025's "BSA >= 10" and EG2025's
// "BSA > 10" end up being compared against each other.
const COMPARATORS = {
  Above: { symbol: '>', test: (x, v) => x > v },
  AtLeast: { symbol: '≥', test: (x, v) => x >= v },
  Below: { symbol: '<', test: (x, v) => x < v },
  Max: { symbol: '≤', test: (x, v) => x <= v },
};

function splitParam(param) {
  for (const suffix of Object.keys(COMPARATORS)) {
    if (param.endsWith(suffix) && param.length > suffix.length) {
      return { dimension: param.slice(0, -suffix.length), comparator: suffix };
    }
  }
  return { dimension: param, comparator: null };
}

// Field name to read for a numeric dimension. Most dimensions are named
// after the field directly; "nails" is the one shorthand.
const DIMENSION_FIELD = { nails: 'nailsAffected' };

const FIELD_LABELS = Object.fromEntries(REFERRAL_FIELDS.map((f) => [f.key, f.label]));
const SHORT_LABELS = { pasi: 'PASI', bsa: 'BSA', dlqi: 'DLQI', pga: 'PGA', age: 'Age', nailsAffected: 'Affected nails' };

// Builds the per-source "versions" of one rule.
//
// Each source that contributes rows to a rule gets its own version. A
// version uses that source's own rows for every dimension the source
// covers, and borrows rows from the other sources for dimensions it does
// not mention. Example: for I1, EG2025 only states the BSA criterion, so
// the EG2025 version is "EG2025's BSA > 10, plus TR2025's special sites and
// topical failure", which is a faithful reading of EG2025 quoting the same
// IPC statement.
function buildVersions(rows) {
  const sources = [...new Set(rows.map((r) => r.source))];
  const dimensionsOf = (source) =>
    new Set(rows.filter((r) => r.source === source).map((r) => splitParam(r.param).dimension));

  return sources.map((source) => {
    const own = rows.filter((r) => r.source === source);
    const covered = dimensionsOf(source);
    const borrowed = [];
    for (const r of rows) {
      const dim = splitParam(r.param).dimension;
      if (r.source !== source && !covered.has(dim) && !borrowed.some((b) => splitParam(b.param).dimension === dim)) {
        borrowed.push(r);
      }
    }
    const params = {};
    for (const r of [...own, ...borrowed]) {
      params[splitParam(r.param).dimension] = r;
    }
    return { source, params, rows: [...own, ...borrowed] };
  });
}

// ---------------------------------------------------------------------------
// Individual checks. Each returns { value: true|false|null, evidence: [], uses: [] }
// where `uses` lists the referral fields the check read (for missing-data
// reporting) and `evidence` explains a true result in plain words.
// ---------------------------------------------------------------------------

function numericCheck(referral, row) {
  const { dimension, comparator } = splitParam(row.param);
  const field = DIMENSION_FIELD[dimension] || dimension;
  const cmp = COMPARATORS[comparator];
  const x = referral[field];
  if (!isKnown(x)) return { value: null, evidence: [], uses: [field] };
  const value = cmp.test(Number(x), Number(row.value));
  const label = SHORT_LABELS[field] || FIELD_LABELS[field] || field;
  return {
    value,
    evidence: value ? [`${label} ${x} ${cmp.symbol} ${row.value}`] : [],
    uses: [field],
  };
}

function featureCheck(referral, fields) {
  const values = fields.map((f) => (isKnown(referral[f]) ? referral[f] === true : null));
  return {
    value: anyOf(values),
    evidence: fields.filter((f) => referral[f] === true).map((f) => FIELD_LABELS[f] || f),
    uses: fields,
  };
}

function combine(op, checks) {
  return {
    value: op(checks.map((c) => c.value)),
    evidence: checks.flatMap((c) => (c.value ? c.evidence : [])),
    uses: checks.flatMap((c) => c.uses),
  };
}

function negate(check) {
  return { value: not(check.value), evidence: [], uses: check.uses };
}

// ---------------------------------------------------------------------------
// Rule definitions. Each takes a version's params and the referral, and
// returns a check. Thresholds come only from the params; nothing numeric is
// hard-coded here.
// ---------------------------------------------------------------------------

const RULE_LOGIC = {
  U1: (p, r) => featureCheck(r, p.trigger.value),

  U2: (p, r) => numericCheck(r, p.age),

  R1: (p, r) => combine(anyOf, [numericCheck(r, p.bsa), featureCheck(r, p.features.value)]),

  S2: (p, r) =>
    combine(allOf, [combine(anyOf, [numericCheck(r, p.pasi), numericCheck(r, p.bsa)]), numericCheck(r, p.dlqi)]),

  S3: (p, r) => combine(anyOf, [featureCheck(r, p.features.value), numericCheck(r, p.nails)]),

  B1: (p, r) => combine(allOf, [featureCheck(r, p.featuresA.value), featureCheck(r, p.featuresB.value)]),

  I1: (p, r) => combine(anyOf, [numericCheck(r, p.bsa), featureCheck(r, p.features.value), numericCheck(r, p.nails)]),

  P1: (p, r) => featureCheck(r, p.trigger.value),
};

// Evaluates one rule across all of its source versions and reports either a
// single outcome or a conflict.
function evaluateRule(ruleId, rows, referral) {
  const versions = buildVersions(rows);
  const results = versions.map((v) => ({ version: v, check: RULE_LOGIC[ruleId](v.params, referral) }));

  const known = results.filter((x) => x.check.value !== null);
  const distinct = new Set(known.map((x) => x.check.value));
  const conflict = distinct.size > 1;

  // When sources agree (or only one exists), report the shared outcome. If
  // some versions are undetermined and others are not, the rule as a whole
  // is undetermined: we don't let one source's answer stand in for missing
  // data that another source needs.
  let outcome;
  if (conflict) outcome = 'conflict';
  else if (known.length === results.length) outcome = known[0].check.value;
  else outcome = null;

  // Evidence for an agreed "true" outcome: only the items every source
  // agrees on. Example: with BSA = 10 and severe scalp involvement, both
  // TR2025 and EG2025 make the patient a systemic candidate, but only
  // TR2025 counts "BSA 10" towards it (>= 10 vs > 10). Showing "BSA 10 >= 10"
  // as the reason would present a disputed criterion as settled, so only
  // "Severe scalp involvement" is shown.
  let evidence = [];
  if (outcome === true) {
    const perVersion = results.map((x) => new Set(x.check.evidence));
    evidence = [...perVersion[0]].filter((e) => perVersion.every((s) => s.has(e)));
  }

  return {
    id: ruleId,
    name: RULE_NAMES[ruleId] || ruleId,
    outcome,
    evidence,
    uses: [...new Set(results.flatMap((x) => x.check.uses))],
    citations: dedupeCitations(rows),
    bySource: conflict
      ? results.map((x) => ({
          source: x.version.source,
          locations: [...new Set(x.version.rows.filter((row) => row.source === x.version.source).map((row) => row.location))],
          outcome: x.check.value,
          evidence: x.check.evidence,
        }))
      : undefined,
  };
}

function dedupeCitations(rows) {
  const seen = new Map();
  for (const r of rows) {
    const key = `${r.source}|${r.location}`;
    if (!seen.has(key)) seen.set(key, { source: r.source, location: r.location });
  }
  return [...seen.values()];
}

// Severity rules S1 and S4 are defined in terms of S2/S3's thresholds, so
// they are evaluated separately from the generic per-rule loop.
function evaluateSeverity(rowsByRule, referral, s3) {
  const s2Rows = rowsByRule.S2 || [];
  const versions = buildVersions(s2Rows);
  const pgaRow = (rowsByRule.S1 || []).find((r) => splitParam(r.param).dimension === 'pga');

  // The S2 sources agree in the built-in rule set; if an organisation adds
  // a disagreeing S2 threshold, the S2 rule itself reports the conflict and
  // the severity below uses the first source's thresholds.
  const p = versions[0]?.params || {};
  const scoresHigh = combine(anyOf, [numericCheck(referral, p.pasi), numericCheck(referral, p.bsa)]);
  const dlqiHigh = numericCheck(referral, p.dlqi);

  // TR2025 requires PGA <= 2 for "mild". EG2025's definition doesn't use
  // PGA, so an unknown PGA does not block the mild classification; a known
  // PGA above the limit does.
  const pgaOk = pgaRow && isKnown(referral.pga)
    ? { value: Number(referral.pga) <= Number(pgaRow.value), evidence: [], uses: ['pga'] }
    : { value: true, evidence: [], uses: [] };

  const s1 = combine(allOf, [negate(scoresHigh), negate(dlqiHigh), negate(s3Check(s3)), pgaOk]);
  const s2 = combine(allOf, [scoresHigh, dlqiHigh]);

  // S4: the scores are known but fit no definition. Mild needs everything
  // at or below threshold (and PGA <= 2 in TR2025); moderate-to-severe by
  // scores needs PASI or BSA above threshold AND DLQI above threshold, or
  // an upgrade criterion. Two common patterns fall between them:
  //   - high PASI/BSA with DLQI at or below threshold,
  //   - PASI and BSA at or below threshold with DLQI above it and none of
  //     the upgrade criteria (TR2025 p.5 says such patients "usually" show
  //     one of them, but gives no rule for when they don't),
  // plus a known PGA above TR2025's mild limit with otherwise mild scores.
  // Sentriage reports these as unclassified instead of forcing a category.
  const s4 = combine(allOf, [negate(s1), negate(s2), negate(s3Check(s3))]);

  const scoreSummary = ['pasi', 'bsa', 'dlqi', 'pga']
    .filter((k) => isKnown(referral[k]))
    .map((k) => `${SHORT_LABELS[k]} ${referral[k]}`)
    .join(', ');

  const citeS1 = dedupeCitations([...s2Rows, ...(pgaRow ? [pgaRow] : [])]);
  return [
    {
      id: 'S1',
      name: RULE_NAMES.S1,
      outcome: s1.value,
      evidence: s1.value ? ['PASI, BSA and DLQI all at or below threshold, no upgrade criteria'] : [],
      uses: s1.uses,
      citations: citeS1,
    },
    {
      id: 'S4',
      name: RULE_NAMES.S4,
      outcome: s4.value,
      evidence: s4.value ? [`${scoreSummary}; no upgrade criteria`] : [],
      uses: s4.uses,
      citations: citeS1,
    },
  ];
}

// Wraps an already-evaluated rule result back into a check, so S1/S4 can
// reuse S3's outcome. A conflicting S3 is treated as undetermined here.
function s3Check(s3) {
  return { value: s3.outcome === 'conflict' ? null : s3.outcome, evidence: s3.evidence, uses: s3.uses };
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

const URGENCY_ORDER = ['NOT_INDICATED', 'ROUTINE', 'PRIORITY', 'SAME_DAY'];
// Outside the order above: INCOMPLETE (data missing) and CLINICIAN_REVIEW
// (data complete, but no guideline rule decides the case).

/**
 * @param {object} referral   structured referral fields (see REFERRAL_FIELDS); null/undefined = unknown
 * @param {Array}  ruleRows   parameter rows (DEFAULT_RULE_ROWS or parsed from Confluence)
 * @returns {object} assessment: urgency, severity, rule results, missing fields, flags
 */
export function evaluateReferral(referral, ruleRows) {
  const r = referral || {};
  const rowsByRule = {};
  for (const row of ruleRows) {
    (rowsByRule[row.rule] = rowsByRule[row.rule] || []).push(row);
  }

  const results = {};
  for (const ruleId of Object.keys(RULE_LOGIC)) {
    if (rowsByRule[ruleId]) results[ruleId] = evaluateRule(ruleId, rowsByRule[ruleId], r);
  }
  if (results.S2 && results.S3) {
    for (const sev of evaluateSeverity(rowsByRule, r, results.S3)) results[sev.id] = sev;
  }

  const is = (id) => results[id]?.outcome; // true | false | null | 'conflict' | undefined

  // ---- Severity -----------------------------------------------------------
  let severity;
  if (is('S2') === true || is('S3') === true) severity = 'MODERATE_TO_SEVERE';
  else if (is('S1') === true) severity = 'MILD';
  else if (is('S4') === true) severity = 'UNCLASSIFIED';
  else severity = 'UNKNOWN';

  // ---- Urgency ------------------------------------------------------------
  // The mapping below is Sentriage's own policy, not a guideline rule (see
  // docs/CRITERIA.md, "Urgency mapping"). `confirmed` is the highest tier
  // the known data supports; `undetermined` collects higher tiers that
  // can't be ruled out yet because of missing data.
  const tierChecks = [
    { tier: 'SAME_DAY', rules: ['U1'] },
    { tier: 'PRIORITY', rules: ['S2', 'S3', 'B1'] },
    { tier: 'ROUTINE', rules: ['R1', 'U2'] },
  ];

  // A tier can be undetermined for two different reasons, and the result
  // must not confuse them:
  //   - missing data: a rule it depends on reads an unknown field, so the
  //     referral is INCOMPLETE and the referrer can be asked for it;
  //   - conflict: every field is known, but sources disagree on a rule
  //     (e.g. a clinic's own threshold next to the guideline's), so no
  //     amount of extra data will settle it: that is CLINICIAN_REVIEW.
  let confirmed = null;
  const undetermined = [];
  const undeterminedByMissing = [];
  for (const { tier, rules } of tierChecks) {
    const outcomes = rules.map(is).filter((o) => o !== undefined);
    if (outcomes.includes(true)) {
      confirmed = tier;
      break;
    }
    if (outcomes.includes(null)) undeterminedByMissing.push(tier);
    if (outcomes.includes(null) || outcomes.includes('conflict')) undetermined.push(tier);
  }
  // Nothing triggered and nothing left undetermined: mild disease with no
  // referral indication means primary care management. Any other
  // fully-known combination (e.g. unclassified severity with no referral
  // indication) is outside what the guideline rules decide, so it goes to
  // clinician review rather than being given a tier Sentriage made up.
  let needsReview = false;
  if (!confirmed && undetermined.length === 0) {
    if (is('S1') === true) confirmed = 'NOT_INDICATED';
    else needsReview = true;
  }
  // A higher tier that can't be ruled out keeps the result open, so only
  // tiers above the confirmed one count as "could escalate".
  const above = (t) => !confirmed || URGENCY_ORDER.indexOf(t) > URGENCY_ORDER.indexOf(confirmed);
  const couldEscalateTo = undetermined.filter(above);
  const missingBlocks = undeterminedByMissing.filter(above);

  // Precedence:
  //   SAME_DAY confirmed                         -> SAME_DAY
  //   SAME_DAY open because data is missing      -> INCOMPLETE (always blocking)
  //   SAME_DAY open because sources disagree     -> CLINICIAN_REVIEW
  //   nothing confirmed, some tier missing data  -> INCOMPLETE
  //   nothing confirmed, only conflicts left     -> CLINICIAN_REVIEW
  //   otherwise                                  -> the confirmed tier, with
  //                                                 couldEscalateTo listing
  //                                                 any higher open tiers
  let urgency;
  if (confirmed === 'SAME_DAY') urgency = 'SAME_DAY';
  else if (missingBlocks.includes('SAME_DAY')) urgency = 'INCOMPLETE';
  else if (couldEscalateTo.includes('SAME_DAY')) urgency = 'CLINICIAN_REVIEW';
  else if (needsReview) urgency = 'CLINICIAN_REVIEW';
  else if (confirmed) urgency = confirmed;
  else urgency = missingBlocks.length > 0 ? 'INCOMPLETE' : 'CLINICIAN_REVIEW';

  // ---- Missing fields -----------------------------------------------------
  // Only fields that could still change the urgency are worth asking the
  // referrer for: those read by undetermined rules in tiers above the
  // confirmed one (or, with nothing confirmed, every undetermined tier plus
  // the mild-severity rule that decides NOT_INDICATED). Asking for a
  // patient's age when the referral is already PRIORITY would just be noise.
  const relevantRules = new Set(
    tierChecks.filter(({ tier }) => couldEscalateTo.includes(tier)).flatMap(({ rules }) => rules)
  );
  if (!confirmed) relevantRules.add('S1');
  const missing = new Map();
  for (const res of Object.values(results)) {
    if (!relevantRules.has(res.id)) continue;
    if (res.outcome !== null && res.outcome !== 'conflict') continue;
    for (const f of res.uses) {
      if (!isKnown(r[f])) {
        if (!missing.has(f)) missing.set(f, { key: f, label: FIELD_LABELS[f] || f, neededFor: [] });
        missing.get(f).neededFor.push(res.id);
      }
    }
  }

  // ---- Flags --------------------------------------------------------------
  const flags = [];
  if (is('S4') === true) {
    flags.push({
      type: 'SEVERITY_GAP',
      rule: 'S4',
      message: `Scores (${results.S4.evidence.join('')}) fit neither the mild nor the moderate-to-severe definition. Clinician review needed.`,
    });
  }
  for (const res of Object.values(results)) {
    if (res.outcome === 'conflict') {
      flags.push({
        type: 'GUIDELINE_CONFLICT',
        rule: res.id,
        message: `Sources disagree on "${res.name}" for this patient: ${res.bySource
          .map((b) => `${b.source} ${b.locations.join(', ')} says ${b.outcome === true ? 'yes' : b.outcome === false ? 'no' : 'undetermined'}`)
          .join('; ')}.`,
      });
    }
  }
  // The IPC systemic-candidate criteria (TR2025/EG2025) and NICE's referral
  // criteria are separate rule sets and can disagree in practice: one
  // affected nail makes a patient a systemic therapy candidate under IPC,
  // but isn't a NICE referral indication. Sentriage doesn't resolve that;
  // it makes sure the clinician sees it.
  if (is('I1') === true && urgency === 'NOT_INDICATED') {
    flags.push({
      type: 'SYSTEMIC_CANDIDATE',
      rule: 'I1',
      message: 'Meets the IPC criteria for systemic therapy candidacy, although no referral criterion applies. Consider whether referral is needed for systemic therapy.',
    });
  }
  if (is('P1') === true) {
    flags.push({ type: 'PSA_ASSESSMENT', rule: 'P1', message: 'Joint symptoms reported: psoriatic arthritis assessment indicated.' });
  }

  return {
    urgency,
    confirmedTier: confirmed,
    couldEscalateTo,
    severity,
    systemicCandidate: is('I1') ?? null,
    biologicAssessment: is('B1') ?? null,
    rules: Object.values(results),
    missingFields: [...missing.values()],
    flags,
  };
}
