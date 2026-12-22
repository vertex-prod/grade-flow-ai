/**
 * Backup and restore of the workspace: the class data in this browser as one JSON document, used by the
 * cloud backup. Text read back is checked field by field before it replaces the browser data.
 */
import type { ActivityEntry, AppState } from '@/lib/domain/types';
import { parseInputDate } from '@/lib/domain/format';
import { effectiveReportDate } from '@/lib/domain/reportDate';
import { isActivityKind, MAX_ACTIVITY, MAX_ACTIVITY_DETAIL, MAX_ACTIVITY_TEXT } from '@/lib/state/activity';
import { PERSISTED } from '@/lib/state/persist';

export const BACKUP_FORMAT = 'gradeflow-backup';
export const BACKUP_VERSION = 1;
/** No real backup comes near this; a bigger "backup" is not one of ours. */
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

/** The saved fields, without `profile`: who is signed in comes from the account, not from a backup file. */
const KEYS = PERSISTED.filter((k) => k !== 'profile');

const CHOICES: Record<string, readonly string[]> = {
  gradingScale: ['percentage', 'deped'],
  paperSize: ['a4', 'letter'],
  orientation: ['portrait', 'landscape'],
  printLayout: ['single', 'double']
};

export type ParsedBackup = { ok: true; data: Partial<AppState>; exportedAt: Date | null } | { ok: false; error: string };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const notBackup = 'This file is not a GradeFlow backup.';
const damaged = 'This backup file is damaged. Download a new backup and try that.';
const dateOf = (value: unknown): Date | null => {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** The backup file's text for the data in memory, dated with `now` or else the automatic report date. */
export function buildBackup(state: AppState, now?: Date): string {
  const data: Record<string, unknown> = {};
  KEYS.forEach((k) => { data[k] = state[k]; });
  const madeAt = now ?? effectiveReportDate(state);
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: madeAt.toISOString(), data });
}

/**
 * Reads a backup file's text back. Returns the saved fields on success, or a sentence saying what is wrong with the file.
 * Only the known fields are taken and each is checked; dates come back as Date again.
 */
export function parseBackup(text: string): ParsedBackup {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: 'This file is not a GradeFlow backup (it is not a JSON file).' }; }
  if (!isObject(raw) || raw.format !== BACKUP_FORMAT) return { ok: false, error: notBackup };
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) return { ok: false, error: notBackup };
  if (raw.version > BACKUP_VERSION) return { ok: false, error: 'This backup was made by a newer version of GradeFlow. Update the app, then try again.' };
  if (!isObject(raw.data)) return { ok: false, error: damaged };
  const source = raw.data;
  if (!('students' in source) || !('sf10Students' in source)) return { ok: false, error: 'This backup file has no learner data.' };

  const data: Record<string, unknown> = {};
  for (const key of KEYS) {
    if (!(key in source)) continue;
    const value = source[key];
    switch (key) {
      case 'students':
      case 'sf10Students':
        if (!Array.isArray(value) || value.some((x) => !isObject(x))) return { ok: false, error: damaged };
        data[key] = value;
        break;
      case 'selectedReportIds':
        if (!Array.isArray(value) || value.some((x) => typeof x !== 'number')) return { ok: false, error: damaged };
        data.selectedReportIds = value;
        break;
      case 'school':
        if (!isObject(value)) return { ok: false, error: damaged };
        data.school = value;
        break;
      case 'sf10File':
        if (value !== null && !isObject(value)) return { ok: false, error: damaged };
        data.sf10File = value;
        break;
      case 'upload': {
        if (value === null) { data.upload = null; break; }
        if (!isObject(value)) return { ok: false, error: damaged };
        const parsedAt = dateOf(value.parsedAt);
        if (!parsedAt) return { ok: false, error: damaged };
        data.upload = { ...value, parsedAt };
        break;
      }
      case 'generatedAt': {
        if (value === null) { data.generatedAt = null; break; }
        const date = dateOf(value);
        if (!date) return { ok: false, error: damaged };
        data.generatedAt = date;
        break;
      }
      case 'reportDate':
        if (typeof value !== 'string' || (value !== '' && !parseInputDate(value))) return { ok: false, error: damaged };
        data.reportDate = value;
        break;
      case 'activity': {
        if (!Array.isArray(value) || value.length > MAX_ACTIVITY) return { ok: false, error: damaged };
        const entries: ActivityEntry[] = [];
        for (const item of value) {
          if (!isObject(item)) return { ok: false, error: damaged };
          const { at, kind, text, detail } = item;
          const date = dateOf(at);
          if (!date || typeof kind !== 'string' || !isActivityKind(kind)) return { ok: false, error: damaged };
          if (typeof text !== 'string' || !text.trim() || text.length > MAX_ACTIVITY_TEXT) return { ok: false, error: damaged };
          if (detail !== undefined && (typeof detail !== 'string' || !detail.trim() || detail.length > MAX_ACTIVITY_DETAIL)) return { ok: false, error: damaged };
          entries.push({ at: date.toISOString(), kind, text, ...(detail !== undefined ? { detail } : {}) });
        }
        data.activity = entries;
        break;
      }
      case 'processed':
      case 'generated':
      case 'reportDateLocked':
        if (typeof value !== 'boolean') return { ok: false, error: damaged };
        data[key] = value;
        break;
      case 'selectedStudentId':
        if (value !== null && typeof value !== 'number') return { ok: false, error: damaged };
        data.selectedStudentId = value;
        break;
      case 'previewIndex':
      case 'sf10Index':
        if (typeof value !== 'number') return { ok: false, error: damaged };
        data[key] = value;
        break;
      default:
        if (CHOICES[key]) {
          if (typeof value !== 'string' || !CHOICES[key].includes(value)) return { ok: false, error: damaged };
        } else if (typeof value !== 'string') return { ok: false, error: damaged };
        data[key] = value;
    }
  }

  return { ok: true, data: data as Partial<AppState>, exportedAt: dateOf(raw.exportedAt) };
}
