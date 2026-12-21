'use client';

/**
 * The browser's connection to Supabase: sign-in (Auth) and, only when the teacher turns on cloud backup, the encrypted
 * backup row (ciphertext only). The project's address and publishable key are public by design. What each person can
 * do is decided by the service; learner data stays in this browser unless the teacher turns on encrypted cloud backup.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// The sign-in is always kept in this browser, so opening the app again goes straight to the dashboard. It ends only when the person signs out.
const storage = {
  getItem: (key: string) => window.localStorage.getItem(key),
  setItem: (key: string, value: string) => { window.localStorage.setItem(key, value); },
  removeItem: (key: string) => { window.localStorage.removeItem(key); window.sessionStorage.removeItem(key); }
};

let client: SupabaseClient | null | undefined;

/** The connection, or null when this copy of the app has no sign-in service set up (no address or key in its settings). */
export function getSupabase(): SupabaseClient | null {
  if (typeof window === 'undefined') return null;
  if (client !== undefined) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  client = url && key ? createClient(url, key, { auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }) : null;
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
