// Sentriage eval runner.
//
//   npm run eval
//
// Runs three suites and writes eval/report.md:
//   1. Specification conformance: engine output vs expectations written
//      from docs/CRITERIA.md (eval/spec-cases.mjs).
//   2. Rules page parsing: the Confluence table reader, including invalid
//      pages that must be rejected as a whole.
//   3. Text prefill: which numbers are (and are not) suggested from text.
// It also writes eval/clinician-review.csv: realistic vignettes with
// Sentriage's output and an empty column for a clinician's own urgency,
// and reports agreement for any rows a clinician has filled in.
//
// Exit code is non-zero if any suite case fails.

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { evaluateReferral } from '../src/engine/evaluate.js';
import { DEFAULT_RULE_ROWS } from '../src/engine/defaultRules.js';
import { parseRulesPage, renderRulesTable, renderPriorityTable } from '../src/engine/parseRulesPage.js';
import { suggestNumericFields } from '../src/engine/extract.js';
import { SPEC_CASES, RULESET_CASES } from './spec-cases.mjs';
import { VIGNETTES } from './clinician-vignettes.mjs';

const here = dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// 1. Specification conformance
// ---------------------------------------------------------------------------

function checkExpectations(assessment, expect) {
  const problems = [];
  const outcome = (id) => assessment.rules.find((r) => r.id === id)?.outcome;
  for (const key of ['urgency', 'severity', 'confirmedTier']) {
    if (key in expect && assessment[key] !== expect[key]) problems.push(`${key}: expected ${expect[key]}, got ${assessment[key]}`);
  }
  for (const [id, want] of Object.entries(expect.rules || {})) {
    if (outcome(id) !== want) problems.push(`rule ${id}: expected ${want}, got ${outcome(id)}`);
  }
  const flagTypes = assessment.flags.map((f) => f.type);
  for (const f of expect.flags || []) if (!flagTypes.includes(f)) problems.push(`missing flag ${f}`);
  for (const f of expect.noFlags || []) if (flagTypes.includes(f)) problems.push(`unexpected flag ${f}`);
  const missing = assessment.missingFields.map((m) => m.key);
  for (const m of expect.missingIncludes || []) if (!missing.includes(m)) problems.push(`expected missing field ${m}`);
  if (expect.missingEmpty && missing.length > 0) problems.push(`expected no missing fields, got ${missing.join(', ')}`);
  if (expect.couldEscalateTo && JSON.stringify(assessment.couldEscalateTo) !== JSON.stringify(expect.couldEscalateTo)) {
    problems.push(`couldEscalateTo: expected ${expect.couldEscalateTo.join(',')}, got ${assessment.couldEscalateTo.join(',')}`);
  }
  return problems;
}

function rowsFor(c) {
  let rows = DEFAULT_RULE_ROWS.map((r) => ({ ...r }));
  if (c.replaceParam) {
    rows = rows.map((r) => (r.rule === c.replaceParam.rule && r.param === c.replaceParam.param ? { ...r, value: c.replaceParam.value } : r));
  }
  return [...rows, ...(c.addRows || [])];
}

const specResults = [...SPEC_CASES, ...RULESET_CASES].map((c) => {
  const assessment = evaluateReferral(c.referral, rowsFor(c));
  return { ...c, assessment, problems: checkExpectations(assessment, c.expect) };
});

// ---------------------------------------------------------------------------
// 2. Rules page parsing
// ---------------------------------------------------------------------------

const goodPage = `<p>Intro</p>${renderRulesTable(DEFAULT_RULE_ROWS)}<h2>Priority</h2>${renderPriorityTable({ SAME_DAY: 'Highest', PRIORITY: 'High' })}`;
// What Confluence's editor does to tables: wraps cells in <p>, bolds headers, adds attributes.
const editorPage = goodPage
  .replace(/<td>/g, '<td class="confluenceTd"><p>')
  .replace(/<\/td>/g, '</p></td>')
  .replace(/<th>(.*?)<\/th>/g, '<th class="confluenceTh"><p><strong>$1</strong></p></th>');

const PARSER_CASES = [
  { id: 'roundtrip', html: goodPage, expectValid: true, check: (r) => JSON.stringify(r.rows) === JSON.stringify(DEFAULT_RULE_ROWS) && r.priorityMapping.SAME_DAY === 'Highest' },
  { id: 'editor-markup', html: editorPage, expectValid: true, check: (r) => r.rows.length === DEFAULT_RULE_ROWS.length },
  { id: 'misspelt-field', html: goodPage.replace('erythroderma</td>', 'erythrodrma</td>'), expectValid: false },
  { id: 'non-numeric-threshold', html: goodPage.replace('<td>18</td>', '<td>eighteen</td>'), expectValid: false },
  { id: 'missing-comparator', html: goodPage.replace('<td>ageBelow</td>', '<td>age</td>'), expectValid: false },
  { id: 'unknown-rule', html: goodPage.replace('<td>P1</td>', '<td>P9</td>'), expectValid: false },
  { id: 'same-day-rule-deleted', html: goodPage.replace(/<tr><td>U1<\/td>[\s\S]*?<\/tr>/, ''), expectValid: false },
  { id: 'row-without-source', html: goodPage.replace('<td>NICE CG153</td><td>1.2.1.12</td>', '<td></td><td>1.2.1.12</td>'), expectValid: false },
  { id: 'bad-priority-urgency', html: goodPage.replace('<td>SAME_DAY</td><td>Highest</td>', '<td>URGENT</td><td>Highest</td>'), expectValid: false },
  { id: 'no-table', html: '<p>Nothing here</p>', expectValid: false },
  { id: 'two-rules-tables', html: goodPage + renderRulesTable(DEFAULT_RULE_ROWS), expectValid: false },
];

const parserResults = PARSER_CASES.map((c) => {
  const r = parseRulesPage(c.html);
  const valid = r.errors.length === 0;
  const ok = valid === c.expectValid && (!valid || !c.check || c.check(r)) && (valid || r.rows === null);
  return { id: c.id, ok, valid, errors: r.errors };
});

// ---------------------------------------------------------------------------
// 3. Text prefill
// ---------------------------------------------------------------------------

const EXTRACT_CASES = [
  { id: 'english-full', text: 'A 34-year-old man. PASI 12.4, BSA 15%, DLQI: 14, PGA 3. Onycholysis in 3 fingernails.', expect: { age: 34, pasi: 12.4, bsa: 15, dlqi: 14, pga: 3, nailsAffected: 3 } },
  { id: 'turkish', text: '45 yaşında kadın, PAŞİ 8, VYA %6, DYKİ 12, 4 tırnakta onikoliz.', expect: { age: 45, pasi: 8, bsa: 6, dlqi: 12, nailsAffected: 4 } },
  { id: 'percent-of-bsa', text: 'Plaques over 20% of body surface area.', expect: { bsa: 20 } },
  { id: 'out-of-range-dropped', text: 'PASI 120 (typo), DLQI 45', expect: {} },
  { id: 'unlabelled-numbers-ignored', text: 'Seen 3 times, 2 children, compass 12, room 10.', expect: {} },
  { id: 'no-yes-no-inference', text: 'No erythroderma. Pustules absent. Joint pain present.', expect: {} },
];

const extractResults = EXTRACT_CASES.map((c) => {
  const got = Object.fromEntries(suggestNumericFields(c.text).map((s) => [s.field, s.value]));
  const ok = JSON.stringify(Object.keys(got).sort().map((k) => [k, got[k]])) === JSON.stringify(Object.keys(c.expect).sort().map((k) => [k, c.expect[k]]));
  return { id: c.id, ok, got, expected: c.expect };
});

// ---------------------------------------------------------------------------
// Clinician review sheet
// ---------------------------------------------------------------------------

const csvPath = join(here, 'clinician-review.csv');
const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

// Minimal RFC 4180 CSV reader: quoted fields, doubled quotes inside them,
// and commas/newlines inside quotes. Clinicians will write notes like
// 'agree, "classic" erythroderma', which a naive split would corrupt.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    if (row.some((c) => c !== '')) rows.push(row);
  }
  return rows;
}

// Keep any clinician answers already entered in an existing sheet.
const existing = {};
if (existsSync(csvPath)) {
  const [header, ...body] = parseCsv(readFileSync(csvPath, 'utf8'));
  const col = (name) => header.indexOf(name);
  for (const cells of body) {
    existing[cells[col('id')]] = { clinicianUrgency: cells[col('clinician_urgency')], clinicianNotes: cells[col('clinician_notes')] };
  }
}

const vignetteRows = VIGNETTES.map((v) => {
  const a = evaluateReferral(v.referral, DEFAULT_RULE_ROWS);
  const prior = existing[v.id] || {};
  return {
    id: v.id,
    vignette: v.text,
    sentriageUrgency: a.urgency,
    sentriageRules: a.rules.filter((r) => r.outcome === true).map((r) => r.id).join(' ') + (a.flags.length ? ` | flags: ${a.flags.map((f) => f.type).join(' ')}` : ''),
    clinicianUrgency: prior.clinicianUrgency || '',
    clinicianNotes: prior.clinicianNotes || '',
  };
});

writeFileSync(
  csvPath,
  ['id,vignette,sentriage_urgency,sentriage_rules,clinician_urgency,clinician_notes', ...vignetteRows.map((r) => [r.id, r.vignette, r.sentriageUrgency, r.sentriageRules, r.clinicianUrgency, r.clinicianNotes].map(csvEscape).join(','))].join('\n') + '\n'
);

const labelled = vignetteRows.filter((r) => r.clinicianUrgency);
const agree = labelled.filter((r) => r.clinicianUrgency.trim().toUpperCase() === r.sentriageUrgency);

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

const specFails = specResults.filter((r) => r.problems.length > 0);
const parserFails = parserResults.filter((r) => !r.ok);
const extractFails = extractResults.filter((r) => !r.ok);

const lines = [];
lines.push('# Sentriage eval report', '');
lines.push('Generated by `npm run eval` (eval/run-eval.mjs).', '');
lines.push('## What this measures', '');
lines.push('- **Specification conformance**: whether the engine does exactly what docs/CRITERIA.md says, at every threshold boundary, with unknown data, and where sources disagree. Expectations were written from the catalogue and its sources, by the same developer who wrote the engine, so this proves faithful implementation of the catalogue, not clinical validity.');
lines.push('- **Clinical agreement** needs a clinician: eval/clinician-review.csv lists realistic vignettes with Sentriage\'s output and an empty column for a clinician\'s own urgency. Agreement is reported below only for rows a clinician has filled in.', '');
lines.push('## Results', '');
lines.push('| Suite | Passed |');
lines.push('|---|---|');
lines.push(`| Specification conformance | ${specResults.length - specFails.length} / ${specResults.length} |`);
lines.push(`| Rules page parsing | ${parserResults.length - parserFails.length} / ${parserResults.length} |`);
lines.push(`| Text prefill | ${extractResults.length - extractFails.length} / ${extractResults.length} |`);
lines.push(`| Clinician agreement | ${labelled.length === 0 ? 'not yet labelled' : `${agree.length} / ${labelled.length}`} |`);
lines.push('');

lines.push('## Specification cases', '');
lines.push('| Case | Rule | Result | Urgency | Severity |');
lines.push('|---|---|---|---|---|');
for (const r of specResults) {
  lines.push(`| ${r.id} | ${r.rule} | ${r.problems.length ? 'FAIL: ' + r.problems.join('; ') : 'pass'} | ${r.assessment.urgency} | ${r.assessment.severity} |`);
}
lines.push('');
lines.push('## Rules page parsing cases', '');
for (const r of parserResults) lines.push(`- ${r.ok ? 'pass' : 'FAIL'}: ${r.id} (${r.valid ? 'accepted' : `rejected: ${r.errors[0]}`})`);
lines.push('');
lines.push('## Text prefill cases', '');
for (const r of extractResults) lines.push(`- ${r.ok ? 'pass' : 'FAIL'}: ${r.id} → ${JSON.stringify(r.got)}`);
lines.push('');

writeFileSync(join(here, 'report.md'), lines.join('\n'));

// ---- Console ----
console.log(`Specification conformance: ${specResults.length - specFails.length}/${specResults.length}`);
for (const f of specFails) console.log(`  FAIL ${f.id}: ${f.problems.join('; ')}`);
console.log(`Rules page parsing:        ${parserResults.length - parserFails.length}/${parserResults.length}`);
for (const f of parserFails) console.log(`  FAIL ${f.id}: valid=${f.valid} ${f.errors.join(' | ')}`);
console.log(`Text prefill:              ${extractResults.length - extractFails.length}/${extractResults.length}`);
for (const f of extractFails) console.log(`  FAIL ${f.id}: got ${JSON.stringify(f.got)}, expected ${JSON.stringify(f.expected)}`);
console.log(`Clinician agreement:       ${labelled.length === 0 ? 'not yet labelled' : `${agree.length}/${labelled.length}`}`);
console.log('Wrote eval/report.md and eval/clinician-review.csv');

process.exitCode = specFails.length + parserFails.length + extractFails.length > 0 ? 1 : 0;
