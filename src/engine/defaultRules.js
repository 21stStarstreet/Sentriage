// Built-in rule set for Sentriage, mirroring docs/CRITERIA.md.
//
// This module has NO dependencies (no @forge/api), so the eval harness can
// load it with plain Node. At runtime, the same structure is normally read
// from the "Sentriage Triage Rules" page in Confluence (see parseRulesPage.js);
// these defaults are only used when that page can't be found or parsed, and
// the result always says which of the two it came from.
//
// Shape: an array of "parameter rows". Each row is one value that one rule
// needs, together with the source it comes from:
//
//   { rule, param, value, source, location }
//
//   rule      - rule ID from docs/CRITERIA.md, e.g. "S2"
//   param     - parameter name the engine looks up, e.g. "pasiAbove"
//   value     - number, or a list of field names for "features"/"trigger" params
//   source    - short source code, e.g. "NICE CG153", "TR2025", "EG2025"
//   location  - where in that source, e.g. "1.2.1.11" or "p.5 [PDF p.11]"
//
// A parameter may appear more than once with different sources. That is how
// guideline disagreements are represented: the engine evaluates the rule once
// per source, and if the outcomes differ for this patient it reports a
// conflict instead of silently picking one (see evaluate.js).

export const DEFAULT_RULE_ROWS = [
  // U1: same-day referral (NICE CG153 1.2.1.11)
  { rule: 'U1', param: 'trigger', value: ['generalisedPustular', 'erythroderma'], source: 'NICE CG153', location: '1.2.1.11' },

  // U2: children and young people referred at presentation (NICE CG153 1.2.1.12)
  { rule: 'U2', param: 'ageBelow', value: 18, source: 'NICE CG153', location: '1.2.1.12' },

  // R1: routine dermatology referral indications (NICE CG153 1.2.1.10)
  { rule: 'R1', param: 'bsaAbove', value: 10, source: 'NICE CG153', location: '1.2.1.10' },
  {
    rule: 'R1',
    param: 'features',
    value: ['diagnosticUncertainty', 'topicalFailure', 'nailMajorImpact', 'majorWellbeingImpact'],
    source: 'NICE CG153',
    location: '1.2.1.10',
  },

  // S1 / S2 / S4: severity by scores. TR2025 and EG2025 agree on the numbers,
  // so both are listed; they will never produce a conflict, but the result
  // can cite both.
  { rule: 'S2', param: 'pasiAbove', value: 10, source: 'TR2025', location: 'p.5 [PDF p.11]' },
  { rule: 'S2', param: 'pasiAbove', value: 10, source: 'EG2025', location: 'p.23' },
  { rule: 'S2', param: 'bsaAbove', value: 10, source: 'TR2025', location: 'p.5 [PDF p.11]' },
  { rule: 'S2', param: 'bsaAbove', value: 10, source: 'EG2025', location: 'p.23' },
  { rule: 'S2', param: 'dlqiAbove', value: 10, source: 'TR2025', location: 'p.5 [PDF p.11]' },
  { rule: 'S2', param: 'dlqiAbove', value: 10, source: 'EG2025', location: 'p.23' },

  // S1: TR2025's mild definition additionally requires PGA (DGD) <= 2.
  { rule: 'S1', param: 'pgaMax', value: 2, source: 'TR2025', location: 'p.5 [PDF p.11]' },

  // S3: upgrade criteria (mild scores, but moderate-to-severe disease).
  // TR2025 lists eight; EG2025 (2011 consensus) lists six, without
  // palms/soles and arthritis.
  {
    rule: 'S3',
    param: 'features',
    value: ['visibleAreas', 'severeScalp', 'genital', 'palmsSoles', 'itchPainBurning', 'recalcitrantPlaques', 'jointSymptoms'],
    source: 'TR2025',
    location: 'p.5 [PDF p.11]',
  },
  { rule: 'S3', param: 'nailsAtLeast', value: 2, source: 'TR2025', location: 'p.5 [PDF p.11]' },

  // I1: systemic therapy candidate (IPC 2019). The BSA criterion is the one
  // real disagreement between the sources: TR2025 says ">= 10", EG2025
  // quotes the IPC statement as "> 10%".
  { rule: 'I1', param: 'bsaAtLeast', value: 10, source: 'TR2025', location: 'p.5 [PDF p.11]' },
  { rule: 'I1', param: 'bsaAbove', value: 10, source: 'EG2025', location: 'p.23-24' },
  {
    rule: 'I1',
    param: 'features',
    value: ['visibleAreas', 'palmsSoles', 'severeScalp', 'genital', 'topicalFailure'],
    source: 'TR2025',
    location: 'p.5 [PDF p.11]',
  },
  { rule: 'I1', param: 'nailsAtLeast', value: 1, source: 'TR2025', location: 'p.5 [PDF p.11]' },

  // B1: biologic eligibility assessment (TR2025 p.42): condition A AND condition B.
  {
    rule: 'B1',
    param: 'featuresA',
    value: ['rapidWorsening', 'visibleAreas', 'palmsSoles', 'genital', 'erythroderma', 'generalisedPustular', 'jointSymptoms'],
    source: 'TR2025',
    location: 'p.42 [PDF p.48]',
  },
  {
    rule: 'B1',
    param: 'featuresB',
    value: ['conventionalSystemicFailure', 'relapseWithin3Months'],
    source: 'TR2025',
    location: 'p.42 [PDF p.48]',
  },

  // P1: psoriatic arthritis assessment flag (NICE CG153 1.2.2.1).
  { rule: 'P1', param: 'trigger', value: ['jointSymptoms'], source: 'NICE CG153', location: '1.2.2.1' },
];

// Human-readable rule names, used in the panel, the Jira comment and the
// Rovo/MCP output. Kept separate from the parameter rows because a name is
// not something an organisation should need to edit to change behaviour.
export const RULE_NAMES = {
  U1: 'Same-day referral: generalised pustular psoriasis or erythroderma',
  U2: 'Child or young person: refer at presentation',
  R1: 'Dermatology referral indicated',
  S1: 'Mild plaque psoriasis',
  S2: 'Moderate-to-severe by scores (PASI/BSA and DLQI)',
  S3: 'Moderate-to-severe by upgrade criteria',
  S4: 'Severity scores fit neither definition',
  I1: 'Systemic therapy candidate (IPC criteria)',
  B1: 'Biologic eligibility assessment indicated',
  P1: 'Psoriatic arthritis assessment indicated',
};

// Every structured referral field the engine understands, with a label for
// the UI. `kind` tells the form which input to render.
export const REFERRAL_FIELDS = [
  { key: 'age', label: 'Age (years)', kind: 'number' },
  { key: 'pasi', label: 'PASI (0-72)', kind: 'number' },
  { key: 'bsa', label: 'BSA (%)', kind: 'number' },
  { key: 'dlqi', label: 'DLQI (0-30)', kind: 'number' },
  { key: 'pga', label: 'PGA (0-6)', kind: 'number' },
  { key: 'nailsAffected', label: 'Nails with onycholysis / onychodystrophy', kind: 'number' },
  { key: 'generalisedPustular', label: 'Generalised pustular psoriasis', kind: 'bool' },
  { key: 'erythroderma', label: 'Erythroderma', kind: 'bool' },
  { key: 'visibleAreas', label: 'Major involvement of visible areas (incl. face)', kind: 'bool' },
  { key: 'severeScalp', label: 'Severe scalp involvement', kind: 'bool' },
  { key: 'genital', label: 'Genital involvement', kind: 'bool' },
  { key: 'palmsSoles', label: 'Palms / soles involvement', kind: 'bool' },
  { key: 'itchPainBurning', label: 'Itch, pain or burning', kind: 'bool' },
  { key: 'recalcitrantPlaques', label: 'Recalcitrant plaques', kind: 'bool' },
  { key: 'jointSymptoms', label: 'Joint symptoms / arthritis', kind: 'bool' },
  { key: 'topicalFailure', label: 'Not controlled with topical treatment', kind: 'bool' },
  { key: 'conventionalSystemicFailure', label: 'Conventional systemic therapy failed / contraindicated / not tolerated', kind: 'bool' },
  { key: 'relapseWithin3Months', label: 'Relapse within 3 months of stopping treatment', kind: 'bool' },
  { key: 'rapidWorsening', label: 'Rapid worsening', kind: 'bool' },
  { key: 'diagnosticUncertainty', label: 'Diagnostic uncertainty', kind: 'bool' },
  { key: 'nailMajorImpact', label: 'Nail disease with major functional / cosmetic impact', kind: 'bool' },
  { key: 'majorWellbeingImpact', label: 'Major impact on physical, psychological or social wellbeing', kind: 'bool' },
];
