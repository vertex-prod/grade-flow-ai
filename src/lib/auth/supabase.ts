'use client';

/**
 * The browser's connection to the sign-in service (Supabase Auth). Only the project's public address and its publishable key are used here:
 * they are meant to be public. What each person can do is decided by the service, and the learners' data never leaves this browser.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const REMEMBER = 'gf-remember';

/** "Remember me" keeps the sign-in after the browser closes; without it the sign-in lasts only for this tab. */
export function setRemember(on: boolean): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(REMEMBER, on ? '1' : '0');
}
const store = (): Storage => (window.localStorage.getItem(REMEMBER) === '0' ? window.sessionStorage : window.localStorage);
const storage = {
  getItem: (key: string) => store().getItem(key),
  setItem: (key: string, value: string) => { store().setItem(key, value); },
  // Signing out clears both places, so nothing is left behind in the one that was not in use.
  removeItem: (key: string) => { window.localStorage.removeItem(key); window.sessionStorage.removeItem(key); }
};

let client: SupabaseClient | null | undefined;

/** The connection, or null when this copy of the app has no sign-in service set up (no address or key in its settings). */
export function getSupabase(): SupabaseClient | null {
  if (typeof window === 'undefined') return null;
  if (client !== undefined) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  client = url && key ? createClient(url, key, { auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } }) : null;
  return client;
}

/** The token that proves who is asking, sent with every request to this app's own server. */
export async function getAccessToken(): Promise<string | null> {
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession(); // refreshes the token when it has expired
  return data.session?.access_token ?? null;
}

/** Signs out of this browser and clears everything of this person from memory. */
export async function signOutEverywhere(): Promise<void> {
  const supabase = getSupabase();
  if (supabase) await supabase.auth.signOut();
}
