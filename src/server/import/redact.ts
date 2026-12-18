/**
 * Privacy for the AI imports. Before a sheet is shown to the AI, every personal cell (a learner's name, LRN, sex and date of birth,
 * and the names of the adviser, principal or teacher) is replaced with a placeholder such as @NAME3@.
 * The AI still sees the layout, the labels, the subjects and the grades, which is all it needs.
 * It answers using the placeholders, and `restore` puts the real text back from the original sheet, so the real values only ever
 * go from the file to the code (never to the AI), and the existing "is this written in the sheet?" checks run on the original text.
 */
import type { Grid } from '@/server/import/extract';

type Kind = 'NAME' | 'LRN' | 'DATE' | 'STAFF';

export interface Redacted {
  /** A copy of the sheet that is safe to show to the AI. */
  grid: Grid;
  /** Puts the real text back wherever the answer used a placeholder (objects, arrays and strings). */
  restore: <T>(value: T) => T;
  /** The real texts that were hidden (used by the tests). */
  hidden: string[];
}

const HAS_TOKEN = /@(?:NAME|LRN|DATE|STAFF)\d+@/;
const TOKEN_ALL = /@(?:NAME|LRN|DATE|STAFF)\d+@/g;
const WHOLE_TOKEN = /^@(?:NAME|LRN|DATE|STAFF)\d+@$/;

const text = (c: unknown) => String(c ?? '').trim();
const LRN = /^\d{10,13}(\.0+)?$/;
const DATE = /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})$/;
// "LAST, FIRST MIDDLE" (the Philippine way of writing a person's name), a name with an honorific, or a name followed by a degree.
const COMMA_NAME = /^[A-ZÑ][A-Za-zÑñ'.\-]+(?:\s+[A-Za-zÑñ'.\-]+)*,\s*[A-ZÑ][A-Za-zÑñ'.\- ]+$/;
const HONORIFIC = /^(?:mr|mrs|ms|miss|dr|prof|engr|atty|sir|madam|ma'am)\.?\s+\S/i;
const DEGREE = /\b(?:ph\.?\s?d|ed\.?\s?d|ma\.?\s?ed|dpa|mpa)\b/i;
const NOT_A_NAME = /school|grade|department|republic|region|division|semester|year|class|section|strand|track|record|report|name|sheet|quarter|subject|learner|student|adviser|advisor|principal|signature|printed|date/i;
const STOP_WORDS = /\b(?:and|in|of|the|to|for|at|on|with|ng|sa|by|or)\b/i; // words a person's name does not have (but a subject or a caption does)
const ID_CODE = /^(?=.*\d)[A-Za-z0-9]+(?:[-/][A-Za-z0-9]+){1,3}$/; // a student number such as 04-2425-041754
/** "LAST, FIRST MIDDLE": a comma name that is not a caption or a subject ("Understanding Culture, Society and Politics"). */
const personComma = (s: string) => COMMA_NAME.test(s) && !NOT_A_NAME.test(s) && !STOP_WORDS.test(s);
const SEX_OR_STATUS = /^(?:male|female|lalaki|babae|passed|failed|remarks?|n\/a|none)$/i;

/** Labels (with a colon) that are followed by a learner's own value. */
const LEARNER_LABELS: [RegExp, Kind, boolean][] = [ // [label, kind, may also be replaced elsewhere in the sheet]
  [/^(?:learner'?s?\s*)?(?:last|family|sur)\s*name\b/i, 'NAME', true],
  [/^(?:learner'?s?\s*)?first\s*name\b/i, 'NAME', true],
  [/^(?:learner'?s?\s*)?middle\s*name\b/i, 'NAME', true],
  [/^(?:name\s+of\s+)?(?:learner|student|pupil)(?:'?s)?(?:\s*name)?$/i, 'NAME', true],
  [/^lrn\b|^learner\s*reference\s*(?:no|number)/i, 'LRN', true],
  [/^(?:date\s*of\s*birth|birth\s*date|birthday|dob)\b/i, 'DATE', false],
  [/^date\s*of\s*shs\s*admission\b/i, 'DATE', false],
  [/^(?:sex|gender)\b/i, 'NAME', false]
];
/** Labels (with a colon) that are followed by a staff member's name. */
const STAFF_LABEL = /^(?:class\s*)?(?:adviser|advisor|teacher|homeroom\s*teacher)(?:\s*name)?$|^(?:school\s*)?(?:principal|head|head\s*teacher)(?:\s*name)?$|^school\s*head$|^(?:prepared|checked|noted|certified|approved|verified)\s*by$|^name\s*of\s*teacher(?:\s*\/\s*adviser)?$/i;
/** Captions printed under a name ("Signature of Adviser over Printed Name", or just "Adviser"). */
const CAPTION = /signature\s*of\s*.{0,60}printed\s*name|^(?:class\s*)?(?:adviser|advisor|teacher|principal|school\s*head|head\s*teacher)$/i;

const letters = (s: string) => /[A-Za-zÑñ]{2,}/.test(s);
const looksLikeName = (s: string) => {
  const words = s.split(/\s+/).filter(Boolean);
  return s.length <= 70 && /^[A-Za-zÑñ.'\-, ]+$/.test(s) && words.length >= 2 && words.length <= 7 && !NOT_A_NAME.test(s);
};

export function redactGrid(source: Grid, opts: { rows?: number; learnerRows?: boolean } = {}): Redacted {
  const limit = Math.min(opts.rows ?? Infinity, source.rows.length);
  const vault = new Map<string, string>(); // placeholder -> real text
  const byText = new Map<string, string>(); // kind|text -> placeholder (the same text always gets the same placeholder)
  const local = new Set<string>(); // placeholders whose text must not be replaced elsewhere (a sex, a date)
  const counters: Record<Kind, number> = { NAME: 0, LRN: 0, DATE: 0, STAFF: 0 };
  const rows = source.rows.map((r, i) => (i < limit ? [...r] : r));

  const tokenFor = (real: string, kind: Kind, everywhere = true): string => {
    const key = `${kind}|${real.toLowerCase()}`;
    const known = byText.get(key);
    if (known) return known;
    counters[kind] += 1;
    const token = `@${kind}${counters[kind]}@`;
    vault.set(token, real);
    byText.set(key, token);
    if (!everywhere) local.add(token);
    return token;
  };
  const mask = (r: number, c: number, kind: Kind, everywhere = true) => {
    const real = text(rows[r][c]);
    if (!real || HAS_TOKEN.test(real)) return;
    rows[r][c] = tokenFor(real, kind, everywhere);
  };

  // 1. Labelled cells ("LAST NAME:" then the value, or "LRN: 1176..." in one cell, or "Adviser: MS. GALLO").
  for (let r = 0; r < limit; r += 1) {
    for (let c = 0; c < rows[r].length; c += 1) {
      const t = text(rows[r][c]);
      if (!t) continue;
      const colon = /^([^:]{2,45}):\s*(.*)$/.exec(t);
      if (!colon) continue;
      const label = colon[1].trim();
      const learner = LEARNER_LABELS.find(([re]) => re.test(label));
      const staff = STAFF_LABEL.test(label);
      if (!learner && !staff) continue;
      const kind: Kind = learner ? learner[1] : 'STAFF';
      const everywhere = learner ? learner[2] : true;
      if (colon[2].trim()) { // the value is in the same cell
        rows[r][c] = `${colon[1]}: ${HAS_TOKEN.test(colon[2]) ? colon[2] : tokenFor(colon[2].trim(), kind, everywhere)}`;
        continue;
      }
      for (let k = c + 1; k < rows[r].length; k += 1) { // else the next non-empty cell that is not itself a label
        const v = text(rows[r][k]);
        if (!v) continue;
        if (!v.endsWith(':')) mask(r, k, kind, everywhere);
        break;
      }
    }
  }

  // 2. A name written above its caption ("Signature of Adviser over Printed Name", or "Adviser" under the name).
  for (let r = 1; r < limit; r += 1) {
    for (let c = 0; c < rows[r].length; c += 1) {
      const t = text(rows[r][c]);
      if (!t || !CAPTION.test(t)) continue;
      for (let up = r - 1; up >= Math.max(0, r - 2); up -= 1) {
        const at = [c, c - 1, c + 1].find((k) => {
          if (k < 0 || k >= rows[up].length) return false;
          const above = text(rows[up][k]);
          return above !== '' && !HAS_TOKEN.test(above) && !CAPTION.test(above) && !above.endsWith(':') && (looksLikeName(above) || DEGREE.test(above) || personComma(above));
        });
        if (at !== undefined) { mask(up, at, 'STAFF'); break; }
      }
    }
  }

  // 3. Learner rows of a gradebook: an LRN, a "LAST, FIRST" name, or a row of grades with a name beside them.
  //    (Not for an SF10 form: its rows hold subject names, which the AI needs.)
  if (opts.learnerRows !== false) {
    for (let r = 0; r < limit; r += 1) {
      const row = rows[r];
      const hasLrn = row.some((c) => LRN.test(text(c)));
      const hasComma = row.some((c) => personComma(text(c)));
      const grades = row.filter((c) => { const n = Number(text(c)); return text(c) !== '' && Number.isFinite(n) && n >= 50 && n <= 100; }).length;
      if (!hasLrn && !hasComma && grades < 3) continue;
      for (let c = 0; c < row.length; c += 1) {
        const t = text(row[c]);
        if (!t || HAS_TOKEN.test(t)) continue;
        if (DATE.test(t)) mask(r, c, 'DATE', false);
        else if (LRN.test(t) || (ID_CODE.test(t) && t.length >= 6)) mask(r, c, 'LRN');
        else if (personComma(t) || (letters(t) && t.length >= 3 && !SEX_OR_STATUS.test(t) && Number.isNaN(Number(t)))) mask(r, c, 'NAME', personComma(t));
      }
    }
  }

  // 4. People written anywhere else: "DR. JUAN CRUZ", "BERNARDO S. ALMERIA, PhD, SHS PRINCIPAL", "DELA CRUZ, JUAN".
  for (let r = 0; r < limit; r += 1) {
    for (let c = 0; c < rows[r].length; c += 1) {
      const t = text(rows[r][c]);
      if (!t || HAS_TOKEN.test(t)) continue;
      if (personComma(t) || HONORIFIC.test(t) || (DEGREE.test(t) && t.length < 100 && /[A-Z]{3}/.test(t))) mask(r, c, 'STAFF');
      else if (LRN.test(t)) mask(r, c, 'LRN');
    }
  }

  // 5. The same words written elsewhere (a name repeated in a page header, "PRINCESS FIONA" inside "CULLO, PRINCESS FIONA MARCIAL").
  const everywhere = [...vault.entries()].filter(([token, real]) => !local.has(token) && real.length >= 4)
    .sort((a, b) => b[1].length - a[1].length)
    .map(([token, real]) => [token, new RegExp(`(?<![A-Za-zÑñ0-9])${real.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-zÑñ0-9])`, 'gi')] as const);
  const scrub = (s: string) => everywhere.reduce((acc, [token, pattern]) => acc.replace(pattern, token), s);
  if (everywhere.length) {
    for (let r = 0; r < limit; r += 1) {
      for (let c = 0; c < rows[r].length; c += 1) {
        const t = text(rows[r][c]);
        if (!t || WHOLE_TOKEN.test(t)) continue;
        const next = scrub(t);
        if (next !== t) rows[r][c] = next;
      }
    }
  }
  // The name of the sheet (a workbook often names each sheet after its learner).
  const sheet = personComma(source.sheet) || DEGREE.test(source.sheet) ? 'Sheet' : scrub(source.sheet);

  const restore = <T,>(value: T): T => {
    const walk = (v: unknown): unknown => {
      if (typeof v === 'string') return v.replace(TOKEN_ALL, (m) => vault.get(m) ?? m);
      if (Array.isArray(v)) return v.map(walk);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]));
      return v;
    };
    return walk(value) as T;
  };

  return { grid: { ...source, rows, sheet }, restore, hidden: [...vault.values()] };
}
