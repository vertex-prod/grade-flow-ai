'use client';

/**
 * Progress of the AI draft job, kept outside the page component so the job keeps running and
 * stays visible while the teacher visits other pages (for example SF10 and back to SF9).
 */

import { useSyncExternalStore } from 'react';

export interface AiJobProgress { done: number; total: number }

let current: AiJobProgress | null = null;
const listeners = new Set<() => void>();

export function getAiJob(): AiJobProgress | null { return current; }

export function setAiJob(next: AiJobProgress | null) {
  current = next;
  listeners.forEach((l) => l());
}

export function useAiJob(): AiJobProgress | null {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => current, () => null);
}
