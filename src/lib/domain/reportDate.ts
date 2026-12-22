/** The report date follows the latest SF9/SF10 work; saved dates and older activity still fall back cleanly. */
import type { ActivityEntry, ActivityKind, AppState } from '@/lib/domain/types';
import { inputDate, parseInputDate } from '@/lib/domain/format';

type ReportDateState = Pick<AppState, 'reportDate' | 'activity' | 'generatedAt' | 'upload'> & { reportDateLocked?: boolean };

/** SF9/SF10 work that sets the automatic date; backups, restores, deletes and ranking downloads do not. */
export function isReportWork(kind: ActivityKind, text: string): boolean {
  if (kind === 'edit') return true;
  if (kind === 'upload') return /^Uploaded SF(?:9|10)\b/.test(text);
  if (kind === 'generate') return /^(?:Downloaded|Printed) SF(?:9|10)\b/.test(text);
  return false;
}

const atLocalNoon = (value: Date): Date => new Date(value.getFullYear(), value.getMonth(), value.getDate(), 12, 0, 0, 0);

const validDate = (value: Date | null | undefined): Date | null => {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return null;
  return atLocalNoon(value);
};

const localDayOf = (value: string): Date | null => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : atLocalNoon(date);
};

/** The most recent local calendar day from the activity log when the teacher worked on SF9 or SF10. */
export function latestReportWorkDate(activity: readonly ActivityEntry[] | null | undefined): Date | null {
  let latest: Date | null = null;
  for (const entry of activity ?? []) {
    if (!isReportWork(entry.kind, entry.text)) continue;
    const day = localDayOf(entry.at);
    if (day && (!latest || day.getTime() > latest.getTime())) latest = day;
  }
  return latest;
}

/**
 * The date the SF9/SF10 reports and backups use: the latest SF9/SF10 work day (or a newer saved date), then the
 * last generation/upload, then `now`.
 */
export function effectiveReportDate(state: ReportDateState, now: Date = new Date()): Date {
  const saved = parseInputDate(state.reportDate);
  if (saved && state.reportDateLocked) return saved; // the teacher chose this date
  const worked = latestReportWorkDate(state.activity);
  if (saved && worked) return worked.getTime() > saved.getTime() ? worked : saved;
  return saved ?? worked ?? validDate(state.generatedAt) ?? validDate(state.upload?.parsedAt) ?? now;
}

/** A copy of the state dated with `day` (today by default) for reports being generated right now, unless the teacher chose a date. */
export function reportStateForWork(state: AppState, day: Date = new Date()): AppState {
  if (state.reportDateLocked && parseInputDate(state.reportDate)) return state;
  return { ...state, reportDate: inputDate(day) };
}

/** The days the teacher worked on SF9 or SF10 (newest first), for the "Date created" list. */
export function reportWorkDays(activity: readonly ActivityEntry[] | null | undefined): Date[] {
  const days = new Map<string, Date>();
  for (const entry of activity ?? []) {
    if (!isReportWork(entry.kind, entry.text)) continue;
    const day = localDayOf(entry.at);
    if (day) days.set(inputDate(day), day);
  }
  return [...days.values()].sort((a, b) => b.getTime() - a.getTime());
}
