'use client';

/**
 * Cloud backup: while someone is signed in, the workspace (SF9 and SF10 learners) is copied to Supabase
 * (`workspace_backups`, one row per account, RLS owner-only) a few seconds after every change. There is no passphrase:
 * the account login is the key, and `sendBackupLink` emails the teacher a sign-in link that opens the Backup files page.
 */

import { useSyncExternalStore } from 'react';
import { getSupabase } from '@/lib/auth/supabase';
import { buildBackup } from '@/lib/state/backup';
import { currentAccount, getState, isHydrated, subscribeState } from '@/lib/state/store';

const TABLE = 'workspace_backups';
/** Matches the size cap on the Supabase table (octet_length of the backup text). */
export const MAX_CLOUD_PAYLOAD_BYTES = 30 * 1024 * 1024;
/** Wait this long after the last change before uploading, and never longer than the max while changes keep coming. */
export const AUTO_UPLOAD_DELAY_MS = 5_000;
export const AUTO_UPLOAD_MAX_WAIT_MS = 60_000;
/** Where the emailed link brings the teacher. */
export const BACKUP_FILES_PATH = '/backup-files';
/** Backups made before the passphrase was removed are locked: they cannot be opened any more and are replaced by the next upload. */
const LEGACY_LOCKED_FORMAT = 'gradeflow-backup-encrypted';

export interface CloudBackupState {
  /** Whether a cloud backup row exists for this account (null until checked). */
  hasBackup: boolean | null;
  /** Server time of the last stored backup, ISO string, when known. */
  updatedAt: string | null;
  /** True while a copy is being uploaded. */
  saving: boolean;
  /** Something in the workspace changed since the last upload. */
  dirty: boolean;
  /** Message from the last failed upload or check, cleared on the next success. */
  error: string | null;
}

type CloudError = { ok: false; error: string };
export type CloudCheckResult = { ok: true; hasBackup: boolean; updatedAt: string | null } | CloudError;
export type CloudFetchResult = { ok: true; text: string; updatedAt: string | null } | CloudError;
export type CloudUploadResult = { ok: true; updatedAt: string } | CloudError;
export type BackupLinkResult = { ok: true; email: string } | CloudError;

const DEFAULT_STATE: CloudBackupState = { hasBackup: null, updatedAt: null, saving: false, dirty: false, error: null };
const notSignedIn: CloudError = { ok: false, error: 'Sign in to use cloud backup.' };
const notConfigured: CloudError = { ok: false, error: 'Cloud backup is not set up for this copy of the app.' };
const noDataError: CloudError = { ok: false, error: 'There is no class data to back up yet.' };

let snapshot: CloudBackupState = DEFAULT_STATE;
const cloudListeners = new Set<() => void>();

function update(patch: Partial<CloudBackupState>): void {
  const next = { ...snapshot, ...patch };
  const keys = Object.keys(next) as (keyof CloudBackupState)[];
  if (!keys.some((key) => next[key] !== snapshot[key])) return;
  snapshot = next;
  cloudListeners.forEach((listener) => listener());
}

/** The cloud backup status for the Settings page. */
export function useCloudBackup(): CloudBackupState {
  return useSyncExternalStore(
    (listener) => { cloudListeners.add(listener); return () => { cloudListeners.delete(listener); }; },
    () => snapshot,
    () => DEFAULT_STATE
  );
}

let delayTimer: ReturnType<typeof setTimeout> | null = null;
let maxTimer: ReturnType<typeof setTimeout> | null = null;
let uploadQueue: Promise<void> = Promise.resolve();
let lastSeenAccount: string | null = null;
let accountGuard = false;

function clearTimers(): void {
  if (delayTimer) { clearTimeout(delayTimer); delayTimer = null; }
  if (maxTimer) { clearTimeout(maxTimer); maxTimer = null; }
}

function accountChanged(account: string | null): void {
  lastSeenAccount = account;
  clearTimers();
  snapshot = DEFAULT_STATE;
  cloudListeners.forEach((listener) => listener());
  if (account) void checkCloudBackup();
}

/** Forgets the status as soon as the signed-in account changes or signs out. */
function ensureAccountGuard(): void {
  if (accountGuard) return;
  accountGuard = true;
  lastSeenAccount = currentAccount();
  subscribeState(() => {
    const account = currentAccount();
    if (account !== lastSeenAccount) accountChanged(account);
  });
}

const hasData = () => {
  const state = getState();
  return state.students.length > 0 || state.sf10Students.length > 0;
};

function errorText(error: { message?: string; code?: string } | null, action: 'check' | 'save' | 'open'): string {
  const code = error?.code ?? '';
  if (code === '42P01' || code === 'PGRST205') return 'Cloud backup is not set up yet for this app.';
  if (code === '42501') return 'This account is not allowed to use cloud backup.';
  if (action === 'save') return 'Could not save the cloud backup. Check your internet connection and try again.';
  return 'Could not reach cloud backup. Check your internet connection and try again.';
}

const bytesLength = (value: string) => new TextEncoder().encode(value).length;

async function uploadSnapshot(userId: string): Promise<CloudUploadResult> {
  if (currentAccount() !== userId) return notSignedIn;
  const state = getState();
  if (state.students.length === 0 && state.sf10Students.length === 0) return noDataError;
  const payload = buildBackup(state);
  if (bytesLength(payload) > MAX_CLOUD_PAYLOAD_BYTES) {
    return { ok: false, error: 'This workspace is too big for cloud backup (over 30 MB).' };
  }
  const supabase = getSupabase();
  if (!supabase) return notConfigured;
  const updatedAt = new Date().toISOString();
  try {
    const { data, error } = await supabase
      .from(TABLE)
      .upsert({ user_id: userId, payload, updated_at: updatedAt }, { onConflict: 'user_id' })
      .select('updated_at')
      .single();
    if (error) return { ok: false, error: errorText(error, 'save') };
    const saved = (data as { updated_at?: string } | null)?.updated_at ?? updatedAt;
    return { ok: true, updatedAt: saved };
  } catch {
    return { ok: false, error: errorText(null, 'save') };
  }
}

/** Runs uploads one at a time; an account switch in the middle drops the result. */
function serialUpload(userId: string): Promise<CloudUploadResult> {
  const run = uploadQueue.then(async () => {
    if (currentAccount() !== userId) return notSignedIn;
    update({ saving: true });
    let result: CloudUploadResult;
    try {
      result = await uploadSnapshot(userId);
    } catch (error) {
      result = { ok: false, error: `Cloud backup failed. ${(error as Error).message}` };
    }
    if (currentAccount() === userId) {
      if (result.ok) update({ hasBackup: true, updatedAt: result.updatedAt, error: null, saving: false });
      else update({ error: result.error, saving: false });
    }
    return result;
  });
  uploadQueue = run.then(() => undefined, () => undefined);
  return run;
}

function scheduleAutoUpload(): void {
  if (!currentAccount() || !isHydrated()) return;
  update({ dirty: true });
  if (delayTimer) clearTimeout(delayTimer);
  delayTimer = setTimeout(() => { delayTimer = null; flushAutoUpload(); }, AUTO_UPLOAD_DELAY_MS);
  if (!maxTimer) maxTimer = setTimeout(() => { maxTimer = null; flushAutoUpload(); }, AUTO_UPLOAD_MAX_WAIT_MS);
}

function flushAutoUpload(): void {
  const userId = currentAccount();
  if (!userId || !isHydrated()) return;
  clearTimers();
  update({ dirty: false });
  if (!hasData()) return; // an empty browser must never replace the copy in the cloud
  void serialUpload(userId);
}

/** Reads the cloud backup date (no data is downloaded). */
export async function checkCloudBackup(): Promise<CloudCheckResult> {
  ensureAccountGuard();
  const userId = currentAccount();
  if (!userId) return notSignedIn;
  const supabase = getSupabase();
  if (!supabase) return notConfigured;
  try {
    const { data, error } = await supabase.from(TABLE).select('updated_at').eq('user_id', userId).maybeSingle();
    if (currentAccount() !== userId) return notSignedIn;
    if (error) {
      const message = errorText(error, 'check');
      update({ error: message });
      return { ok: false, error: message };
    }
    const row = data as { updated_at?: string } | null;
    const updatedAt = row?.updated_at ?? null;
    update({ hasBackup: Boolean(row), updatedAt, error: null });
    return { ok: true, hasBackup: Boolean(row), updatedAt };
  } catch {
    const message = errorText(null, 'check');
    if (currentAccount() === userId) update({ error: message });
    return { ok: false, error: message };
  }
}

/** Downloads the cloud backup text of the signed-in account. */
export async function fetchCloudBackup(): Promise<CloudFetchResult> {
  ensureAccountGuard();
  const userId = currentAccount();
  if (!userId) return notSignedIn;
  const supabase = getSupabase();
  if (!supabase) return notConfigured;
  try {
    const { data, error } = await supabase.from(TABLE).select('payload, updated_at').eq('user_id', userId).maybeSingle();
    if (currentAccount() !== userId) return notSignedIn;
    if (error) return { ok: false, error: errorText(error, 'open') };
    const row = data as { payload?: unknown; updated_at?: string } | null;
    if (!row || typeof row.payload !== 'string') return { ok: false, error: 'There is no cloud backup for this account yet.' };
    if (row.payload.includes(LEGACY_LOCKED_FORMAT)) {
      return { ok: false, error: 'This older cloud backup was locked with a passphrase and can no longer be opened. Open the app on the computer that has your data: it will be backed up again automatically.' };
    }
    update({ hasBackup: true, updatedAt: row.updated_at ?? snapshot.updatedAt, error: null });
    return { ok: true, text: row.payload, updatedAt: row.updated_at ?? null };
  } catch {
    return { ok: false, error: errorText(null, 'open') };
  }
}

/** Uploads the current workspace right now (manual "Back up now"). */
export async function backUpNow(): Promise<CloudUploadResult> {
  ensureAccountGuard();
  const userId = currentAccount();
  if (!userId) return notSignedIn;
  if (!isHydrated()) return { ok: false, error: 'The workspace is still loading. Try again in a moment.' };
  if (!hasData()) return noDataError;
  clearTimers();
  update({ dirty: false });
  return serialUpload(userId);
}

/**
 * Emails the signed-in teacher a sign-in link (Supabase "magic link", sent to the account's own address). Tapping it,
 * on any device, signs in and opens the Backup files page where every SF9 and SF10 can be downloaded.
 */
export async function sendBackupLink(): Promise<BackupLinkResult> {
  const supabase = getSupabase();
  if (!supabase) return notConfigured;
  const email = getState().profile.email.trim().toLowerCase();
  if (!currentAccount() || !email) return notSignedIn;
  try {
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: `${window.location.origin}${BACKUP_FILES_PATH}`, shouldCreateUser: false } });
    if (error) {
      const limited = /rate|limit|seconds/i.test(error.message);
      return { ok: false, error: limited ? 'An email was just sent. Wait a minute before asking for another link.' : 'The email could not be sent. Please try again in a minute.' };
    }
    return { ok: true, email };
  } catch {
    return { ok: false, error: 'Could not reach the email service. Check your internet connection and try again.' };
  }
}

/**
 * Called once from the app shell while someone is signed in: watches for workspace changes, uploads after a short
 * pause (and when the tab is hidden), and reads whether a cloud backup exists. Returns the cleanup function.
 */
export function startCloudBackupSync(): () => void {
  ensureAccountGuard();
  const unsubscribe = subscribeState(() => {
    if (!currentAccount() || !isHydrated()) return;
    scheduleAutoUpload();
  });
  const flushIfNeeded = () => {
    if (currentAccount() && isHydrated() && snapshot.dirty) flushAutoUpload();
  };
  const onVisibility = () => { if (document.visibilityState === 'hidden') flushIfNeeded(); };
  const onPageHide = () => flushIfNeeded();
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
  }
  void checkCloudBackup();
  return () => {
    unsubscribe();
    clearTimers();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    }
  };
}
