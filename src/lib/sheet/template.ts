/** The exact grid of the school's SF9 / SF10 Excel forms (read from the .xlsx by scripts/extract_template.py), and cell lookups. */
import sf9ABM from './templates/sf9-ABM.json';
import sf9GAS from './templates/sf9-GAS.json';
import sf9GASCRIM from './templates/sf9-GASCRIM.json';
import sf9HEALTH from './templates/sf9-HEALTH.json';
import sf9HUMSS from './templates/sf9-HUMSS.json';
import sf9STEM from './templates/sf9-STEM.json';
import sf10Json from './templates/sf10.json';

export interface SheetStyle {
  fs: number; fn: string; b?: boolean; i?: boolean; u?: boolean; col?: string; bg?: string; ha?: string; va?: string; wr?: boolean;
  bt?: number; br?: number; bb?: number; bl?: number; ind?: number;
}
/** r, c are 0-based. h / w are the merged size in rows / columns. `f` marks a cell that was a formula in Excel. */
export interface SheetCell { r: number; c: number; s: number; h?: number; w?: number; v?: string | number; f?: 1 }
export interface SheetImage { r: number; c: number; dx: number; dy: number; w: number; h: number }
/** A text box floating over the grid (the school heading on the SF9): its position, size (points) and paragraphs. */
export interface SheetBox { r: number; c: number; dx: number; dy: number; w: number; h: number; paras: { t: string; fs: number; b: boolean; u: boolean; ha: 'left' | 'center' | 'right'; ind: number }[] }
export interface SheetTemplate { sheet: string; cols: number[]; rows: number[]; styles: SheetStyle[]; cells: SheetCell[]; images: SheetImage[]; boxes?: SheetBox[] }

/** The text of a cell that the app fills in (`edit` makes it typable) and how it should look. */
export interface Bound {
  text: string;
  edit?: (value: string) => void;
  /** Cells that do not exist in the Excel grid (no border, no text) are made with this size, in rows and columns. */
  span?: [number, number];
  /** Shown tinted on screen when a required value is missing (never printed). */
  missing?: boolean;
  /** Overrides the cell's alignment, e.g. for text typed into a ruled line. */
  align?: 'left' | 'center' | 'right';
  /** How a typed value is shown in the box: 'check' draws a tick when text is 'X'. */
  kind?: 'check';
}
export type Bindings = Map<string, Bound>;

export const SF9_TEMPLATES: Record<string, SheetTemplate> = {
  ABM: sf9ABM as SheetTemplate, GAS: sf9GAS as SheetTemplate, GASCRIM: sf9GASCRIM as SheetTemplate,
  HEALTH: sf9HEALTH as SheetTemplate, HUMSS: sf9HUMSS as SheetTemplate, STEM: sf9STEM as SheetTemplate
};
export const SF10_TEMPLATE = sf10Json as SheetTemplate;

/** SF9 prints on one landscape Letter page; SF10 on two portrait Folio (8.5 x 13 in) pages. Margins and sizes in inches. */
export const PAGE_SETUP = {
  sf9: { width: 11, height: 8.5, top: 0.5, bottom: 0.5, left: 0.2, right: 0.2, fit: 'width' as const, /** All the spare width goes to the left (the side that is punched), none to the right. */ gutter: 'left' as 'left' | 'both' },
  sf10: { width: 8.5, height: 13, top: 0.4, bottom: 0.2, left: 0.2, right: 0.2, fit: 'page' as const, gutter: 'both' as 'left' | 'both' }
};
export type Paper = 'letter' | 'a4';
/** The paper for a kind: the school's own size (SF9 Letter landscape, SF10 Folio portrait), or A4 with the same margins and fitting. */
export function pageSetup(kind: 'sf9' | 'sf10', paper: Paper = 'letter') {
  const s = PAGE_SETUP[kind];
  if (paper !== 'a4') return s;
  return kind === 'sf9' ? { ...s, width: 11.69, height: 8.27 } : { ...s, width: 8.27, height: 11.69 };
}

/** The rows (0-based, end exclusive) of each printed SF10 page: learner + Grade 11 on page 1, Grade 12 + completion on page 2 (Excel's two spacer rows between them are not printed). */
export const SF10_PAGES: [number, number][] = [[0, 107], [109, 222]];

/**
 * The part of an SF9 sheet the school prints (rows 1 to the last one with content, columns A to AE): the last column only holds the school's learner-number cell and is left out, like in Excel's print area.
 * Pass `cols` to pageGeometry and `rows` as the end of the page.
 */
export function printArea(template: SheetTemplate): { rows: number; cols: number } {
  const last = template.cols.length - 1;
  let rows = 0, cols = 0;
  for (const cell of template.cells) {
    if (cell.c >= last) continue;
    rows = Math.max(rows, cell.r + (cell.h ?? 1));
    cols = Math.max(cols, cell.c + (cell.w ?? 1));
  }
  return { rows, cols };
}

export const colName = (index: number): string => {
  let n = index + 1, out = '';
  while (n > 0) { const m = (n - 1) % 26; out = String.fromCharCode(65 + m) + out; n = Math.floor((n - 1) / 26); }
  return out;
};
export const colIndex = (letters: string): number => letters.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
/** 'AB12' -> row 11, col 27 (0-based). */
export function parseRef(ref: string): { r: number; c: number } {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) throw new Error(`Bad cell reference ${ref}`);
  return { r: Number(m[2]) - 1, c: colIndex(m[1]) };
}
export const refOf = (r: number, c: number) => `${colName(c)}${r + 1}`;

/** Every cell of the template, with the ones the app creates for bindings that are not in the Excel grid. */
export function cellsWithBindings(template: SheetTemplate, bindings: Bindings): SheetCell[] {
  const have = new Set(template.cells.map((c) => refOf(c.r, c.c)));
  const extra: SheetCell[] = [];
  const plain = Math.max(0, template.styles.findIndex((s) => !s.bt && !s.br && !s.bb && !s.bl && !s.bg && !s.wr));
  bindings.forEach((bound, ref) => {
    if (have.has(ref)) return;
    const { r, c } = parseRef(ref);
    extra.push({ r, c, s: plain, h: bound.span?.[0], w: bound.span?.[1] });
  });
  return extra.length ? [...template.cells, ...extra] : template.cells;
}
