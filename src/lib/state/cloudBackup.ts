'use client';

/**
 * Encrypted cloud backup (Settings): the workspace is locked in this browser with the teacher's backup passphrase
 * and only the ciphertext is sent to Supabase (`workspace_backups`, one row per account, RLS owner-only). The
 * passphrase and the derived key stay in memory for this page only: reloading, locking, or signing out clears them.
 */

import { useSyncExternalStore } from 'react';
import { getSupabase } from '@/lib/auth/supabase';
import { buildBackup } from '@/lib/state/backup';
import {
  createBackupKey, decryptBackupWithKey, encryptBackupWithKey, openBackupWithKey,
  type BackupKey, type DecryptedBackup, type OpenedBackup
} from '@/lib/state/backupCrypto';
import { currentAccount, getState, isHydrated, subscribeState } from '@/lib/state/store';

const TABLE = 'workspace_backups';
/** Matches the size cap on the Supabase table (octet_length of the encrypted text). */
export const MAX_CLOUD_PAYLOAD_BYTES = 30 * 1024 * 1024;
/** Wait this long after the last change before uploading, and never longer than the max while changes keep coming. */
export const AUTO_UPLOAD_DELAY_MS = 30_000;
export const AUTO_UPLOAD_MAX_WAIT_MS = 180_000;

export interface CloudBackupState {
  /** Whether a cloud backup row exists for this account (null until checked). */
  hasBackup: boolean | null;
  /** Server time of the last stored backup, ISO string, when known. */
  updatedAt: string | null;
  /** True after the backup passphrase was entered in this browser; automatic upload runs only then. */
  unlocked: boolean;
  /** True while an encrypted copy is being uploaded. */
  saving: boolean;
  /** Something in the workspace changed since the last upload. */
  dirty: boolean;
  /** Message from the last failed upload or check, cleared on the next success. */
  error: string | null;
}

type CloudError = { ok: false; error: string };
export type CloudCheckResult = { ok: true; hasBackup: boolean; updatedAt: string | null } | CloudError;
export type CloudFetchResult = { ok: true; payload: string; updatedAt: string | null } | CloudError;
export type CloudUnlockResult = { ok: true; hadBackup: boolean; uploaded: boolean; updatedAt: string | null; text: string | null } | CloudError;
export type CloudUploadResult = { ok: true; updatedAt: string } | CloudError;

const DEFAULT_STATE: CloudBackupState = { hasBackup: null, updatedAt: null, unlocked: false, saving: false, dirty: false, error: null };
const notSignedIn: CloudError = { ok: false, error: 'Sign in to use cloud backup.' };
const notConfigured: CloudError = { ok: false, error: 'Cloud backup is not set up for this copy of the app.' };
const lockedError: CloudError = { ok: false, error: 'Cloud backup is locked in this browser. Enter your passphrase to turn it on.' };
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

interface Session {
  userId: string;
  backupKey: BackupKey;
}

let session: Session | null = null;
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
  session = null;
  clearTimers();
  snapshot = DEFAULT_STATE;
  cloudListeners.forEach((listener) => listener());
}

/** Clears the key from memory as soon as the signed-in account changes or signs out. */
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

function uploadSnapshot(active: Session): Promise<CloudUploadResult> {
  return (async () => {
    if (session !== active || currentAccount() !== active.userId) return lockedError;
    const state = getState();
    if (state.students.length === 0 && state.sf10Students.length === 0) return noDataError;
    let payload: string;
    try {
      payload = await encryptBackupWithKey(buildBackup(state), active.backupKey);
    } catch (error) {
      return { ok: false, error: `The backup could not be encrypted. ${(error as Error).message}` };
    }
    if (session !== active || currentAccount() !== active.userId) return lockedError;
    if (bytesLength(payload) > MAX_CLOUD_PAYLOAD_BYTES) {
      return { ok: false, error: 'This workspace is too big for cloud backup (over 30 MB encrypted). Download an encrypted backup file instead.' };
    }
    const supabase = getSupabase();
    if (!supabase) return notConfigured;
    const updatedAt = new Date().toISOString();
    try {
      const { data, error } = await supabase
        .from(TABLE)
        .upsert({ user_id: active.userId, payload, updated_at: updatedAt }, { onConflict: 'user_id' })
        .select('updated_at')
        .single();
      if (error) return { ok: false, error: errorText(error, 'save') };
      const saved = (data as { updated_at?: string } | null)?.updated_at ?? updatedAt;
      return { ok: true, updatedAt: saved };
    } catch {
      return { ok: false, error: errorText(null, 'save') };
    }
  })();
}

/** Runs uploads one at a time; a lock or account switch in the middle cancels the queue. */
function serialUpload(active: Session, task: () => Promise<CloudUploadResult>): Promise<CloudUploadResult> {
  const run = uploadQueue.then(async () => {
    if (session !== active || currentAccount() !== active.userId) return lockedError;
    update({ saving: true });
    let result: CloudUploadResult;
    try {
      result = await task();
    } catch (error) {
      result = { ok: false, error: `Cloud backup failed. ${(error as Error).message}` };
    }
    const sameAccount = currentAccount() === active.userId;
    const stillActive = sameAccount && session === active;
    if (result.ok) {
      if (stillActive) update({ hasBackup: true, updatedAt: result.updatedAt, error: null, saving: false });
      else if (sameAccount) update({ saving: false });
    } else if (stillActive) {
      update({ error: result.error, saving: false });
    } else if (sameAccount) {
      update({ saving: false });
    }
    return result;
  });
  uploadQueue = run.then(() => undefined, () => undefined);
  return run;
}

function scheduleAutoUpload(): void {
  if (!session || !isHydrated()) return;
  update({ dirty: true });
  if (delayTimer) clearTimeout(delayTimer);
  delayTimer = setTimeout(() => { delayTimer = null; flushAutoUpload(); }, AUTO_UPLOAD_DELAY_MS);
  if (!maxTimer) maxTimer = setTimeout(() => { maxTimer = null; flushAutoUpload(); }, AUTO_UPLOAD_MAX_WAIT_MS);
}

function flushAutoUpload(): void {
  const active = session;
  if (!active || !isHydrated()) return;
  clearTimers();
  if (!hasData()) { update({ dirty: false }); return; }
  update({ dirty: false });
  void serialUpload(active, () => uploadSnapshot(active));
}

/** Reads the cloud backup date without unlocking (no data is downloaded). */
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

/** Downloads the encrypted cloud backup text (locked or unlocked). */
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
    update({ hasBackup: true, updatedAt: row.updated_at ?? snapshot.updatedAt, error: null });
    return { ok: true, payload: row.payload, updatedAt: row.updated_at ?? null };
  } catch {
    return { ok: false, error: errorText(null, 'open') };
  }
}

/**
 * Turns on cloud backup in this browser, or unlocks an existing cloud backup.
 * Existing backup: the passphrase is checked against it and nothing is overwritten. No backup yet: the passphrase
 * becomes the backup passphrase and, when there is class data, the first encrypted copy is uploaded right away.
 */
export async function unlockCloudBackup(passphrase: string): Promise<CloudUnlockResult> {
  ensureAccountGuard();
  const userId = currentAccount();
  if (!userId) return notSignedIn;
  const supabase = getSupabase();
  if (!supabase) return notConfigured;

  let row: { payload?: unknown; updated_at?: string } | null;
  try {
    const { data, error } = await supabase.from(TABLE).select('payload, updated_at').eq('user_id', userId).maybeSingle();
    if (currentAccount() !== userId) return notSignedIn;
    if (error) {
      const message = errorText(error, 'check');
      update({ error: message });
      return { ok: false, error: message };
    }
    row = data as { payload?: unknown; updated_at?: string } | null;
  } catch {
    const message = errorText(null, 'check');
    if (currentAccount() === userId) update({ error: message });
    return { ok: false, error: message };
  }

  if (row) {
    if (typeof row.payload !== 'string') return { ok: false, error: 'The cloud backup is damaged. Contact the app owner.' };
    let opened: OpenedBackup;
    try {
      opened = await openBackupWithKey(row.payload, passphrase);
    } catch (error) {
      return { ok: false, error: `The cloud backup could not be opened. ${(error as Error).message}` };
    }
    if (currentAccount() !== userId) return notSignedIn;
    if (!opened.ok) return opened;
    const backupKey = opened.backupKey;
    session = { userId, backupKey };
    clearTimers();
    const updatedAt = row.updated_at ?? snapshot.updatedAt;
    update({ unlocked: true, hasBackup: true, updatedAt, dirty: false, error: null });
    return { ok: true, hadBackup: true, uploaded: false, updatedAt, text: opened.text };
  }

  let backupKey: BackupKey;
  try {
    backupKey = await createBackupKey(passphrase);
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
  if (currentAccount() !== userId) return notSignedIn;
  const active: Session = { userId, backupKey };
  session = active;
  clearTimers();
  update({ unlocked: true, hasBackup: false, updatedAt: null, dirty: false, error: null });
  if (!hasData() || !isHydrated()) {
    return { ok: true, hadBackup: false, uploaded: false, updatedAt: null, text: null };
  }
  const uploaded = await serialUpload(active, () => uploadSnapshot(active));
  if (!uploaded.ok) {
    if (session === active) {
      session = null;
      clearTimers();
      update({ unlocked: false, saving: false, dirty: false });
    }
    return uploaded;
  }
  if (session !== active) return lockedError;
  return { ok: true, hadBackup: false, uploaded: true, updatedAt: uploaded.updatedAt, text: null };
}

/** Uploads the current workspace right now (manual "Back up now"). */
export async function backUpNow(): Promise<CloudUploadResult> {
  ensureAccountGuard();
  const active = session;
  if (!active || currentAccount() !== active.userId) return lockedError;
  if (!isHydrated()) return { ok: false, error: 'The workspace is still loading. Try again in a moment.' };
  if (!hasData()) return noDataError;
  clearTimers();
  update({ dirty: false });
  return serialUpload(active, () => uploadSnapshot(active));
}

/** Opens an already downloaded cloud payload with the unlocked key (for "Restore from cloud" while unlocked). */
export async function decryptCloudBackupPayload(payload: string): Promise<DecryptedBackup> {
  const active = session;
  if (!active || currentAccount() !== active.userId) return { ok: false, error: 'Cloud backup is locked in this browser. Enter your passphrase first.' };
  return decryptBackupWithKey(payload, active.backupKey.key);
}

/** Forgets the key in this browser and stops automatic uploads (the encrypted copy in Supabase stays). */
export function lockCloudBackup(): void {
  ensureAccountGuard();
  session = null;
  clearTimers();
  update({ unlocked: false, dirty: false, saving: false, error: null });
}

/**
 * Called once from the app shell while someone is signed in: watches for workspace changes, uploads after a short
 * pause (and when the tab is hidden), and reads whether a cloud backup exists. Returns the cleanup function.
 */
export function startCloudBackupSync(): () => void {
  ensureAccountGuard();
  const unsubscribe = subscribeState(() => {
    if (!session || !isHydrated()) return;
    if (currentAccount() !== session.userId) return;
    scheduleAutoUpload();
  });
  const flushIfNeeded = () => {
    if (session && isHydrated() && snapshot.dirty) flushAutoUpload();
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
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    }
  };
}
