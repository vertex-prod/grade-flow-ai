/** Downloads the SF9 / SF10 of the chosen learners as an Excel (.xlsx) workbook, one sheet per learner, in the school's own form. */
import { saveBlob, type Downloaded } from '@/lib/pdf/sf9';
import { sf10Cells } from '@/lib/sheet/sf10Cells';
import { sf9Cells } from '@/lib/sheet/sf9Cells';
import { buildXlsx } from '@/lib/sheet/xlsx';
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
