'use client';

/**
 * Pauses the sign-in after 3 unsuccessful tries, in two places: on this device (so the page itself stops accepting tries) and in the database per email
 * (so switching computers does not help). How long the pause lasts is never shown to the person.
 */
import { getSupabase } from '@/lib/auth/supabase';

export const MAX_ATTEMPTS = 3;
const PAUSE_MS = 5 * 60 * 1000;
const KEY = 'gf-signin-tries';

interface Tries { fails: number; until: number }
const read = (): Tries => {
  try { return { fails: 0, until: 0, ...(JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Partial<Tries>) }; } catch { return { fails: 0, until: 0 }; }
};
const write = (t: Tries) => window.localStorage.setItem(KEY, JSON.stringify(t));

/** Milliseconds this device is still paused for (0 when it may try). */
export function deviceLockLeft(): number {
  const t = read();
  return Math.max(0, t.until - Date.now());
}

/** Counts one unsuccessful try on this device; returns how long it is now paused for (0 when it still may try). */
export function noteDeviceFailure(): number {
  const t = read();
  const fresh = t.until && t.until <= Date.now() ? { fails: 0, until: 0 } : t; // a pause that ended starts the count again
  const fails = fresh.fails + 1;
  const until = fails >= MAX_ATTEMPTS ? Date.now() + PAUSE_MS : 0;
  write({ fails: until ? 0 : fails, until });
  return until ? PAUSE_MS : 0;
}

export function clearDeviceTries(): void { window.localStorage.removeItem(KEY); }

/** Milliseconds this email is paused for in the database (0 when not paused, or when it cannot be checked). */
export async function serverLockLeft(email: string): Promise<number> {
  const supabase = getSupabase();
  if (!supabase) return 0;
  const { data } = await supabase.rpc('login_lock_seconds', { p_email: email });
  return typeof data === 'number' ? data * 1000 : 0;
}

/** Counts one unsuccessful try for this email in the database; returns how long it is now paused for. */
export async function recordServerFailure(email: string): Promise<number> {
  const supabase = getSupabase();
  if (!supabase) return 0;
  const { data } = await supabase.rpc('login_record_failure', { p_email: email });
  return typeof data === 'number' ? data * 1000 : 0;
}

/** After a successful sign-in: the person clears their own count. */
export async function clearServerTries(): Promise<void> {
  const supabase = getSupabase();
  if (supabase) await supabase.rpc('login_clear_own');
}
