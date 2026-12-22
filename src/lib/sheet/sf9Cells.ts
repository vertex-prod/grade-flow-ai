/** What goes into each cell of the school's SF9 Excel form for one learner, and what typing in a cell changes. */
import { ALL_SUBJECTS, ATTENDANCE_MONTHS, CORE_VALUE_KEYS, semestersFor, strandKey, type SemesterDef } from '@/lib/domain/curriculum';
import { prettyYear } from '@/lib/domain/format';
import { isValidGrade, reportContext, scaleMinimum, semesterAverage, studentContext } from '@/lib/domain/grading';
import { SF9_TEMPLATES, type Bindings, type SheetTemplate } from '@/lib/sheet/template';
import { addFreeCells } from '@/lib/sheet/freeCells';
import { logActivity } from '@/lib/state/activity';
import { setState } from '@/lib/state/store';
import type { AppState, Student } from '@/lib/domain/types';

export type Notify = (message: string) => void;

/** The Excel layout for a learner's strand (ABM when the strand has none of its own). */
export const sf9TemplateFor = (student: Student, state: AppState): SheetTemplate => SF9_TEMPLATES[strandKey(student.strand || state.strand)] ?? SF9_TEMPLATES.ABM;

const norm = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '');
/** The subject a template row names, found by its printed text. */
export function subjectForRow(text: string, semester: SemesterDef) {
  const wanted = norm(text);
  if (!wanted) return null;
  const names = semester.groups.flatMap((group) => group.subjects.map(([key, name]) => ({ key, names: [name, ...(ALL_SUBJECTS.find((s) => s.key === key)?.alt ?? [])].map(norm) })));
  // The Excel form sometimes says "Elective 1 (Trends, Networks...)" or has a small typo, so a longer printed name still finds its subject.
  return names.find((n) => n.names.includes(wanted))?.key ?? names.find((n) => n.names.some((x) => x.length > 12 && wanted.includes(x)))?.key ?? null;
}

const MONTH_COLUMNS = ['D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'N', 'O'];
const RATINGS = ['AO', 'SO', 'RO', 'NO'];
const VALUE_ROWS: [number, (typeof CORE_VALUE_KEYS)[number]][] = [[51, 'makaDiyos'], [53, 'makaDiyos'], [56, 'makatao'], [59, 'makatao'], [62, 'makakalikasan'], [66, 'makabansa'], [69, 'makabansa']];
const VALUE_LABELS: Record<string, string> = { makaDiyos: 'Maka-Diyos', makatao: 'Makatao', makakalikasan: 'Maka-kalikasan', makabansa: 'Makabansa' };
const num = (v: unknown) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const show = (v: unknown) => (num(v) === null ? '' : String(Number(v)));

/**
 * `all` makes every edit apply to all the learners of the same strand (same Excel form) instead of just this one; the learner's own details
 * (name, age, sex, LRN, section) always change for this learner only.
 */
export function sf9Cells(student: Student, state: AppState, notify: Notify = () => {}, all = false): { template: SheetTemplate; bindings: Bindings } {
  const template = sf9TemplateFor(student, state);
  const ctx = studentContext(reportContext(state), student);
  const out: Bindings = new Map();
  const set = (ref: string, text: unknown, edit?: (v: string) => void, extra: Partial<{ missing: boolean; align: 'left' | 'center' | 'right' }> = {}) => out.set(ref, { text: text == null ? '' : String(text), edit, ...extra });
  const update = (change: (s: Student) => Student, only = false) => setState((s) => ({ students: s.students.map((x) => (x.id === student.id || (all && !only && sf9TemplateFor(x, s) === template) ? change(x) : x)) }));
  const edited = (what: string, field?: string) => logActivity('edit', `Edited ${what}`, field ? `${student.name} · ${field}` : student.name);
  const transfer = student.transfer || {};
  const putTransfer = (key: string, label: string) => (v: string) => {
    update((s) => ({ ...s, transfer: { ...s.transfer, [key]: v } }));
    edited('certificate of transfer', label);
  };

  // Learner and school header
  set('D9', student.name, (v) => { update((s) => ({ ...s, name: v, lastName: undefined, firstName: undefined, middleName: undefined }), true); edited('learner details', 'Name'); });
  set('D10', student.age, (v) => { update((s) => ({ ...s, age: v }), true); edited('learner details', 'Age'); });
  set('K10', student.sex, (v) => { update((s) => ({ ...s, sex: v.toUpperCase() }), true); edited('learner details', 'Sex'); });
  set('D11', ctx.gradeLevel, (v) => { setState({ gradeLevel: v }); logActivity('edit', 'Edited the grade level'); });
  set('L11', ctx.section, (v) => { update((s) => ({ ...s, section: v }), true); edited('learner details', 'Section'); });
  set('E12', prettyYear(state.year), (v) => { setState({ year: v }); logActivity('edit', 'Edited the school year'); });
  set('K12', student.lrn, (v) => { update((s) => ({ ...s, lrn: v }), true); edited('learner details', 'LRN'); });
  set('E13', ctx.trackStrand);
  set('C18', ctx.teacher, (v) => { update((s) => ({ ...s, adviser: v })); edited('adviser details', 'Adviser'); });
  set('J18', ctx.principal, (v) => { setState((s) => ({ school: { ...s.school, principal: v } })); logActivity('edit', 'Edited the principal name'); });
  // The helper number Excel kept in the corner is not part of the form.
  set('AF7', '');
  // The legend of the Observed Values box: the Excel sheet prints "AO" beside all four, the codes are AO, SO, RO and NO.
  template.cells.filter((c) => c.c === 19 && c.r >= 50 && c.v === 'AO').sort((a, b) => a.r - b.r).forEach((c, i) => set(`T${c.r + 1}`, RATINGS[i] ?? 'AO'));
  // Stray leftovers of the Excel sheet (a second, clipped "Principal" label) are not printed.
  set('F29', '');

  // Certificate of Transfer / Cancellation of Eligibility to Transfer
  // Same as the school's own form: the learner's grade level (Grade 11 or Grade 12), never "College". A teacher can still type another value.
  const next = ctx.gradeLevel ? `Grade ${ctx.gradeLevel}` : '';
  set('E24', transfer.admittedTo ?? `Grade ${ctx.gradeLevel}`, putTransfer('admittedTo', 'Admitted to'));
  set('D25', transfer.section || ctx.section, (v) => { update((s) => ({ ...s, transfer: { ...s.transfer, section: v } }), true); edited('certificate of transfer', 'Section'); });
  set('G26', transfer.eligibilityForGrade ?? next, putTransfer('eligibilityForGrade', 'Eligibility for grade'));
  set('C28', transfer.approvedBy ?? '', putTransfer('approvedBy', 'Approved by'), { align: 'left' });
  set('L25', transfer.admittedIn ?? '', putTransfer('admittedIn', 'Admitted in'));
  set('L26', transfer.transferDate ?? '', putTransfer('transferDate', 'Transfer date'));
  set('L28', transfer.cancellationOfEligibility ?? '', putTransfer('cancellationOfEligibility', 'Cancellation of eligibility'));

  // Grades: each row of the Excel form names its subject, so the learner's grade for it goes in the same row.
  const semesters = semestersFor(student.strand || state.strand);
  const rowsOf = new Map<number, string>();
  template.cells.forEach((c) => { if (c.c === 19 && typeof c.v === 'string') rowsOf.set(c.r + 1, c.v); }); // column T
  // Each strand's form has its own number of rows, so find the second semester and the two averages by their printed labels.
  const secondAt = template.cells.find((c) => typeof c.v === 'string' && /^second semester/i.test(c.v))?.r;
  const split = (secondAt ?? 25) + 1;
  const averageRows = [...rowsOf.entries()].filter(([, text]) => /^general average for the semester/i.test(text)).map(([row]) => row).sort((a, b) => a - b);
  semesters.forEach((semester, si) => {
    const inSemester = (row: number) => (si === 0 ? row < split : row >= split);
    rowsOf.forEach((text, row) => {
      if (!inSemester(row)) return;
      const key = subjectForRow(text, semester);
      if (!key) return;
      const g = student.grades[key] || {};
      const subjectName = ALL_SUBJECTS.find((x) => x.key === key)?.name ?? key;
      const edit = (period: string) => {
        const periodLabel = period === 'final' ? 'Semester final' : `Quarter ${period.slice(1)}`;
        return (text2: string) => {
          if (text2 !== '' && !isValidGrade(state, text2)) { notify(`Grades must be numbers between ${scaleMinimum(state)} and 100.`); return; }
          update((s) => {
            const cur = { ...(s.grades[key] || {}), [period]: text2 === '' ? null : Number(text2) };
            // Like the Excel form, the semester grade follows the two quarters.
            if (period !== 'final') {
              const [a, b] = [num(cur[semester.quarters[0]]), num(cur[semester.quarters[1]])];
              if (a !== null && b !== null) cur.final = Math.round((a + b) / 2);
            }
            return { ...s, grades: { ...s.grades, [key]: cur } };
          });
          edited('a grade', `${subjectName} · ${periodLabel}`);
        };
      };
      const [qa, qb] = semester.quarters;
      const finalValue = num(g.final) ?? (num(g[qa]) !== null && num(g[qb]) !== null ? Math.round((num(g[qa])! + num(g[qb])!) / 2) : null);
      set(`AA${row}`, show(g[qa]), edit(qa), { missing: num(g[qa]) === null });
      set(`AC${row}`, show(g[qb]), edit(qb), { missing: num(g[qb]) === null });
      set(`AD${row}`, finalValue === null ? '' : String(finalValue), edit('final'), { missing: finalValue === null });
    });
  });
  const avg1 = semesterAverage(student, 'first'), avg2 = semesterAverage(student, 'second');
  if (averageRows[0]) set(`AD${averageRows[0]}`, avg1 === null ? '' : String(avg1));
  if (averageRows[1]) set(`AD${averageRows[1]}`, avg2 === null ? '' : String(avg2));

  // Attendance
  const att = student.attendance;
  const setAttendance = (field: 'schoolDays' | 'months' | 'absent', month: string) => (text: string) => {
    const value = text === '' ? null : Number(text);
    if (value !== null && !(Number.isInteger(value) && value >= 0)) { notify('Attendance entries must be non-negative whole numbers.'); return; }
    update((s) => ({ ...s, attendance: { ...s.attendance, [field]: { ...s.attendance?.[field], [month]: value } } }));
    const fieldName = field === 'schoolDays' ? 'School days' : field === 'months' ? 'Days present' : 'Days absent';
    edited('attendance', `${month.toUpperCase()} · ${fieldName}`);
  };
  const total = (values: (number | null)[]) => (values.every((v) => v === null) ? '' : String(values.reduce<number>((a, v) => a + (v ?? 0), 0)));
  const rowValues = { schoolDays: [] as (number | null)[], months: [] as (number | null)[], absent: [] as (number | null)[] };
  ATTENDANCE_MONTHS.forEach((m, i) => {
    const col = MONTH_COLUMNS[i];
    const school = num(att?.schoolDays?.[m.key]), absent = num(att?.absent?.[m.key]);
    const present = num(att?.months?.[m.key]) ?? (school !== null && absent !== null ? school - absent : null);
    rowValues.schoolDays.push(school); rowValues.months.push(present); rowValues.absent.push(absent);
    set(`${col}36`, show(school), setAttendance('schoolDays', m.key));
    set(`${col}38`, show(present), setAttendance('months', m.key));
    set(`${col}41`, show(absent), setAttendance('absent', m.key));
  });
  set('P36', total(rowValues.schoolDays)); set('P38', total(rowValues.months)); set('P41', total(rowValues.absent));

  // Observed values: one rating per core value and quarter, printed beside each of its behavior statements.
  const rating = (key: string, q: string) => student.observedValues?.[key]?.[q] ?? '';
  VALUE_ROWS.forEach(([row, key]) => {
    ['M', 'N', 'O', 'P'].forEach((col, qi) => {
      const q = `q${qi + 1}`;
      set(`${col}${row}`, rating(key, q), (text) => {
        const typed = text.trim().toUpperCase();
        const value = RATINGS.includes(typed) ? typed : RATINGS.find((r) => r.startsWith(typed)) ?? '';
        if (typed !== '' && !value) { notify('Observed values are AO, SO, RO or NO.'); return; }
        update((s) => ({ ...s, observedValues: { ...s.observedValues, [key]: { ...(s.observedValues?.[key] ?? {}), [q]: value } } }));
        edited('an observed value', `${VALUE_LABELS[key] ?? key} · Q${qi + 1}`);
      });
    });
  });
  // Everything else on the form (labels, totals, averages, blank cells) can be typed in too.
  addFreeCells(template, out, student.sheetEdits, (ref, v) => {
    update((s) => ({ ...s, sheetEdits: { ...s.sheetEdits, [ref]: v } }));
    edited('an SF9 form cell', ref);
  }, ['AF7', 'F29']);
  return { template, bindings: out };
}
