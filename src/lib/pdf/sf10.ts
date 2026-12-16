/** Draws the SF10 permanent records (the school's Excel form: Folio 8.5 x 13 in, portrait, two pages per learner) into one PDF; download and print. */
import { loadLogoData, printPdfUrl, saveBlob, type Downloaded } from '@/lib/pdf/sf9';
import { buildSheetPdf } from '@/lib/sheet/pdf';
import { sf10Cells } from '@/lib/sheet/sf10Cells';
import { printArea, SF10_PAGES } from '@/lib/sheet/template';
import type { AppState, Student } from '@/lib/domain/types';

async function buildSf10(students: Student[], state: AppState) {
  const [logo, seal] = await Promise.all([loadLogoData('/assets/deped-logo.png').catch(() => null), loadLogoData('/assets/deped-seal.png').catch(() => null)]);
  const jobs = students.map((student) => { const { template, bindings } = sf10Cells(student, state); return { template, bindings, pages: SF10_PAGES, cols: printArea(template).cols }; });
  return buildSheetPdf('sf10', jobs, [logo, seal], 'SF10 permanent records', state.paperSize);
}

/** Builds the SF10 PDF for the given learners and downloads it. */
export async function downloadSf10(students: Student[], state: AppState, filename: string): Promise<Downloaded> {
  return saveBlob((await buildSf10(students, state)).output('blob'), filename);
}

/** Builds the SF10 PDF for the given learners and opens the print dialog. */
export async function printSf10(students: Student[], state: AppState) {
  const doc = await buildSf10(students, state);
  printPdfUrl(URL.createObjectURL(doc.output('blob')));
}
