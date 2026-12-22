/** What goes into each cell of the school's SF10 Excel form for one learner, and what typing in a cell changes. */
import { isGradeValue } from '@/lib/domain/grading';
import { formatNumericDate } from '@/lib/domain/format';
import { effectiveReportDate } from '@/lib/domain/reportDate';
import { SF10_TEMPLATE, type Bindings, type SheetTemplate } from '@/lib/sheet/template';
import { addFreeCells } from '@/lib/sheet/freeCells';
import { sf10Edits } from '@/lib/sf10/edit';
import { recordFor, toSf10Data } from '@/lib/sf10/record';
import type { Notify } from '@/lib/sheet/sf9Cells';
import { STRAND_TRACK } from '@/lib/domain/curriculum';
import type { AppState, Sf10Row, Sf10Semester, Student } from '@/lib/domain/types';

/** Where each of the four semester blocks starts on the Excel form (1-based rows). Page 2 is one row tighter than page 1. */
const BLOCKS = [
  { remarksCol: 'E', school: 23, track: 25, quarters: 29, first: 31, average: 43, remarks: 45, sign: 49, remedial: 52, remedialFirst: 58, teacher: 63 },
  { remarksCol: 'F', school: 66, track: 68, quarters: 72, first: 74, average: 86, remarks: 88, sign: 92, remedial: 95, remedialFirst: 101, teacher: 106 },
  { remarksCol: 'F', school: 111, track: 112, quarters: 116, first: 118, average: 130, remarks: 132, sign: 136, remedial: 139, remedialFirst: 145, teacher: 150 },
  { remarksCol: 'F', school: 153, track: 155, quarters: 159, first: 161, average: 173, remarks: 175, sign: 179, remedial: 182, remedialFirst: 188, teacher: 193 }
];
const SUBJECT_ROWS = 12, REMEDIAL_ROWS = 4;
/** The school name or school year cell still empty on a semester that has subjects: where "Missing school name / school year" is fixed. */
export function missingDetailCell(bindings: Map<string, { text: string }>): string | undefined {
  for (const b of BLOCKS) {
    if (!bindings.get(`I${b.first}`)?.text) continue; // no semester in this block
    const ref = [`E${b.school}`, `BA${b.school}`].find((r) => !bindings.get(r)?.text);
    if (ref) return ref;
  }
  return undefined;
}
/** PHINMA University of Iloilo's DepEd school ID, printed on every semester block of the Excel form. */
const DEFAULT_SCHOOL_ID = '442568';
/** A short strand name (ABM) prints as the full track the form uses. */
const trackText = (v: string) => STRAND_TRACK[v] ?? v;
const SUFFIX = /,?\s*SHS\s+PRINCIPAL\s*$/i;
const PASS = 75;
const num = (v: unknown) => (isGradeValue(v as string) ? Number(v) : null);
const actionFor = (final: string) => (num(final) === null ? '' : Number(final) >= PASS ? 'PASSED' : 'FAILED');
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const categoryName = (v: string) => (/^core/i.test(v) ? 'Core' : /^applied/i.test(v) && !/special/i.test(v) ? 'Applied' : /special/i.test(v) || v ? 'Specialized' : '');

/** `all` makes every edit apply to all the learners of the list; the learner's own details (name, birth date, LRN, sex) and added or removed rows stay with this learner. */
export function sf10Cells(student: Student, state: AppState, notify: Notify = () => {}, all = false): { template: SheetTemplate; bindings: Bindings; complete: boolean } {
  const rec = recordFor(student, state);
  const edits = sf10Edits(student, state, all);
  const out: Bindings = new Map();
  const set = (ref: string, text: unknown, edit?: (v: string) => void, extra: Partial<{ missing: boolean; span: [number, number]; align: 'left' | 'center' | 'right'; kind: 'check' }> = {}) =>
    out.set(ref, { text: text == null ? '' : String(text), edit, ...extra });
  const el = rec.eligibility, comp = rec.completion;
  const elig = (key: string) => (v: string) => edits.eligibility(key, v);
  const tick = (ref: string, key: string) => set(ref, el[key] ? 'X' : '', (v) => edits.eligibility(key, /^(x|y|yes|1|✓|✔|\/)/i.test(v.trim())), { kind: 'check' });

  // Learner and eligibility (page 1)
  set('BP2', '');
  set('E110', [rec.last, [rec.first, rec.middle].filter(Boolean).join(' ')].filter(Boolean).join(', '));
  set('F8', rec.last, (v) => edits.setName('last', v));
  set('Y8', rec.first, (v) => edits.setName('first', v));
  set('AZ8', rec.middle, (v) => edits.setName('middle', v));
  set('C9', rec.lrn, (v) => edits.learner((x) => ({ ...x, lrn: v }), true));
  set('AA9', rec.birth, (v) => edits.setBirth(v));
  set('AN9', rec.sex, (v) => edits.learner((x) => ({ ...x, sex: v.toUpperCase() }), true));
  set('BH9', str(el.admissionDate), elig('admissionDate'));
  tick('A13', 'hsCompleter'); set('N13', str(el.hsGenAve), elig('hsGenAve')); set('P14', str(el.completionDate), elig('completionDate'));
  tick('S13', 'jhsCompleter'); set('AH13', str(el.jhsGenAve), elig('jhsGenAve'));
  set('Z14', str(el.schoolName), elig('schoolName')); set('AW14', str(el.schoolAddress), elig('schoolAddress'));
  tick('A16', 'peptPasser'); set('K16', str(el.peptRating), elig('peptRating')); set('P17', str(el.examDate), elig('examDate'));
  tick('S16', 'alsPasser'); set('AC16', str(el.alsRating), elig('alsRating')); set('AN17', str(el.clc), elig('clc'));
  tick('AH16', 'othersChecked'); set('AP16', str(el.others), elig('others'));

  // Put each semester in its own block: Grade 11 on page 1, Grade 12 on page 2, first semester above second.
  const taken = new Set<number>();
  const placed: { slot: number; index: number }[] = [];
  rec.semesters.forEach((sem, index) => {
    const want = (String(sem.gradeLevel).trim() === '12' ? 2 : 0) + (sem.semLabel === '2ND' ? 1 : 0);
    const slot = String(sem.gradeLevel).trim() && !taken.has(want) ? want : [0, 1, 2, 3].find((s) => !taken.has(s));
    if (slot === undefined) return;
    taken.add(slot); placed.push({ slot, index });
  });
  // A block with no semester yet is filled in on first typing: the semester is created then, with the block's grade level and semester.
  const defaults = [['11', '1'], ['11', '2'], ['12', '1'], ['12', '2']];
  const virtual = (slot: number): Sf10Semester => ({
    school: state.school.name, schoolId: DEFAULT_SCHOOL_ID, gradeLevel: defaults[slot][0], sy: '', sem: defaults[slot][1], track: '', section: '',
    rows: [], average: '', averageAction: '', remarks: '', adviser: '', principal: '', dateChecked: '', remedial: { from: '', to: '', school: '', schoolId: '', teacher: '', rows: [] }
  });

  BLOCKS.forEach((b, slot) => {
    const found = placed.find((p) => p.slot === slot);
    const index = found ? found.index : null;
    const second = found ? rec.semesters[found.index].semLabel === '2ND' : defaults[slot][1] === '2';
    const sem = found ? rec.semesters[found.index] : (() => {
      const v = virtual(slot);
      return { ...v, semLabel: second ? '2ND' : '1ST', quarters: (second ? ['3RD', '4TH'] : ['1ST', '2ND']) as [string, string] };
    })();
    const apply = (fn: (x: Sf10Semester) => Sf10Semester) => {
      if (index !== null) edits.semester(index, fn);
      else edits.learner((st) => { const d = toSf10Data(st, state); return { ...st, sf10: { ...d, semesters: [...d.semesters, fn(virtual(slot))] } }; }, true);
    };
    const change = (part: Partial<Sf10Semester>) => apply((x) => ({ ...x, ...part }));
    set(`E${b.school}`, sem.school, (v) => change({ school: v })); set(`AF${b.school}`, sem.schoolId || DEFAULT_SCHOOL_ID, (v) => change({ schoolId: v }));
    set(`AS${b.school}`, sem.gradeLevel, (v) => change({ gradeLevel: v })); set(`BA${b.school}`, sem.sy, (v) => change({ sy: v }));
    set(`BK${b.school}`, sem.semLabel, (v) => change({ sem: /2|nd|second/i.test(v) ? '2' : '1' }));
    set(`G${b.track}`, trackText(sem.track), (v) => change({ track: v })); set(`AS${b.track}`, sem.section, (v) => change({ section: v }));
    set(`AT${b.quarters}`, sem.quarters[0]); set(`AY${b.quarters}`, sem.quarters[1]);

    // Subject rows: typing a quarter grade also recalculates the semester grade and the action, like the Excel formulas.
    const setRow = (n: number, part: Partial<Sf10Row>) => apply((x) => {
      const rows = [...x.rows];
      while (rows.length <= n) rows.push({ category: '', subject: '', q1: '', q2: '', final: '', action: '' });
      const row = { ...rows[n], ...part };
      if ('q1' in part || 'q2' in part) {
        const [a, c] = [num(row.q1), num(row.q2)];
        row.final = a !== null && c !== null ? String(Math.round((a + c) / 2)) : '';
      }
      if ('q1' in part || 'q2' in part || 'final' in part) row.action = actionFor(row.final);
      rows[n] = row;
      return { ...x, rows };
    });
    const grade = (n: number, field: 'q1' | 'q2' | 'final') => (v: string) => {
      if (v !== '' && !(num(v) !== null && Number(v) >= 0 && Number(v) <= 100)) { notify('Grades must be numbers between 0 and 100.'); return; }
      setRow(n, { [field]: v } as Partial<Sf10Row>);
    };
    for (let i = 0; i < SUBJECT_ROWS; i += 1) {
      const r = b.first + i, row = sem.rows[i];
      const final = row ? (row.final || (num(row.q1) !== null && num(row.q2) !== null ? String(Math.round((Number(row.q1) + Number(row.q2)) / 2)) : '')) : '';
      set(`A${r}`, row ? categoryName(row.category) : '', (v) => setRow(i, { category: v }));
      set(`I${r}`, row?.subject ?? '', (v) => setRow(i, { subject: v }));
      set(`AT${r}`, row?.q1 ?? '', grade(i, 'q1'), { missing: Boolean(row) && !row.q1 });
      set(`AY${r}`, row?.q2 ?? '', grade(i, 'q2'), { missing: Boolean(row) && !row.q2 });
      set(`BD${r}`, final, grade(i, 'final'), { missing: Boolean(row) && !final });
      set(`BI${r}`, row ? (row.action || actionFor(final)) : '', (v) => setRow(i, { action: v.toUpperCase() }));
    }
    const finals = Array.from({ length: SUBJECT_ROWS }, (_, i) => sem.rows[i]).map((r) => (r ? num(r.final) ?? (num(r.q1) !== null && num(r.q2) !== null ? Math.round((Number(r.q1) + Number(r.q2)) / 2) : null) : null)).filter((v): v is number => v !== null);
    const average = sem.average || (finals.length ? String(Math.round(finals.reduce((a, v) => a + v, 0) / finals.length)) : '');
    set(`BD${b.average}`, average, (v) => change({ average: v, averageAction: actionFor(v) }));
    set(`BI${b.average}`, sem.averageAction || actionFor(average), (v) => change({ averageAction: v.toUpperCase() }));
    set(`${b.remarksCol}${b.remarks}`, sem.remarks, (v) => change({ remarks: v }));
    set(`A${b.sign}`, sem.adviser, (v) => change({ adviser: v }));
    // A name from the file prints as the school's form does (capitals, ", SHS PRINCIPAL"); once typed in, it prints exactly as typed.
    const principal = sem.principalExact ? sem.principal : sem.principal ? (SUFFIX.test(sem.principal) || /principal/i.test(sem.principal) ? sem.principal : `${sem.principal}, SHS PRINCIPAL`).toUpperCase() : '';
    set(`Y${b.sign}`, principal, (v) => change({ principal: v, principalExact: true }));
    set(`AZ${b.sign}`, sem.dateChecked, (v) => change({ dateChecked: v }));

    // Remedial classes
    const rem = sem.remedial;
    const remedial = (part: Partial<typeof rem>) => change({ remedial: { ...rem, ...part } });
    set(`S${b.remedial}`, rem.from, (v) => remedial({ from: v })); set(`AC${b.remedial}`, rem.to, (v) => remedial({ to: v }));
    set(`AL${b.remedial}`, rem.school, (v) => remedial({ school: v })); set(`BK${b.remedial}`, rem.schoolId, (v) => remedial({ schoolId: v }));
    set(`J${b.teacher}`, rem.teacher, (v) => remedial({ teacher: v }));
    const setRemRow = (n: number, part: Partial<(typeof rem.rows)[number]>) => {
      const rows = [...rem.rows];
      while (rows.length <= n) rows.push({ category: '', subject: '', final: '', remedialMark: '', recomputed: '', action: '' });
      const row = { ...rows[n], ...part };
      if ('remedialMark' in part || 'final' in part) {
        const m = num(row.remedialMark), f = num(row.final);
        row.recomputed = m !== null && f !== null ? String(Math.round((m + f) / 2)) : row.recomputed;
        row.action = actionFor(row.recomputed);
      }
      rows[n] = row;
      remedial({ rows });
    };
    for (let i = 0; i < REMEDIAL_ROWS; i += 1) {
      const r = b.remedialFirst + i, row = rem.rows[i];
      set(`A${r}`, row?.category ?? '', (v) => setRemRow(i, { category: v }));
      set(`I${r}`, row?.subject ?? '', (v) => setRemRow(i, { subject: v }));
      set(`AT${r}`, row?.final ?? '', (v) => setRemRow(i, { final: v }));
      set(`AY${r}`, row?.remedialMark ?? '', (v) => setRemRow(i, { remedialMark: v }));
      set(`BD${r}`, row?.recomputed ?? '', (v) => setRemRow(i, { recomputed: v }));
      set(`BI${r}`, row?.action ?? '', (v) => setRemRow(i, { action: v.toUpperCase() }));
    }
  });

  // Completion (page 2)
  const c = (key: string) => (v: string) => edits.completion(key, v);
  set('J197', trackText(comp.trackAccomplished ?? ''), c('trackAccomplished'));
  set('BK197', comp.shsAverage ?? '', c('shsAverage'));
  const avg = Number(comp.shsAverage);
  set('J198', comp.awards ?? (Number.isFinite(avg) && comp.shsAverage ? (avg >= 98 ? 'WITH HIGHEST HONORS' : avg >= 95 ? 'WITH HIGH HONORS' : avg >= 90 ? 'WITH HONORS' : '') : ''), c('awards'));
  set('BI198', comp.graduationDate ?? '', c('graduationDate'));
  // Like the principal above: a name from the file prints in capitals, one typed in prints exactly as typed.
  set('A201', comp.certifiedByExact ? (comp.certifiedBy ?? '') : (comp.certifiedBy ?? '').toUpperCase(), (v) => { edits.completion('certifiedBy', v); edits.completion('certifiedByExact', '1'); });
  set('T201', comp.sealDate ?? '', c('sealDate'));
  set('A219', [comp.remarks, comp.purpose].filter(Boolean).join(' - '), (v) => edits.completion('purpose', v), { span: [1, 34], align: 'left' });
  set('J220', comp.dateIssued || formatNumericDate(effectiveReportDate(state)), c('dateIssued'));
  // Everything else on the form (labels, totals, blank cells) can be typed in too.
  addFreeCells(SF10_TEMPLATE, out, student.sheetEdits, (ref, v) => edits.learner((x) => ({ ...x, sheetEdits: { ...x.sheetEdits, [ref]: v } })), ['BP2']);
  return { template: SF10_TEMPLATE, bindings: out, complete: rec.complete };
}
