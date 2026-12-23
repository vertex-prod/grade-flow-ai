'use client';

/**
 * Progress of the observed-values and attendance job, kept outside the page component so the job keeps running and
 * stays visible while the teacher visits other pages (for example SF10 and back to SF9).
 */

import { useSyncExternalStore } from 'react';

export interface AiJobProgress { done: number; total: number; startedAt: number }

/** The rules finish almost at once, so the progress card is paced over this long to let each step be seen. */
export const AI_JOB_SHOW_MS = 5000;

let current: AiJobProgress | null = null;
let cancelled = false;
const listeners = new Set<() => void>();

export function getAiJob(): AiJobProgress | null { return current; }

export function setAiJob(next: AiJobProgress | null) {
  if (current === null) cancelled = false; // a new run starts uncancelled
  current = next;
  listeners.forEach((l) => l());
}

export function useAiJob(): AiJobProgress | null {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => current, () => null);
}

/** The Cancel button of the progress card asks the running job to stop after the batch it is on. */
export function cancelAiJob() { cancelled = true; }
export function aiJobCancelled() { return cancelled; }
