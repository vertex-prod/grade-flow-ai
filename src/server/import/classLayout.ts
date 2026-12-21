/**
 * Code-only reader for two-row-header SF9 class gradebooks:
 * top header row names subjects, months, and learner fields; second header row names Q1/Q2/Q3/Q4/Final and School Days/Days Present/Absent.
 * Returns null when the sheet does not match this layout so the caller can try the standard template reader.
 */
import { ALL_SUBJECTS, ATTENDANCE_MONTHS, type Subject } from '@/lib/domain/curriculum';
import { gradeColumnWarnings, learnerColumnWarnings } from '@/server/import/checks';
import { normGrade, normSy } from '@/server/import/details';
import type { Grid } from '@/server/import/extract';
import { applyMapping, headerLabels, type ImportResult, type ImportSchema, type Mapping } from '@/server/import/mapper';

type PeriodKey = 'q1' | 'q2' | 'q3' | 'q4' | 'final';
type AttKey = 'schoolDays' | 'present' | 'absent';

const STOP = new Set(['the', 'of', 'to', 'and', 'in', 'for', 'sa', 'ng', 'at', 'a', 'an', 'on', 'from', 'by', 'with', 'shs']);
const MONTH_NAMES: Record<string, string> = {
  january: 'jan', jan: 'jan', february: 'feb', feb: 'feb', march: 'mar', mar: 'mar',
  april: 'apr', apr: 'apr', june: 'jun', jun: 'jun', july: 'jul', jul: 'jul',
  august: 'aug', aug: 'aug', september: 'sep', sept: 'sep', sep: 'sep',
  october: 'oct', oct: 'oct', november: 'nov', nov: 'nov', december: 'dec', dec: 'dec'
};

const LEARNER_PATTERNS: [string, RegExp][] = [
  ['roll', /^(?:no\.?|roll(?:\s*no\.?)?|#|student\s*id|id)$/i],
  ['name', /^(?:learner'?s?\s*name|student\s*name|full\s*name|name)$/i],
  ['middleName', /^middle\s*name$/i],
  ['lrn', /^(?:lrn|learner'?s?\s*reference\s*(?:no\.?|number))$/i],
  ['sex', /^(?:sex|gender)$/i],
  ['age', /^age$/i],
  ['birthdate', /^(?:birth\s*date|birthday|date\s*of\s*birth|dob)$/i]
];

const txt = (row: unknown[] | undefined, c: number) => (row && c >= 0 && c < row.length ? String(row[c] ?? '').replace(/\s+/g, ' ').trim() : '');

function parsePeriod(cell: string): { period: PeriodKey; semHint: 'first' | 'second' | null } | null {
  const t = cell.trim();
  if (/^(?:q\s*1|1st\s*q(?:uarter)?|quarter\s*1)$/i.test(t)) return { period: 'q1', semHint: 'first' };
  if (/^(?:q\s*2|2nd\s*q(?:uarter)?|quarter\s*2)$/i.test(t)) return { period: 'q2', semHint: 'first' };
  if (/^(?:q\s*3|3rd\s*q(?:uarter)?|quarter\s*3)$/i.test(t)) return { period: 'q3', semHint: 'second' };
  if (/^(?:q\s*4|4th\s*q(?:uarter)?|quarter\s*4)$/i.test(t)) return { period: 'q4', semHint: 'second' };
  if (/^(?:(?:sem(?:ester)?\s*[12]|(?:1st|2nd)\s*sem(?:ester)?)\s*)?final(?:\s*grade)?$/i.test(t)) {
    const semHint = /\b(?:1|1st|first)\b/i.test(t) ? 'first' : /\b(?:2|2nd|second)\b/i.test(t) ? 'second' : null;
    return { period: 'final', semHint };
  }
  return null;
}

function parseAttField(cell: string): AttKey | null {
  const t = cell.trim();
  if (/^school\s*days$/i.test(t)) return 'schoolDays';
  if (/^(?:days\s*present|present)$/i.test(t)) return 'present';
  if (/^(?:days\s*absent|absent)$/i.test(t)) return 'absent';
  return null;
}

function parseMonth(header: string): string | null {
  const clean = header.toLowerCase().replace(/[^a-z]/g, '');
  if (MONTH_NAMES[clean]) return MONTH_NAMES[clean];
  return ATTENDANCE_MONTHS.find((m) => clean.startsWith(m.key))?.key ?? null;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/\bfirst\b/g, '1')
    .replace(/\bsecond\b/g, '2')
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !STOP.has(t));
}

function acronymOf(phrase: string): string {
  return phrase
    .toLowerCase()
    .replace(/&/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !STOP.has(t))
    .map((t) => t[0])
    .join('');
}

function isSubsequence(short: string, long: string): boolean {
  if (short.length < 2 || short[0] !== long[0]) return false;
  let i = 0;
  for (const ch of long) {
    if (ch === short[i]) i += 1;
    if (i === short.length) return true;
  }
  return false;
}

function tokenMatch(a: string, b: string): number {
  if (a === b) return 1;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length >= 3 && long.startsWith(short)) return 0.85;
  return 0;
}

function scoreCandidate(header: string, headerTokens: string[], candidate: string): number {
  const candTokens = tokenize(candidate);
  if (!candTokens.length || !headerTokens.length) return 0;

  if (headerTokens.length === 1) {
    const h = headerTokens[0];
    const acro = acronymOf(candidate);
    if (h === acro) return 0.96;
    if (acro.length >= 3 && isSubsequence(h, acro)) return 0.8 * (h.length / acro.length);
  }

  let matchedHeader = 0;
  let matchedCand = 0;
  for (const ht of headerTokens) {
    let best = 0;
    for (const ct of candTokens) best = Math.max(best, tokenMatch(ht, ct));
    matchedHeader += best;
  }
  for (const ct of candTokens) {
    let best = 0;
    for (const ht of headerTokens) best = Math.max(best, tokenMatch(ct, ht));
    matchedCand += best;
  }
  const headerCov = matchedHeader / headerTokens.length;
  const candCov = matchedCand / candTokens.length;
  if (headerCov < 0.7) return 0;
  const exactBoost = header.toLowerCase().trim() === candidate.toLowerCase().trim() ? 0.2 : 0;
  return headerCov * 0.75 + candCov * 0.25 + exactBoost;
}

function matchSubject(header: string, semHint: 'first' | 'second' | null, usedKeys: Set<string>): Subject | null {
  const headerTokens = tokenize(header);
  if (!headerTokens.length) return null;

  let bestSubject: Subject | null = null;
  let bestScore = 0;

  for (const subject of ALL_SUBJECTS) {
    const variants = [
      subject.name,
      ...(subject.alt ?? []),
      subject.key.replace(/_/g, ' ')
    ].flatMap((v) => [v, ...v.split('/').map((p) => p.trim()).filter(Boolean)]); // the full name too: "Research/Capstone Projects" written out in full is not matched by either half alone

    let sScore = 0;
    for (const variant of variants) {
      sScore = Math.max(sScore, scoreCandidate(header, headerTokens, variant));
    }
    if (sScore < 0.55) continue;

    if (semHint && subject.semester === semHint) sScore += 0.15;
    if (!usedKeys.has(subject.key)) sScore += 0.05;

    if (sScore > bestScore) {
      bestScore = sScore;
      bestSubject = subject;
    }
  }
  return bestSubject;
}

function parseTitleDetails(rows: unknown[][], limit: number): Record<string, string> {
  const details: Record<string, string> = {};
  const putLabel = (label: string, val: string) => {
    const v = val.trim();
    if (!v) return;
    const k = label.toLowerCase().replace(/[:.]+$/, '').replace(/\s+/g, ' ').trim();
    if (/^strand$/.test(k) && !details.strand) details.strand = v;
    else if (/^track$/.test(k) && !details.track) details.track = v;
    else if (/^section(?:\s*name)?$/.test(k) && !details.section) details.section = v;
    else if (/^(?:class\s*)?(?:adviser|advisor)$/.test(k) && !details.teacher) details.teacher = v;
    else if (/^(?:school\s*)?(?:principal|head)$|^school\s*head$/.test(k) && !details.principal) details.principal = v;
    else if (/^(?:school\s*year|s\.?\s?y\.?)$/.test(k) && !details.year) { const y = normSy(v); if (y) details.year = y; }
    else if (/^grade(?:\s*level)?$/.test(k) && !details.gradeLevel) { const g = normGrade(v); if (g) details.gradeLevel = g; }
    else if (/^(?:name\s*of\s*)?school(?:\s*name)?$/.test(k) && !details.schoolName) details.schoolName = v;
  };

  for (let r = 0; r < limit; r += 1) {
    const row = rows[r];
    row.forEach((cell, c) => {
      const raw = String(cell ?? '').trim();
      if (!raw) return;
      for (const line of raw.split(/\r?\n/)) {
        const chunks = line.split(/\s{2,}|\t|\s*\|\s*/).map((x) => x.trim()).filter(Boolean);
        let hadLabel = false;
        for (const chunk of chunks) {
          const sy = normSy(chunk);
          if (sy && !details.year) details.year = sy;

          const inline = /^([^:]{2,30}):\s*(.+)$/.exec(chunk);
          if (inline) {
            hadLabel = true;
            putLabel(inline[1], inline[2]);
            continue;
          }
          if (chunk.endsWith(':')) {
            hadLabel = true;
            const next = row.slice(c + 1).map((x) => String(x ?? '').trim()).find(Boolean);
            if (next) putLabel(chunk, next);
            continue;
          }
          if (/^grade\s*(11|12)\b/i.test(chunk) && !details.gradeLevel) {
            hadLabel = true;
            const g = normGrade(chunk);
            if (g) details.gradeLevel = g;
          }
        }
        // First plain title line without labels (e.g. "Sample National High School - Senior High School Department")
        if (!hadLabel && chunks.length === 1 && !details.schoolName && !/^(class\s*record|grading\s*sheet|sf\s*9)/i.test(chunks[0])) {
          const split = /^(.+?)\s+[-–]\s+(.+)$/.exec(chunks[0]);
          if (split && /department|high school|senior high|campus|school/i.test(split[2])) {
            details.schoolName = split[1].trim();
            details.department = split[2].trim();
          } else if (/school|academy|college|institute|university/i.test(chunks[0])) {
            details.schoolName = chunks[0];
          }
        }
      }
    });
  }
  return details;
}

export function readClassLayout(grid: Grid, schema: ImportSchema): ImportResult | null {
  const rows = grid.rows;
  let subRow = -1;
  let bestCount = 0;

  for (let r = 1; r < Math.min(rows.length, 20); r += 1) {
    const count = rows[r].filter((c) => {
      const s = String(c ?? '').trim();
      return parsePeriod(s) !== null || parseAttField(s) !== null;
    }).length;
    if (count > bestCount) {
      bestCount = count;
      subRow = r;
    }
  }
  if (subRow < 1 || bestCount < 3) return null;

  const topRow = subRow - 1;
  const width = Math.max(rows[topRow].length, rows[subRow].length);
  const columns = new Map<number, string>();
  const usedFields = new Set<string>();
  const usedSubjects = new Set<string>();
  const warnings: string[] = [];

  // Map learner columns first from topRow / subRow cells that are not period/attendance subheaders.
  for (let c = 0; c < width; c += 1) {
    const sub = txt(rows[subRow], c);
    if (parsePeriod(sub) || parseAttField(sub)) continue;
    for (const label of [txt(rows[topRow], c), sub]) {
      if (!label) continue;
      for (const [field, re] of LEARNER_PATTERNS) {
        if (re.test(label) && !usedFields.has(field)) {
          columns.set(c, field);
          usedFields.add(field);
          break;
        }
      }
      if (columns.has(c)) break;
    }
  }
  if (!usedFields.has('name')) return null;

  // Walk grouped header spans (top header cell + consecutive empty top cells with period/attendance subheaders).
  let c = 0;
  let subjectCount = 0;
  while (c < width) {
    if (columns.has(c)) { c += 1; continue; }
    const groupLabel = txt(rows[topRow], c);
    const sub0 = txt(rows[subRow], c);
    if (!groupLabel || (!parsePeriod(sub0) && !parseAttField(sub0))) { c += 1; continue; }

    let end = c;
    while (end + 1 < width && !txt(rows[topRow], end + 1) && (parsePeriod(txt(rows[subRow], end + 1)) || parseAttField(txt(rows[subRow], end + 1)))) {
      end += 1;
    }

    const attCols: { col: number; key: AttKey }[] = [];
    const gradeCols: { col: number; period: PeriodKey; semHint: 'first' | 'second' | null }[] = [];
    for (let k = c; k <= end; k += 1) {
      const sub = txt(rows[subRow], k);
      const att = parseAttField(sub);
      if (att) { attCols.push({ col: k, key: att }); continue; }
      const p = parsePeriod(sub);
      if (p) gradeCols.push({ col: k, period: p.period, semHint: p.semHint });
    }

    const month = attCols.length ? parseMonth(groupLabel) : null;
    if (month && attCols.length) {
      for (const item of attCols) {
        const field = `att:${month}:${item.key}`;
        if (!usedFields.has(field)) { columns.set(item.col, field); usedFields.add(field); }
      }
    } else if (gradeCols.length) {
      const semHint = gradeCols.find((g) => g.semHint !== null)?.semHint ?? null;
      const subject = matchSubject(groupLabel, semHint, usedSubjects);
      if (!subject) {
        warnings.push(`Skipped unrecognized subject column "${groupLabel}".`);
      } else {
        usedSubjects.add(subject.key);
        subjectCount += 1;
        for (const item of gradeCols) {
          let period = item.period;
          if (subject.semester === 'second' && (period === 'q1' || period === 'q2') && !gradeCols.some((g) => g.period === 'q3' || g.period === 'q4')) {
            period = period === 'q1' ? 'q3' : 'q4';
          }
          const field = `grade:${subject.key}:${period}`;
          if (!usedFields.has(field)) { columns.set(item.col, field); usedFields.add(field); }
        }
      }
    }
    c = end + 1;
  }

  if (!subjectCount) return null;

  const first = subRow + 1;
  const details = parseTitleDetails(rows, topRow);
  const mapping: Mapping = { columns, first, details };
  const { students, warnings: applyWarnings, counts } = applyMapping(grid, mapping, schema);

  // Derive days absent when a month has school days and days present (with present <= schoolDays) and no absent column.
  students.forEach((stu) => {
    for (const m of ATTENDANCE_MONTHS) {
      const days = stu.attendance.schoolDays[m.key];
      const pres = stu.attendance.months[m.key];
      const abs = stu.attendance.absent[m.key];
      if ((abs === null || abs === undefined) && typeof days === 'number' && typeof pres === 'number' && pres <= days) {
        stu.attendance.absent[m.key] = days - pres;
      }
    }
  });

  const labels = headerLabels(grid, first, columns);
  const colOf = (field: string) => [...columns.entries()].find(([, f]) => f === field)?.[0];
  warnings.push(
    ...learnerColumnWarnings(grid, first, { name: colOf('name'), lrn: colOf('lrn') }),
    ...gradeColumnWarnings(grid, first, [...columns.entries()].filter(([, f]) => f.startsWith('grade:')).map(([col, f]) => ({ col, label: labels.get(col) || f })))
  );
  if (grid.skippedSheets.length) warnings.push(`Other sheets were not read: ${grid.skippedSheets.join(', ')}.`);

  return {
    students,
    counts,
    classDetails: details,
    sheet: grid.sheet,
    mapping: [...columns.entries()].sort((a, b) => a[0] - b[0]).map(([col, field]) => ({ col, header: labels.get(col) ?? '', field })),
    warnings: [...warnings, ...applyWarnings.slice(0, 50)]
  };
}
