/** Positions and lines of a template page in points, shared by the on-screen grid and the PDF so they cannot drift apart. */
import { cellsWithBindings, refOf, type Bindings, type SheetBox, type SheetCell, type SheetTemplate } from '@/lib/sheet/template';

export interface Placed { cell: SheetCell; ref: string; x: number; y: number; w: number; h: number }
export interface Segment { x1: number; y1: number; x2: number; y2: number; w: number }
export interface PageGeometry {
  width: number; height: number; cells: Placed[]; lines: Segment[];
  images: { x: number; y: number; w: number; h: number; index: number }[];
  boxes: (SheetBox & { x: number; y: number })[];
}

const cumulative = (sizes: number[]) => sizes.reduce<number[]>((acc, s) => (acc.push(acc[acc.length - 1] + s), acc), [0]);

/** The cells, border lines and pictures of rows [from, to) of the template. */
export function pageGeometry(template: SheetTemplate, bindings: Bindings, from = 0, to = template.rows.length, colEnd = template.cols.length): PageGeometry {
  const xs = cumulative(template.cols), ys = cumulative(template.rows);
  const top = ys[from];
  const cells: Placed[] = [];
  const hEdge = new Map<string, number>(), vEdge = new Map<string, number>();
  for (const cell of cellsWithBindings(template, bindings)) {
    if (cell.r < from || cell.r >= to || cell.c >= colEnd) continue;
    const r2 = Math.min(cell.r + (cell.h ?? 1), to), c2 = Math.min(cell.c + (cell.w ?? 1), colEnd);
    const style = template.styles[cell.s];
    cells.push({ cell, ref: refOf(cell.r, cell.c), x: xs[cell.c], y: ys[cell.r] - top, w: xs[c2] - xs[cell.c], h: ys[r2] - ys[cell.r] });
    // One line per unit edge, so a shared edge is drawn once (the heavier of the two sides).
    const put = (map: Map<string, number>, key: string, w?: number) => { if (w && w > (map.get(key) ?? 0)) map.set(key, w); };
    for (let c = cell.c; c < c2; c += 1) { put(hEdge, `${cell.r}|${c}`, style.bt); put(hEdge, `${r2}|${c}`, style.bb); }
    for (let r = cell.r; r < r2; r += 1) { put(vEdge, `${r}|${cell.c}`, style.bl); put(vEdge, `${r}|${c2}`, style.br); }
  }
  const lines: Segment[] = [];
  // Join neighbouring unit edges of the same weight into one longer line.
  const runs = (map: Map<string, number>, horizontal: boolean) => {
    const byLine = new Map<number, [number, number][]>();
    map.forEach((w, key) => {
      const [a, b] = key.split('|').map(Number);
      const line = horizontal ? a : b, pos = horizontal ? b : a;
      if (!byLine.has(line)) byLine.set(line, []);
      byLine.get(line)!.push([pos, w]);
    });
    byLine.forEach((items, line) => {
      items.sort((p, q) => p[0] - q[0]);
      let i = 0;
      while (i < items.length) {
        let j = i;
        while (j + 1 < items.length && items[j + 1][0] === items[j][0] + 1 && items[j + 1][1] === items[i][1]) j += 1;
        const [start, w] = items[i], end = items[j][0] + 1;
        if (horizontal) lines.push({ x1: xs[start], y1: ys[line] - top, x2: xs[end], y2: ys[line] - top, w });
        else lines.push({ x1: xs[line], y1: ys[start] - top, x2: xs[line], y2: ys[end] - top, w });
        i = j + 1;
      }
    });
  };
  runs(hEdge, true); runs(vEdge, false);
  const images = template.images.flatMap((im, index) => {
    if (im.r < from || im.r >= to) return [];
    return [{ x: xs[im.c] + im.dx, y: ys[im.r] - top + im.dy, w: im.w, h: im.h, index }];
  });
  const boxes = (template.boxes ?? []).filter((b) => b.r >= from && b.r < to).map((b) => ({ ...b, x: xs[b.c] + b.dx, y: ys[b.r] - top + b.dy }));
  return { width: xs[colEnd], height: ys[to] - top, cells, lines, images, boxes };
}

/** The text shown in a cell: what the app put there, else what the Excel form prints. Cells Excel calculated are blank unless bound. */
export function cellText(cell: SheetCell, bindings: Bindings): string {
  const bound = bindings.get(refOf(cell.r, cell.c));
  if (bound) return bound.kind === 'check' ? (bound.text ? '/' : '') : bound.text;
  return formText(cell);
}

/** What the Excel form itself prints in a cell. */
export function formText(cell: SheetCell): string {
  if (cell.f) return '';
  // "Section: _____" is a label with Excel's blank line after it; here the value cell has the line, and the filler would only wrap the label.
  return cell.v === undefined ? '' : String(cell.v).replace(/^(\S[^\n]*:)\s*_{3,}\s*$/, '$1');
}
