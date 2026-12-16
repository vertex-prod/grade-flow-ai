"""Reads one sheet of the school's SF9 / SF10 Excel files and writes its exact grid (column widths, row heights, merges,
borders, fills, fonts, text) as JSON, so the screen, the print and the PDF all draw the same form.
Usage: python3 -I scripts/extract_template.py <xlsx> <sheet> <first_row> <last_row> <out.json> [<media-out-dir>]"""
import json, sys, zipfile, re
import openpyxl
from openpyxl.utils import get_column_letter as L, column_index_from_string as CI

xlsx, sheet, r1, r2, out = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
wb = openpyxl.load_workbook(xlsx)
wv = openpyxl.load_workbook(xlsx, data_only=True)
ws, wsv = wb[sheet], wv[sheet]
maxc = ws.max_column if ws.max_column < 80 else 68
if 'sf9' in xlsx.lower(): maxc = 32
THEME = {0: 'FFFFFF', 1: '000000'}

def colw(i):
    for k, d in ws.column_dimensions.items():
        lo, hi = (d.min or CI(k)), (d.max or CI(k))
        if lo <= i <= hi:
            if d.hidden: return 0
            return d.width if d.width else ws.sheet_format.defaultColWidth or 8.43
    return ws.sheet_format.defaultColWidth or 8.43
cols = [round((colw(i) * 7 + 5) * 0.75, 2) for i in range(1, maxc + 1)]  # points
dh = ws.sheet_format.defaultRowHeight or 15
rows = []
for r in range(r1, r2 + 1):
    d = ws.row_dimensions[r]
    rows.append(0 if d.hidden else round(d.height if d.height else dh, 2))

merge = {}
covered = set()
for m in ws.merged_cells.ranges:
    if m.max_row < r1 or m.min_row > r2: continue
    merge[(m.min_row, m.min_col)] = (m.max_row, m.max_col)
    for rr in range(m.min_row, m.max_row + 1):
        for cc in range(m.min_col, m.max_col + 1):
            if (rr, cc) != (m.min_row, m.min_col): covered.add((rr, cc))

W = {None: 0, 'hair': 0.4, 'thin': 0.6, 'dotted': 0.5, 'dashed': 0.6, 'medium': 1.3, 'thick': 2, 'double': 1.6, 'mediumDashed': 1.2}
def bw(side): return W.get(side.style, 0.6) if side is not None and side.style else 0
def rgb(c):
    if c is None: return None
    if c.type == 'rgb' and isinstance(c.rgb, str): return c.rgb[-6:]
    if c.type == 'theme': return THEME.get(c.theme)
    return None

styles, sidx, cells = [], {}, []
def style_of(c, r, cc):
    # Borders of a merged block come from the cells on its edge.
    r_end, c_end = merge.get((r, cc), (r, cc))
    top, left = c.border.top, c.border.left
    bottom = ws.cell(r_end, cc).border.bottom
    right = ws.cell(r, c_end).border.right
    fill = rgb(c.fill.fgColor) if c.fill and c.fill.fill_type == 'solid' else None
    if fill in ('FFFFFF', '00FF00'): fill = None  # 00FF00 is the helper highlight of the Excel sheets, never printed
    f = c.font
    st = {'fs': f.sz or 10, 'fn': f.name or 'Arial', 'b': bool(f.b), 'i': bool(f.i), 'u': bool(f.u), 'col': rgb(f.color) if f.color is not None and rgb(f.color) not in (None, '000000') else None,
          'bg': fill, 'ha': c.alignment.horizontal, 'va': c.alignment.vertical, 'wr': bool(c.alignment.wrap_text),
          'bt': bw(top), 'br': bw(right), 'bb': bw(bottom), 'bl': bw(left), 'ind': c.alignment.indent or 0}
    st = {k: v for k, v in st.items() if v not in (None, False, 0)}
    key = json.dumps(st, sort_keys=True)
    if key not in sidx: sidx[key] = len(styles); styles.append(st)
    return sidx[key]

for r in range(r1, r2 + 1):
    for cc in range(1, maxc + 1):
        if (r, cc) in covered: continue
        c = ws.cell(r, cc)
        v = c.value
        isf = hasattr(v, 'text') or (isinstance(v, str) and v.startswith('='))
        if isf: v = wsv.cell(r, cc).value
        if v is not None and hasattr(v, 'strftime'): v = v.strftime('%m/%d/%Y')
        st = style_of(c, r, cc)
        s = styles[st]
        visible = v not in (None, '') or any(k in s for k in ('bg', 'bt', 'br', 'bb', 'bl'))
        if not visible: continue
        e = {'r': r - r1, 'c': cc - 1, 's': st}
        if (r, cc) in merge:
            mr, mc = merge[(r, cc)]
            e['h'], e['w'] = min(mr, r2) - r + 1, mc - cc + 1
        if v not in (None, ''): e['v'] = v if not isinstance(v, float) or v % 1 else int(v)
        if isf: e['f'] = 1
        cells.append(e)

images = []
for im in ws._images:
    a = im.anchor
    images.append({'r': a._from.row - (r1 - 1), 'c': a._from.col, 'dx': a._from.colOff / 12700, 'dy': a._from.rowOff / 12700,
                   'w': a.ext.width / 12700, 'h': a.ext.height / 12700, 'name': getattr(im, 'ref', None) and 'image'})
# Text boxes drawn over the sheet (e.g. the SF9 school heading) are not cells: read them from the drawing part.
boxes = []
try:
    z = zipfile.ZipFile(xlsx)
    wbx = z.read('xl/workbook.xml').decode('utf8')
    rid = re.search(r'<sheet [^>]*name="%s"[^>]*r:id="(rId\d+)"' % re.escape(sheet), wbx).group(1)
    rels = z.read('xl/_rels/workbook.xml.rels').decode('utf8')
    target = re.search(r'Id="%s"[^>]*Target="([^"]+)"|Target="([^"]+)"[^>]*Id="%s"' % (rid, rid), rels)
    target = target.group(1) or target.group(2)
    name = target.split('/')[-1]
    srel = z.read('xl/worksheets/_rels/%s.rels' % name).decode('utf8')
    drawing = re.search(r'Target="\.\./drawings/(drawing\d+\.xml)"', srel).group(1)
    dx = z.read('xl/drawings/' + drawing).decode('utf8')
    for a in re.findall(r'<xdr:oneCellAnchor>.*?</xdr:oneCellAnchor>', dx, re.S):
        if '<xdr:sp>' not in a: continue
        fr = re.search(r'<xdr:from><xdr:col>(\d+)</xdr:col><xdr:colOff>(-?\d+)</xdr:colOff><xdr:row>(\d+)</xdr:row><xdr:rowOff>(-?\d+)</xdr:rowOff>', a).groups()
        ext = re.search(r'<xdr:ext cx="(\d+)" cy="(\d+)"', a).groups()
        # the shape's own size (a:ext) is the real box; the anchor ext is only a hint
        own = re.search(r'<a:ext cx="(\d+)" cy="(\d+)"/></a:xfrm>', a)
        cx, cy = own.groups() if own else ext
        paras = []
        for para in re.findall(r'<a:p>.*?</a:p>', a, re.S):
            ppr = re.search(r'<a:pPr([^>]*)>', para)
            attrs = ppr.group(1) if ppr else ''
            algn = re.search(r'algn="(\w+)"', attrs)
            ind = re.search(r'indent="(\d+)"', attrs)
            runs = re.findall(r'<a:r><a:rPr([^>]*)>.*?<a:t>(.*?)</a:t></a:r>', para, re.S)
            end = re.search(r'<a:endParaRPr([^>]*)>', para)
            def sz(at, d=800):
                m = re.search(r'sz="(\d+)"', at); return int(m.group(1)) / 100 if m else d / 100
            text = ''.join(t for _, t in runs).replace('&amp;', '&').replace('&lt;', '<').replace('&gt;', '>')
            first = runs[0][0] if runs else (end.group(1) if end else '')
            if not text.strip() and 'u="sng"' in first: continue  # the school's heading ends in an underlined blank line, which is not wanted
            paras.append({'t': text, 'fs': sz(first), 'b': bool(re.search(r'\bb="1"', first)), 'u': 'u="sng"' in first,
                          'ha': {'ctr': 'center', 'r': 'right'}.get(algn.group(1) if algn else 'l', 'left'), 'ind': int(ind.group(1)) / 12700 if ind else 0})
        boxes.append({'r': int(fr[2]) - (r1 - 1), 'c': int(fr[0]), 'dx': int(fr[1]) / 12700, 'dy': int(fr[3]) / 12700, 'w': int(cx) / 12700, 'h': int(cy) / 12700, 'paras': paras})
except (AttributeError, KeyError):
    pass
print('text boxes:', len(boxes))
json.dump({'sheet': sheet, 'cols': cols, 'rows': rows, 'styles': styles, 'cells': cells, 'images': images, 'boxes': boxes}, open(out, 'w'), separators=(',', ':'))
print(out, len(cols), 'cols', len(rows), 'rows', len(cells), 'cells', len(styles), 'styles', sum(cols), 'pt wide', sum(rows), 'pt high')
