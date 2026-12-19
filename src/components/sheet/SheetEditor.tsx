'use client';

/** The school's SF9 / SF10 Excel form drawn on screen as a spreadsheet: click a cell and type, move with the arrow keys, Tab and Enter, paste from Excel. */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { cellText, pageGeometry, type Placed } from '@/lib/sheet/geometry';
import type { Bindings, SheetStyle, SheetTemplate } from '@/lib/sheet/template';

const PX = 4 / 3; // points to CSS pixels
const EDGE = 4; // spare pixels after the last row and column, so the outer border lines are not cut in half
type Dir = 'left' | 'right' | 'up' | 'down';
type Spot = Placed & { page: number };

const FAMILY: Record<string, string> = {
  'Arial Narrow': '"Arial Narrow","Liberation Sans Narrow","Nimbus Sans Narrow","Roboto Condensed",Arial,sans-serif',
  Calibri: 'Calibri,Carlito,"Liberation Sans",Arial,sans-serif',
  Cambria: 'Cambria,Caladea,Georgia,serif',
  'Times New Roman': '"Times New Roman","Liberation Serif",serif',
  Arial: 'Arial,"Liberation Sans",Helvetica,sans-serif'
};
const flexAlign = { left: 'flex-start', center: 'center', right: 'flex-end' } as const;

function textStyle(s: SheetStyle, align?: 'left' | 'center' | 'right', fit = 1): CSSProperties {
  const ha = align ?? (s.ha === 'center' || s.ha === 'centerContinuous' ? 'center' : s.ha === 'right' ? 'right' : 'left');
  return {
    fontFamily: FAMILY[s.fn] ?? FAMILY.Arial, fontSize: s.fs * PX * fit, fontWeight: s.b ? 700 : 400, fontStyle: s.i ? 'italic' : 'normal',
    textDecoration: s.u ? 'underline' : 'none', color: s.col ? `#${s.col}` : undefined,
    fontStretch: s.fn === 'Arial Narrow' ? 'condensed' : undefined,
    justifyContent: flexAlign[ha], textAlign: ha, alignItems: s.va === 'top' ? 'flex-start' : s.va === 'center' ? 'center' : 'flex-end',
    whiteSpace: s.wr && fit === 1 ? 'pre-wrap' : 'pre', paddingLeft: (s.ind ?? 0) * 8 + 2, paddingRight: 2
  };
}

let canvas: CanvasRenderingContext2D | null = null;
/** How much smaller than its own size a one-line text must be to fit `room` pixels (1 when it already fits). */
function fitScale(text: string, s: SheetStyle, room: number): number {
  if (typeof document === 'undefined') return 1;
  canvas ??= document.createElement('canvas').getContext('2d');
  if (!canvas) return 1;
  canvas.font = `${s.i ? 'italic ' : ''}${s.b ? 'bold ' : ''}${s.fs * PX}px ${FAMILY[s.fn] ?? FAMILY.Arial}`;
  const width = canvas.measureText(text).width;
  return width > room && room > 0 ? room / width : 1;
}

/** Scrolls to the sheet and selects a cell (an Excel cell name such as D36), or the first missing value. */
export const goToSheet = (ref?: string) => window.dispatchEvent(new CustomEvent('xl-go', { detail: { ref } }));

export interface SheetEditorProps {
  template: SheetTemplate; bindings: Bindings;
  /** Row ranges [from, to) shown as separate paper pages. */
  pages: [number, number][];
  /** One picture per template image, in the template's order. */
  imageUrls: string[];
  /** Accessible names for the pictures, in the template's order. */
  imageAlts?: string[];
  /** Shown beside the zoom control (the sheet's name, like an Excel tab). */
  label: string;
  /** Columns drawn (all when left out): the SF9 stops where the school's print area does. */
  cols?: number;
}

export function SheetEditor({ template, bindings, pages, imageUrls, imageAlts, label, cols }: SheetEditorProps) {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [editing, setEditing] = useState<'cell' | 'bar' | null>(null);
  const [draft, setDraft] = useState('');
    const [available, setAvailable] = useState(0);
  const skipBlur = useRef(false);
  /** Set when a "Go to this cell" link picked the cell: it is then brought to the middle of the screen instead of just inside the edge. */
  const centerNext = useRef(false);

  const geo = useMemo(() => pages.map(([from, to]) => pageGeometry(template, bindings, from, to, cols)), [template, bindings, pages, cols]);
  const widest = Math.max(...geo.map((g) => g.width)) * PX + EDGE;
  const zoom = Math.min(1.6, Math.max(0.3, (available - 18) / widest));

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setAvailable(Math.floor(el.clientWidth)); // the width only changes when the window does: the scrollbar's room is always kept (see .xl-scroll), so the sheet cannot flip between two sizes
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Every cell the teacher can type in, with its page, in reading order.
  const editable = useMemo(() => geo.flatMap((g, page) => g.cells.filter((p) => bindings.get(p.ref)?.edit).map((p) => ({ ...p, page }))).sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x), [geo, bindings]);
  const selected = sel ? editable.find((p) => p.ref === sel) ?? null : null;
  const bound = sel ? bindings.get(sel) : undefined;

  // Drop the selection when the learner changes and the cell is gone.
  useEffect(() => { if (sel && !selected) { setSel(null); setEditing(null); } }, [sel, selected]);
  useEffect(() => {
    const spot = root.current?.querySelector('.xl-selected');
    if (!spot) return;
    const far = centerNext.current;
    centerNext.current = false;
    spot.scrollIntoView(far ? { block: 'center', inline: 'center', behavior: 'smooth' } : { block: 'nearest', inline: 'nearest' });
  }, [sel]);

  // The pages' "Go to the Excel form" buttons: scroll here and select the cell asked for (else the first missing value, else the first cell).
  useEffect(() => {
    const go = (event: Event) => {
      const want = (event as CustomEvent<{ ref?: string }>).detail?.ref;
      const target = editable.find((p) => p.ref === want) ?? editable.find((p) => bindings.get(p.ref)?.missing) ?? editable[0];
      if (target && target.ref === sel) root.current?.querySelector('.xl-selected')?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
      else if (target) { centerNext.current = true; setSel(target.ref); } else root.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      root.current?.focus({ preventScroll: true });
    };
    window.addEventListener('xl-go', go);
    return () => window.removeEventListener('xl-go', go);
  });

  const move = (from: Spot | null, dir: Dir): string | null => {
    if (!from) return editable[0]?.ref ?? null;
    const abs = (p: Spot) => ({ cx: p.x + p.w / 2, cy: p.y + p.h / 2 + p.page * 100000 });
    const a = abs(from);
    let best: { ref: string; score: number } | null = null;
    for (const p of editable) {
      if (p.ref === from.ref) continue;
      const b = abs(p);
      const gapX = dir === 'right' ? p.x - (from.x + from.w) : dir === 'left' ? from.x - (p.x + p.w) : 0;
      const gapY = dir === 'down' ? (p.y + p.page * 100000) - (from.y + from.page * 100000 + from.h) : dir === 'up' ? (from.y + from.page * 100000) - (p.y + p.page * 100000 + p.h) : 0;
      if ((dir === 'right' || dir === 'left') && gapX < -1) continue;
      if ((dir === 'down' || dir === 'up') && gapY < -1) continue;
      const score = dir === 'left' || dir === 'right' ? gapX + 4 * Math.abs(b.cy - a.cy) : gapY + 4 * Math.abs(b.cx - a.cx);
      if (!best || score < best.score) best = { ref: p.ref, score };
    }
    return best?.ref ?? null;
  };
  const step = (dir: Dir) => { const next = move(selected ? { ...selected } : null, dir); if (next) setSel(next); };
  const tab = (back: boolean) => {
    const i = editable.findIndex((p) => p.ref === sel);
    const next = editable[(i + (back ? -1 : 1) + editable.length) % editable.length];
    if (next) setSel(next.ref);
  };

  const commit = (value: string) => {
    if (bound?.edit && value !== bound.text) bound.edit(value.trim());
    setEditing(null);
    root.current?.focus();
  };
  const begin = (text: string, from: 'cell' | 'bar' = 'cell') => { setDraft(text); setEditing(from); skipBlur.current = false; };

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (editing || !editable.length) return;
    const k = event.key;
    if (event.ctrlKey || event.metaKey) { return; }
    // The pages also use the left and right arrow keys to change learner; inside the sheet they only move the cell.
    if (k.startsWith('Arrow')) event.nativeEvent.stopImmediatePropagation();
    if (k === 'ArrowRight' || k === 'ArrowLeft' || k === 'ArrowUp' || k === 'ArrowDown') { event.preventDefault(); step(k.slice(5).toLowerCase() as Dir); return; }
    if (k === 'Tab') { event.preventDefault(); tab(event.shiftKey); return; }
    if (!selected) { if (k === 'Enter') { event.preventDefault(); setSel(editable[0].ref); } return; }
    if (k === 'Enter') { event.preventDefault(); if (event.shiftKey) step('up'); else begin(bound?.text ?? ''); return; }
    if (k === 'F2') { event.preventDefault(); begin(bound?.text ?? ''); return; }
    if (k === 'Delete' || k === 'Backspace') { event.preventDefault(); if (bound?.text) bound.edit?.(''); return; }
    if (k.length === 1 && !event.altKey) { event.preventDefault(); begin(k); } // typing replaces the value, like Excel
  };

  const onEditKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.key === 'Enter') { event.preventDefault(); skipBlur.current = true; commit(draft); step(event.shiftKey ? 'up' : 'down'); }
    else if (event.key === 'Tab') { event.preventDefault(); skipBlur.current = true; commit(draft); tab(event.shiftKey); }
    else if (event.key === 'Escape') { event.preventDefault(); skipBlur.current = true; setEditing(null); root.current?.focus(); }
  };

  // Paste from Excel: tab-separated columns and line-separated rows fill the cells to the right and below.
  const onPaste = (event: React.ClipboardEvent) => {
    if (editing || !selected) return;
    event.preventDefault();
    const rows = event.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n$/, '').split('\n').map((r) => r.split('\t'));
    let rowStart: Spot | null = selected;
    for (const row of rows) {
      let at: Spot | null = rowStart;
      for (const value of row) {
        if (!at) break;
        bindings.get(at.ref)?.edit?.(value.trim());
        const next = move(at, 'right');
        at = next && next !== at.ref ? editable.find((p) => p.ref === next) ?? null : null;
      }
      const below = move(rowStart, 'down');
      rowStart = below ? editable.find((p) => p.ref === below) ?? null : null;
      if (!rowStart) break;
    }
  };

  const hit = (event: React.MouseEvent) => {
    const paper = (event.target as HTMLElement).closest<HTMLElement>('.xl-paper');
    if (!paper) return null;
    const page = Number(paper.dataset.page);
    const box = paper.getBoundingClientRect();
    // The size on screen over the size it was drawn at: this also covers the page's own zoom (the app is shown at 108% on big screens), which the zoom setting does not know about.
    const k = box.width / (geo[page].width * PX);
    const x = (event.clientX - box.left) / k / PX, y = (event.clientY - box.top) / k / PX;
    const found = editable.filter((p) => p.page === page && x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h);
    return found.sort((a, b) => a.w * a.h - b.w * b.h)[0] ?? null;
  };

  return (
    <div className="xl" ref={root} tabIndex={0} onKeyDown={onKeyDown} onPaste={onPaste} aria-label={`${label} spreadsheet. Use the arrow keys to move, Enter to edit.`}>
      <div className="xl-scroll" ref={scroller}>
        {geo.map((g, page) => (
          <div key={page} className="xl-slot" style={{ width: (g.width * PX + EDGE) * zoom, height: (g.height * PX + EDGE) * zoom }}>
            <div className="xl-paper" data-page={page} style={{ width: g.width * PX + EDGE, height: g.height * PX + EDGE, transform: `scale(${zoom})` }}
              onMouseDown={(e) => { const h = hit(e); if (h) { e.preventDefault(); if (editing) setEditing(null); setSel(h.ref); root.current?.focus(); } }}
              onDoubleClick={(e) => { const h = hit(e); if (h) { setSel(h.ref); begin(bindings.get(h.ref)?.text ?? ''); } }}>
              {g.cells.map((p) => {
                const s = template.styles[p.cell.s];
                return s.bg ? <div key={`bg${p.ref}`} className="xl-fill" style={{ left: p.x * PX, top: p.y * PX, width: p.w * PX, height: p.h * PX, background: `#${s.bg}` }} /> : null;
              })}
              {g.cells.map((p) => {
                const b = bindings.get(p.ref);
                return b?.edit ? <div key={`ed${p.ref}`} className={`xl-edit${b.missing ? ' xl-missing' : ''}`} style={{ left: p.x * PX, top: p.y * PX, width: p.w * PX, height: p.h * PX }} /> : null;
              })}
              {g.lines.map((l, i) => (
                <div key={i} className="xl-line" style={l.y1 === l.y2
                  ? { left: l.x1 * PX, top: l.y1 * PX - (l.w * PX) / 2, width: (l.x2 - l.x1) * PX, height: Math.max(1, l.w * PX) }
                  : { left: l.x1 * PX - (l.w * PX) / 2, top: l.y1 * PX, width: Math.max(1, l.w * PX), height: (l.y2 - l.y1) * PX }} />
              ))}
              {g.images.map((im) => imageUrls[im.index] && (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={im.index} className="xl-image" src={imageUrls[im.index]} alt={imageAlts?.[im.index] ?? ''} style={{ left: im.x * PX, top: im.y * PX, width: im.w * PX, height: im.h * PX }} />
              ))}
              {g.boxes.map((b, i) => (
                <div key={`box${i}`} className="xl-box" style={{ left: b.x * PX, top: b.y * PX, width: b.w * PX, height: b.h * PX }}>
                  {b.paras.map((para, k) => (
                    <div key={k} style={{ fontFamily: FAMILY.Arial, fontSize: para.fs * PX, fontWeight: para.b ? 700 : 400, textDecoration: para.u ? 'underline' : 'none', textAlign: para.ha, textIndent: para.ind * PX, whiteSpace: 'pre', lineHeight: 1.15, minHeight: para.fs * PX * 1.15 }}>{para.t}</div>
                  ))}
                </div>
              ))}
              {g.cells.map((p) => {
                const text = cellText(p.cell, bindings);
                if (!text) return null;
                const b = bindings.get(p.ref);
                const st = template.styles[p.cell.s];
                // A long one-line label in a one-row cell (a subject name) would wrap onto the next row: use a slightly smaller size so it stays on one line, like the PDF.
                const fit = p.h < st.fs * 1.9 && st.wr && !text.includes('\n') ? fitScale(text, st, p.w * PX - 6 - (st.ind ?? 0) * 8) : 1;
                return <div key={`t${p.ref}`} className="xl-text" style={{ left: p.x * PX, top: p.y * PX, width: p.w * PX, height: p.h * PX, ...textStyle(st, b?.align, fit) }}>{text}</div>;
              })}
              {selected && selected.page === page && (
                <div className="xl-selected" style={{ left: selected.x * PX - 1, top: selected.y * PX - 1, width: selected.w * PX + 2, height: selected.h * PX + 2 }} />
              )}
              {selected && selected.page === page && editing === 'cell' && (
                <input className="xl-input" autoFocus value={draft} spellCheck={false} aria-label={`Edit ${selected.ref}`}
                  style={{ left: selected.x * PX - 1, top: selected.y * PX - 1, minWidth: selected.w * PX + 2, height: selected.h * PX + 2, ...textStyle(template.styles[selected.cell.s], bound?.align), whiteSpace: 'pre' }}
                  onChange={(e) => setDraft(e.target.value)} onKeyDown={onEditKey}
                  onBlur={() => { if (!skipBlur.current) commit(draft); skipBlur.current = false; }} />
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
