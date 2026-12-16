// Parses the "Sentriage Triage Rules" Confluence page into parameter rows
// for evaluate.js, and validates them.
//
// The page holds one table with these columns (header row required, column
// order free, matching is case-insensitive):
//
//   | Rule | Parameter | Value | Source | Location |
//
//   Rule       rule ID from docs/CRITERIA.md (U1, U2, R1, S1, S2, S3, I1, B1, P1)
//   Parameter  e.g. pasiAbove, bsaAtLeast, features, trigger
//   Value      a number, or a comma-separated list of referral field names
//   Source     e.g. NICE CG153, TR2025, EG2025, or your organisation's name
//   Location   section or page in that source, e.g. 1.2.1.11 or p.5
//
// Validation is all-or-nothing on purpose. If any row is invalid, or a
// required parameter is missing, NO rows from the page are used: a
// half-read rule set could silently drop the same-day referral rule, which
// is worse than falling back to the built-in verified rules and saying so.
//
// No dependencies: Forge functions don't ship a DOM parser, and the table
// structure is simple enough for a small, well-commented regex reader.

import { REFERRAL_FIELDS } from './defaultRules.js';

const BOOLEAN_FIELDS = new Set(REFERRAL_FIELDS.filter((f) => f.kind === 'bool').map((f) => f.key));

// Which parameter "dimensions" each rule accepts, and which are required.
// Numeric dimensions take a comparator suffix (Above, AtLeast, Below, Max);
// list dimensions take boolean field names.
const RULE_SCHEMA = {
  U1: { numeric: [], lists: ['trigger'], required: ['trigger'] },
  U2: { numeric: ['age'], lists: [], required: ['age'] },
  R1: { numeric: ['bsa'], lists: ['features'], required: ['bsa', 'features'] },
  S1: { numeric: ['pga'], lists: [], required: [] },
  S2: { numeric: ['pasi', 'bsa', 'dlqi'], lists: [], required: ['pasi', 'bsa', 'dlqi'] },
  S3: { numeric: ['nails'], lists: ['features'], required: ['features', 'nails'] },
  I1: { numeric: ['bsa', 'nails'], lists: ['features'], required: ['bsa', 'features', 'nails'] },
  B1: { numeric: [], lists: ['featuresA', 'featuresB'], required: ['featuresA', 'featuresB'] },
  P1: { numeric: [], lists: ['trigger'], required: ['trigger'] },
};

// Every rule except S1 (whose only parameter, the PGA limit, is TR2025-only
// and optional) must be present for the page to be usable.
const REQUIRED_RULES = Object.keys(RULE_SCHEMA).filter((id) => RULE_SCHEMA[id].required.length > 0);

const COMPARATOR_SUFFIXES = ['Above', 'AtLeast', 'Below', 'Max'];

// Minimal HTML entity decoding for the entities Confluence's storage
// format actually emits in table cells.
function decodeEntities(text) {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&ge;/g, '≥')
    .replace(/&le;/g, '≤')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&');
}

function cellText(html) {
  // Block-level tags become spaces so "<p>a</p><p>b</p>" doesn't read "ab".
  return decodeEntities(html.replace(/<\/(p|div|li)>/gi, ' ').replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

// Splits storage-format HTML into rows of cell texts. Handles <th> and
// <td>, attributes on any tag, and nested inline markup inside cells.
export function extractTableRows(storageHtml) {
  const rows = [];
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  const cellRe = /<t([hd])\b[^>]*>([\s\S]*?)<\/t\1>/gi;
  let rowMatch;
  while ((rowMatch = rowRe.exec(storageHtml)) !== null) {
    const cells = [];
    let cellMatch;
    cellRe.lastIndex = 0;
    while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
      cells.push(cellText(cellMatch[2]));
    }
    if (cells.length > 0) rows.push(cells);
  }
  return rows;
}

function splitParam(param) {
  for (const suffix of COMPARATOR_SUFFIXES) {
    if (param.endsWith(suffix) && param.length > suffix.length) {
      return { dimension: param.slice(0, -suffix.length), comparator: suffix };
    }
  }
  return { dimension: param, comparator: null };
}

/**
 * @param {string} storageHtml  the page body in Confluence storage format
 * @returns {{ rows: Array|null, errors: string[] }}
 *   rows is null whenever errors is non-empty.
 */
export function parseRulesPage(storageHtml) {
  const errors = [];
  const table = extractTableRows(storageHtml || '');
  if (table.length === 0) {
    return { rows: null, errors: ['No table found on the rules page.'] };
  }

  // Locate columns from the header row.
  const header = table[0].map((h) => h.toLowerCase());
  const col = {};
  for (const name of ['rule', 'parameter', 'value', 'source', 'location']) {
    const idx = header.indexOf(name);
    if (idx === -1) errors.push(`Header row is missing the "${name}" column.`);
    col[name] = idx;
  }
  if (errors.length > 0) return { rows: null, errors };

  const rows = [];
  table.slice(1).forEach((cells, i) => {
    const line = i + 2; // 1-based, counting the header row
    const get = (name) => (cells[col[name]] || '').trim();
    const rule = get('rule').toUpperCase();
    const param = get('parameter');
    const rawValue = get('value');
    const source = get('source');
    const location = get('location');

    // Fully empty rows (e.g. a trailing blank row added in the editor) are ignored.
    if (!rule && !param && !rawValue && !source && !location) return;

    const schema = RULE_SCHEMA[rule];
    if (!schema) {
      errors.push(`Row ${line}: unknown rule "${rule}".`);
      return;
    }
    if (!source) errors.push(`Row ${line}: every row needs a Source, so results can cite it.`);
    if (!location) errors.push(`Row ${line}: every row needs a Location (section or page).`);

    const { dimension, comparator } = splitParam(param);
    if (schema.numeric.includes(dimension)) {
      if (!comparator) {
        errors.push(`Row ${line}: "${param}" needs a comparator suffix (${COMPARATOR_SUFFIXES.join(', ')}).`);
        return;
      }
      const value = Number(rawValue);
      if (rawValue === '' || Number.isNaN(value)) {
        errors.push(`Row ${line}: value for ${rule} ${param} must be a number, got "${rawValue}".`);
        return;
      }
      rows.push({ rule, param, value, source, location });
    } else if (schema.lists.includes(dimension) && !comparator) {
      const fields = rawValue.split(',').map((s) => s.trim()).filter(Boolean);
      const unknown = fields.filter((f) => !BOOLEAN_FIELDS.has(f));
      if (fields.length === 0) errors.push(`Row ${line}: ${rule} ${param} needs at least one field name.`);
      if (unknown.length > 0) errors.push(`Row ${line}: unknown field name(s) ${unknown.map((u) => `"${u}"`).join(', ')}.`);
      if (fields.length > 0 && unknown.length === 0) rows.push({ rule, param, value: fields, source, location });
    } else {
      errors.push(`Row ${line}: "${param}" is not a parameter of rule ${rule}.`);
    }
  });

  // Every required rule and parameter must be covered by at least one row.
  for (const ruleId of REQUIRED_RULES) {
    const present = new Set(rows.filter((r) => r.rule === ruleId).map((r) => splitParam(r.param).dimension));
    for (const dim of RULE_SCHEMA[ruleId].required) {
      if (!present.has(dim)) errors.push(`Rule ${ruleId} is missing its "${dim}" parameter.`);
    }
  }

  return errors.length > 0 ? { rows: null, errors } : { rows, errors: [] };
}

// Renders parameter rows as a Confluence storage-format table. Used to
// create the initial rules page from the built-in defaults, so the page an
// organisation starts editing is exactly the verified rule set.
export function renderRulesTable(rows) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const head = '<tr><th>Rule</th><th>Parameter</th><th>Value</th><th>Source</th><th>Location</th></tr>';
  const body = rows
    .map((r) => {
      const value = Array.isArray(r.value) ? r.value.join(', ') : r.value;
      return `<tr><td>${esc(r.rule)}</td><td>${esc(r.param)}</td><td>${esc(value)}</td><td>${esc(r.source)}</td><td>${esc(r.location)}</td></tr>`;
    })
    .join('');
  return `<table><tbody>${head}${body}</tbody></table>`;
}
