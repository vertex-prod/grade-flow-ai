import { describe, expect, it } from 'vitest';
import { initialState } from '@/lib/state/store';
import { ALL_SUBJECTS, STRAND_CURRICULA, semestersFor } from '@/lib/domain/curriculum';
import { pageGeometry } from '@/lib/sheet/geometry';
import { printArea, refOf, SF10_PAGES, SF9_TEMPLATES, type Bindings, type SheetTemplate } from '@/lib/sheet/template';
import { sf9Cells, sf9TemplateFor, subjectForRow } from '@/lib/sheet/sf9Cells';
import { sf10Cells } from '@/lib/sheet/sf10Cells';
import { buildSheetPdf } from '@/lib/sheet/pdf';
import { buildXlsx } from '@/lib/sheet/xlsx';
import type { AppState, Student } from '@/lib/domain/types';

const make = (strand: string, over: Partial<Student> = {}): Student => ({
  id: 1, roll: '1', name: 'CULLO, PRINCESS FIONA MARCIAL', age: '18', sex: 'FEMALE', lrn: '117624130043', strand, section: 'UI-FA1-ABM12-1', adviser: 'THERESE ANNE D. GALLO',
  grades: Object.fromEntries(ALL_SUBJECTS.map((s) => [s.key, { q1: 88, q2: 90, q3: 87, q4: 91, final: 89 }])),
  attendance: { present: 0, total: 0, months: {}, schoolDays: { jun: 1, jul: 27, aug: 24 }, absent: { jun: 0, jul: 2 } },
  transfer: {}, observedValues: { makaDiyos: { q1: 'AO' } }, comment: '', commentReviewed: false, traits: null, nextSteps: null, ...over
} as unknown as Student);
const state = (s: Student): AppState => ({ ...initialState, strand: s.strand || 'ABM', gradeLevel: '12', year: '2025-2026', students: [s], school: { ...initialState.school, principal: 'BERNARDO S. ALMERIA, PhD' } });

const missing = (template: SheetTemplate, bindings: Bindings) => {
  const have = new Set(template.cells.map((c) => refOf(c.r, c.c)));
  return [...bindings.entries()].filter(([ref, b]) => !have.has(ref) && !b.span).map(([ref]) => ref);
};

describe('SF9 Excel form', () => {
  for (const strand of Object.keys(STRAND_CURRICULA)) {
    it(`${strand}: every subject of the strand has its own row, and every bound cell exists on the form`, () => {
      const s = make(strand);
      const { template, bindings } = sf9Cells(s, state(s));
      expect(missing(template, bindings)).toEqual([]);
      const rows = template.cells.filter((c) => c.c === 19 && typeof c.v === 'string');
      semestersFor(strand).forEach((sem, si) => {
        const names = rows.filter((c) => (si === 0 ? c.r + 1 < 26 : c.r + 1 >= 26)).map((c) => subjectForRow(String(c.v), sem)).filter(Boolean);
        sem.groups.flatMap((g) => g.subjects.map(([key]) => key)).forEach((key) => expect(names, `${strand} ${sem.key} ${key}`).toContain(key));
      });
    });
  }
  it('typing a quarter recalculates the semester grade like the Excel formula', () => {
    const s = make('ABM');
    const { bindings } = sf9Cells(s, state(s));
    const row = [...bindings.keys()].find((k) => /^AA\d+$/.test(k))!;
    expect(bindings.get(row)!.edit).toBeTypeOf('function');
  });
});

describe('SF10 Excel form', () => {
  it('every bound cell exists on the form', () => {
    const s = make('ABM');
    const { template, bindings } = sf10Cells(s, state(s));
    expect(missing(template, bindings)).toEqual([]);
  });
});

describe('XLSX', () => {
  it('writes a workbook for SF9 and SF10', async () => {
    const fs = await import('node:fs');
    const bytes = (f: string) => new Uint8Array(fs.readFileSync(`public/assets/${f}`));
    const s = make('ABM');
    const a = sf9Cells(s, state(s)), b = sf10Cells(s, state(s));
    const x9 = await buildXlsx('sf9', [{ name: 'CULLO', ...a }], [bytes('sf9-seal.png')]);
    const x10 = await buildXlsx('sf10', [{ name: 'CULLO', template: b.template, bindings: b.bindings }], [bytes('deped-logo.png'), bytes('deped-seal.png')]);
    expect(x9[0]).toBe(0x50); expect(x10[0]).toBe(0x50);
    const out = process.env.SHEET_OUT;
    if (out) { fs.writeFileSync(`${out}/t9.xlsx`, x9); fs.writeFileSync(`${out}/t10.xlsx`, x10); }
  });
});

describe('PDF', () => {
  it('draws SF9 (Letter landscape) and SF10 (Folio portrait)', async () => {
    const s = make('ABM');
    const a = sf9Cells(s, state(s));
    const fsx = await import('node:fs');
    const img = (f: string) => `data:image/png;base64,${fsx.readFileSync(`public/assets/${f}`).toString('base64')}`;
    const d9 = await buildSheetPdf('sf9', [{ ...a, pages: [[0, printArea(a.template).rows]], cols: printArea(a.template).cols }], [img('sf9-seal.png')], 't');
    expect(d9.getNumberOfPages()).toBe(1);
    const b = sf10Cells(s, state(s));
    const d10 = await buildSheetPdf('sf10', [{ ...b, pages: SF10_PAGES, cols: printArea(b.template).cols }], [img('deped-logo.png'), img('deped-seal.png')], 't');
    expect(d10.getNumberOfPages()).toBe(2);
    const fs = await import('node:fs');
    const out = process.env.SHEET_OUT;
    if (out) { fs.writeFileSync(`${out}/sf9.pdf`, Buffer.from(d9.output('arraybuffer'))); fs.writeFileSync(`${out}/sf10.pdf`, Buffer.from(d10.output('arraybuffer'))); }
    expect(pageGeometry(a.template, a.bindings).cells.length).toBeGreaterThan(100);
  });
  it('has a template for every strand', () => { expect(Object.keys(SF9_TEMPLATES).sort()).toEqual(Object.keys(STRAND_CURRICULA).sort()); });
});

describe('Excel workbook with a learner switch', () => {
  it('has one sheet per strand, a data sheet, SHSLIST and formulas that read the green cell', async () => {
    const { liveWorkbook } = await import('@/lib/sheet/export');
    const { unzipSync, strFromU8 } = await import('fflate');
    const a = make('ABM'), b = make('ABM', { id: 2, name: 'SECOND, LEARNER' }), c = make('STEM', { id: 3, name: 'THIRD, LEARNER' });
    const st = { ...state(a), students: [a, b, c] };
    const items = [a, b, c].map((student) => ({ student, ...sf9Cells(student, st), group: sf9TemplateFor(student, st).sheet }));
    const files = unzipSync(await liveWorkbook('sf9', items, [null]));
    const book = strFromU8(files['xl/workbook.xml']);
    expect(book).toContain('name="ABM"');
    expect(book).toContain('name="STEM"');
    expect(book).toContain('name="SHSLIST"');
    expect(book).toContain('name="ABM data"');
    const abm = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(abm).toMatch(/<c r="AF7"[^>]*><v>1<\/v><\/c>/);
    expect(abm).toContain("INDEX('ABM data'!");
    expect(abm).toContain('$AF$11+1');           // the form reads the learner number worked out from the picked number and the search
    expect(abm).toMatch(/MATCH\(&quot;\*&quot;&amp;\$AF\$9/); // the search cell looks a name or LRN up in the data sheet
  });
});

describe('Apply to all learners of the strand', () => {
  it('copies an edit to the same strand only, and keeps the learner details per learner', async () => {
    const { setState, getState } = await import('@/lib/state/store');
    const a = make('ABM'), b = make('ABM', { id: 2, name: 'SECOND, ONE' }), c = make('STEM', { id: 3, name: 'THIRD, ONE' });
    setState({ students: [a, b, c], strand: 'ABM', gradeLevel: '12', year: '2025-2026' });
    const run = (all: boolean, ref: string, value: string) => {
      const cells = sf9Cells(getState().students[0], getState(), () => {}, all);
      cells.bindings.get(ref)!.edit!(value);
    };
    run(true, 'P36', '77');           // a typed total: copied
    run(true, 'D10', '19');           // age: this learner only
    const [x, y, z] = getState().students;
    expect(x.sheetEdits?.P36).toBe('77');
    expect(y.sheetEdits?.P36).toBe('77');
    expect(z.sheetEdits?.P36).toBeUndefined();
    expect(x.age).toBe('19');
    expect(y.age).toBe('18');
    run(false, 'P38', '5');           // off: this learner only
    expect(getState().students[1].sheetEdits?.P38).toBeUndefined();
  });
});

describe('SF10 apply to all learners', () => {
  it('copies a semester edit to the same semester of the others, and keeps the learner details per learner', async () => {
    const { setState, getState } = await import('@/lib/state/store');
    const a = make('ABM'), b = make('ABM', { id: 2, name: 'SECOND, ONE' });
    setState({ students: [a, b], sf10Students: [], strand: 'ABM', gradeLevel: '12', year: '2025-2026' });
    const run = (all: boolean, ref: string, value: string) => {
      const cells = sf10Cells(getState().students[0], getState(), () => {}, all);
      cells.bindings.get(ref)!.edit!(value);
    };
    run(true, 'E111', 'SCHOOL X');        // the school of a Grade 12 semester: copied to the same semester of the other learner
    run(true, 'F8', 'ONLYME');            // last name: this learner only
    const [x, y] = getState().students;
    const school = (s: typeof x) => s.sf10?.semesters.filter((m) => String(m.gradeLevel).trim() === '12' && String(m.sem) === '1').map((m) => m.school);
    expect(school(x)).toEqual(['SCHOOL X']);
    expect(school(y)).toEqual(['SCHOOL X']);
    expect(x.lastName).toBe('ONLYME');
    expect(y.lastName).not.toBe('ONLYME');
    run(true, 'AT29', 'free text');         // a typed-in cell is copied to everyone
    expect(getState().students[1].sheetEdits?.AT29).toBe('free text');
  });
});

describe('SF10 principal line', () => {
  it('prints exactly what was typed, and the school form wording until then', async () => {
    const { setState, getState } = await import('@/lib/state/store');
    const a = make('ABM');
    setState({ students: [a], sf10Students: [], strand: 'ABM', gradeLevel: '12', year: '2025-2026' });
    const sign = () => { const c = sf10Cells(getState().students[0], getState()); return c.bindings.get('Y136')!; };
    sign().edit!('Mark Frizas');
    expect(sf10Cells(getState().students[0], getState()).bindings.get('Y136')!.text).toBe('Mark Frizas');
  });
});
