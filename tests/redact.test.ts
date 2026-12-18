import { describe, expect, it } from 'vitest';
import XLSX from '@/vendor/xlsx.cjs';
import { readGrid, readSheets } from '@/server/import/extract';
import { redactGrid } from '@/server/import/redact';
import { runImport, type ImportSchema } from '@/server/import/mapper';
import { runImportSf10 } from '@/server/import/sf10';
import { SUBJECTS, ATTENDANCE_MONTHS, CORE_VALUE_KEYS, TRANSFER_FIELDS } from '@/lib/domain/curriculum';

// Made-up people only: nobody real appears in these tests.
const schema: ImportSchema = {
  subjects: SUBJECTS.map((s) => ({ key: s.key, name: s.name, semester: s.semester })),
  months: ATTENDANCE_MONTHS.map((m) => m.key), coreValues: [...CORE_VALUE_KEYS], transferFields: [...TRANSFER_FIELDS]
};
function workbook(rows: unknown[][]): Buffer {
  const lib = XLSX as unknown as { utils: { book_new(): unknown; aoa_to_sheet(r: unknown[][]): unknown; book_append_sheet(w: unknown, s: unknown, n: string): void }; write(w: unknown, o: unknown): Buffer };
  const book = lib.utils.book_new();
  lib.utils.book_append_sheet(book, lib.utils.aoa_to_sheet(rows), 'DOE, JANE');
  return lib.write(book, { type: 'buffer', bookType: 'xlsx' });
}
const PERSONAL = ['DELA CRUZ', 'JUAN MIGUEL', 'SANTOS, MARIA LUISA', '118800990011', '118800990022', '2008-03-04', 'ANNA REYES', 'LUIS CORTEZ'];

describe('the AI never sees personal data', () => {
  it('gradebook import: names, LRNs, birth dates and staff names are hidden, and the real values still come back', async () => {
    const rows = [
      ['Republic of the Philippines'], ['School: Sample National High School'], ['Adviser: MS. ANNA REYES'], ['Principal: DR. LUIS CORTEZ'], ['School Year: 2024-2025'],
      ['No.', 'Name', 'LRN', 'Birthdate', 'MIL Q1', 'MIL Q2', 'MIL Final'],
      [1, 'DELA CRUZ, JUAN MIGUEL', 118800990011, '2008-03-04', 90, 92, 91],
      [2, 'SANTOS, MARIA LUISA', 118800990022, '2008-05-06', 85, 86, 86]
    ];
    const grid = readGrid('a.xlsx', workbook(rows));
    let prompt = '';
    const caller = async (p: string) => {
      prompt = p;
      const staff = (label: string) => new RegExp(`${label}: (@STAFF\\d+@)`).exec(p)?.[1] ?? '';
      return {
        header_row: 5, first_data_row: 6,
        columns: [{ col: 1, field: 'name' }, { col: 2, field: 'lrn' }, { col: 3, field: 'birthdate' }, { col: 4, field: 'grade:media_information_literacy:q1' },
          { col: 5, field: 'grade:media_information_literacy:q2' }, { col: 6, field: 'grade:media_information_literacy:final' }],
        class_details: { schoolName: 'Sample National High School', teacher: staff('Adviser'), principal: staff('Principal'), year: '2024-2025' }
      };
    };
    const result = await runImport(grid, schema, caller);
    PERSONAL.forEach((p) => expect(prompt.toLowerCase(), p).not.toContain(p.toLowerCase()));
    expect(prompt).toContain('MIL Q1'); // the layout is still readable
    expect(prompt).toContain('Sample National High School');
    expect(result.students.map((s) => s.name)).toEqual(['DELA CRUZ, JUAN MIGUEL', 'SANTOS, MARIA LUISA']);
    expect(result.students[0].lrn).toBe('118800990011');
    expect(result.students[0].grades.media_information_literacy).toMatchObject({ q1: 90, q2: 92, final: 91 });
    expect(result.classDetails.teacher).toBe('MS. ANNA REYES'); // read back from the sheet by code
    expect(result.classDetails.principal).toBe('DR. LUIS CORTEZ');
  });

  it('SF10 form: the learner and staff are hidden, subjects and grades stay, and the record is rebuilt with the real values', async () => {
    const rows: unknown[][] = [
      ['SENIOR HIGH SCHOOL STUDENT PERMANENT RECORD'],
      ['LAST NAME:', 'DELA CRUZ', 'FIRST NAME:', 'JUAN MIGUEL', 'MIDDLE NAME:', 'REYES'],
      ['LRN:', '118800990011', 'Date of Birth (MM/DD/YYYY):', '2008-03-04', 'Sex:', 'MALE'],
      ['SCHOLASTIC RECORD'],
      ['SCHOOL:', 'Sample National High School', 'GRADE LEVEL:', '11', 'SY:', '2024-2025', 'SEM:', '1ST'],
      ['Core', 'Understanding Culture, Society and Politics', 88, 90, 89, 'PASSED'],
      ['Core', 'Oral Communication in Context', 85, 86, 86, 'PASSED'],
      ['General Ave. for the Semester:', '', '', '', 88, 'PASSED'],
      ['Prepared by:', 'Certified True and Correct:'],
      ['ANNA REYES', 'LUIS CORTEZ, PhD, SHS PRINCIPAL'],
      ['Signature of Adviser over Printed Name', 'Signature of Authorized Person over Printed Name, Designation'],
      ['Page 2', 'DELA CRUZ, JUAN MIGUEL REYES']
    ];
    const grids = readSheets('x.xlsx', workbook(rows));
    let prompt = '';
    const caller = async (p: string) => {
      prompt = p;
      const after = (label: string) => new RegExp(`${label} \\| \\w+=(@\\w+@)`).exec(p)?.[1] ?? '';
      return {
        learner: { lastName: after('LAST NAME:'), firstName: after('FIRST NAME:'), middleName: after('MIDDLE NAME:'), lrn: after('LRN:'), birthdate: after('Date of Birth \\(MM/DD/YYYY\\):'), sex: after('Sex:') },
        semesters: [{
          school: 'Sample National High School', gradeLevel: '11', sy: '2024-2025', sem: '1',
          rows: [{ category: 'Core', subject: 'Understanding Culture, Society and Politics', q1: '88', q2: '90', final: '89', action: 'PASSED' }, { category: 'Core', subject: 'Oral Communication in Context', q1: '85', q2: '86', final: '86', action: 'PASSED' }],
          average: '88', adviser: /A=(@STAFF\d+@)/.exec(p)?.[1] ?? '', principal: /\| \w+=(@STAFF\d+@)/.exec(p)?.[1] ?? ''
        }]
      };
    };
    const out = await runImportSf10(grids, { caller });
    ['DELA CRUZ', 'JUAN MIGUEL', '118800990011', '2008-03-04', 'ANNA REYES', 'LUIS CORTEZ'].forEach((p) => expect(prompt.toLowerCase(), p).not.toContain(p.toLowerCase()));
    expect(prompt).toContain('Understanding Culture, Society and Politics'); // a subject with a comma is not a person
    expect(prompt).toContain('Signature of Authorized Person over Printed Name, Designation');
    const student = out.students[0];
    expect(student).toMatchObject({ lastName: 'DELA CRUZ', firstName: 'JUAN MIGUEL', middleName: 'REYES', lrn: '118800990011', sex: 'MALE' });
    const sem = student.sf10!.semesters[0];
    expect(sem.rows).toHaveLength(2);
    expect(sem.adviser).toBe('ANNA REYES');
    expect(sem.principal).toBe('LUIS CORTEZ, PhD, SHS PRINCIPAL');
  });

  it('leaves headers, subjects, captions and grades alone', () => {
    const grid = readGrid('a.xlsx', workbook([['Subject', 'Q1', 'Q2', 'Final'], ['Understanding Culture, Society and Politics', 88, 90, 89], ['Name', 'Sex', 'Age']]));
    const safe = redactGrid(grid, { learnerRows: false }); // the form mode: its rows hold subject names, not learners
    expect(safe.hidden).toEqual([]);
    expect(safe.grid.rows).toEqual(grid.rows);
  });

  it('restore puts the real text back inside answers, even deep inside', () => {
    const grid = readGrid('a.xlsx', workbook([['LAST NAME:', 'DELA CRUZ'], ['x']]));
    const safe = redactGrid(grid, { learnerRows: false });
    const token = String(safe.grid.rows[0][1]);
    expect(token).toMatch(/^@NAME\d+@$/);
    expect(safe.restore({ a: [{ b: `see ${token}` }], c: 3 })).toEqual({ a: [{ b: 'see DELA CRUZ' }], c: 3 });
  });
});

describe('files are read by code only unless AI_IMPORT is on', () => {
  it('reads the switch', async () => {
    const { aiImportEnabled } = await import('@/server/core/llm');
    const old = process.env.AI_IMPORT;
    try {
      delete process.env.AI_IMPORT; expect(aiImportEnabled()).toBe(false);
      process.env.AI_IMPORT = 'off'; expect(aiImportEnabled()).toBe(false);
      process.env.AI_IMPORT = 'on'; expect(aiImportEnabled()).toBe(true);
      process.env.AI_IMPORT = '1'; expect(aiImportEnabled()).toBe(true);
    } finally { if (old === undefined) delete process.env.AI_IMPORT; else process.env.AI_IMPORT = old; }
  });

  it('a grading workbook whose headers are not recognised is refused with a clear message, without asking an AI', async () => {
    const { runRosterImport } = await import('@/server/import/sf10Roster');
    const { MappingError } = await import('@/server/import/mapper');
    delete process.env.AI_IMPORT;
    const grid = readGrid('a.xlsx', workbook([['Name', 'Something'], ['DELA CRUZ, JUAN', 90], ['SANTOS, MARIA', 88]]));
    await expect(runRosterImport(grid)).rejects.toThrow(MappingError);
    await expect(runRosterImport(grid)).rejects.toThrow(/read by code only|by code only/);
  });
});
