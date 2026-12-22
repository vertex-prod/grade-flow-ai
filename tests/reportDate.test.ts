import { beforeEach, describe, expect, it } from 'vitest';
import { formatNumericDate, inputDate, parseInputDate, reportDateFor } from '@/lib/domain/format';
import { reportContext } from '@/lib/domain/grading';
import { effectiveReportDate, isReportWork, latestReportWorkDate, reportStateForWork, reportWorkDays } from '@/lib/domain/reportDate';
import { logActivity } from '@/lib/state/activity';
import { buildBackup, parseBackup } from '@/lib/state/backup';
import { getState, initialState, setState } from '@/lib/state/store';
import type { ActivityEntry, UploadInfo } from '@/lib/domain/types';

describe('report date helpers', () => {
  it('reads and writes local YYYY-MM-DD dates without shifting the day', () => {
    const parsed = parseInputDate('2026-06-10');
    expect(parsed).not.toBeNull();
    expect(inputDate(parsed)).toBe('2026-06-10');
    expect(formatNumericDate(parsed)).toBe('06/10/2026');
    expect(parsed?.getHours()).toBe(12);
  });

  it('rejects empty or impossible dates', () => {
    for (const value of ['', '2026-02-30', '2026-13-01', 'yesterday', '06/10/2026']) expect(parseInputDate(value)).toBeNull();
  });

  it('falls back to today when no report date was chosen', () => {
    const fallback = new Date(2026, 11, 22, 9, 30);
    expect(reportDateFor('', fallback)).toBe(fallback);
    expect(reportDateFor('2026-06-10', fallback)).toEqual(parseInputDate('2026-06-10'));
  });

  it('uses the chosen date for the report issued date', () => {
    const context = reportContext({ ...initialState, reportDate: '2026-06-10' });
    expect(context.issuedDate).toBe('10 June 2026');
    expect(context.issuedDateShort).toBe('10 Jun 2026');
  });
});

describe('automatic report date', () => {
  beforeEach(() => {
    setState({ reportDate: '', reportDateLocked: false, activity: [], generatedAt: null, upload: null });
  });

  it('updates the report date when the teacher works on SF9 or SF10', () => {
    const day = new Date(2026, 11, 22, 23, 30);
    logActivity('upload', 'Uploaded SF9 class grades', 'class.xlsx · 2 learners', day);
    expect(getState().reportDate).toBe('2026-12-22');
    logActivity('edit', 'Edited a grade', 'CULLO · Math · Quarter 1', day);
    expect(getState().reportDate).toBe('2026-12-22');
    const nextDay = new Date(2026, 11, 23, 0, 15);
    logActivity('generate', 'Printed SF10 records', '2 learners', nextDay);
    expect(getState().reportDate).toBe('2026-12-23');
  });

  it('does not let backups, restores, deletes or ranking downloads change the date', () => {
    setState({ reportDate: '2026-12-20' });
    const later = new Date(2026, 11, 23, 9);
    logActivity('backup', 'Backed up to cloud', undefined, later);
    logActivity('restore', 'Restored from cloud backup', undefined, later);
    logActivity('delete', 'Deleted the SF10 records', undefined, later);
    logActivity('generate', 'Downloaded ranking Excel', '1 learner', later);
    expect(getState().reportDate).toBe('2026-12-20');
    expect(isReportWork('generate', 'Downloaded ranking Excel')).toBe(false);
    expect(isReportWork('generate', 'Downloaded SF9 Excel workbook')).toBe(true);
    expect(isReportWork('generate', 'Printed SF9 report cards')).toBe(true);
    expect(isReportWork('upload', 'Uploaded SF10 records')).toBe(true);
    expect(isReportWork('delete', 'Deleted the SF9 report set')).toBe(false);
  });

  it('uses the latest SF9/SF10 work day, then legacy fallbacks', () => {
    const activity: ActivityEntry[] = [
      { at: new Date(2026, 11, 20, 8).toISOString(), kind: 'edit', text: 'Edited SF10 record' },
      { at: new Date(2026, 11, 18, 8).toISOString(), kind: 'generate', text: 'Downloaded SF9 report card' },
      { at: new Date(2026, 11, 21, 8).toISOString(), kind: 'generate', text: 'Downloaded ranking Excel' }
    ];
    const now = new Date(2026, 11, 22, 9);
    expect(inputDate(latestReportWorkDate(activity))).toBe('2026-12-20');
    expect(inputDate(effectiveReportDate({ reportDate: '', activity, generatedAt: null, upload: null }, now))).toBe('2026-12-20');
    expect(inputDate(effectiveReportDate({ reportDate: '2026-12-21', activity, generatedAt: null, upload: null }, now))).toBe('2026-12-21');
    expect(inputDate(effectiveReportDate({ reportDate: '2026-12-19', activity, generatedAt: null, upload: null }, now))).toBe('2026-12-20');
    expect(inputDate(effectiveReportDate({ reportDate: '', activity: [], generatedAt: new Date(2026, 11, 19, 15, 30), upload: null }, now))).toBe('2026-12-19');
    const upload: UploadInfo = { name: 'class.xlsx', size: 1, rows: 1, type: 'class', parsedAt: new Date(2026, 11, 17, 10), mode: 'class', files: ['class.xlsx'], classDetails: {}, ai: null };
    expect(inputDate(effectiveReportDate({ reportDate: '', activity: [], generatedAt: null, upload }, now))).toBe('2026-12-17');
    expect(inputDate(effectiveReportDate({ reportDate: '', activity: [], generatedAt: null, upload: null }, now))).toBe('2026-12-22');
  });

  it('feeds the automatic date into reports, backups and generated documents', () => {
    const activity: ActivityEntry[] = [{ at: new Date(2026, 11, 22, 8).toISOString(), kind: 'generate', text: 'Downloaded SF10 record' }];
    const state = { ...initialState, reportDate: '', activity };
    expect(reportContext(state).issuedDate).toBe('22 December 2026');
    const backup = parseBackup(buildBackup(state));
    expect(backup.ok).toBe(true);
    if (backup.ok) expect(inputDate(backup.exportedAt)).toBe('2026-12-22');
    const generating = reportStateForWork({ ...initialState, reportDate: '2026-12-20', activity }, new Date(2026, 11, 23, 10));
    expect(inputDate(effectiveReportDate(generating))).toBe('2026-12-23');
  });

  it('lists the days the teacher worked, newest first, once each', () => {
    const activity: ActivityEntry[] = [
      { at: new Date(2026, 11, 20, 8).toISOString(), kind: 'edit', text: 'Edited SF10 record' },
      { at: new Date(2026, 11, 22, 8).toISOString(), kind: 'edit', text: 'Edited a grade' },
      { at: new Date(2026, 11, 22, 15).toISOString(), kind: 'generate', text: 'Printed SF9 report card' },
      { at: new Date(2026, 11, 21, 8).toISOString(), kind: 'backup', text: 'Backed up to cloud' }
    ];
    expect(reportWorkDays(activity).map(inputDate)).toEqual(['2026-12-22', '2026-12-20']);
  });

  it('keeps a date the teacher picked, for reports, generation and later work', () => {
    const activity: ActivityEntry[] = [{ at: new Date(2026, 11, 22, 8).toISOString(), kind: 'edit', text: 'Edited a grade' }];
    const picked = { ...initialState, reportDate: '2026-12-18', reportDateLocked: true, activity };
    expect(inputDate(effectiveReportDate(picked, new Date(2026, 11, 23)))).toBe('2026-12-18');
    expect(inputDate(effectiveReportDate(reportStateForWork(picked, new Date(2026, 11, 23))))).toBe('2026-12-18');
    setState({ reportDate: '2026-12-18', reportDateLocked: true, activity: [] });
    logActivity('edit', 'Edited a grade', undefined, new Date(2026, 11, 23, 9));
    expect(getState().reportDate).toBe('2026-12-18');
    setState({ reportDateLocked: false });
    logActivity('edit', 'Edited a grade', 'again', new Date(2026, 11, 23, 9));
    expect(getState().reportDate).toBe('2026-12-23');
  });

  it('remembers the picked date in backups', () => {
    const backup = parseBackup(buildBackup({ ...initialState, reportDate: '2026-12-18', reportDateLocked: true }));
    expect(backup.ok && backup.data.reportDateLocked).toBe(true);
  });
});
