import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import XLSX from '@/vendor/xlsx.cjs';
import { readGrid, readSheets, parseCsv } from '@/server/import/extract';
import { applyMapping, headerLabels, lrnText, MappingError, parseSchema, type ImportSchema } from '@/server/import/mapper';
import { readClassLayout } from '@/server/import/classLayout';
import { readSf10Forms } from '@/server/import/sf10Form';
import { limiter, limits, guard, HttpError } from '@/server/core/guard';
import { parseJson, callAi, AiError } from '@/server/core/llm';
import { SUBJECTS, ATTENDANCE_MONTHS, CORE_VALUE_KEYS, TRANSFER_FIELDS } from '@/lib/domain/curriculum';

const schema: ImportSchema = {
  subjects: SUBJECTS.map((s) => ({ key: s.key, name: s.name, semester: s.semester })),
  months: ATTENDANCE_MONTHS.map((m) => m.key), coreValues: [...CORE_VALUE_KEYS], transferFields: [...TRANSFER_FIELDS]
};

function workbook(rows: unknown[][], name = 'Sheet1'): Buffer {
  const wb = (XLSX as unknown as { utils: { book_new(): unknown; aoa_to_sheet(r: unknown[][]): unknown; book_append_sheet(w: unknown, s: unknown, n: string): void }; write(w: unknown, o: unknown): Buffer }).utils;
  const lib = XLSX as unknown as { write(w: unknown, o: unknown): Buffer };
  const book = wb.book_new();
  wb.book_append_sheet(book, wb.aoa_to_sheet(rows), name);
  return lib.write(book, { type: 'buffer', bookType: 'xlsx' });
}

function makeSparseSheet(cells: Record<string, unknown>, name = 'Sheet1'): Buffer {
  const rows: unknown[][] = [];
  for (const [ref, val] of Object.entries(cells)) {
    const m = /^([A-Z]+)(\d+)$/.exec(ref)!;
    let col = 0;
    for (const ch of m[1]) col = col * 26 + ch.charCodeAt(0) - 64;
    const r = Number(m[2]) - 1;
    while (rows.length <= r) rows.push([]);
    while (rows[r].length < col) rows[r].push('');
    rows[r][col - 1] = val;
  }
  return workbook(rows, name);
}

describe('mapper', () => {
  it('parses valid schemas and rejects invalid ones', () => {
    expect(parseSchema(JSON.stringify(schema)).subjects).toHaveLength(SUBJECTS.length);
    expect(() => parseSchema('{bad')).toThrow(MappingError);
    expect(() => parseSchema('{"subjects":[]}')).toThrow(MappingError);
  });

  it('copies values deterministically, formats LRNs, and skips footers', () => {
    const rows = [
      ['Strand: ABM'],
      ['Name', 'LRN', 'MIL Q1', 'MIL Q2', 'MIL Final'],
      ['Santos, Maria', '136388831130.0', 90, 92, 91],
      ['Total', '', '', '', ''],
      ['Reyes, Juan', 136388831131, 85, 87, 86]
    ];
    const grid = readGrid('a.xlsx', workbook(rows));
    const cols = new Map<number, string>([
      [0, 'name'],
      [1, 'lrn'],
      [2, 'grade:media_information_literacy:q1'],
      [3, 'grade:media_information_literacy:q2'],
      [4, 'grade:media_information_literacy:final']
    ]);
    const out = applyMapping(grid, { columns: cols, first: 2, details: { strand: 'ABM' } }, schema);
    expect(out.students).toHaveLength(2);
    expect(out.students[0].lrn).toBe('136388831130');
    expect(out.students[0].grades.media_information_literacy).toMatchObject({ q1: 90, q2: 92, final: 91 });
    expect(out.warnings.some((w) => w.includes('1 total/signature row'))).toBe(true);
    expect(headerLabels(grid, 2, cols).get(2)).toBe('MIL Q1');
    expect(lrnText('1.3638883113e+11')).toBe('136388831130');
  });

  it('fails clearly when no learner rows are found', () => {
    const grid = readGrid('a.xlsx', workbook([['Name'], ['Total']]));
    expect(() => applyMapping(grid, { columns: new Map([[0, 'name']]), first: 1, details: {} }, schema)).toThrow(MappingError);
  });
});

describe('extract', () => {
  it('parses quoted CSV and reads every sheet', () => {
    expect(parseCsv('a,"b,c"\n"x ""y""",2\r\n')).toEqual([['a', 'b,c'], ['x "y"', '2']]);
    expect(readSheets('a.xlsx', workbook([['x', 1]]))).toHaveLength(1);
  });

  it('preserves raw 1-based row numbers across blank row trimming', () => {
    const wbGrid = readGrid('a.xlsx', workbook([[''], ['Row2'], [''], [''], ['Row5']]));
    expect(wbGrid.rows).toEqual([['Row2'], ['Row5']]);
    expect(wbGrid.rowNumbers).toEqual([2, 5]);

    const csvGrid = readGrid('a.csv', Buffer.from('\nRow2\n\nRow4\n'));
    expect(csvGrid.rows).toEqual([['Row2'], ['Row4']]);
    expect(csvGrid.rowNumbers).toEqual([2, 4]);
  });

  it('reads the real sample workbook', () => {
    const file = 'public/samples/messy_class.xlsx';
    if (!fs.existsSync(file)) return;
    const grid = readGrid(file, fs.readFileSync(file));
    expect(grid.rows.length).toBeGreaterThan(10);
  });
});

describe('classLayout', () => {
  it('reads the messy_class sample workbook completely by code', () => {
    const file = 'public/samples/messy_class.xlsx';
    const grid = readGrid(file, fs.readFileSync(file));
    const result = readClassLayout(grid, schema);
    expect(result).not.toBeNull();
    expect(result!.students).toHaveLength(16);
    expect(result!.classDetails).toEqual({
      schoolName: 'Sample National High School',
      department: 'Senior High School Department',
      year: '2026-2027',
      strand: 'ABM',
      gradeLevel: '12',
      section: 'ABM12-A',
      teacher: 'Ms. Rosa D. Lim',
      principal: 'Dr. Elena Navarro'
    });
    const first = result!.students[0];
    expect(first.strand).toBeUndefined();
    expect(first.sex).toBe('Female');
    expect(first.birthdate).toBe('2008-09-15');
    expect(first.grades.media_information_literacy).toEqual({ q1: 89, q2: 93, final: 91 });
    expect(first.grades.pe_health_first).toEqual({ q1: 95, q2: 87, final: 91 });
    expect(first.grades.pe_health_second).toEqual({ q3: 88, q4: 95, final: 92 });
    expect(first.grades.community_engagement).toEqual({ q3: 89, q4: 95, final: 92 });
    expect(first.attendance.schoolDays.jun).toBe(10);
    expect(first.attendance.months.aug).toBe(21);
    expect(first.attendance.absent.aug).toBe(2);
    expect(result!.students[2].grades.philosophy?.q1).toBeNull();
    expect(result!.mapping.filter((m) => m.field.startsWith('grade:'))).toHaveLength(54);
    expect(result!.warnings.some((w) => w.includes('1 total/signature row'))).toBe(true);
  });

  it('returns null when the sheet does not match two-row headers', () => {
    const grid = readGrid('a.xlsx', workbook([['Name', 'Something'], ['Santos, Maria', 90]]));
    expect(readClassLayout(grid, schema)).toBeNull();
  });
});

describe('sf10Form', () => {
  it('reads standard SF10 fixed cells, strips underscores, normalizes dates and categories', () => {
    const buf = makeSparseSheet({
      A1: 'SENIOR HIGH SCHOOL STUDENT PERMANENT RECORD',
      F8: 'DELA CRUZ', Y8: 'JUAN', AZ8: 'REYES',
      C9: '118800990011', AA9: '2008-03-04', AN9: 'MALE', BH9: '2024-06-03',
      A13: 'X', N13: '88', P14: '2024-04-15', S13: 'X', AH13: '90', Z14: 'Sample JHS', AW14: 'Iloilo City',
      AH16: 'X', AP16: 'Other Credential',
      E23: 'Sample SHS', AF23: '442568', AS23: 'Grade 11', BA23: 'SY 2024-25', BK23: '1ST',
      G25: 'ACAD: ABM', AS25: 'ABM 11-A',
      A31: 'Core', I31: 'Oral Communication', AT31: 85, AY31: 87, BD31: 86, BI31: 'passed',
      A32: 'Other_Subjects', I32: 'Business Math', AT32: 88, AY32: 90, BD32: 89, BI32: 'PASSED',
      BD43: 88, BI43: 'PASSED', E45: 'Promoted', A49: 'MS. REYES', Y49: 'DR. CORTEZ, PHD', AZ49: '2025-04-25',
      S52: '2025-05-01', AC52: '2025-05-30', AL52: 'Summer School', BK52: '442568', J63: 'MR. CRUZ',
      A58: 'Core', I58: 'General Math', AT58: 72, AY58: 80, BD58: 76, BI58: 'PASSED',
      A110: 'Page 2',
      E111: 'Sample SHS', AF111: '442568', AS111: '12', BA111: '2025-2026', BK111: '1ST',
      G112: 'ACAD: ABM', AS112: 'ABM 12-A',
      A118: 'Applied', I118: 'Practical Research 2', AT118: 90, AY118: 92, BD118: 91, BI118: 'PASSED',
      BD130: 91, BI130: 'PASSED', A136: 'MS. LIM', Y136: 'DR. CORTEZ, PHD',
      A197: 'Track/Strand Accomplished:', J197: '____ACAD: ABM____', BK197: 89.5,
      J198: '____', BI198: '2026-06-03',
      A200: 'Certified by:', A201: 'DR. CORTEZ, PHD', T201: '___________',
      A218: 'REMARKS:', A219: 'For college admission', J220: '2026-06-10'
    }, 'ABM');

    const out = readSf10Forms(readSheets('sf10.xlsx', buf));
    expect(out.students).toHaveLength(1);
    const stu = out.students[0];
    expect(stu).toMatchObject({ lastName: 'DELA CRUZ', firstName: 'JUAN', middleName: 'REYES', lrn: '118800990011', birthdate: '03/04/2008', sex: 'MALE' });
    expect(stu.sf10!.eligibility).toMatchObject({ hsCompleter: true, jhsCompleter: true, othersChecked: true, admissionDate: '06/03/2024', schoolName: 'Sample JHS' });
    expect(stu.sf10!.semesters).toHaveLength(2);
    expect(stu.sf10!.semesters[0]).toMatchObject({
      school: 'Sample SHS', schoolId: '442568', gradeLevel: '11', sy: '2024-2025', sem: '1',
      adviser: 'MS. REYES', principal: 'DR. CORTEZ, PHD', principalExact: true, dateChecked: '04/25/2025'
    });
    expect(stu.sf10!.semesters[0].rows[1]).toMatchObject({ category: 'Specialized', subject: 'Business Math', action: 'PASSED' });
    expect(stu.sf10!.semesters[0].remedial.rows[0]).toMatchObject({ subject: 'General Math', final: '72', remedialMark: '80', recomputed: '76' });
    expect(stu.sf10!.completion).toMatchObject({
      trackAccomplished: 'ACAD: ABM', shsAverage: '89.5', awards: '', graduationDate: '06/03/2026',
      certifiedBy: 'DR. CORTEZ, PHD', sealDate: '', purpose: 'For college admission', dateIssued: '06/10/2026'
    });
  });

  it('reads compact page-2 SF10 geometry', () => {
    const buf = makeSparseSheet({
      A1: 'SENIOR HIGH SCHOOL STUDENT PERMANENT RECORD',
      F8: 'SANTOS', Y8: 'MARIA', C9: '123456789012',
      A109: 'Page 2',
      E110: 'Sample SHS', AF110: '442568', AS110: '12', BA110: '2025-2026', BK110: '1ST',
      A117: 'Core', I117: 'Philosophy', AT117: 88, AY117: 90, BD117: 89, BI117: 'PASSED',
      A196: 'Track/Strand Accomplished:', J196: '____ACAD: HUMSS____', BK196: 89,
      J197: 'WITH HONORS', BI197: '2026-06-03',
      A199: 'Certified by:', A200: 'DR. NAVARRO', T200: '2026-06-04',
      A217: 'REMARKS:', A218: 'Employment', J220: '2026-06-05'
    }, 'HUMSS');

    const out = readSf10Forms(readSheets('sf10.xlsx', buf));
    const sf10 = out.students[0].sf10!;
    expect(sf10.semesters).toHaveLength(1);
    expect(sf10.semesters[0]).toMatchObject({ gradeLevel: '12', sy: '2025-2026', sem: '1' });
    expect(sf10.completion).toMatchObject({
      trackAccomplished: 'ACAD: HUMSS', shsAverage: '89', awards: 'WITH HONORS',
      graduationDate: '06/03/2026', certifiedBy: 'DR. NAVARRO', sealDate: '06/04/2026',
      purpose: 'Employment', dateIssued: '06/05/2026'
    });
  });

  it('skips bad sheets with warnings and throws when no valid learner exists', () => {
    const bad = makeSparseSheet({ A1: 'SENIOR HIGH SCHOOL STUDENT PERMANENT RECORD', A2: 'No learner' }, 'Bad');
    const good = makeSparseSheet({
      A1: 'SENIOR HIGH SCHOOL STUDENT PERMANENT RECORD', F8: 'CRUZ', Y8: 'ANA',
      A31: 'Core', I31: 'Math', BD31: 85, BI31: 'PASSED'
    }, 'Good');
    const partial = readSf10Forms([...readSheets('b.xlsx', bad), ...readSheets('g.xlsx', good)]);
    expect(partial.students).toHaveLength(1);
    expect(partial.warnings).toHaveLength(1);
    expect(() => readSf10Forms(readSheets('b.xlsx', bad))).toThrow(MappingError);
  });
});

describe('details normalizers', () => {
  it('normalises school year, grade level and semester', async () => {
    const { normSy, normGrade, normSem } = await import('@/server/import/details');
    expect([normSy('S.Y. 2024-2025'), normSy('2024/25'), normSy('2024-2027'), normSy('2024')]).toEqual(['2024-2025', '2024-2025', '', '']);
    expect([normGrade('Grade 12'), normGrade('XI'), normGrade('')]).toEqual(['12', '11', '']);
    expect([normSem('1st'), normSem('Second Semester'), normSem('x')]).toEqual(['1', '2', '']);
  });
});

describe('guard', () => {
  beforeEach(() => limiter.reset());
  afterEach(() => { delete process.env.AI_RATE_LIMIT; delete process.env.AI_DAILY_CAP; delete process.env.APP_ACCESS_CODE; });
  const req = (headers: Record<string, string> = {}) => new Request('http://x/api', { method: 'POST', headers });

  it('rate limits per visitor', () => {
    process.env.AI_RATE_LIMIT = '2';
    guard(req()); guard(req());
    expect(() => guard(req())).toThrow(HttpError);
  });
  it('enforces the daily cap', () => {
    process.env.AI_DAILY_CAP = '1';
    limiter.takeCall();
    expect(() => limiter.takeCall()).toThrow();
  });
  it('has no limits unless configured', () => {
    const cfg = limits();
    expect([cfg.rateLimit, cfg.dailyCap]).toEqual([0, 0]);
    for (let i = 0; i < 50; i += 1) guard(req());
    for (let i = 0; i < 50; i += 1) limiter.takeCall();
  });
  it('requires the access code when set', () => {
    process.env.APP_ACCESS_CODE = 'secret';
    expect(() => guard(req())).toThrow(HttpError);
    expect(() => guard(req({ 'x-access-code': 'wrong' }))).toThrow(HttpError);
    expect(() => guard(req({ 'x-access-code': 'secret' }))).not.toThrow();
  });
});

describe('llm', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const k of ['AI_API_KEY', 'AI_PROVIDER', 'AI_PROVIDERS', 'AI_ROTATE', 'GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY']) delete process.env[k];
  });
  it('parses fenced JSON', () => {
    expect(parseJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(() => parseJson('nope')).toThrow(AiError);
  });
  it('needs a key for hosted providers', async () => {
    process.env.AI_PROVIDER = 'gemini';
    await expect(callAi('p', { name: 't', input_schema: {} })).rejects.toMatchObject({ kind: 'config' });
  });
  it('sends an OpenAI-style request and returns JSON', async () => {
    process.env.AI_PROVIDER = 'groq'; process.env.AI_API_KEY = 'k';
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"a":"ok"}' }, finish_reason: 'stop' }] })));
    vi.stubGlobal('fetch', fetchMock);
    await expect(callAi('hello', { name: 't', input_schema: {} })).resolves.toEqual({ a: 'ok' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/groq\.com\/openai\/v1\/chat\/completions$/);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer k');
  });
  const ok = () => new Response(JSON.stringify({ choices: [{ message: { content: '{"a":"ok"}' }, finish_reason: 'stop' }] }));
  it('falls back to the next provider when the first is out of quota', async () => {
    process.env.GEMINI_API_KEY = 'g'; process.env.GROQ_API_KEY = 'q';
    const fetchMock = vi.fn(async (url: string) => (url.includes('googleapis') ? new Response('', { status: 429 }) : ok()));
    vi.stubGlobal('fetch', fetchMock);
    await expect(callAi('hi', { name: 't', input_schema: {} })).resolves.toEqual({ a: 'ok' });
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([expect.stringMatching(/googleapis/), expect.stringMatching(/groq\.com/)]);
  });
  it('rotates between keys when AI_ROTATE=1', async () => {
    process.env.GROQ_API_KEY = 'k1,k2'; process.env.AI_ROTATE = '1';
    const fetchMock = vi.fn(async () => ok());
    vi.stubGlobal('fetch', fetchMock);
    for (let i = 0; i < 2; i++) await callAi('hi', { name: 't', input_schema: {} });
    const auth = fetchMock.mock.calls.map((c) => ((c as unknown as [string, RequestInit])[1].headers as Record<string, string>).Authorization);
    expect(new Set(auth).size).toBe(2);
  });
});

describe('sf10 roster mode', () => {
  const rows: unknown[][] = [
    ['LRN', 'LAST NAME', 'FIRST NAME', 'ADVISER', 'GRADE 11', '', '', 'GRADE 11', '', ''],
    ['', '', '', '', 'COR 001 - Oral Communication in Context', '', '', 'COR 002 - Reading and Writing Skills', '', ''],
    ['', '', '', '', 'Q1', 'Q2', 'FINAL', 'Q1', 'Q2', 'FINAL'],
    ['117624130043', 'CULLO', 'PRINCESS', 'MS. GALLO', 84, 86, 85, 87, 86, 87],
    ['123456789012', 'REYES', 'JUAN', 'MS. GALLO', 78, 82, 80, '', '', ''],
    ['', '', '', '', '', '', '', '', '', '']
  ];
  const rawMapping = {
    first_data_row: 4,
    learner: { lrn: 'A', lastName: 'B', firstName: 'C', adviser: 'D' },
    subjects: [
      { name: 'Oral Communication in Context', category: 'Core', gradeLevel: '11', sem: '1', q1: 'E', q2: 'F', final: 'G' },
      { name: 'Reading and Writing Skills', category: 'Core', gradeLevel: '11', sem: '2', q1: 'H', q2: 'I', final: 'J' }
    ]
  };

  it('is not mistaken for a form, and builds one SF10 per learner', async () => {
    const { looksLikeForm, buildRoster } = await import('@/server/import/sf10Roster');
    const grid = readSheets('x.xlsx', workbook(rows))[0];
    expect(looksLikeForm(grid)).toBe(false);
    const out = buildRoster(rawMapping, grid);
    expect(out.students).toHaveLength(2);
    const a = out.students[0];
    expect(a.lrn).toBe('117624130043');
    expect(a.sf10!.semesters.map((s) => `${s.gradeLevel}-${s.sem}`)).toEqual(['11-1', '11-2']);
    expect(a.sf10!.semesters[0].rows[0]).toMatchObject({ subject: 'Oral Communication in Context', q1: '84', q2: '86', final: '85', action: 'PASSED' });
    expect(a.sf10!.semesters[0].average).toBe('85');
    expect(a.sf10!.semesters[0].adviser).toBe('MS. GALLO');
    expect(a.sf10!.semesters[0].school).toBe('');
    expect(a.sf10!.semesters[0].sy).toBe('');
    expect(out.students[1].sf10!.semesters).toHaveLength(1);
    expect(out.warnings.some((w) => w.includes('LRN'))).toBe(false);
  });

  it('uses each grade level\'s own section column and never invents a school year', async () => {
    const { buildRoster } = await import('@/server/import/sf10Roster');
    const sheet: unknown[][] = [
      ['LRN', 'LAST NAME', 'GRADE 11 SECTION', 'GRADE 12 SECTION', 'G11', '', 'G12', ''],
      ['', '', '', '', 'Q1', 'FINAL', 'Q1', 'FINAL'],
      ['117624130043', 'CULLO', 'ABM11-1', 'ABM12-1', 84, 85, 88, 89]
    ];
    const grid = readSheets('x.xlsx', workbook(sheet))[0];
    const raw = {
      first_data_row: 3, learner: { lrn: 'A', lastName: 'B', section11: 'C', section12: 'D' },
      subjects: [
        { name: 'Oral Communication', gradeLevel: '11', sem: '1', q1: 'E', final: 'F' },
        { name: 'Statistics', gradeLevel: '12', sem: '1', q1: 'G', final: 'H' }
      ],
      class_details: { year: '2024-2025', schoolName: 'Invented National High School' }
    };
    const out = buildRoster(raw, grid);
    const sems = out.students[0].sf10!.semesters;
    expect(sems.map((s) => `${s.gradeLevel}:${s.section}`)).toEqual(['11:ABM11-1', '12:ABM12-1']);
    expect(sems.every((s) => s.sy === '' && s.school === '')).toBe(true);
  });

  it('keeps reading past total rows and reports skipped rows', async () => {
    const { buildRoster } = await import('@/server/import/sf10Roster');
    const body: unknown[][] = [];
    for (let i = 0; i < 900; i += 1) {
      body.push([String(100000000000 + i), `LAST${i}`, 'FIRST', 'MS. GALLO', 80, 82, 81, '', '', '']);
      if (i % 300 === 299) body.push(['', 'TOTAL', '', '', '', '', '', '', '', '']);
    }
    body.push(['', 'NOGRADE', 'X', '', '', '', '', '', '', '']);
    const grid = readSheets('x.xlsx', workbook([...rows.slice(0, 3), ...body]))[0];
    const out = buildRoster(rawMapping, grid);
    expect(out.students).toHaveLength(900);
    expect(out.warnings.some((w) => w.includes('3 total/signature'))).toBe(true);
    expect(out.warnings.some((w) => w.includes('1 learner row skipped'))).toBe(true);
  });

  it('warns when the LRN column does not hold LRNs', async () => {
    const { buildRoster } = await import('@/server/import/sf10Roster');
    const grid = readSheets('x.xlsx', workbook(rows))[0];
    const out = buildRoster({ ...rawMapping, learner: { lrn: 'D', lastName: 'B', firstName: 'C' } }, grid);
    expect(out.warnings.some((w) => w.includes('LRN'))).toBe(true);
  });

  it('recognises a real SF10 form', async () => {
    const { looksLikeForm } = await import('@/server/import/sf10Roster');
    const grid = readSheets('x.xlsx', workbook([["LEARNER'S INFORMATION"], ['LAST NAME:', 'CULLO']]))[0];
    expect(looksLikeForm(grid)).toBe(true);
  });
});

describe('sf10 roster layout read by code (no AI)', () => {
  const head = ['#', 'LAST NAME', 'FIRST NAME', 'GENDER', 'LRN', 'GRADE 11', '', '', 'GRADE 11', '', '', 'GRADE 11', '', '', 'GRADE 11', '', '', 'GRADE 11', '', ''];
  const subj = ['', '', '', '', '', 'COR 001 - Oral Communication', '', '', 'STM 001 - Pre-Calculus', '', '', 'COR 002 - Reading and Writing', '', '', 'SSP 001', '', '', 'APP 005 - Practical Research 1', '', ''];
  const qs = ['', '', '', '', '', 'Q1', 'Q2', 'FINAL', 'Q1', 'Q2', 'FINAL', 'Q1', 'Q2', 'FINAL', 'Q1', 'Q2', 'FINAL', 'Q1', 'Q2', 'FINAL'];
  const data: unknown[][] = [
    ['1', 'CULLO', 'PRINCESS', 'FEMALE', '117624130043', 84, 86, 85, 80, 81, 81, 75, 75, 75, 'C', 'C', 'C', 0, 0, 0],
    ['2', 'REYES', 'JUAN', 'MALE', '123456789012', 78, 82, 80, '', '', 0, 88, 90, 89, '', '', '', 70, 72, 71]
  ];
  it('maps columns from the header text, drops 0 placeholders and letter marks, and splits semesters from the subject order', async () => {
    const { runRosterImport } = await import('@/server/import/sf10Roster');
    const grid = readSheets('x.xlsx', workbook([head, subj, qs, ...data]))[0];
    const out = await runRosterImport(grid);
    expect(out.students).toHaveLength(2);
    const a = out.students[0].sf10!.semesters;
    expect(a.map((s) => `${s.gradeLevel}-${s.sem}`)).toEqual(['11-1', '11-2']);
    expect(a[0].rows.map((r) => [r.subject, r.q1, r.q2, r.final])).toEqual([['Oral Communication', '84', '86', '85'], ['Pre-Calculus', '80', '81', '81']]);
    expect(a[1].rows).toHaveLength(1);
    expect(out.students[1].sf10!.semesters[0].rows.map((r) => r.subject)).toEqual(['Oral Communication']);
    expect(out.students[0].lrn).toBe('117624130043');
    expect(out.students[0].sex).toBe('FEMALE');
  });

  it('refuses an unrecognised grading workbook with a clear code-only error', async () => {
    const { detectRosterLayout } = await import('@/server/import/rosterLayout');
    const { runRosterImport } = await import('@/server/import/sf10Roster');
    const grid = readGrid('a.xlsx', workbook([['Name', 'Something'], ['DELA CRUZ, JUAN', 90], ['SANTOS, MARIA', 88]]));
    expect(detectRosterLayout(grid)).toBeNull();
    await expect(runRosterImport(grid)).rejects.toThrow(MappingError);
    await expect(runRosterImport(grid)).rejects.toThrow(/read by code only|by code only/);
  });
});

describe('toCol', () => {
  it('accepts numbers, numeric strings, "7(H)" and letters', async () => {
    const { toCol } = await import('@/server/import/sf10Roster');
    expect([toCol(7, 50), toCol('7', 50), toCol('7(H)', 50), toCol('H', 50), toCol('AB', 50), toCol('b', 50)]).toEqual([7, 7, 7, 7, 27, 1]);
    expect([toCol(-1, 50), toCol(99, 50), toCol('zzz', 50), toCol(null, 50), toCol('x1', 50)]).toEqual([-1, -1, -1, -1, -1]);
  });
});

describe('splitSemesters', () => {
  it('starts semester 2 where the COR code restarts', async () => {
    const { splitSemesters } = await import('@/server/import/sf10Roster');
    const codes = ['APP 001', 'COR 001', 'COR 003', 'COR 005', 'COR 007', 'COR 008', 'COR 011', 'COR 012', 'COR 017', 'ABM 001', 'COR 002', 'COR 004', 'COR 006', 'COR 009', 'APP 005', 'ABM 002'];
    const subjects = codes.map((code) => ({ code, gradeLevel: '11', sem: '1' }));
    const warnings: string[] = [];
    splitSemesters(subjects, warnings);
    expect(subjects.map((s) => s.sem).join('')).toBe('1111111111222222');
    expect(warnings).toHaveLength(1);
    const few = [{ code: 'COR 005', gradeLevel: '12', sem: '2' }, { code: 'COR 001', gradeLevel: '12', sem: '2' }];
    splitSemesters(few);
    expect(few.map((s) => s.sem)).toEqual(['2', '2']);
  });
});

describe('sf10 quality and bulk details', () => {
  const mk = (id: number, lrn: string, finals: string[], school = '', sy = ''): import('@/lib/domain/types').Student => ({
    id, roll: '', name: `L${id}`, age: '', sex: '', lrn, grades: {}, attendance: { present: null, total: null, months: {}, schoolDays: {}, absent: {} },
    transfer: {}, observedValues: {}, comment: '', commentReviewed: true, traits: null, nextSteps: null,
    sf10: {
      eligibility: {}, completion: {},
      semesters: [{ school, schoolId: '', gradeLevel: '11', sy, sem: '1', track: '', section: '', average: '', averageAction: '', remarks: '', adviser: '', principal: '', dateChecked: '',
        rows: finals.map((f, i) => ({ category: 'Core', subject: `S${i}`, q1: '', q2: '', final: f, action: '' })),
        remedial: { from: '', to: '', school: '', schoolId: '', teacher: '', rows: [] } }]
    }
  });

  it('flags missing LRN, missing finals and missing details', async () => {
    const { learnerIssues, expectedSemesters } = await import('@/lib/sf10/quality');
    const { initialState } = await import('@/lib/state/store');
    const good = mk(1, '115675140180', ['80', '81'], 'PUI', '2024-2025');
    const bad = mk(2, '', ['80', ''], '', '');
    const all = [good, bad];
    expect(learnerIssues(good, initialState, expectedSemesters(all))).toEqual([]);
    const kinds = learnerIssues(bad, initialState, expectedSemesters(all)).map((i) => i.kind).sort();
    expect(kinds).toEqual(['details', 'grade', 'lrn']);
  });

  it('applies details only to blanks unless told to overwrite, and only to the chosen learners', async () => {
    const { applyDetails, emptyDetails } = await import('@/lib/sf10/quality');
    const a = mk(1, '1', ['80'], 'KEEP ME', ''), b = mk(2, '2', ['80'], '', '');
    const v = { ...emptyDetails, schoolName: 'PHINMA', sy: '2024-2025', principal: 'DR. LIM' };
    const r1 = applyDetails([a, b], new Set([1, 2]), v, false);
    expect(r1.changed).toBe(2);
    expect(r1.students[0].sf10!.semesters[0].school).toBe('KEEP ME');
    expect(r1.students[1].sf10!.semesters[0].school).toBe('PHINMA');
    expect(r1.students[1].sf10!.completion.certifiedBy).toBe('DR. LIM');
    const r2 = applyDetails([a, b], new Set([1]), v, true);
    expect(r2.students[0].sf10!.semesters[0].school).toBe('PHINMA');
    expect(r2.students[1].sf10!.semesters[0].school).toBe('');
    const r3 = applyDetails([a], new Set([1]), { ...emptyDetails, sy: '2025-2026', syLevel: '12' }, true);
    expect(r3.changed).toBe(0);
  });
});

describe('accuracy checks on mapped columns', () => {
  it('flags a grade column that does not hold grades, duplicate LRNs and names with numbers', async () => {
    const { gradeColumnWarnings, learnerColumnWarnings } = await import('@/server/import/checks');
    const grid = readSheets('x.xlsx', workbook([
      ['LRN', 'NAME', 'MATH', 'REMARKS'],
      ['111111111111', 'CRUZ, ANA', 88, 'good'],
      ['111111111111', 'CRUZ, ANA', 90, 'late'],
      ['222222222222', 'REYES 12', 91, 'ok']
    ]))[0];
    const grades = gradeColumnWarnings(grid, 1, [{ col: 2, label: 'Math' }, { col: 3, label: 'Remarks' }]);
    expect(grades).toHaveLength(1);
    expect(grades[0]).toContain('Remarks');
    const learners = learnerColumnWarnings(grid, 1, { name: 1, lrn: 0 });
    expect(learners.some((w) => w.includes('LRN'))).toBe(true);
    expect(learners.some((w) => w.includes('more than once'))).toBe(true);
    expect(learners.some((w) => w.includes('contain numbers'))).toBe(true);
  });

  it('SF9 import keeps reading past a total row and reports it', async () => {
    const grid = readSheets('x.xlsx', workbook([
      ['NAME'], ['A ONE'], ['B TWO'], ['Total'], ['C THREE']
    ]))[0];
    const out = applyMapping(grid, { columns: new Map([[0, 'name']]), first: 1, details: {} }, { subjects: [], months: [], coreValues: [], transferFields: [] });
    expect(out.students.map((s) => s.name)).toEqual(['A ONE', 'B TWO', 'C THREE']);
    expect(out.warnings.some((w) => w.includes('1 total/signature row'))).toBe(true);
  });
});
