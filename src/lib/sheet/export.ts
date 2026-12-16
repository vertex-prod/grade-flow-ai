/** Downloads the SF9 / SF10 of the chosen learners as an Excel (.xlsx) workbook, one sheet per learner, in the school's own form. */
import { saveBlob, type Downloaded } from '@/lib/pdf/sf9';
import { sf10Cells } from '@/lib/sheet/sf10Cells';
import { sf9Cells, sf9TemplateFor } from '@/lib/sheet/sf9Cells';
import { learnerMeta } from '@/lib/sf10/record';
import { cellText } from '@/lib/sheet/geometry';
import { cellsWithBindings, colName, refOf, type Bindings, type SheetTemplate } from '@/lib/sheet/template';
import { buildXlsx, type XlsxData, type XlsxSheet } from '@/lib/sheet/xlsx';
import type { AppState, Student } from '@/lib/domain/types';

const bytes = async (url: string): Promise<Uint8Array | null> => {
  try { const r = await fetch(url); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; } catch { return null; }
};
const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const sheetName = (s: Student, i: number) => `${i + 1} ${s.name}`;

export async function downloadSf9Xlsx(students: Student[], state: AppState, filename: string): Promise<Downloaded> {
  const logo = await bytes(state.school.logo || '/assets/sf9-seal.png');
  const sheets = students.map((s, i) => ({ name: sheetName(s, i), ...sf9Cells(s, state) }));
  return saveBlob(new Blob([await buildXlsx('sf9', sheets, [logo]) as BlobPart], { type: MIME }), filename);
}

export async function downloadSf10Xlsx(students: Student[], state: AppState, filename: string): Promise<Downloaded> {
  const [logo, seal] = await Promise.all([bytes('/assets/deped-logo.png'), bytes('/assets/deped-seal.png')]);
  const sheets = students.map((s, i) => { const c = sf10Cells(s, state); return { name: sheetName(s, i), template: c.template, bindings: c.bindings }; });
  return saveBlob(new Blob([await buildXlsx('sf10', sheets, [logo, seal]) as BlobPart], { type: MIME }), filename);
}

/** One learner's form: the template of their strand and what goes in each cell. */
export interface Item { group: string; student: Student; template: SheetTemplate; bindings: Bindings }

/**
 * One workbook like the school's own: a sheet per strand showing one learner, with a green number cell that changes the learner in Excel itself
 * (every value that differs between learners is looked up in a data sheet), plus SHSLIST to find a learner's number.
 */
export async function liveWorkbook(kind: 'sf9' | 'sf10', items: Item[], images: (Uint8Array | null)[]): Promise<Uint8Array> {
  const groups = new Map<string, Item[]>();
  items.forEach((it) => groups.set(it.group, [...(groups.get(it.group) ?? []), it]));
  const sheets: XlsxSheet[] = [], data: XlsxData[] = [];
  const list: (string | number)[][] = [['Sheet', 'No.', 'LRN', 'Name', 'Section']];
  groups.forEach((rows, group) => {
    const first = rows[0];
    // Every cell the app fills for any learner of this strand.
    const bindings: Bindings = new Map(first.bindings);
    rows.forEach((row) => row.bindings.forEach((b, ref) => { if (!bindings.has(ref)) bindings.set(ref, { text: '', span: b.span, kind: b.kind }); }));
    const cells = cellsWithBindings(first.template, bindings);
    const texts = rows.map((row) => cells.map((cell) => cellText(cell, row.bindings)));
    const varying = cells.map((_, i) => i).filter((i) => texts.some((t) => t[i] !== texts[0][i]));
    const dataName = `${group} data`;
    // The last column holds the name and LRN of each learner, for the search cell.
    const searchCol = colName(varying.length + 1);
    data.push({ name: dataName, hidden: true, rows: [['No.', ...varying.map((i) => refOf(cells[i].r, cells[i].c)), 'Search'], ...texts.map((t, n) => [n + 1, ...varying.map((i) => t[i]), `${rows[n].student.name} ${rows[n].student.lrn}`])] });
    const last = rows.length + 1;
    // The green learner-number cell: AF7 on the SF9 (where the school's own workbook has it), the first free column on the SF10.
    const at = kind === 'sf9' ? { r: 6, c: first.template.cols.length - 1 } : { r: 1, c: first.template.cols.length };
    // Below it: the search cell, and the cell with the learner number the form really uses (the search result when something is typed, else the picked number).
    const search = { r: at.r + 2, c: at.c }, picked = `$${colName(at.c)}$${at.r + 1}`, typed = `$${colName(search.c)}$${search.r + 1}`;
    const effective = { r: at.r + 4, c: at.c, formula: `IF(${typed}="",${picked},IFERROR(MATCH("*"&${typed}&"*",'${dataName}'!$${searchCol}$2:$${searchCol}$${last},0),${picked}))` };
    const formulas = new Map<string, { f: string; v: string }>();
    varying.forEach((i, k) => {
      const col = colName(k + 1), look = `INDEX('${dataName}'!$${col}$1:$${col}$${last},$${colName(effective.c)}$${effective.r + 1}+1)`;
      formulas.set(refOf(cells[i].r, cells[i].c), { f: `IF(${look}="","",${look})`, v: texts[0][i] });
    });
    sheets.push({ name: group, template: first.template, bindings, live: { selector: { ...at, value: 1, max: rows.length, list: `'${dataName}'!$A$2:$A$${last}`, search, effective }, formulas } });
    rows.forEach((row, n) => list.push([group, n + 1, row.student.lrn, row.student.name, row.student.section ?? '']));
  });
  data.unshift({ name: 'SHSLIST', rows: list });
  return buildXlsx(kind, sheets, images, data);
}

export async function downloadSf9Workbook(students: Student[], state: AppState, filename: string): Promise<Downloaded> {
  const logo = await bytes(state.school.logo || '/assets/sf9-seal.png');
  const items = students.map((student) => ({ student, ...sf9Cells(student, state), group: sf9TemplateFor(student, state).sheet }));
  return saveBlob(new Blob([await liveWorkbook('sf9', items, [logo]) as BlobPart], { type: MIME }), filename);
}

export async function downloadSf10Workbook(students: Student[], state: AppState, filename: string): Promise<Downloaded> {
  const [logo, seal] = await Promise.all([bytes('/assets/deped-logo.png'), bytes('/assets/deped-seal.png')]);
  const items = students.map((student) => { const c = sf10Cells(student, state); return { student, template: c.template, bindings: c.bindings, group: learnerMeta(student, state).strand || 'SF10' }; }); // one sheet (tab) per strand, like the SF9; the strand a record was read from its own semesters
  return saveBlob(new Blob([await liveWorkbook('sf10', items, [logo, seal]) as BlobPart], { type: MIME }), filename);
}
