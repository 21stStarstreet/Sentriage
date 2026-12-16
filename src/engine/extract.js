// Suggests numeric referral values found in the issue's free text, to save
// the triager typing them. Deliberately narrow:
//
// - Only explicitly labelled numbers are extracted ("PASI 12", "DLQI: 14",
//   "BSA 15%", "34-year-old"). A bare number is never guessed at.
// - Yes/no findings (erythroderma, joint symptoms, ...) are NOT extracted.
//   Free text like "no erythroderma" or "erythroderma ruled out" is exactly
//   where keyword matching goes wrong, and a wrong "no" here could hide a
//   same-day referral. The triager answers those explicitly.
// - The result is only ever a suggestion. evaluate.js runs on values the
//   triager has saved, never on these directly.
//
// No dependencies, so the eval harness can test it with plain Node.

// Converts Atlassian Document Format (the JSON Jira uses for rich-text
// fields) into plain text. Accepts a plain string too, for older issues
// and for tests.
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(adfToText).join('');
  let text = node.type === 'text' ? node.text || '' : '';
  if (node.content) text += adfToText(node.content);
  // Paragraph-like blocks end with a newline so numbers in adjacent
  // paragraphs don't run together ("PASI 12" + "3 nails" != "PASI 123").
  if (['paragraph', 'heading', 'listItem', 'tableCell', 'hardBreak'].includes(node.type)) text += '\n';
  return text;
}

const NUM = '(\\d{1,3}(?:[.,]\\d+)?)';

// Word boundaries that understand non-ASCII letters. JavaScript's \b only
// treats [A-Za-z0-9_] as word characters, so "PAŞİ" or "DYKİ" (Turkish
// spellings used in TR2025) would never match /\bpaşi\b/.
const B = '(?<![\\p{L}\\d])';
const E = '(?![\\p{L}])';
// Turkish writes percentages with the sign first ("%6"), English after ("6%").
const PCT_NUM = `%?\\s*${NUM}\\s*%?`;

// Each pattern: field, regexes (first capture group = the number), and a
// plausible range. Values outside the range are dropped rather than
// clamped: "PASI 120" is a typo, not a PASI of 72.
const PATTERNS = [
  { field: 'pasi', range: [0, 72], res: [new RegExp(`${B}pa[sş][iİı]${E}(?:\\s+score)?\\s*(?:[:=]|of|is|was)?\\s*${NUM}`, 'iu')] },
  {
    field: 'bsa',
    range: [0, 100],
    res: [
      new RegExp(`${B}(?:bsa|vya)${E}\\s*(?:[:=]|of|is|was)?\\s*${PCT_NUM}`, 'iu'),
      new RegExp(`${NUM}\\s*%\\s*(?:of\\s+(?:the\\s+)?)?(?:body\\s+surface(?:\\s+area)?|bsa)`, 'iu'),
    ],
  },
  { field: 'dlqi', range: [0, 30], res: [new RegExp(`${B}(?:dlqi|dyk[iİı])${E}\\s*(?:[:=]|of|is|was)?\\s*${NUM}`, 'iu')] },
  { field: 'pga', range: [0, 6], res: [new RegExp(`${B}(?:s?pga|dgd)${E}\\s*(?:[:=]|of|is|was)?\\s*${NUM}`, 'iu')] },
  {
    field: 'age',
    range: [0, 120],
    res: [
      new RegExp(`${B}${NUM}[- ]?(?:year|yr)s?[- ]old${E}`, 'iu'),
      new RegExp(`${B}aged?\\s*[:=]?\\s*${NUM}${E}`, 'iu'),
      new RegExp(`${B}${NUM}\\s+ya[sş]ında${E}`, 'iu'),
    ],
  },
  {
    field: 'nailsAffected',
    range: [0, 20],
    res: [new RegExp(`${B}${NUM}\\s+(?:finger)?nails?${E}`, 'iu'), new RegExp(`${B}${NUM}\\s+t[iı]rnak`, 'iu')],
  },
];

/**
 * @param {string} text  plain text of the referral (summary + description)
 * @returns {Array<{field: string, value: number, snippet: string}>}
 */
export function suggestNumericFields(text) {
  const suggestions = [];
  for (const { field, range, res } of PATTERNS) {
    for (const re of res) {
      const m = re.exec(text || '');
      if (!m) continue;
      const value = Number(m[1].replace(',', '.'));
      if (Number.isNaN(value) || value < range[0] || value > range[1]) continue;
      suggestions.push({ field, value, snippet: m[0].trim() });
      break; // first matching pattern per field wins
    }
  }
  return suggestions;
}
