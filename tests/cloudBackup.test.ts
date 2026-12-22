import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Student } from '@/lib/domain/types';
import { parseBackup } from '@/lib/state/backup';
import { ENCRYPTED_FORMAT, decryptBackup } from '@/lib/state/backupCrypto';
import {
  AUTO_UPLOAD_DELAY_MS, backUpNow, checkCloudBackup, decryptCloudBackupPayload, fetchCloudBackup,
  lockCloudBackup, startCloudBackupSync, unlockCloudBackup
} from '@/lib/state/cloudBackup';
import { setState, switchUser } from '@/lib/state/store';

const PASS = 'GradeFlow-Test-Passphrase-2026!';
const OTHER_PASS = 'another-passphrase-2026';
const USER_A = '11111111-1111-1111-1111-111111111111';
const USER_B = '22222222-2222-2222-2222-222222222222';
const learner = { id: 1, name: 'CULLO, PRINCESS FIONA MARCIAL', lrn: '117624130043' } as unknown as Student;

interface StoredRow { payload: string; updated_at: string }

function createFakeSupabase() {
  const rows = new Map<string, StoredRow>();
  const state = { offline: false, uploads: 0 };

  const from = (table: string) => {
    if (table !== 'workspace_backups') throw new Error(`unexpected table ${table}`);
    let operation: 'select' | 'upsert' = 'select';
    let filterUser: string | null = null;
    let pending: { user_id: string; payload: string; updated_at: string } | null = null;

    const builder = {
      select(_columns: string) { return builder; },
      eq(column: string, value: string) {
        if (column === 'user_id') filterUser = value;
        return builder;
      },
      upsert(row: { user_id: string; payload: string; updated_at: string }, options?: { onConflict?: string }) {
        if (options?.onConflict !== 'user_id') throw new Error('expected onConflict user_id');
        operation = 'upsert';
        pending = row;
        return builder;
      },
      async maybeSingle() {
        if (state.offline) throw new Error('Failed to fetch');
        if (operation !== 'select' || !filterUser) throw new Error('unexpected maybeSingle');
        const row = rows.get(filterUser);
        return { data: row ? { ...row } : null, error: null };
      },
      async single() {
        if (state.offline) throw new Error('Failed to fetch');
        if (operation !== 'upsert' || !pending) throw new Error('unexpected single');
        state.uploads += 1;
        rows.set(pending.user_id, { payload: pending.payload, updated_at: pending.updated_at });
        return { data: { updated_at: pending.updated_at }, error: null };
      }
    };
    return builder;
  };

  return { client: { from }, rows, state };
}

const mock = vi.hoisted(() => ({ supabase: null as unknown }));
vi.mock('@/lib/auth/supabase', () => ({ getSupabase: () => mock.supabase }));

let fake: ReturnType<typeof createFakeSupabase>;

beforeEach(async () => {
  fake = createFakeSupabase();
  mock.supabase = fake.client;
  lockCloudBackup();
  await switchUser(null);
  await switchUser(USER_A);
  setState({ teacher: 'Teacher A', students: [learner], sf10Students: [] });
});

afterEach(async () => {
  vi.useRealTimers();
  lockCloudBackup();
  await switchUser(null);
});

describe('cloud backup', () => {
  it('turns on cloud backup and uploads only ciphertext', async () => {
    const result = await unlockCloudBackup(PASS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.hadBackup).toBe(false);
    expect(result.uploaded).toBe(true);
    expect(fake.state.uploads).toBe(1);
    const row = fake.rows.get(USER_A);
    expect(row).toBeDefined();
    expect(JSON.parse(row!.payload).format).toBe(ENCRYPTED_FORMAT);
    expect(row!.payload).not.toContain('CULLO');
    expect(row!.payload).not.toContain('117624130043');
    expect(row!.payload).not.toContain('Teacher A');

    const opened = await decryptBackup(row!.payload, PASS);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const parsed = parseBackup(opened.text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.students).toEqual([learner]);
      expect(parsed.data.teacher).toBe('Teacher A');
    }
  });

  it('saves the chosen report date with the cloud backup', async () => {
    setState({ reportDate: '2026-06-10' });
    expect((await unlockCloudBackup(PASS)).ok).toBe(true);
    const opened = await decryptBackup(fake.rows.get(USER_A)!.payload, PASS);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const parsed = parseBackup(opened.text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.reportDate).toBe('2026-06-10');
    expect(parsed.exportedAt?.getFullYear()).toBe(2026);
    expect(parsed.exportedAt?.getMonth()).toBe(5);
    expect(parsed.exportedAt?.getDate()).toBe(10);
  });

  it('checks the passphrase against an existing backup and never overwrites it on unlock', async () => {
    expect((await unlockCloudBackup(PASS)).ok).toBe(true);
    const beforePayload = fake.rows.get(USER_A)!.payload;

    lockCloudBackup();
    const locked = await backUpNow();
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.error).toContain('locked');

    const wrong = await unlockCloudBackup(OTHER_PASS);
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.error).toContain('passphrase is wrong');
    expect(fake.rows.get(USER_A)!.payload).toBe(beforePayload);
    expect(fake.state.uploads).toBe(1);

    const right = await unlockCloudBackup(PASS);
    expect(right.ok).toBe(true);
    if (!right.ok) return;
    expect(right.hadBackup).toBe(true);
    expect(right.text).toBeTruthy();
    expect(fake.rows.get(USER_A)!.payload).toBe(beforePayload);
    expect(fake.state.uploads).toBe(1);

    setState({ teacher: 'Teacher B' });
    const saved = await backUpNow();
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.updatedAt).toBe(fake.rows.get(USER_A)!.updated_at);
    const afterPayload = fake.rows.get(USER_A)!.payload;
    expect(afterPayload).not.toBe(beforePayload);
    const opened = await decryptBackup(afterPayload, PASS);
    expect(opened.ok).toBe(true);
    if (opened.ok) {
      const parsed = parseBackup(opened.text);
      expect(parsed.ok && parsed.data.teacher).toBe('Teacher B');
    }
  });

  it('downloads and decrypts the cloud copy while unlocked', async () => {
    expect((await unlockCloudBackup(PASS)).ok).toBe(true);
    const fetched = await fetchCloudBackup();
    expect(fetched.ok).toBe(true);
    if (!fetched.ok) return;
    const opened = await decryptCloudBackupPayload(fetched.payload);
    expect(opened.ok).toBe(true);
    if (opened.ok) expect(parseBackup(opened.text).ok).toBe(true);

    lockCloudBackup();
    const refused = await decryptCloudBackupPayload(fetched.payload);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error).toContain('locked');
  });

  it('does not upload an empty workspace and uploads once data exists', async () => {
    await switchUser(null);
    await switchUser(USER_B);
    const started = await unlockCloudBackup(PASS);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.uploaded).toBe(false);
    expect(fake.rows.size).toBe(0);

    setState({ students: [learner] });
    const saved = await backUpNow();
    expect(saved.ok).toBe(true);
    expect(fake.rows.has(USER_B)).toBe(true);

    const checked = await checkCloudBackup();
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.hasBackup).toBe(true);
      expect(checked.updatedAt).toBe(fake.rows.get(USER_B)!.updated_at);
    }
  });

  it('locks on account change and does not touch the next account\'s cloud backup', async () => {
    expect((await unlockCloudBackup(PASS)).ok).toBe(true);
    expect(fake.rows.has(USER_A)).toBe(true);

    await switchUser(null);
    const locked = await backUpNow();
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.error).toContain('locked');

    await switchUser(USER_B);
    setState({ students: [learner] });
    const stillLocked = await backUpNow();
    expect(stillLocked.ok).toBe(false);
    expect(fake.rows.has(USER_B)).toBe(false);

    const checked = await checkCloudBackup();
    expect(checked.ok).toBe(true);
    if (checked.ok) expect(checked.hasBackup).toBe(false);
  });

  it('reports a friendly error when the cloud cannot be reached', async () => {
    fake.state.offline = true;
    const checked = await checkCloudBackup();
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.error).toContain('internet connection');
    const started = await unlockCloudBackup(PASS);
    expect(started.ok).toBe(false);
    expect(fake.rows.size).toBe(0);
  });

  it('uploads changes automatically after the delay while unlocked', async () => {
    expect((await unlockCloudBackup(PASS)).ok).toBe(true);
    const firstPayload = fake.rows.get(USER_A)!.payload;

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const stop = startCloudBackupSync();
    try {
      await Promise.resolve();
      await Promise.resolve();
      setState({ teacher: 'Teacher Updated' });
      expect(fake.rows.get(USER_A)!.payload).toBe(firstPayload);

      await vi.advanceTimersByTimeAsync(AUTO_UPLOAD_DELAY_MS);
      vi.useRealTimers();
      await vi.waitFor(() => {
        expect(fake.rows.get(USER_A)!.payload).not.toBe(firstPayload);
      }, { timeout: 3000 });

      const opened = await decryptBackup(fake.rows.get(USER_A)!.payload, PASS);
      expect(opened.ok).toBe(true);
      if (opened.ok) {
        const parsed = parseBackup(opened.text);
        expect(parsed.ok && parsed.data.teacher).toBe('Teacher Updated');
      }
    } finally {
      stop();
      vi.useRealTimers();
    }
  });
});
