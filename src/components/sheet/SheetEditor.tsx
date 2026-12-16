'use client';

/** The school's SF9 / SF10 Excel form drawn on screen as a spreadsheet: click a cell and type, move with the arrow keys, Tab and Enter, paste from Excel. */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { cellText, pageGeometry, type Placed } from '@/lib/sheet/geometry';
import { colName, type Bindings, type SheetStyle, type SheetTemplate } from '@/lib/sheet/template';

const PX = 4 / 3; // points to CSS pixels
const ROW_HEAD = 40, COL_HEAD = 20; // the row-number and column-letter strips of grid mode, in CSS pixels
const EXTRA_COLS = 5, EXTRA_WIDTH = 56; // blank columns drawn after the form in grid mode, in points, so the learner box sits outside the form
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5];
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

function textStyle(s: SheetStyle, align?: 'left' | 'center' | 'right'): CSSProperties {
  const ha = align ?? (s.ha === 'center' || s.ha === 'centerContinuous' ? 'center' : s.ha === 'right' ? 'right' : 'left');
  return {
    fontFamily: FAMILY[s.fn] ?? FAMILY.Arial, fontSize: s.fs * PX, fontWeight: s.b ? 700 : 400, fontStyle: s.i ? 'italic' : 'normal',
    textDecoration: s.u ? 'underline' : 'none', color: s.col ? `#${s.col}` : undefined,
    fontStretch: s.fn === 'Arial Narrow' ? 'condensed' : undefined,
    justifyContent: flexAlign[ha], textAlign: ha, alignItems: s.va === 'top' ? 'flex-start' : s.va === 'center' ? 'center' : 'flex-end',
    whiteSpace: s.wr ? 'pre-wrap' : 'pre', paddingLeft: (s.ind ?? 0) * 8 + 2, paddingRight: 2
  };
}

/** Scrolls to the sheet and selects a cell (an Excel cell name such as D36), or the first missing value. */
export const goToSheet = (ref?: string) => window.dispatchEvent(new CustomEvent('xl-go', { detail: { ref } }));

export interface SheetEditorProps {
  template: SheetTemplate; bindings: Bindings;
  /** Row ranges [from, to) shown as separate paper pages. */
  pages: [number, number][];
  /** One picture per template image, in the template's order. */
  imageUrls: string[];
  /** Shown beside the zoom control (the sheet's name, like an Excel tab). */
  label: string;
  /** Draws column letters, row numbers and a few blank columns around the form, like Excel's own window. */
  grid?: boolean;
  /** A green cell outside the form (Excel's learner-number cell): type a number to show another learner. */
  picker?: { value: number; max: number; onChange: (n: number) => void; at?: { r: number; c: number } };
}

/** The learner-number box. Enter, Tab or leaving the box applies it; the up and down arrows step one learner. */
function Picker({ value, max, onChange, style, label }: { value: number; max: number; onChange: (n: number) => void; style: CSSProperties; label: CSSProperties }) {
  const [draft, setDraft] = useState<string | null>(null);
  const apply = (text: string) => {
    const n = Math.round(Number(text));
    setDraft(null);
    if (Number.isFinite(n) && n >= 1 && n <= max && n !== value) onChange(n);
  };
  return (
    <>
      <input className="xl-picker" style={style} inputMode="numeric" value={draft ?? String(value)} aria-label={`Learner number, 1 to ${max}`} spellCheck={false}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, ''))}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' || e.key === 'Tab') { apply(draft ?? String(value)); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }
          else if (e.key === 'Escape') { setDraft(null); (e.target as HTMLInputElement).blur(); }
          else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); apply(String(value + (e.key === 'ArrowDown' ? 1 : -1))); }
        }}
        onPaste={(e) => e.stopPropagation()}
        onBlur={() => { if (draft !== null) apply(draft); }} />
      <div className="xl-picker-label" style={label}>◄ Learner no. {value} of {max}. Type a number to change learner.</div>
    </>
  );
}

export function SheetEditor({ template: base, bindings, pages, imageUrls, label, grid = false, picker }: SheetEditorProps) {
  const template = useMemo(() => (grid ? { ...base, cols: [...base.cols, ...Array<number>(EXTRA_COLS).fill(EXTRA_WIDTH)] } : base), [base, grid]);
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [editing, setEditing] = useState<'cell' | 'bar' | null>(null);
  const [draft, setDraft] = useState('');
  const [zoomMode, setZoomMode] = useState<'fit' | number>('fit');
  const [available, setAvailable] = useState(0);
  const skipBlur = useRef(false);

  const geo = useMemo(() => pages.map(([from, to]) => pageGeometry(template, bindings, from, to)), [template, bindings, pages]);
  const widest = Math.max(...geo.map((g) => g.width)) * PX + (grid ? ROW_HEAD : 0);
  const zoom = zoomMode === 'fit' ? Math.min(1.6, Math.max(0.3, (available - 28) / widest)) : zoomMode;
  const xs = useMemo(() => template.cols.reduce<number[]>((a, w) => (a.push(a[a.length - 1] + w), a), [0]), [template]);
  const ys = useMemo(() => template.rows.reduce<number[]>((a, h) => (a.push(a[a.length - 1] + h), a), [0]), [template]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setAvailable(el.clientWidth);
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
  useEffect(() => { root.current?.querySelector('.xl-selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [sel]);

  // The pages' "Go to the Excel form" buttons: scroll here and select the cell asked for (else the first missing value, else the first cell).
  useEffect(() => {
    const go = (event: Event) => {
      const want = (event as CustomEvent<{ ref?: string }>).detail?.ref;
      const target = editable.find((p) => p.ref === want) ?? editable.find((p) => bindings.get(p.ref)?.missing) ?? editable[0];
      root.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      if (target) setSel(target.ref);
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
    const x = (event.clientX - box.left) / zoom / PX, y = (event.clientY - box.top) / zoom / PX;
    const found = editable.filter((p) => p.page === page && x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h);
    return found.sort((a, b) => a.w * a.h - b.w * b.h)[0] ?? null;
  };

  const shown = editing === 'bar' ? draft : bound?.text ?? '';
  return (
    <div className="xl" ref={root} tabIndex={0} onKeyDown={onKeyDown} onPaste={onPaste} aria-label={`${label} spreadsheet. Use the arrow keys to move, Enter to edit.`}>
      <div className="xl-bar">
        <span className="xl-name" aria-label="Selected cell">{sel ?? ''}</span>
        <span className="xl-fx" aria-hidden="true">fx</span>
        <input className="xl-formula" value={shown} disabled={!bound?.edit} aria-label="Cell value" spellCheck={false} placeholder={sel ? '' : 'Click a cell to edit it'}
          onFocus={() => { if (!editing) begin(bound?.text ?? '', 'bar'); }}
          onChange={(e) => { setDraft(e.target.value); setEditing('bar'); }}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); skipBlur.current = true; commit(draft); (e.target as HTMLInputElement).blur(); } if (e.key === 'Escape') { skipBlur.current = true; setEditing(null); (e.target as HTMLInputElement).blur(); } }}
          onBlur={() => { if (editing === 'bar' && !skipBlur.current) commit(draft); skipBlur.current = false; setEditing((e) => (e === 'bar' ? null : e)); }} />
        <label className="xl-zoom">Zoom
          <select value={zoomMode === 'fit' ? 'fit' : String(zoomMode)} onChange={(e) => setZoomMode(e.target.value === 'fit' ? 'fit' : Number(e.target.value))}>
            <option value="fit">Fit width</option>
            {ZOOMS.map((z) => <option key={z} value={z}>{Math.round(z * 100)}%</option>)}
          </select>
        </label>
      </div>

      <div className="xl-scroll" ref={scroller}>
        {geo.map((g, page) => (
          <div key={page} className={`xl-slot${grid ? ' xl-slot-grid' : ''}`} style={{ width: g.width * PX * zoom + (grid ? ROW_HEAD : 0), height: g.height * PX * zoom + (grid ? COL_HEAD : 0) }}>
            {grid && <div className="xl-corner" style={{ width: ROW_HEAD, height: COL_HEAD }} />}
            {grid && template.cols.map((w, c) => (
              <div key={`ch${c}`} className={`xl-colhead${selected && selected.page === page && selected.cell.c <= c && c < selected.cell.c + (selected.cell.w ?? 1) ? ' on' : ''}`} style={{ left: ROW_HEAD + xs[c] * PX * zoom, width: w * PX * zoom, height: COL_HEAD }}>{w * PX * zoom >= 11 ? colName(c) : ''}</div>
            ))}
            {grid && Array.from({ length: pages[page][1] - pages[page][0] }, (_, i) => pages[page][0] + i).map((r) => (
              <div key={`rh${r}`} className={`xl-rowhead${selected && selected.page === page && selected.cell.r <= r && r < selected.cell.r + (selected.cell.h ?? 1) ? ' on' : ''}`} style={{ top: COL_HEAD + (ys[r] - ys[pages[page][0]]) * PX * zoom, height: template.rows[r] * PX * zoom, width: ROW_HEAD, fontSize: Math.max(5, Math.min(11, template.rows[r] * PX * zoom - 1)) }}>{template.rows[r] * PX * zoom >= 6 ? r + 1 : ''}</div>
            ))}
            <div className="xl-paper" data-page={page} style={{ width: g.width * PX, height: g.height * PX, transform: `scale(${zoom})`, ...(grid ? { left: ROW_HEAD, top: COL_HEAD } : null) }}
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
                <img key={im.index} className="xl-image" src={imageUrls[im.index]} alt="" style={{ left: im.x * PX, top: im.y * PX, width: im.w * PX, height: im.h * PX }} />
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
                return <div key={`t${p.ref}`} className="xl-text" style={{ left: p.x * PX, top: p.y * PX, width: p.w * PX, height: p.h * PX, ...textStyle(template.styles[p.cell.s], b?.align) }}>{text}</div>;
              })}
              {grid && picker && (() => {
                const at = picker.at ?? { r: 1, c: base.cols.length };
                if (at.r < pages[page][0] || at.r >= pages[page][1]) return null;
                const x = xs[at.c] * PX, y = (ys[at.r] - ys[pages[page][0]]) * PX, w = template.cols[at.c] * PX, h = template.rows[at.r] * PX;
                return <Picker value={picker.value} max={picker.max} onChange={picker.onChange} style={{ left: x, top: y, width: w, height: h, fontSize: Math.min(13, h * 0.8) }} label={{ left: x + w + 6, top: y, height: h, fontSize: Math.min(11, h * 0.7) }} />;
              })()}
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
