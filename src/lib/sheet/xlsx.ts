/** Writes the SF9 / SF10 form (the same grid and values as the screen and PDF) as a real .xlsx file the school can open in Excel or LibreOffice. */
import { cellText } from '@/lib/sheet/geometry';
import { cellsWithBindings, colName, PAGE_SETUP, printArea, refOf, SF10_PAGES, type Bindings, type SheetTemplate } from '@/lib/sheet/template';
import type { PdfKind } from '@/lib/sheet/pdf';

/** `live` turns a sheet into Excel's own learner switch: the cells in `formulas` look their value up in a data sheet by the number typed in the green `selector` cell. */
export interface XlsxLive { selector: { r: number; c: number; value: number; max: number; /** The cells that hold the learner numbers, for the dropdown. */ list: string; /** The cell below that the learner is searched in (a name or LRN), and the one that works out the learner number the form uses. */ search: { r: number; c: number }; effective: { r: number; c: number; formula: string } }; formulas: Map<string, { f: string; v: string }> }
export interface XlsxSheet { name: string; template: SheetTemplate; bindings: Bindings; live?: XlsxLive }
/** A plain table (first row is the header). */
export interface XlsxData { name: string; rows: (string | number)[][]; /** Kept in the file (the form reads it) but not shown as a tab. */ hidden?: boolean }
const NUMBER = /^-?\d{1,3}(\.\d+)?$/;

const esc = (v: unknown) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const EMU = 12700;
const borderStyle = (w: number) => (!w ? '' : w < 0.5 ? 'hair' : w < 1 ? 'thin' : w < 1.5 ? 'medium' : w < 1.8 ? 'double' : 'thick');
const safeName = (name: string, used: Set<string>) => {
  let base = name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 28) || 'Sheet', n = base, i = 2;
  while (used.has(n.toLowerCase())) n = `${base.slice(0, 26)} ${i++}`;
  used.add(n.toLowerCase());
  return n;
};

let measureCtx: CanvasRenderingContext2D | null | undefined;
const SERIF = ['Times New Roman', 'Cambria'];
/** The width in points of `text` at `size` points; measured for real in the browser, estimated elsewhere. */
function textWidth(text: string, style: { fn: string; b?: boolean; i?: boolean }, size: number): number {
  if (measureCtx === undefined) measureCtx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * size * (style.b ? 0.68 : 0.56); // wide on purpose: it only stands in where there is no canvas
  const family = style.fn === 'Calibri' ? 'Calibri,Carlito,sans-serif' : SERIF.includes(style.fn) ? `"${style.fn}","Liberation Serif",Caladea,serif` : `"${style.fn}","Liberation Sans",Arial,sans-serif`;
  measureCtx.font = `${style.i ? 'italic ' : ''}${style.b ? 'bold ' : ''}${size * (4 / 3)}px ${family}`;
  return measureCtx.measureText(text).width * 0.75;
}
/** How many lines `text` takes at `size` points when it wraps inside `room` points. */
function linesNeeded(text: string, style: { fn: string; b?: boolean; i?: boolean }, size: number, room: number): number {
  let lines = 0;
  for (const part of text.split('\n')) {
    let line = '';
    lines += 1;
    for (const word of part.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, style, size) > room) { lines += 1; line = word; } else line = next;
    }
  }
  return lines;
}
/** The font size (points) that lets a wrapped text fit its cell, the cell's own size when it already fits. */
export function fitSize(text: string, style: { fs: number; fn: string; b?: boolean; i?: boolean }, width: number, height: number): number {
  const room = (width - 4) * 0.97;
  const floor = Math.max(5.5, style.fs * 0.72);
  for (let size = style.fs; size >= floor; size -= 0.5) {
    if (linesNeeded(text, style, size, room) * size * 1.15 <= height) return size;
  }
  return floor;
}

export async function buildXlsx(kind: PdfKind, sheets: XlsxSheet[], images: (Uint8Array | null)[], dataSheets: XlsxData[] = []): Promise<Uint8Array> {
  const { zipSync, strToU8 } = await import('fflate');
  const setup = PAGE_SETUP[kind];
  // Shared style tables
  const fonts: string[] = [], fills: string[] = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], borders: string[] = ['<border><left/><right/><top/><bottom/><diagonal/></border>'], xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const index = (list: string[], xml: string) => { const i = list.indexOf(xml); if (i >= 0) return i; list.push(xml); return list.length - 1; };
  fonts.push('<font><sz val="10"/><name val="Arial"/></font>');
  const xfCache = new Map<string, number>();

  const files: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  const sheetNames: string[] = [];
  const mediaCount = images.filter(Boolean).length;
  images.forEach((data, i) => { if (data) files[`xl/media/image${i + 1}.png`] = data; });

  sheets.forEach((sheet, si) => {
    const { template: t, bindings } = sheet;
    const name = safeName(sheet.name, used); sheetNames.push(name);
    const merged: string[] = [];
    const heights = [...t.rows];
    const grid = new Map<number, Map<number, { xf: number; v: string; f?: string }>>();
    const put = (r: number, c: number, xf: number, v: string, f?: string) => { if (!grid.has(r)) grid.set(r, new Map()); grid.get(r)!.set(c, { xf, v, f }); };
    const xfFor = (styleIdx: number, b: [number, number, number, number], size?: number, oneLine = false) => {
      const key = `${si}|${styleIdx}|${b.join(',')}|${size ?? ''}|${oneLine ? 1 : 0}`; // each sheet has its own list of styles
      const hit = xfCache.get(key); if (hit !== undefined) return hit;
      const s = t.styles[styleIdx];
      // Arial Narrow is not on every computer (LibreOffice then shows a wide Arial and the heading runs into the logos): the form is written in Arial at the size that takes the same width, like the PDF.
      const narrow = s.fn === 'Arial Narrow';
      const pt = narrow ? Math.round((size ?? s.fs) * ((size ?? s.fs) >= 20 ? 0.78 : 0.86) * 2) / 2 : size ?? s.fs; // the big title a little smaller still, so it stays clear of the DepEd logo
      const font = index(fonts, `<font>${s.b ? '<b/>' : ''}${s.i ? '<i/>' : ''}${s.u ? '<u/>' : ''}<sz val="${pt}"/>${s.col ? `<color rgb="FF${s.col}"/>` : ''}<name val="${esc(narrow ? 'Arial' : s.fn)}"/></font>`);
      const fill = s.bg ? index(fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${s.bg}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
      const side = (tag: string, w: number) => (w ? `<${tag} style="${borderStyle(w)}"><color rgb="FF000000"/></${tag}>` : `<${tag}/>`);
      const border = index(borders, `<border>${side('left', b[3])}${side('right', b[1])}${side('top', b[0])}${side('bottom', b[2])}<diagonal/></border>`);
      const ha = s.ha === 'center' || s.ha === 'centerContinuous' ? 'center' : s.ha === 'right' ? 'right' : s.ha === 'left' ? 'left' : '';
      const align = `<alignment${ha ? ` horizontal="${ha}"` : ''}${s.va === 'top' || s.va === 'center' ? ` vertical="${s.va}"` : ''}${s.wr && !oneLine ? ' wrapText="1"' : ''}${oneLine ? ' shrinkToFit="1"' : ''}${s.ind ? ` indent="${s.ind}"` : ''}/>`;
      xfs.push(`<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align}</xf>`);
      xfCache.set(key, xfs.length - 1);
      return xfs.length - 1;
    };
    for (const cell of cellsWithBindings(t, bindings)) {
      const s = t.styles[cell.s];
      const rows = cell.h ?? 1, cols = cell.w ?? 1;
      const text = cellText(cell, bindings);
      // A long one-line label in a one-row cell (a subject name) would wrap and spill over its neighbours: use a slightly smaller size so it stays on one line, like the PDF.
      // A wrapped text that would not fit its cell (a label in a short row) gets a slightly smaller size, so nothing is cut off in Excel.
      const width = t.cols.slice(cell.c, cell.c + cols).reduce((acc, w) => acc + w, 0), height = heights.slice(cell.r, cell.r + rows).reduce((acc, h) => acc + h, 0);
      const fitted = s.wr && text.trim() ? fitSize(text, s, width, height) : s.fs;
      const size = fitted < s.fs ? fitted : undefined;
      // A label meant for one line in a one-row cell (the track/strand, a long subject name) shrinks to fit instead of wrapping and spilling over the next row, in Excel and LibreOffice alike.
      const oneLine = !!s.wr && !text.includes('\n') && height < s.fs * 1.8 && textWidth(text, s, s.fs) > (width - 4) * 0.95;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          // A merged block keeps its border only on the outside edges.
          const b: [number, number, number, number] = [r === 0 ? s.bt ?? 0 : 0, c === cols - 1 ? s.br ?? 0 : 0, r === rows - 1 ? s.bb ?? 0 : 0, c === 0 ? s.bl ?? 0 : 0];
          put(cell.r + r, cell.c + c, xfFor(cell.s, b, size, oneLine), r === 0 && c === 0 ? text : '');
        }
      }
      if (rows > 1 || cols > 1) merged.push(`${refOf(cell.r, cell.c)}:${refOf(cell.r + rows - 1, cell.c + cols - 1)}`);
    }
    if (sheet.live) {
      sheet.live.formulas.forEach(({ f, v }, ref) => {
        const m = /^([A-Z]+)(\d+)$/.exec(ref); if (!m) return;
        const at = grid.get(Number(m[2]) - 1)?.get(m[1].split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1);
        if (at) { at.f = f; at.v = v; }
      });
      const { r, c, value, max } = sheet.live.selector;
      const green = xfCache.get('selector') ?? (() => {
        const font = index(fonts, '<font><b/><sz val="12"/><name val="Calibri"/></font>');
        const fill = index(fills, '<fill><patternFill patternType="solid"><fgColor rgb="FFB7E1CD"/><bgColor indexed="64"/></patternFill></fill>');
        const edge = index(borders, '<border><left style="medium"><color rgb="FF1A7F4B"/></left><right style="medium"><color rgb="FF1A7F4B"/></right><top style="medium"><color rgb="FF1A7F4B"/></top><bottom style="medium"><color rgb="FF1A7F4B"/></bottom><diagonal/></border>');
        xfs.push(`<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="${edge}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>`);
        xfCache.set('selector', xfs.length - 1); return xfs.length - 1;
      })();
      const note = xfCache.get('selectorNote') ?? (() => {
        const font = index(fonts, '<font><b/><sz val="10"/><color rgb="FF0B5A30"/><name val="Arial"/></font>');
        xfs.push(`<xf numFmtId="0" fontId="${font}" fillId="0" borderId="0" xfId="0" applyFont="1"/>`);
        xfCache.set('selectorNote', xfs.length - 1); return xfs.length - 1;
      })();
      const box = xfCache.get('searchBox') ?? (() => {
        const font = index(fonts, '<font><b/><sz val="11"/><name val="Calibri"/></font>');
        const edge = index(borders, '<border><left style="medium"><color rgb="FF1A7F4B"/></left><right style="medium"><color rgb="FF1A7F4B"/></right><top style="medium"><color rgb="FF1A7F4B"/></top><bottom style="medium"><color rgb="FF1A7F4B"/></bottom><diagonal/></border>');
        xfs.push(`<xf numFmtId="0" fontId="${font}" fillId="0" borderId="${edge}" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>`);
        xfCache.set('searchBox', xfs.length - 1); return xfs.length - 1;
      })();
      const { search, effective } = sheet.live.selector;
      put(r, c, green, String(value));
      put(r, c + 1, note, `◄ Pick a learner number (1 to ${max}) from the list`);
      put(search.r, search.c, box, '');
      put(search.r, search.c + 1, note, '◄ Or type part of a name or LRN here to find the learner');
      put(effective.r, effective.c, green, String(value), effective.formula);
      put(effective.r, effective.c + 1, note, '◄ Learner number shown on the form (see SHSLIST for the numbers)');
      for (const row of [r, search.r, effective.r]) heights[row] = Math.max(heights[row], 18);
    }
    // A column of a few points (the SF9's column R between the two halves) is hidden like in the school's workbook: a width of 0 would otherwise be shown as a wide default column.
    const colsXml = t.cols.map((w, i) => {
      const chars = ((w / 0.75) - 5) / 7;
      return chars < 0.1 ? `<col min="${i + 1}" max="${i + 1}" width="0" hidden="1" customWidth="1"/>` : `<col min="${i + 1}" max="${i + 1}" width="${chars.toFixed(2)}" customWidth="1"/>`;
    }).join('');
    const rowsXml = heights.map((h, r) => {
      const cells = [...(grid.get(r) ?? new Map<number, { xf: number; v: string; f?: string }>()).entries()].sort((a, b) => a[0] - b[0]).map(([c, { xf, v, f }]) => {
        const ref = `${colName(c)}${r + 1}`;
        if (f) return NUMBER.test(v) && !/^0\d/.test(v) ? `<c r="${ref}" s="${xf}"><f>${esc(f)}</f><v>${v}</v></c>` : `<c r="${ref}" s="${xf}" t="str"><f>${esc(f)}</f><v>${esc(v)}</v></c>`;
        if (v === '') return `<c r="${ref}" s="${xf}"/>`;
        return NUMBER.test(v) && !/^0\d/.test(v) ? `<c r="${ref}" s="${xf}"><v>${v}</v></c>` : `<c r="${ref}" s="${xf}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      }).join('');
      return `<row r="${r + 1}" ht="${h}" customHeight="1">${cells}</row>`;
    }).join('');
    // The SF9 is fitted to one page wide. The SF10 has two print ranges (one per page, see the print area below): it is printed at a fixed scale worked out like the PDF's, because Excel ignores page breaks and ranges when "fit to" is used.
    const area = printArea(t);
    const sf10Scale = (() => {
      const width = t.cols.slice(0, area.cols).reduce((acc, w) => acc + w, 0);
      const tallest = Math.max(...SF10_PAGES.map(([from, to]) => t.rows.slice(from, to).reduce((acc, h) => acc + h, 0)));
      const room = [(setup.width - setup.left - setup.right) * 72 / width, (setup.height - setup.top - setup.bottom) * 72 / tallest];
      return Math.max(10, Math.floor(Math.min(...room) * 100));
    })();
    const fit = kind === 'sf9' ? 'fitToWidth="1" fitToHeight="0"' : `scale="${sf10Scale}"`;
    const breaks = '';
    const centred = kind === 'sf10' ? '<printOptions horizontalCentered="1"/>' : '';
    const fitPage = kind === 'sf9' ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : '';
    const hasImages = t.images.some((_, i) => images[i]);
    const boxes = t.boxes ?? [];
    const hasDrawing = hasImages || boxes.length > 0;
    files[`xl/worksheets/sheet${si + 1}.xml`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${fitPage}<sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${colsXml}</cols><sheetData>${rowsXml}</sheetData>${merged.length ? `<mergeCells count="${merged.length}">${merged.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}${sheet.live ? `<dataValidations count="1"><dataValidation type="list" allowBlank="0" showInputMessage="1" showErrorMessage="1" errorTitle="Learner number" error="Choose a learner number from the list." promptTitle="Learner" prompt="Choose a number to change the learner." sqref="${refOf(sheet.live.selector.r, sheet.live.selector.c)}"><formula1>${esc(sheet.live.selector.list)}</formula1></dataValidation></dataValidations>` : ''}${centred}<pageMargins left="${setup.left}" right="${setup.right}" top="${setup.top}" bottom="${setup.bottom}" header="0.2" footer="0.2"/><pageSetup paperSize="${kind === 'sf9' ? 1 : 14}" orientation="${setup.width > setup.height ? 'landscape' : 'portrait'}" ${fit}/>${breaks}${hasDrawing ? '<drawing r:id="rId1"/>' : ''}</worksheet>`);
    if (hasDrawing) {
      let n = 0;
      const pics = t.images.map((im, i) => {
        if (!images[i]) return '';
        n += 1;
        return `<xdr:oneCellAnchor><xdr:from><xdr:col>${im.c}</xdr:col><xdr:colOff>${Math.round(im.dx * EMU)}</xdr:colOff><xdr:row>${im.r}</xdr:row><xdr:rowOff>${Math.round(im.dy * EMU)}</xdr:rowOff></xdr:from><xdr:ext cx="${Math.round(im.w * EMU)}" cy="${Math.round(im.h * EMU)}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${n + 1}" name="Picture ${n}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(im.w * EMU)}" cy="${Math.round(im.h * EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;
      }).join('');
      // The school heading is a real text box in the Excel form, so it stays one too (same text, size and position).
      const texts = boxes.map((box, k) => {
        const cx = Math.round(box.w * EMU), cy = Math.round(box.h * EMU);
        const paras = box.paras.map((p) => `<a:p><a:pPr algn="${p.ha === 'center' ? 'ctr' : p.ha === 'right' ? 'r' : 'l'}" marL="${Math.round(p.ind * EMU)}" indent="0"/>${p.t === '' ? '' : `<a:r><a:rPr lang="en-US" sz="${Math.round(p.fs * 100)}" b="${p.b ? 1 : 0}" u="${p.u ? 'sng' : 'none'}"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:latin typeface="Arial"/><a:cs typeface="Arial"/></a:rPr><a:t>${esc(p.t)}</a:t></a:r>`}<a:endParaRPr lang="en-US" sz="${Math.round(p.fs * 100)}"/></a:p>`).join('');
        return `<xdr:oneCellAnchor><xdr:from><xdr:col>${box.c}</xdr:col><xdr:colOff>${Math.round(box.dx * EMU)}</xdr:colOff><xdr:row>${box.r}</xdr:row><xdr:rowOff>${Math.round(box.dy * EMU)}</xdr:rowOff></xdr:from><xdr:ext cx="${cx}" cy="${cy}"/><xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="${100 + k}" name="Text Box ${k + 1}"/><xdr:cNvSpPr txBox="1"/></xdr:nvSpPr><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></xdr:spPr><xdr:txBody><a:bodyPr vertOverflow="overflow" horzOverflow="overflow" wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="t"/><a:lstStyle/>${paras}</xdr:txBody></xdr:sp><xdr:clientData/></xdr:oneCellAnchor>`;
      }).join('');
      files[`xl/drawings/drawing${si + 1}.xml`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${pics}${texts}</xdr:wsDr>`);
      files[`xl/drawings/_rels/drawing${si + 1}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${t.images.map((_, i) => (images[i] ? `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${i + 1}.png"/>` : '')).join('')}</Relationships>`);
      files[`xl/worksheets/_rels/sheet${si + 1}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${si + 1}.xml"/></Relationships>`);
    }
  });

  dataSheets.forEach((data, k) => {
    const si = sheets.length + k;
    const name = safeName(data.name, used); sheetNames.push(name);
    // A list you read (SHSLIST) is laid out as a tidy table: widths that fit, a coloured header, light borders, the numbers centred, a filter on the header.
    const tidy = !data.hidden;
    let head = 0, body0 = 0, bodyMid = 0, widths = '';
    if (tidy) {
      const edge = (rgb: string) => index(borders, `<border><left style="thin"><color rgb="${rgb}"/></left><right style="thin"><color rgb="${rgb}"/></right><top style="thin"><color rgb="${rgb}"/></top><bottom style="thin"><color rgb="${rgb}"/></bottom><diagonal/></border>`);
      const hFont = index(fonts, '<font><b/><sz val="11"/><name val="Calibri"/></font>'), bFont = index(fonts, '<font><sz val="11"/><name val="Calibri"/></font>');
      const hFill = index(fills, '<fill><patternFill patternType="solid"><fgColor rgb="FFA8A172"/><bgColor indexed="64"/></patternFill></fill>');
      xfs.push(`<xf numFmtId="0" fontId="${hFont}" fillId="${hFill}" borderId="${edge('FF55504A')}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>`); head = xfs.length - 1;
      xfs.push(`<xf numFmtId="0" fontId="${bFont}" fillId="0" borderId="${edge('FFBFBFBF')}" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>`); body0 = xfs.length - 1;
      xfs.push(`<xf numFmtId="0" fontId="${bFont}" fillId="0" borderId="${edge('FFBFBFBF')}" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>`); bodyMid = xfs.length - 1;
      const count = Math.max(...data.rows.map((row) => row.length));
      widths = `<cols>${Array.from({ length: count }, (_, c) => `<col min="${c + 1}" max="${c + 1}" width="${Math.min(60, Math.max(8, ...data.rows.map((row) => String(row[c] ?? '').length)) + 3).toFixed(1)}" customWidth="1"/>`).join('')}</cols>`;
    }
    const body = data.rows.map((row, r) => `<row r="${r + 1}"${tidy ? ` ht="${r === 0 ? 22 : 18}" customHeight="1"` : ''}>${row.map((v, c) => {
      const ref = `${colName(c)}${r + 1}`, text = String(v);
      const xf = tidy ? ` s="${r === 0 ? head : c <= 1 ? bodyMid : body0}"` : '';
      if (text === '') return tidy ? `<c r="${ref}"${xf}/>` : '';
      return typeof v === 'number' || (r > 0 && NUMBER.test(text) && !/^0\d/.test(text)) ? `<c r="${ref}"${xf}><v>${text}</v></c>` : `<c r="${ref}"${xf} t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
    }).join('')}</row>`).join('');
    const filter = tidy ? `<autoFilter ref="A1:${colName(Math.max(...data.rows.map((row) => row.length)) - 1)}${data.rows.length}"/>` : '';
    files[`xl/worksheets/sheet${si + 1}.xml`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${widths}<sheetData>${body}</sheetData>${filter}</worksheet>`);
  });

  files['xl/styles.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
  files['xl/workbook.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetNames.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}"${dataSheets[i - sheets.length]?.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets>${sheets.length ? `<definedNames>${sheets.map((x, i) => { const a = printArea(x.template), q = `'${esc(sheetNames[i].replace(/'/g, "''"))}'!`; const ranges = kind === 'sf9' ? [`${q}$A$1:$${colName(a.cols - 1)}$${a.rows}`] : SF10_PAGES.map(([from, to]) => `${q}$A$${from + 1}:$${colName(a.cols - 1)}$${to}`); return `<definedName name="_xlnm.Print_Area" localSheetId="${i}">${ranges.join(',')}</definedName>`; }).join('')}</definedNames>` : ''}${sheets.some((x) => x.live) ? '<calcPr fullCalcOnLoad="1"/>' : ''}</workbook>`);
  files['xl/_rels/workbook.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheetNames.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheetNames.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  files['_rels/.rels'] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  files['[Content_Types].xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${mediaCount ? '<Default Extension="png" ContentType="image/png"/>' : ''}<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheetNames.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>${files[`xl/drawings/drawing${i + 1}.xml`] ? `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>` : ''}`).join('')}</Types>`);
  return zipSync(files, { level: 6 });
}
