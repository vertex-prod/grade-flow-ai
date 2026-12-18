/** Draws a template page (the school's SF9 / SF10 Excel form with a learner's values) onto a jsPDF page with the Excel print settings. */
import type { jsPDF } from 'jspdf';
import { cellText, pageGeometry } from '@/lib/sheet/geometry';
import { PAGE_SETUP, type Bindings, type SheetStyle, type SheetTemplate } from '@/lib/sheet/template';

/** jsPDF's built-in fonts cover Latin-1 only: keep that (so Ñ prints) and replace the rest. */
export function winAnsi(value: unknown): string {
  return String(value ?? '')
    .replace(/[‐-―−]/g, '-').replace(/[‘’‚‛]/g, "'").replace(/[“”„‟]/g, '"').replace(/…/g, '...').replace(/[·•]/g, '-').replace(/⁄/g, '/').replace(/[ ​]/g, ' ')
    .replace(/[^\x09\x0A\x20-\x7E\xA0-\xFF]/g, '?');
}

// Calibri and Arial Narrow are narrower than Helvetica, so their size is trimmed a little to wrap and fit like the Excel form.
const FONT_FACTOR: Record<string, number> = { 'Arial Narrow': 0.92, Calibri: 0.88, Cambria: 0.95, 'Times New Roman': 1, Arial: 1 };
const hex = (h: string) => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)] as const;

export type PdfKind = 'sf9' | 'sf10';
export interface SheetJob { template: SheetTemplate; bindings: Bindings; pages: [number, number][]; /** Columns printed (all when left out). */ cols?: number }

/** Creates the PDF for the kind's paper (SF9: Letter landscape; SF10: Folio 8.5 x 13 in portrait) and draws every job, one printed page per row range. */
export async function buildSheetPdf(kind: PdfKind, jobs: SheetJob[], images: (string | null)[], title: string): Promise<jsPDF> {
  const { jsPDF: PDF } = await import('jspdf');
  const setup = PAGE_SETUP[kind];
  const doc = new PDF({ orientation: setup.width > setup.height ? 'landscape' : 'portrait', unit: 'pt', format: [setup.width * 72, setup.height * 72], compress: true });
  doc.setProperties({ title: winAnsi(title), creator: 'GradeFlow AI' });
  // Ask the viewer to print at the real size on the paper the PDF is made for (Folio for the SF10, Letter for the SF9), not shrunk to fit a different paper.
  doc.viewerPreferences({ PrintScaling: 'None', PickTrayByPDFSize: true });
  let first = true;
  for (const job of jobs) {
    for (const [from, to] of job.pages) {
      if (!first) doc.addPage([setup.width * 72, setup.height * 72], setup.width > setup.height ? 'landscape' : 'portrait');
      first = false;
      drawPage(doc, kind, job, from, to, images);
    }
  }
  return doc;
}

function drawPage(doc: jsPDF, kind: PdfKind, job: SheetJob, from: number, to: number, images: (string | null)[]) {
  const setup = PAGE_SETUP[kind];
  const g = pageGeometry(job.template, job.bindings, from, to, job.cols);
  const availW = (setup.width - setup.left - setup.right) * 72, availH = (setup.height - setup.top - setup.bottom) * 72;
  // What is drawn (borders, fills, pictures), not the blank margin columns of the sheet.
  const xsDrawn = [...g.lines.flatMap((l) => [l.x1, l.x2]), ...g.images.flatMap((im) => [im.x, im.x + im.w]), ...g.cells.flatMap((p) => (job.template.styles[p.cell.s].bg ? [p.x, p.x + p.w] : []))];
  const minX = xsDrawn.length ? Math.min(...xsDrawn) : 0, maxX = xsDrawn.length ? Math.max(...xsDrawn) : g.width;
  let scale: number, ox: number;
  if (kind === 'sf9' && job.template.cols.length > 19) {
    // The SF9 is folded in two: the two halves of the form sit either side of the empty column between them, and that gap is put exactly on the middle of the page, so the fold never cuts through the writing.
    const colX = (i: number) => job.template.cols.slice(0, i).reduce((sum, w) => sum + w, 0);
    const fold = (colX(17) + colX(19)) / 2;
    const half = Math.max(fold - minX, maxX - fold);
    scale = Math.min(availW / (2 * half), availH / g.height);
    ox = setup.left * 72 + availW / 2 - fold * scale;
  } else {
    // "Fit to width" like Excel, but never let the page run off the bottom.
    scale = Math.min(availW / g.width, availH / g.height);
    // Placed centred, or pushed to the right so the spare space is all on the left (the punched side).
    const spare = availW - (maxX - minX) * scale;
    ox = setup.left * 72 + (setup.gutter === 'left' ? spare : spare / 2) - minX * scale;
  }
  const oy = setup.top * 72;

  g.cells.forEach(({ cell, x, y, w, h }) => {
    const bg = job.template.styles[cell.s].bg;
    if (!bg) return;
    doc.setFillColor(...hex(bg));
    doc.rect(ox + x * scale, oy + y * scale, w * scale, h * scale, 'F');
  });
  doc.setDrawColor(0, 0, 0);
  g.lines.forEach((l) => {
    doc.setLineWidth(Math.max(0.3, l.w * scale));
    doc.line(ox + l.x1 * scale, oy + l.y1 * scale, ox + l.x2 * scale, oy + l.y2 * scale);
  });
  g.images.forEach((im) => {
    const data = images[im.index];
    if (data) doc.addImage(data, 'PNG', ox + im.x * scale, oy + im.y * scale, im.w * scale, im.h * scale);
  });
  g.boxes.forEach((b) => {
    let yy = oy + b.y * scale;
    b.paras.forEach((para) => {
      const size = para.fs * scale, lh = size * 1.15;
      doc.setFont('helvetica', para.b ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(0, 0, 0);
      const line = winAnsi(para.t);
      const x = ox + (b.x + para.ind) * scale;
      if (line.trim()) doc.text(line, x, yy + size * 0.86);
      if (para.u && line.length) { doc.setLineWidth(Math.max(0.3, size * 0.05)); doc.setDrawColor(0, 0, 0); doc.line(x, yy + size * 1.0, x + doc.getTextWidth(line), yy + size * 1.0); }
      yy += lh;
    });
  });
  g.cells.forEach((p) => {
    const text = winAnsi(cellText(p.cell, job.bindings));
    if (!text.trim()) return;
    drawText(doc, text, job.template.styles[p.cell.s], ox + p.x * scale, oy + p.y * scale, p.w * scale, p.h * scale, scale, job.bindings.get(p.ref)?.align, p.h < job.template.styles[p.cell.s].fs * 1.9);
  });
}

function drawText(doc: jsPDF, text: string, s: SheetStyle, x: number, y: number, w: number, h: number, scale: number, forced?: 'left' | 'center' | 'right', oneRow = false) {
  let size = s.fs * scale * (FONT_FACTOR[s.fn] ?? 1);
  doc.setFont(s.fn === 'Times New Roman' ? 'times' : 'helvetica', s.b && s.i ? 'bolditalic' : s.b ? 'bold' : s.i ? 'italic' : 'normal');
  doc.setFontSize(size);
  // A long one-line label in a one-row cell (a strand name) is made a little smaller so it stays on one line instead of wrapping over the next row.
  if (oneRow && s.wr && !text.includes('\n')) {
    const room = w - Math.max(0.6, 2 * scale) * 2 - (s.ind ?? 0) * 8 * scale, width = doc.getTextWidth(text);
    if (width > room && room > 0) { size *= (room / width) * 0.98; doc.setFontSize(size); }
  }
  // Arial Narrow (the SF10's font) is drawn in Helvetica, which is wider: a little less space between the letters keeps the width, so the letters can be as tall as in the school's form.
  const narrow = s.fn === 'Arial Narrow';
  const c = s.col ? hex(s.col) : ([0, 0, 0] as const);
  doc.setTextColor(...c);
  const pad = Math.max(0.6, 2 * scale);
  const ha = forced ?? (s.ha === 'center' || s.ha === 'centerContinuous' ? 'center' : s.ha === 'right' ? 'right' : 'left');
  const indent = (s.ind ?? 0) * 8 * scale;
  const lines = text.split('\n').flatMap((part) => (s.wr ? (doc.splitTextToSize(part, Math.max(1, w - pad * 2 - indent)) as string[]) : [part]));
  const lh = size * 1.15;
  const blockH = lines.length * lh;
  const top = s.va === 'top' ? y + pad : s.va === 'center' ? y + (h - blockH) / 2 : y + h - pad - blockH;
  const ax = ha === 'center' ? x + w / 2 : ha === 'right' ? x + w - pad : x + pad + indent;
  lines.forEach((line, i) => {
    const baseline = top + i * lh + size * 0.86;
    doc.text(line, ax, baseline, narrow ? { align: ha, charSpace: -0.033 * size } : { align: ha });
    if (s.u && line.trim()) {
      const tw = doc.getTextWidth(line), x0 = ha === 'center' ? ax - tw / 2 : ha === 'right' ? ax - tw : ax;
      doc.setLineWidth(Math.max(0.3, size * 0.05)); doc.setDrawColor(...c); doc.line(x0, baseline + size * 0.12, x0 + tw, baseline + size * 0.12);
    }
  });
}
