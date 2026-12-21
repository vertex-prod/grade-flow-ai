/** Decides the observed values and attendance of learners by code alone: the same grades always give the same answer. Nothing leaves the browser. */
import { ATTENDANCE_MONTHS, CORE_VALUE_KEYS, PASSING_GRADE, subjectsFor } from '@/lib/domain/curriculum';
import type { Student } from '@/lib/domain/types';

type Quarter = 'q1' | 'q2' | 'q3' | 'q4';
const QUARTERS: Quarter[] = ['q1', 'q2', 'q3', 'q4'];
const num = (v: unknown) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

/** Typical school days per month, used only where a learner has none filled in. */
export const DEFAULT_SCHOOL_DAYS: Record<string, number> = { jun: 15, jul: 23, aug: 21, sep: 22, oct: 22, nov: 20, dec: 12, jan: 20, feb: 18, mar: 22, apr: 10 };
const schoolDaysOf = (student: Student) => Object.fromEntries(ATTENDANCE_MONTHS.map((m) => {
  const v = num(student.attendance?.schoolDays?.[m.key]);
  return [m.key, v !== null && Number.isInteger(v) && v >= 0 ? v : DEFAULT_SCHOOL_DAYS[m.key]];
}));

/** The grade picture the rules work from: quarter averages, the number of failed subjects and the school days of each month. */
export function gradeSummary(student: Student) {
  const subjects = subjectsFor(student.strand);
  const quarterAverage = Object.fromEntries(QUARTERS.map((q) => {
    const values = subjects.map((s) => num(student.grades[s.key]?.[q])).filter((v): v is number => v !== null);
    return [q, values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null];
  }));
  const failing = subjects.filter((s) => { const v = num(student.grades[s.key]?.final); return v !== null && v < PASSING_GRADE; }).length;
  return { id: student.id, quarterAverage, failing, schoolDays: schoolDaysOf(student) };
}

export type GradeSummary = ReturnType<typeof gradeSummary>;
export const RATINGS = ['AO', 'SO', 'RO', 'NO'] as const;

/**
 * Rating of one quarter from its average: 85 and above AO, 75 to 84 SO, below 75 RO, and NO only when the quarter has no grades.
 * Three or more failing subjects lower the rating one step (never to NO).
 */
export function ratingFor(average: number | null, failing: number): (typeof RATINGS)[number] {
  if (average === null) return 'NO';
  let step = average >= 85 ? 0 : average >= 75 ? 1 : 2;
  if (failing >= 3) step += 1;
  return RATINGS[Math.min(step, 2)];
}

/** Observed values of one learner: the same rating for every core value in a quarter, so the four values always agree. */
export function decideValuesFor(summary: GradeSummary): Record<string, Record<string, string>> {
  const values: Record<string, Record<string, string>> = {};
  for (const key of CORE_VALUE_KEYS) {
    values[key] = {};
    for (const q of QUARTERS) values[key][q] = ratingFor(summary.quarterAverage[q] ?? null, summary.failing);
  }
  return values;
}

/** Days absent of one learner. Absences cannot be worked out from grades, so every month is 0 (days present = school days); real absences from an uploaded list are kept and the teacher edits the rest. */
export function decideAbsencesFor(summary: GradeSummary): Record<string, number> {
  return Object.fromEntries(ATTENDANCE_MONTHS.map((m) => [m.key, 0]));
}

/** Puts the decided ratings into the learners. Only blank ratings are filled unless `overwrite` is set. */
export function applyObservedValues(students: Student[], decided: Record<string, Record<string, Record<string, string>>>, overwrite: boolean): { students: Student[]; changed: number } {
  let changed = 0;
  const out = students.map((student) => {
    const values = decided[String(student.id)];
    if (!values) return student;
    const next: Student['observedValues'] = { ...student.observedValues };
    let touched = false;
    CORE_VALUE_KEYS.forEach((key) => {
      const row = { ...(student.observedValues?.[key] ?? {}) };
      QUARTERS.forEach((q) => {
        if ((overwrite || !String(row[q] ?? '').trim()) && values[key]?.[q] && row[q] !== values[key][q]) { row[q] = values[key][q]; touched = true; }
      });
      next[key] = row;
    });
    if (!touched) return student;
    changed += 1;
    return { ...student, observedValues: next };
  });
  return { students: out, changed };
}

export type Decided = Record<string, Record<string, Record<string, string>>>;
export type Absences = Record<string, Record<string, number>>;

/** Puts the decided days absent into the learners: school days (typical ones if blank), days absent, and days present = school days - absent. Only blank months are filled unless `overwrite` is set. */
export function applyAttendance(students: Student[], absences: Absences, overwrite: boolean): { students: Student[]; changed: number } {
  let changed = 0;
  const out = students.map((student) => {
    const decided = absences[String(student.id)];
    if (!decided) return student;
    const att = { ...student.attendance, schoolDays: { ...student.attendance?.schoolDays }, months: { ...student.attendance?.months }, absent: { ...student.attendance?.absent } };
    let touched = false;
    for (const { key } of ATTENDANCE_MONTHS) {
      if (!Number.isInteger(decided[key])) continue;
      // A month is already filled once its days present are known, or both its school days and days absent are. A list that gave only days absent (often all 0) still gets its school days and days present.
      if (!overwrite && (num(att.months[key]) !== null || (num(att.schoolDays[key]) !== null && num(att.absent[key]) !== null))) continue;
      const days = num(att.schoolDays[key]) ?? DEFAULT_SCHOOL_DAYS[key];
      const known = overwrite ? null : num(att.absent[key]); // days absent that came with the list are kept
      const absent = Math.min(known ?? decided[key], days);
      if (att.schoolDays[key] !== days || att.absent[key] !== absent || att.months[key] !== days - absent) touched = true;
      att.schoolDays[key] = days; att.absent[key] = absent; att.months[key] = days - absent;
    }
    if (!touched) return student;
    changed += 1;
    return { ...student, attendance: att };
  });
  return { students: out, changed };
}

const CHUNK = 50;
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Decides the observed values and attendance of any number of learners, 50 at a time, so a long list never freezes the page.
 * `onProgress` reports how many learners are done; `onChunk` receives each batch as soon as it is ready so the caller can save it
 * before the whole run finishes. Works the same way the AI helper did, but runs here in the browser with no network.
 */
export async function askObservedValues(
  students: Student[],
  onProgress: (done: number, total: number) => void = () => {},
  onChunk: (values: Decided, absences: Absences) => void = () => {},
  shouldStop: () => boolean = () => false
) {
  const values: Decided = {};
  const absences: Absences = {};
  let error: Error | null = null;
  let cancelled = false;
  onProgress(0, students.length);
  for (let i = 0; i < students.length; i += CHUNK) {
    if (shouldStop()) { cancelled = true; break; }
    const chunkValues: Decided = {};
    const chunkAbsences: Absences = {};
    try {
      for (const student of students.slice(i, i + CHUNK)) {
        const summary = gradeSummary(student);
        chunkValues[String(student.id)] = decideValuesFor(summary);
        chunkAbsences[String(student.id)] = decideAbsencesFor(summary);
      }
    } catch (e) { error = e as Error; break; }
    Object.assign(values, chunkValues);
    Object.assign(absences, chunkAbsences);
    onChunk(chunkValues, chunkAbsences);
    onProgress(Math.min(i + CHUNK, students.length), students.length);
    await pause();
  }
  return { values, absences, error, cancelled };
}
