/**
 * Fixed-cell code-only reader for DepEd SF10-SHS (Senior High School Permanent Record) form sheets.
 * Supports both the standard page-2 row layout and the compact page-2 layout (one row tighter on blocks 3-4).
 */
import type { Sf10Remedial, Sf10Row, Sf10Semester, Student } from '@/lib/domain/types';
import { normGrade, normSem, normSy } from '@/server/import/details';
import type { Grid } from '@/server/import/extract';
import { lrnText, MappingError } from '@/server/import/mapper';

interface BlockDef {
  remarksCol: string;
  school: number;
  track: number;
  quarters: number;
  first: number;
  average: number;
  remarks: number;
  sign: number;
  remedial: number;
  remedialFirst: number;
  teacher: number;
}

interface CompletionRefs {
  trackAccomplished: string;
  shsAverage: string;
  awards: string;
  graduationDate: string;
  certifiedBy: string;
  sealDate: string;
  purpose: string;
  dateIssued: string;
}

const STANDARD_BLOCKS: BlockDef[] = [
  { remarksCol: 'E', school: 23, track: 25, quarters: 29, first: 31, average: 43, remarks: 45, sign: 49, remedial: 52, remedialFirst: 58, teacher: 63 },
  { remarksCol: 'F', school: 66, track: 68, quarters: 72, first: 74, average: 86, remarks: 88, sign: 92, remedial: 95, remedialFirst: 101, teacher: 106 },
  { remarksCol: 'F', school: 111, track: 112, quarters: 116, first: 118, average: 130, remarks: 132, sign: 136, remedial: 139, remedialFirst: 145, teacher: 150 },
  { remarksCol: 'F', school: 153, track: 155, quarters: 159, first: 161, average: 173, remarks: 175, sign: 179, remedial: 182, remedialFirst: 188, teacher: 193 }
];

const COMPACT_BLOCKS: BlockDef[] = [
  STANDARD_BLOCKS[0],
  STANDARD_BLOCKS[1],
  { remarksCol: 'F', school: 110, track: 111, quarters: 115, first: 117, average: 129, remarks: 131, sign: 135, remedial: 138, remedialFirst: 144, teacher: 149 },
  { remarksCol: 'F', school: 152, track: 154, quarters: 158, first: 160, average: 172, remarks: 174, sign: 178, remedial: 181, remedialFirst: 187, teacher: 192 }
];

const STANDARD_COMPLETION: CompletionRefs = {
  trackAccomplished: 'J197', shsAverage: 'BK197', awards: 'J198', graduationDate: 'BI198',
  certifiedBy: 'A201', sealDate: 'T201', purpose: 'A219', dateIssued: 'J220'
};

const COMPACT_COMPLETION: CompletionRefs = {
  trackAccomplished: 'J196', shsAverage: 'BK196', awards: 'J197', graduationDate: 'BI197',
  certifiedBy: 'A200', sealDate: 'T200', purpose: 'A218', dateIssued: 'J220'
};

const SUBJECT_ROWS = 12;
const REMEDIAL_ROWS = 4;

function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

/** Strips Excel underscore padding (`____TEXT____` or `_______`) so blank placeholder lines read as empty. */
function stripUnderscores(value: unknown): string {
  const s = String(value ?? '').trim();
  if (!s || /^[\s_]+$/.test(s)) return '';
  return s.replace(/^[\s_]+|[\s_]+$/g, '').trim();
}

/** Converts ISO `YYYY-MM-DD` date strings produced by `extract.ts` into `MM/DD/YYYY` for SF10 forms. */
function formatDateCell(value: unknown): string {
  const t = stripUnderscores(value);
  if (!t) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  return iso ? `${iso[2]}/${iso[3]}/${iso[1]}` : t;
}

function gradeCell(value: unknown): string {
  const t = stripUnderscores(value).replace(/%$/, '');
  if (!t) return '';
  const n = Number(t);
  if (!Number.isFinite(n)) return t;
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

function normalizeCategory(raw: string): string {
  if (!raw) return '';
  if (/^core/i.test(raw)) return 'Core';
  if (/^applied/i.test(raw) && !/special/i.test(raw)) return 'Applied';
  return 'Specialized';
}

function buildRowMap(grid: Grid): Map<number, unknown[]> {
  const map = new Map<number, unknown[]>();
  const nums = grid.rowNumbers;
  grid.rows.forEach((row, i) => {
    map.set(nums && nums[i] !== undefined ? nums[i] : i + 1, row);
  });
  return map;
}

export function readSf10FormSheet(grid: Grid, index: number): { student: Student; warnings: string[] } {
  const rowMap = buildRowMap(grid);
  const rawAt = (ref: string): unknown => {
    const m = /^([A-Z]+)(\d+)$/i.exec(ref);
    if (!m) return '';
    const row = rowMap.get(Number(m[2]));
    const c = colIndex(m[1]);
    return row && c >= 0 && c < row.length ? row[c] : '';
  };
  const text = (ref: string) => stripUnderscores(rawAt(ref));
  const dateText = (ref: string) => formatDateCell(rawAt(ref));
  const gradeText = (ref: string) => gradeCell(rawAt(ref));
  const isChecked = (ref: string) => /^(x|y|yes|1|✓|✔|\/|true)$/i.test(text(ref));

  const lastName = text('F8');
  const firstName = text('Y8');
  const middleName = text('AZ8');
  if (!lastName && !firstName) {
    throw new MappingError(`Sheet "${grid.sheet}": could not find the learner name.`, 'file');
  }

  const lrn = lrnText(stripUnderscores(rawAt('C9'))).replace(/\D/g, '');
  const birthdate = dateText('AA9');
  const sex = text('AN9');
  const warnings: string[] = [];

  const eligibility: Record<string, string | boolean> = {
    hsCompleter: isChecked('A13'),
    hsGenAve: gradeText('N13'),
    completionDate: dateText('P14'),
    jhsCompleter: isChecked('S13'),
    jhsGenAve: gradeText('AH13'),
    schoolName: text('Z14'),
    schoolAddress: text('AW14'),
    peptPasser: isChecked('A16'),
    peptRating: gradeText('K16'),
    examDate: dateText('P17'),
    alsPasser: isChecked('S16'),
    alsRating: gradeText('AC16'),
    clc: text('AN17'),
    othersChecked: isChecked('AH16'),
    others: text('AP16'),
    admissionDate: dateText('BH9')
  };

  const compact =
    /page\s*2/i.test(text('A109')) ||
    /certified\s*by/i.test(text('A199')) ||
    /track\s*\/\s*strand\s*accomplished/i.test(text('A196')) ||
    /remarks/i.test(text('A217'));
  const blocks = compact ? COMPACT_BLOCKS : STANDARD_BLOCKS;
  const compRefs = compact ? COMPACT_COMPLETION : STANDARD_COMPLETION;

  const semesters: Sf10Semester[] = [];
  blocks.forEach((b, blockIdx) => {
    const rows: Sf10Row[] = [];
    for (let i = 0; i < SUBJECT_ROWS; i += 1) {
      const r = b.first + i;
      const subject = text(`I${r}`).slice(0, 90);
      if (!subject) continue;
      rows.push({
        category: normalizeCategory(text(`A${r}`)),
        subject,
        q1: gradeText(`AT${r}`),
        q2: gradeText(`AY${r}`),
        final: gradeText(`BD${r}`),
        action: text(`BI${r}`).toUpperCase()
      });
    }
    if (!rows.length) return;

    const remRows: Sf10Remedial['rows'] = [];
    for (let i = 0; i < REMEDIAL_ROWS; i += 1) {
      const r = b.remedialFirst + i;
      const subject = text(`I${r}`).slice(0, 90);
      if (!subject) continue;
      remRows.push({
        category: normalizeCategory(text(`A${r}`)),
        subject,
        final: gradeText(`AT${r}`),
        remedialMark: gradeText(`AY${r}`),
        recomputed: gradeText(`BD${r}`),
        action: text(`BI${r}`).toUpperCase()
      });
    }

    const rawGrade = text(`AS${b.school}`);
    const parsedGrade = normGrade(rawGrade);
    const gradeLevel = ['11', '12'].includes(parsedGrade) ? parsedGrade : rawGrade;
    const rawSy = text(`BA${b.school}`);
    const sy = normSy(rawSy) || rawSy;
    const rawSem = text(`BK${b.school}`);
    const sem = normSem(rawSem) || (blockIdx % 2 === 0 ? '1' : '2');
    if (rawSem && !normSem(rawSem)) {
      warnings.push(`Sheet "${grid.sheet}" block ${blockIdx + 1}: semester "${rawSem}" was unclear; assumed ${sem}.`);
    }
    const principal = text(`Y${b.sign}`);

    semesters.push({
      school: text(`E${b.school}`),
      schoolId: lrnText(stripUnderscores(rawAt(`AF${b.school}`))).replace(/\D/g, ''),
      gradeLevel,
      sy,
      sem,
      track: text(`G${b.track}`),
      section: text(`AS${b.track}`),
      rows,
      average: gradeText(`BD${b.average}`),
      averageAction: text(`BI${b.average}`).toUpperCase(),
      remarks: text(`${b.remarksCol}${b.remarks}`),
      adviser: text(`A${b.sign}`),
      principal,
      ...(principal ? { principalExact: true } : {}),
      dateChecked: dateText(`AZ${b.sign}`),
      remedial: {
        from: dateText(`S${b.remedial}`),
        to: dateText(`AC${b.remedial}`),
        school: text(`AL${b.remedial}`),
        schoolId: lrnText(stripUnderscores(rawAt(`BK${b.remedial}`))).replace(/\D/g, ''),
        teacher: text(`J${b.teacher}`),
        rows: remRows
      }
    });
  });

  if (!semesters.length) {
    throw new MappingError(`Sheet "${grid.sheet}": no Scholastic Record was found.`, 'file');
  }

  const completion: Record<string, string> = {
    trackAccomplished: text(compRefs.trackAccomplished),
    shsAverage: gradeText(compRefs.shsAverage),
    awards: text(compRefs.awards),
    graduationDate: dateText(compRefs.graduationDate),
    certifiedBy: text(compRefs.certifiedBy),
    sealDate: dateText(compRefs.sealDate),
    purpose: text(compRefs.purpose),
    dateIssued: dateText(compRefs.dateIssued)
  };
  if (completion.certifiedBy) completion.certifiedByExact = '1';

  const name = [lastName, [firstName, middleName].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const student: Student = {
    id: index,
    roll: String(index).padStart(2, '0'),
    name,
    lastName,
    firstName,
    middleName,
    lrn,
    sex,
    birthdate,
    age: '',
    grades: {},
    attendance: { present: null, total: null, months: {}, schoolDays: {}, absent: {} },
    transfer: {},
    observedValues: {},
    comment: '',
    commentReviewed: true,
    traits: null,
    nextSteps: null,
    sf10: { eligibility, semesters, completion }
  };

  return { student, warnings };
}

export function readSf10Forms(
  grids: Grid[],
  onProgress?: (done: number, total: number) => void
): { students: Student[]; warnings: string[]; sheets: number } {
  const students: Student[] = [];
  const warnings: string[] = [];

  grids.forEach((grid, i) => {
    try {
      const out = readSf10FormSheet(grid, students.length + 1);
      students.push(out.student);
      warnings.push(...out.warnings);
    } catch (error) {
      if (error instanceof MappingError && error.kind === 'file') {
        warnings.push(error.message);
      } else {
        throw error;
      }
    }
    onProgress?.(i + 1, grids.length);
  });

  if (!students.length) {
    throw new MappingError(warnings[0] ?? 'No SF10 record was found in this file.', 'file');
  }

  return { students, warnings: warnings.slice(0, 60), sheets: grids.length };
}
