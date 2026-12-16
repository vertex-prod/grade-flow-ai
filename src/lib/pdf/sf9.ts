/** Draws the SF9 report cards into PDFs (the school's Excel form: Letter, landscape, fit to width); builds the single PDF or the ZIP by strand; opens the print dialog. */
import type { jsPDF } from 'jspdf';
import { buildSheetPdf } from '@/lib/sheet/pdf';
import { sf9Cells } from '@/lib/sheet/sf9Cells';
import { printArea } from '@/lib/sheet/template';
import type { ReportContext } from '@/lib/domain/grading';
import type { AppState, Student } from '@/lib/domain/types';

function pdfSafe(value: unknown): string {
  return String(value == null ? '' : value)
    .replace(/[‘’‚‛]/g, "'").replace(/[“”„‟]/g, '"').replace(/[–—−]/g, '-').replace(/[·•]/g, '-').replace(/…/g, '...')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '');
}

function safeFilename(value: unknown): string {
  return String(value || 'report').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'report';
}

let logoCache: { source: string; promise: Promise<string> } | null = null;

export function loadLogoData(source: string): Promise<string> {
  if (!logoCache || logoCache.source !== source) {
    const promise = new Promise<string>((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
          const context = canvas.getContext('2d');
          if (!context) throw new Error('Canvas is unavailable.');
          context.drawImage(image, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } catch (error) { reject(error); }
      };
      image.onerror = () => reject(new Error('The school logo could not be loaded.'));
      image.src = source;
    });
    promise.catch(() => { logoCache = null; });
    logoCache = { source, promise };
  }
  return logoCache.promise;
}

export { pdfSafe, safeFilename };

export interface Downloaded { filename: string; size: number }

/** Starts the browser download of a file and tells the caller its name and size. */
export function saveBlob(blob: Blob, filename: string): Downloaded {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename;
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { filename, size: blob.size };
}

/** Builds the report-card PDF (Letter landscape, one page per learner, laid out like the school's Excel SF9) without saving it. */
async function buildReportCardsPdf(reports: Student[], context: ReportContext, state: AppState, single: boolean): Promise<{ doc: jsPDF; filename: string }> {
  const logo = await loadLogoData(state.school.logo || '/assets/sf9-seal.png').catch(() => null);
  const first = reports[0];
  const title = single ? `${context.term} report card for ${first.name}` : `${context.term} report cards for ${context.className}`;
  const jobs = reports.map((student) => { const { template, bindings } = sf9Cells(student, state); const area = printArea(template); return { template, bindings, cols: area.cols, pages: [[0, area.rows]] as [number, number][] }; });
  const doc = await buildSheetPdf('sf9', jobs, [logo], title, state.paperSize);
  doc.setProperties({ title: pdfSafe(title), subject: 'GradeFlow AI report card', author: state.teacher, creator: 'GradeFlow AI' });
  // e.g. SF9_UI-FA-ABM12-1_Princess-Cullo.pdf: the document, the section and the learner, so files sort and search well
  const filename = single
    ? `SF9_${safeFilename(first.section || context.section || 'Class')}_${safeFilename(first.name)}.pdf`
    : `SF9_${safeFilename(context.className)}_${reports.length}-Reports.pdf`;
  return { doc, filename };
}

/** Several learners: a ZIP with one folder per strand (STEM, GAS, HUMSS...), each holding one PDF per section. One learner: a single PDF. */
export async function downloadReportCards(
  reports: Student[], context: ReportContext, state: AppState,
  options: { single?: boolean; onProgress?: (done: number, total: number) => void } = {}
): Promise<Downloaded> {
  if (reports.length <= 1 || options.single) {
    const { doc, filename } = await buildReportCardsPdf(reports, context, state, true);
    return saveBlob(doc.output('blob'), filename);
  }
  const { zipSync } = await import('fflate');
  const folders = new Map<string, Map<string, Student[]>>();
  reports.forEach((student) => {
    const strand = safeFilename(student.strand || context.strand || 'Other');
    const section = safeFilename(student.section || context.section || 'Class');
    if (!folders.has(strand)) folders.set(strand, new Map());
    const sections = folders.get(strand)!;
    sections.set(section, [...(sections.get(section) ?? []), student]);
  });
  const files: Record<string, Uint8Array> = {};
  const totalSections = [...folders.values()].reduce((n, sections) => n + sections.size, 0);
  let doneSections = 0;
  options.onProgress?.(0, totalSections);
  for (const [strand, sections] of [...folders.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    for (const [section, list] of [...sections.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))) {
      const { doc } = await buildReportCardsPdf(list, context, state, false);
      files[`${strand}/SF9_${section}.pdf`] = new Uint8Array(doc.output('arraybuffer'));
      options.onProgress?.(++doneSections, totalSections);
      await new Promise((resolve) => setTimeout(resolve)); // let the page breathe between sections
    }
  }
  const zip = zipSync(files, { level: 0 }); // PDFs are already compressed
  return saveBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), `SF9_${safeFilename(context.className)}_${reports.length}-Reports.zip`);
}

/** A temporary address of the PDF, for showing it on screen. Release it with URL.revokeObjectURL. */
export async function reportCardsPdfUrl(reports: Student[], context: ReportContext, state: AppState, onlyPage?: 1 | 2): Promise<string> {
  const { doc } = await buildReportCardsPdf(reports, context, state, reports.length === 1);
  void onlyPage; // the form is one page now
  return URL.createObjectURL(doc.output('blob'));
}

/** Prints exactly the pages that the PDF download contains, so the preview, the print and the file always match. */
/** Opens the browser's print dialog for a PDF at `url` (through a hidden frame); the URL is released afterwards. */
export function printPdfUrl(url: string): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  const cleanup = () => { frame.remove(); URL.revokeObjectURL(url); };
  frame.onload = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      window.setTimeout(cleanup, 120_000);
    } catch {
      window.open(url, '_blank'); // the browser would not print inside the page: open the PDF so it can be printed from there
      window.setTimeout(cleanup, 120_000);
    }
  };
  frame.src = url;
  document.body.appendChild(frame);
}

export async function printReportCards(reports: Student[], context: ReportContext, state: AppState): Promise<void> {
  printPdfUrl(await reportCardsPdfUrl(reports, context, state));
}
