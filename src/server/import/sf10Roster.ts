/**
 * SF10 from a school grading workbook ("roster mode"), read by code only (no AI).
 * Learners are rows and each subject has Q1 / Q2 / Final columns, like a deliberation list.
 */
import { gradeColumnWarnings, learnerColumnWarnings, listRows } from '@/server/import/checks';
import { detectRosterLayout } from '@/server/import/rosterLayout';
import type { Grid } from '@/server/import/extract';
import { lrnText, MappingError, type ImportCounts } from '@/server/import/mapper';
import type { Sf10Semester, Student } from '@/lib/domain/types';

export function looksLikeForm(grid: Grid): boolean {
  const head = grid.rows.slice(0, 60).map((r) => r.join(' ')).join(' ').toLowerCase();
  return /permanent record|scholastic record|learner'?s information/.test(head);
}

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Column index from 0-based number, numeric string, "7(H)", or a spreadsheet letter like "H" / "AB". -1 when unusable. */
export function toCol(v: unknown, width: number): number {
  let n = -1;
  if (typeof v === 'number' && Number.isInteger(v)) n = v;
  else if (typeof v === 'string') {
    const t = v.trim();
    const num = /^(\d+)\s*(\(.*\))?$/.exec(t);
    const letters = /^([A-Za-z]{1,3})$/.exec(t) ?? /\(([A-Za-z]{1,3})\)/.exec(t);
    if (num) n = Number(num[1]);
    else if (letters) n = [...letters[1].toUpperCase()].reduce((acc, ch) => acc * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  }
  return n >= 0 && n < width ? n : -1;
}
const col = toCol;
const cell = (row: unknown[], c: number) => (c >= 0 && c < row.length ? String(row[c] ?? '').trim() : '');
const grade = (row: unknown[], c: number): string => {
  const t = cell(row, c).replace(/%$/, '');
  if (!t || Number.isNaN(Number(t))) return '';
  const n = Number(t);
  if (n === 0) return ''; // a 0 in an unused subject column is a placeholder, not a grade
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
};
const FOOTER = /^(total|average|ave\.?|mean|passed|failed|remarks?|prepared by|checked by|noted by)\b/i;

function splitName(full: string) {
  if (full.includes(',')) {
    const [last, rest] = [full.split(',')[0].trim(), full.split(',').slice(1).join(' ').trim()];
    const words = rest.split(/\s+/).filter(Boolean);
    return { last, first: words.length > 1 ? words.slice(0, -1).join(' ') : words[0] ?? '', middle: words.length > 1 ? words[words.length - 1] : '' };
  }
  const words = full.split(/\s+/).filter(Boolean);
  return words.length < 2 ? { last: full, first: '', middle: '' } : { last: words[words.length - 1], first: words.slice(0, -1).join(' '), middle: '' };
}

const category = (v: unknown) => {
  const t = String(v ?? '').toLowerCase();
  return t.startsWith('core') ? 'Core' : t.startsWith('app') ? 'Applied' : 'Specialized';
};

/**
 * DepEd core subject codes restart for the second semester (COR 001, 003, ... COR 017, then COR 002, 004...),
 * so inside one grade level a drop in the COR number marks the start of semester 2.
 */
export function splitSemesters(subjects: { code: string; gradeLevel: string; sem: string }[], warnings: string[] = []) {
  const levels = [...new Set(subjects.map((s) => s.gradeLevel))];
  levels.forEach((level) => {
    const group = subjects.filter((s) => s.gradeLevel === level);
    if (group.length < 8) return; // too few subjects to hold two semesters
    let last = -1, boundary = -1;
    group.forEach((s, i) => {
      const m = /^COR\s*0*(\d+)/i.exec(s.code);
      if (!m) return;
      const n = Number(m[1]);
      if (last >= 0 && n < last && boundary < 0) boundary = i;
      last = n;
    });
    if (boundary <= 0) return;
    group.forEach((s, i) => { s.sem = i < boundary ? '1' : '2'; });
    warnings.push(`Grade ${level}: semesters were assigned from the subject codes (first ${boundary} subjects = 1st semester). Please check.`);
  });
}

function jhsEligibility(row: unknown[], cols: { jhsSchool: number; jhsAverage: number }): Record<string, string | boolean> {
  const school = cell(row, cols.jhsSchool);
  const ave = grade(row, cols.jhsAverage);
  return school || ave ? { jhsCompleter: true, jhsGenAve: ave, schoolName: school } : {};
}

export function buildRoster(raw: Raw, grid: Grid): { students: Student[]; warnings: string[]; counts: ImportCounts } {
  const width = grid.rows[0]?.length ?? 0;
  const warnings: string[] = ((raw.warnings as unknown[]) ?? []).map(String).filter((w) => w.trim());
  const L: Raw = raw.learner ?? {};
  const cols = {
    name: col(L.name, width), last: col(L.lastName, width), first: col(L.firstName, width), middle: col(L.middleName, width),
    lrn: col(L.lrn, width), sex: col(L.sex, width), birth: col(L.birthdate, width), section: col(L.section, width),
    section11: col(L.section11, width), section12: col(L.section12, width), adviser: col(L.adviser, width), strand: col(L.strand, width), jhsSchool: col(L.jhsSchool, width), jhsAverage: col(L.jhsAverage, width)
  };
  if (cols.name < 0 && cols.last < 0 && cols.lrn < 0) throw new MappingError(`Sheet "${grid.sheet}": could not find the learner name or LRN column.`, 'file');
  const printed = typeof raw.first_data_row === 'string' && /^\d+$/.test(raw.first_data_row.trim()) ? Number(raw.first_data_row) : raw.first_data_row;
  const first = Number.isInteger(printed) ? (printed as number) - 1 : printed;
  if (!Number.isInteger(first) || first < 0 || first >= grid.rows.length) throw new MappingError(`Sheet "${grid.sheet}": could not tell where the learner rows start.`, 'file');

  const subjects = ((raw.subjects as Raw[]) ?? []).map((s) => ({
    code: String(s.code ?? '').trim(), name: String(s.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 90), category: category(s.category),
    gradeLevel: String(s.gradeLevel ?? '').replace(/\D/g, '').slice(0, 2) || '', sem: String(s.sem ?? '').replace(/\D/g, '').slice(0, 1) === '2' ? '2' : '1',
    q1: col(s.q1, width), q2: col(s.q2, width), final: col(s.final, width), locked: s.semLocked === true
  })).filter((s) => s.name && (s.final >= 0 || s.q1 >= 0));
  if (!subjects.length) throw new MappingError(`Sheet "${grid.sheet}": no subject grade columns were found.`, 'file');

  splitSemesters(subjects.filter((s) => !s.locked), warnings); // locked = the semester was already read from the subject order

  // Blocks in column order, e.g. Grade 11 sem 1, Grade 11 sem 2, Grade 12 sem 1...
  const blocks: { key: string; gradeLevel: string; sem: string }[] = [];
  subjects.forEach((s) => {
    const key = `${s.gradeLevel}-${s.sem}`;
    if (!blocks.some((b) => b.key === key)) blocks.push({ key, gradeLevel: s.gradeLevel, sem: s.sem });
  });
  blocks.sort((a, b) => Number(a.gradeLevel) - Number(b.gradeLevel) || Number(a.sem) - Number(b.sem));

  const bySection = cols.section11 >= 0 || cols.section12 >= 0;

  const students: Student[] = [];
  const skipped = { footer: [] as number[], noGrades: [] as number[], nameless: [] as number[], blank: 0 };
  for (let r = first; r < grid.rows.length; r += 1) {
    const row = grid.rows[r];
    const full = cell(row, cols.name);
    const lrn = lrnText(cell(row, cols.lrn));
    const named = cols.last >= 0 ? { last: cell(row, cols.last), first: cell(row, cols.first), middle: cell(row, cols.middle) } : splitName(full);
    if (!named.last && !named.first && !lrn) {
      if (row.some((c) => String(c ?? '').trim() !== '')) skipped.nameless.push(r + 1); else skipped.blank += 1;
      continue;
    }
    const footer = FOOTER.test(named.last || full);
    if (footer && !lrn) { skipped.footer.push(r + 1); continue; } // a subtotal or signature row, not the end of the list

    const adviser = cell(row, cols.adviser);
    // a grade-specific section column belongs to its own grade level only; a single "section" column is the learner's current section
    const sectionFor = (level: string) => (bySection ? cell(row, level === '11' ? cols.section11 : level === '12' ? cols.section12 : -1) : cell(row, cols.section));
    const semesters: Sf10Semester[] = [];
    for (const block of blocks) {
      const rows = subjects.filter((s) => `${s.gradeLevel}-${s.sem}` === block.key).map((s) => ({
        category: s.category, subject: s.name, q1: grade(row, s.q1), q2: grade(row, s.q2), final: grade(row, s.final), action: ''
      })).filter((x) => x.q1 || x.q2 || x.final).map((x) => ({ ...x, action: x.final ? (Number(x.final) >= 75 ? 'PASSED' : 'FAILED') : '' }));
      if (!rows.length) continue;
      const finals = rows.map((x) => x.final);
      const avg = finals.every(Boolean) ? Math.round(finals.reduce((a, b) => a + Number(b), 0) / finals.length) : null;
      semesters.push({
        school: '', schoolId: '', gradeLevel: block.gradeLevel, sy: '', sem: block.sem,
        track: cell(row, cols.strand), section: sectionFor(block.gradeLevel), rows,
        average: avg === null ? '' : String(avg), averageAction: avg === null ? '' : avg >= 75 ? 'PASSED' : 'FAILED', remarks: '',
        adviser, principal: '', dateChecked: '',
        remedial: { from: '', to: '', school: '', schoolId: '', teacher: '', rows: [] }
      });
    }
    if (!semesters.length) { skipped.noGrades.push(r + 1); continue; } // a learner without any grade has no record to show
    const avgs = semesters.map((s) => s.average);
    const total = avgs.every(Boolean) ? Math.round(avgs.reduce((a, b) => a + Number(b), 0) / avgs.length) : null;
    const id = students.length + 1;
    students.push({
      id, roll: String(id).padStart(2, '0'), name: [named.last, [named.first, named.middle].filter(Boolean).join(' ')].filter(Boolean).join(', ') || lrn,
      lastName: named.last, firstName: named.first, middleName: named.middle, lrn, sex: cell(row, cols.sex), birthdate: cell(row, cols.birth), age: '',
      grades: {}, attendance: { present: null, total: null, months: {}, schoolDays: {}, absent: {} }, transfer: {}, observedValues: {},
      comment: '', commentReviewed: true, traits: null, nextSteps: null,
      sf10: {
        eligibility: jhsEligibility(row, cols), semesters,
        completion: { trackAccomplished: cell(row, cols.strand), shsAverage: total === null ? '' : String(total), certifiedBy: '' }
      }
    });
  }
  if (skipped.noGrades.length) warnings.push(`${skipped.noGrades.length} learner row${skipped.noGrades.length === 1 ? '' : 's'} skipped because no numeric grade was found (${listRows(skipped.noGrades)}).`);
  if (skipped.footer.length) warnings.push(`${skipped.footer.length} total/signature row${skipped.footer.length === 1 ? '' : 's'} ignored (${listRows(skipped.footer)}).`);
  warnings.push(
    ...learnerColumnWarnings(grid, first, { name: cols.name >= 0 ? cols.name : cols.last, lrn: cols.lrn }),
    ...gradeColumnWarnings(grid, first, subjects.flatMap((s) => {
      const periods: [string, number][] = [['Q1', s.q1], ['Q2', s.q2], ['Final', s.final]];
      return periods.filter(([, c]) => c >= 0).map(([p, c]) => ({ col: c, label: `Grade ${s.gradeLevel} sem ${s.sem} ${s.name} ${p}` }));
    }))
  );
  if (skipped.nameless.length) warnings.push(`${skipped.nameless.length} row${skipped.nameless.length === 1 ? ' has' : 's have'} data but no learner name or LRN, so ${skipped.nameless.length === 1 ? 'it was' : 'they were'} skipped (${listRows(skipped.nameless)}).`);
  const skippedCount = skipped.noGrades.length + skipped.footer.length + skipped.nameless.length;
  const counts = { found: students.length + skippedCount, imported: students.length, skipped: skippedCount, blank: skipped.blank };
  warnings.unshift(`${counts.found} row${counts.found === 1 ? '' : 's'} with content found below the header (${skipped.blank} empty row${skipped.blank === 1 ? '' : 's'} ignored): ${students.length} learners imported, ${skippedCount} skipped.`);
  if (!students.length) throw new MappingError(`Sheet "${grid.sheet}": no learners with grades were found below the header.`, 'file');
  if (cols.lrn >= 0) {
    const ok = students.filter((x) => /^\d{10,13}$/.test(x.lrn)).length;
    if (ok / students.length < 0.5) warnings.push(`Most values in the column read as LRN do not look like LRNs (${ok} of ${students.length}). Check that the right column was used.`);
  }
  return { students, warnings, counts };
}

export async function runRosterImport(grid: Grid, emit?: (percent: number, label: string) => void) {
  const raw = detectRosterLayout(grid);
  if (!raw) {
    throw new MappingError(
      `Sheet "${grid.sheet}": the column headers were not recognised. Files are read by code only (no AI): each subject needs Q1, Q2 and FINAL columns under its name.`,
      'file'
    );
  }
  emit?.(40, 'Reading the column headers');
  emit?.(80, 'Copying each learner\'s grades');
  const { students, warnings, counts } = buildRoster(raw, grid);
  return { students, warnings, counts, sheets: 1, mode: 'roster' as const };
}
