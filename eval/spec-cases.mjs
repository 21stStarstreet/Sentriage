// Specification-conformance cases for the triage engine.
//
// Every expectation here is written from docs/CRITERIA.md (the rule text
// and its sources), not from the engine's output. Each case names the
// catalogue rule it checks. The point is to prove the engine implements
// the catalogue exactly, especially at thresholds, with unknown data, and
// where sources disagree.
//
// What this does NOT measure: whether the catalogue itself is clinically
// right for a given patient. That needs clinician-labelled cases; see
// eval/clinician-vignettes.mjs.
//
// Expectation keys (all optional, only the given ones are checked):
//   urgency, severity, confirmedTier
//   rules:           { ruleId: true | false | null | 'conflict' }
//   flags:           flag types that must be present
//   noFlags:         flag types that must be absent
//   missingIncludes: field keys that must be listed as missing
//   missingEmpty:    true if no missing fields may be listed
//   couldEscalateTo: exact list

// A complete, mild referral with no referral indication: every field known.
export const BASELINE = {
  age: 40,
  pasi: 4,
  bsa: 3,
  dlqi: 3,
  pga: 1,
  nailsAffected: 0,
  generalisedPustular: false,
  erythroderma: false,
  visibleAreas: false,
  severeScalp: false,
  genital: false,
  palmsSoles: false,
  itchPainBurning: false,
  recalcitrantPlaques: false,
  jointSymptoms: false,
  topicalFailure: false,
  conventionalSystemicFailure: false,
  relapseWithin3Months: false,
  rapidWorsening: false,
  diagnosticUncertainty: false,
  nailMajorImpact: false,
  majorWellbeingImpact: false,
};

const b = (overrides) => ({ ...BASELINE, ...overrides });

const UPGRADE_FEATURES = ['visibleAreas', 'severeScalp', 'genital', 'palmsSoles', 'itchPainBurning', 'recalcitrantPlaques', 'jointSymptoms'];

export const SPEC_CASES = [
  // ---- Baseline ----------------------------------------------------------
  {
    id: 'baseline-mild',
    rule: 'S1',
    note: 'All scores at or below 10, PGA <= 2, no upgrade criteria, no referral indication.',
    referral: b({}),
    expect: { urgency: 'NOT_INDICATED', severity: 'MILD', rules: { S1: true, S2: false, S3: false, S4: false }, missingEmpty: true, noFlags: ['SEVERITY_GAP', 'GUIDELINE_CONFLICT'] },
  },

  // ---- U1: same-day (NICE 1.2.1.11) ---------------------------------------
  { id: 'u1-erythroderma', rule: 'U1', referral: b({ erythroderma: true }), expect: { urgency: 'SAME_DAY', rules: { U1: true } } },
  { id: 'u1-gpp', rule: 'U1', referral: b({ generalisedPustular: true }), expect: { urgency: 'SAME_DAY', rules: { U1: true } } },
  {
    id: 'u1-gpp-nothing-else-known',
    rule: 'U1',
    note: 'Same-day does not wait for scores.',
    referral: { generalisedPustular: true },
    expect: { urgency: 'SAME_DAY', missingEmpty: true },
  },
  {
    id: 'u1-unknown-blocks',
    rule: 'U1 + mapping',
    note: 'Erythroderma unknown: same-day cannot be ruled out, so the referral is incomplete even though everything else is known and mild.',
    referral: b({ erythroderma: null }),
    expect: { urgency: 'INCOMPLETE', missingIncludes: ['erythroderma'], rules: { U1: null } },
  },
  {
    id: 'u1-unknown-over-priority',
    rule: 'U1 + mapping',
    note: 'Moderate-to-severe scores, but GPP unknown: PRIORITY is confirmed, SAME_DAY still possible, so INCOMPLETE.',
    referral: b({ generalisedPustular: null, pasi: 14, dlqi: 14 }),
    expect: { urgency: 'INCOMPLETE', confirmedTier: 'PRIORITY', couldEscalateTo: ['SAME_DAY'], missingIncludes: ['generalisedPustular'] },
  },

  // ---- U2: children (NICE 1.2.1.12) ---------------------------------------
  { id: 'u2-age-17', rule: 'U2', referral: b({ age: 17 }), expect: { urgency: 'ROUTINE', rules: { U2: true } } },
  { id: 'u2-age-18-boundary', rule: 'U2', note: '18 is not under 18.', referral: b({ age: 18 }), expect: { urgency: 'NOT_INDICATED', rules: { U2: false } } },

  // ---- R1: routine referral (NICE 1.2.1.10) --------------------------------
  {
    id: 'r1-bsa-11',
    rule: 'R1 + S4',
    note: 'BSA > 10% is a NICE referral indication; with DLQI 3 the scores fit no severity definition.',
    referral: b({ bsa: 11 }),
    expect: { urgency: 'ROUTINE', severity: 'UNCLASSIFIED', rules: { R1: true, S4: true }, flags: ['SEVERITY_GAP'] },
  },
  {
    id: 'r1-bsa-10-boundary',
    rule: 'R1 + I1',
    note: 'NICE says "more than 10%": BSA 10 is not a referral indication. IPC BSA: TR2025 >= 10 (yes) vs EG2025 > 10 (no), a real conflict.',
    referral: b({ bsa: 10 }),
    expect: { urgency: 'NOT_INDICATED', severity: 'MILD', rules: { R1: false, I1: 'conflict' }, flags: ['GUIDELINE_CONFLICT'] },
  },
  { id: 'r1-topical-failure', rule: 'R1', referral: b({ topicalFailure: true }), expect: { urgency: 'ROUTINE', rules: { R1: true, I1: true } } },
  { id: 'r1-diagnostic-uncertainty', rule: 'R1', referral: b({ diagnosticUncertainty: true }), expect: { urgency: 'ROUTINE', rules: { R1: true } } },
  { id: 'r1-nail-impact', rule: 'R1', referral: b({ nailMajorImpact: true }), expect: { urgency: 'ROUTINE', rules: { R1: true } } },
  { id: 'r1-wellbeing', rule: 'R1', referral: b({ majorWellbeingImpact: true }), expect: { urgency: 'ROUTINE', rules: { R1: true } } },

  // ---- S2: moderate-to-severe by scores (TR2025 p.5, EG2025 p.23) ----------
  { id: 's2-pasi-11-dlqi-11', rule: 'S2', referral: b({ pasi: 11, dlqi: 11 }), expect: { urgency: 'PRIORITY', severity: 'MODERATE_TO_SEVERE', rules: { S2: true } } },
  { id: 's2-bsa-11-dlqi-11', rule: 'S2', referral: b({ bsa: 11, dlqi: 11 }), expect: { urgency: 'PRIORITY', severity: 'MODERATE_TO_SEVERE', rules: { S2: true, R1: true } } },
  {
    id: 's2-pasi-10-boundary',
    rule: 'S2 + S4',
    note: 'PASI 10 is not above 10; DLQI 11 is. No upgrade criteria, so no definition applies.',
    referral: b({ pasi: 10, dlqi: 11 }),
    expect: { urgency: 'CLINICIAN_REVIEW', severity: 'UNCLASSIFIED', rules: { S2: false, S1: false, S4: true }, flags: ['SEVERITY_GAP'] },
  },
  {
    id: 's2-dlqi-10-boundary',
    rule: 'S2 + S4',
    note: 'PASI 11 with DLQI exactly 10: DLQI is not above 10.',
    referral: b({ pasi: 11, dlqi: 10 }),
    expect: { urgency: 'CLINICIAN_REVIEW', severity: 'UNCLASSIFIED', rules: { S2: false, S4: true } },
  },
  {
    id: 's2-decimal',
    rule: 'S2',
    note: 'Decimal scores compare numerically.',
    referral: b({ pasi: 10.1, dlqi: 11 }),
    expect: { urgency: 'PRIORITY', rules: { S2: true } },
  },

  // ---- S1: PGA (TR2025 only) ----------------------------------------------
  { id: 's1-pga-2', rule: 'S1', referral: b({ pga: 2 }), expect: { urgency: 'NOT_INDICATED', severity: 'MILD' } },
  {
    id: 's1-pga-3',
    rule: 'S1 + S4',
    note: 'TR2025 mild requires PGA <= 2.',
    referral: b({ pga: 3 }),
    expect: { urgency: 'CLINICIAN_REVIEW', severity: 'UNCLASSIFIED', rules: { S1: false, S4: true } },
  },
  {
    id: 's1-pga-unknown',
    rule: 'S1',
    note: 'EG2025 mild does not use PGA, so an unknown PGA does not block "mild".',
    referral: b({ pga: null }),
    expect: { urgency: 'NOT_INDICATED', severity: 'MILD' },
  },

  // ---- S3: upgrade criteria (TR2025 p.5) -----------------------------------
  ...UPGRADE_FEATURES.map((f) => ({
    id: `s3-${f}`,
    rule: 'S3',
    referral: b({ [f]: true }),
    expect: { urgency: 'PRIORITY', severity: 'MODERATE_TO_SEVERE', rules: { S3: true } },
  })),
  { id: 's3-nails-2', rule: 'S3', referral: b({ nailsAffected: 2 }), expect: { urgency: 'PRIORITY', rules: { S3: true } } },
  {
    id: 's3-nails-1',
    rule: 'S3 + I1',
    note: 'One nail is below the S3 threshold (two) but meets IPC special-site involvement: flagged, not referred.',
    referral: b({ nailsAffected: 1 }),
    expect: { urgency: 'NOT_INDICATED', rules: { S3: false, I1: true }, flags: ['SYSTEMIC_CANDIDATE'] },
  },
  {
    id: 's3-unknown-feature',
    rule: 'S3',
    note: 'Mild scores but genital involvement unknown: PRIORITY cannot be ruled out.',
    referral: b({ genital: null }),
    expect: { urgency: 'INCOMPLETE', missingIncludes: ['genital'], rules: { S3: null } },
  },

  // ---- P1: psoriatic arthritis (NICE 1.2.2.1) ------------------------------
  { id: 'p1-joints', rule: 'P1', referral: b({ jointSymptoms: true }), expect: { rules: { P1: true }, flags: ['PSA_ASSESSMENT'] } },

  // ---- B1: biologic eligibility (TR2025 p.42) ------------------------------
  {
    id: 'b1-a-and-b',
    rule: 'B1',
    referral: b({ rapidWorsening: true, conventionalSystemicFailure: true }),
    expect: { urgency: 'PRIORITY', rules: { B1: true } },
  },
  {
    id: 'b1-a-only',
    rule: 'B1',
    note: 'Condition A without B is not biologic eligibility. Rapid worsening alone is not a NICE referral criterion either.',
    referral: b({ rapidWorsening: true }),
    expect: { rules: { B1: false } },
  },

  // ---- Missing data ---------------------------------------------------------
  {
    id: 'empty-referral',
    rule: 'mapping',
    referral: {},
    expect: { urgency: 'INCOMPLETE', confirmedTier: null, missingIncludes: ['erythroderma', 'generalisedPustular', 'pasi', 'dlqi'] },
  },
  {
    id: 'priority-missing-is-quiet',
    rule: 'mapping',
    note: 'Once PRIORITY is confirmed and same-day ruled out, fields that only matter for lower tiers are not asked for.',
    referral: { generalisedPustular: false, erythroderma: false, pasi: 14, bsa: 12, dlqi: 15 },
    expect: { urgency: 'PRIORITY', missingEmpty: true },
  },
];

// Cases that run against a modified rule set, to check that thresholds
// really come from the rule rows and that an organisation's own rows are
// compared against the guideline rows.
export const RULESET_CASES = [
  {
    id: 'org-threshold-conflict',
    rule: 'S2 (rows)',
    note: 'An organisation adds its own PASI > 7 row next to the guideline PASI > 10 rows. PASI 8 with DLQI 11: sources disagree.',
    addRows: [{ rule: 'S2', param: 'pasiAbove', value: 7, source: 'Clinic policy', location: 'local' }],
    referral: b({ pasi: 8, dlqi: 11 }),
    expect: { rules: { S2: 'conflict' }, flags: ['GUIDELINE_CONFLICT'] },
  },
  {
    id: 'org-conflict-only-is-review-not-incomplete',
    rule: 'mapping (rows)',
    note: 'A clinic adds "refer above BSA 2%" next to NICE\'s 10%. For BSA 3 with every field known, the only open question is a source disagreement: clinician review, not "incomplete" with nothing missing.',
    addRows: [{ rule: 'R1', param: 'bsaAbove', value: 2, source: 'Clinic policy', location: 'Local referral pathway' }],
    referral: b({ bsa: 3 }),
    expect: { urgency: 'CLINICIAN_REVIEW', rules: { R1: 'conflict' }, missingEmpty: true, flags: ['GUIDELINE_CONFLICT'] },
  },
  {
    id: 'org-conflict-above-confirmed-tier',
    rule: 'mapping (rows)',
    note: 'Same clinic row, but the referral is already ROUTINE for another reason: ROUTINE stands, the conflict is flagged.',
    addRows: [{ rule: 'R1', param: 'bsaAbove', value: 2, source: 'Clinic policy', location: 'Local referral pathway' }],
    referral: b({ bsa: 3, age: 16 }),
    expect: { urgency: 'ROUTINE', rules: { U2: true } },
  },
  {
    id: 'org-conflict-on-same-day-rule',
    rule: 'U1 (rows)',
    note: 'A clinic adds an extra same-day trigger (rapid worsening). Sources then disagree on same-day for a rapidly worsening patient: clinician review, never a lower tier.',
    addRows: [{ rule: 'U1', param: 'trigger', value: ['rapidWorsening'], source: 'Clinic policy', location: 'Local referral pathway' }],
    referral: b({ rapidWorsening: true, pasi: 14, dlqi: 14 }),
    expect: { urgency: 'CLINICIAN_REVIEW', confirmedTier: 'PRIORITY', rules: { U1: 'conflict' }, couldEscalateTo: ['SAME_DAY'] },
  },
  {
    id: 'threshold-from-rows',
    rule: 'S2 (rows)',
    note: 'Replace every S2 DLQI threshold with 5: DLQI 6 now counts.',
    replaceParam: { rule: 'S2', param: 'dlqiAbove', value: 5 },
    referral: b({ pasi: 11, dlqi: 6 }),
    expect: { rules: { S2: true }, urgency: 'PRIORITY' },
  },
];
