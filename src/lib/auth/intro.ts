import type { User } from '@supabase/supabase-js';

/** Accounts created before this moment already know the app and go straight to the dashboard; newer ones see the welcome slides once. */
export const INTRO_FROM = '2026-12-16T13:25:00Z';

/** True for a person who has not seen the welcome slides yet: a new account that has not finished or skipped them. */
export function needsIntro(user: User | null): boolean {
  if (!user || user.user_metadata?.onboarded) return false;
  return new Date(user.created_at).getTime() >= new Date(INTRO_FROM).getTime();
}
