/** Draws the SF10 permanent records (the school's Excel form: Folio 8.5 x 13 in, portrait, two pages per learner) into one PDF or a ZIP by strand; download and print. */
import { loadLogoData, printPdfUrl, safeFilename, saveBlob, type Downloaded } from '@/lib/pdf/sf9';
import { learnerMeta } from '@/lib/sf10/record';
import { buildSheetPdf } from '@/lib/sheet/pdf';
import { sf10Cells } from '@/lib/sheet/sf10Cells';
import { printArea, SF10_PAGES } from '@/lib/sheet/template';
import type { AppState, Student } from '@/lib/domain/types';

async function buildSf10(students: Student[], state: AppState) {
  const [logo, seal] = await Promise.all([loadLogoData('/assets/deped-logo.png').catch(() => null), loadLogoData('/assets/deped-seal.png').catch(() => null)]);
  const jobs = students.map((student) => { const { template, bindings } = sf10Cells(student, state); return { template, bindings, pages: SF10_PAGES, cols: printArea(template).cols }; });
  return buildSheetPdf('sf10', jobs, [logo, seal], 'SF10 permanent records');
}

export interface DownloadSf10Options {
  filename?: string;
  single?: boolean;
  onProgress?: (done: number, total: number) => void;
}

/**
 * Several learners: a ZIP with one folder per strand (STEM, GAS, HUMSS...), each holding one PDF per section.
 * One learner (or `single: true`): a single PDF.
 */
export async function downloadSf10(
  students: Student[],
  state: AppState,
  filenameOrOptions: string | DownloadSf10Options = {}
): Promise<Downloaded> {
  const opts: DownloadSf10Options = typeof filenameOrOptions === 'string' ? { filename: filenameOrOptions } : filenameOrOptions;
  if (students.length <= 1 || opts.single) {
    const first = students[0];
    const meta = first ? learnerMeta(first, state) : { section: state.section };
    const filename = opts.filename || `SF10_${safeFilename(meta.section || state.section || 'Class')}_${safeFilename(first?.name || 'Record')}.pdf`;
    return saveBlob((await buildSf10(students, state)).output('blob'), filename);
  }

  const { zipSync } = await import('fflate');
  const folders = new Map<string, Map<string, Student[]>>();
  students.forEach((student) => {
    const meta = learnerMeta(student, state);
    const strand = safeFilename(meta.strand || 'Other');
    const section = safeFilename(meta.section || state.section || 'Class');
    if (!folders.has(strand)) folders.set(strand, new Map());
    const sections = folders.get(strand)!;
    sections.set(section, [...(sections.get(section) ?? []), student]);
  });

  const files: Record<string, Uint8Array> = {};
  const totalSections = [...folders.values()].reduce((n, sections) => n + sections.size, 0);
  let doneSections = 0;
  opts.onProgress?.(0, totalSections);
  for (const [strand, sections] of [...folders.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    for (const [section, list] of [...sections.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))) {
      const doc = await buildSf10(list, state);
      files[`${strand}/SF10_${section}.pdf`] = new Uint8Array(doc.output('arraybuffer'));
      opts.onProgress?.(++doneSections, totalSections);
      await new Promise((resolve) => setTimeout(resolve)); // let the page breathe between sections
    }
  }

  const zip = zipSync(files, { level: 0 }); // PDFs are already compressed
  const zipName = opts.filename && /\.zip$/i.test(opts.filename)
    ? opts.filename
    : `SF10_${safeFilename(state.className || 'Class')}_${students.length}-Records.zip`;
  return saveBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), zipName);
}

/** Builds the SF10 PDF for the given learners and opens the print dialog. */
export async function printSf10(students: Student[], state: AppState) {
  const doc = await buildSf10(students, state);
  printPdfUrl(URL.createObjectURL(doc.output('blob')));
}
