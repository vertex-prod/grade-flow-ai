'use client';

/**
 * Timestamped activity log of the teacher's work (History page). Saved in the browser with the rest of the
 * workspace and included in the cloud backup. No passphrases, keys, or other secrets are ever logged.
 */
import type { ActivityEntry, ActivityKind } from '@/lib/domain/types';
import { inputDate } from '@/lib/domain/format';
import { isReportWork } from '@/lib/domain/reportDate';
import { setState } from '@/lib/state/store';

export const MAX_ACTIVITY = 100;
export const MAX_ACTIVITY_TEXT = 200;
export const MAX_ACTIVITY_DETAIL = 400;
/** Consecutive edits to the same field within this window are merged into one entry. */
export const EDIT_COALESCE_MS = 5 * 60 * 1000;

export const ACTIVITY_KINDS = ['upload', 'edit', 'generate', 'backup', 'restore', 'delete'] as const satisfies readonly ActivityKind[];

export const isActivityKind = (value: unknown): value is ActivityKind =>
  typeof value === 'string' && (ACTIVITY_KINDS as readonly string[]).includes(value);

const clean = (value: string, max: number) => value.replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Adds an entry to the top of the log. Consecutive edits with the same text and detail within five minutes
 * refresh the existing entry instead of adding a new one; every other action always adds an entry.
 */
export function logActivity(kind: ActivityKind, text: string, detail?: string, at: Date = new Date()): void {
  const cleanText = clean(text, MAX_ACTIVITY_TEXT);
  if (!cleanText) return;
  const cleanDetail = detail ? clean(detail, MAX_ACTIVITY_DETAIL) || undefined : undefined;
  const when = Number.isNaN(at.getTime()) ? new Date() : at;
  const iso = when.toISOString();
  const workDate = isReportWork(kind, cleanText) ? inputDate(when) : '';
  setState((s) => {
    const list = s.activity ?? [];
    const last = list[0];
    const entry: ActivityEntry = { at: iso, kind, text: cleanText, ...(cleanDetail ? { detail: cleanDetail } : {}) };
    let activity: ActivityEntry[];
    if (kind === 'edit' && last && last.kind === 'edit' && last.text === cleanText && last.detail === cleanDetail) {
      const elapsed = when.getTime() - new Date(last.at).getTime();
      activity = elapsed >= 0 && elapsed <= EDIT_COALESCE_MS
        ? [{ ...last, at: iso }, ...list.slice(1)]
        : [entry, ...list].slice(0, MAX_ACTIVITY);
    } else {
      activity = [entry, ...list].slice(0, MAX_ACTIVITY);
    }
    return { activity, ...(workDate && !s.reportDateLocked ? { reportDate: workDate } : {}) };
  });
}
