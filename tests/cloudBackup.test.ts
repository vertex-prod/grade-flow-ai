import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Student } from '@/lib/domain/types';
import { parseBackup } from '@/lib/state/backup';
import {
  AUTO_UPLOAD_DELAY_MS, BACKUP_FILES_PATH, backUpNow, checkCloudBackup, fetchCloudBackup, sendBackupLink, startCloudBackupSync
} from '@/lib/state/cloudBackup';
import { setState, switchUser } from '@/lib/state/store';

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
const otp = vi.fn();

beforeEach(async () => {
  fake = createFakeSupabase();
  otp.mockReset().mockResolvedValue({ error: null });
  mock.supabase = { ...fake.client, auth: { signInWithOtp: otp } };
  await switchUser(null);
  await switchUser(USER_A, { name: 'Teacher A', email: 'Teacher.A@Gmail.com' });
  setState({ teacher: 'Teacher A', students: [learner], sf10Students: [] });
});

afterEach(async () => {
  vi.useRealTimers();
  await switchUser(null);
});

describe('cloud backup', () => {
  it('backs up the SF9 and SF10 data to the account without any passphrase', async () => {
    const result = await backUpNow();
    expect(result.ok).toBe(true);
    const row = fake.rows.get(USER_A);
    expect(row).toBeDefined();
    const parsed = parseBackup(row!.payload);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.students).toEqual([learner]);
      expect(parsed.data.teacher).toBe('Teacher A');
    }
  });

  it('saves the report date with the cloud backup', async () => {
    setState({ reportDate: '2026-06-10' });
    expect((await backUpNow()).ok).toBe(true);
    const parsed = parseBackup(fake.rows.get(USER_A)!.payload);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.reportDate).toBe('2026-06-10');
    expect(parsed.exportedAt?.getMonth()).toBe(5);
    expect(parsed.exportedAt?.getDate()).toBe(10);
  });

  it('reads the saved backup back for the Backup files page', async () => {
    expect((await backUpNow()).ok).toBe(true);
    const fetched = await fetchCloudBackup();
    expect(fetched.ok).toBe(true);
    if (fetched.ok) expect(parseBackup(fetched.text).ok).toBe(true);
    const checked = await checkCloudBackup();
    expect(checked.ok && checked.hasBackup).toBe(true);
  });

  it('says an older passphrase-locked backup cannot be opened', async () => {
    fake.rows.set(USER_A, { payload: JSON.stringify({ format: 'gradeflow-backup-encrypted', version: 1 }), updated_at: new Date().toISOString() });
    const fetched = await fetchCloudBackup();
    expect(fetched.ok).toBe(false);
    if (!fetched.ok) expect(fetched.error).toContain('passphrase');
  });

  it('does not upload an empty workspace', async () => {
    await switchUser(null);
    await switchUser(USER_B, { name: 'B', email: 'b@gmail.com' });
    const empty = await backUpNow();
    expect(empty.ok).toBe(false);
    expect(fake.rows.size).toBe(0);
    setState({ students: [learner] });
    expect((await backUpNow()).ok).toBe(true);
    expect(fake.rows.has(USER_B)).toBe(true);
  });

  it('does not touch another account\'s backup', async () => {
    expect((await backUpNow()).ok).toBe(true);
    await switchUser(null);
    expect((await backUpNow()).ok).toBe(false);
    await switchUser(USER_B, { name: 'B', email: 'b@gmail.com' });
    setState({ students: [] , sf10Students: [] });
    expect((await backUpNow()).ok).toBe(false);
    expect(fake.rows.has(USER_B)).toBe(false);
    const checked = await checkCloudBackup();
    expect(checked.ok && checked.hasBackup).toBe(false);
  });

  it('reports a friendly error when the cloud cannot be reached', async () => {
    fake.state.offline = true;
    const checked = await checkCloudBackup();
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.error).toContain('internet connection');
    expect((await backUpNow()).ok).toBe(false);
    expect(fake.rows.size).toBe(0);
  });

  it('uploads changes automatically a few seconds after they are made', async () => {
    expect((await backUpNow()).ok).toBe(true);
    const first = fake.rows.get(USER_A)!.payload;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const stop = startCloudBackupSync();
    try {
      await Promise.resolve();
      await Promise.resolve();
      setState({ teacher: 'Teacher Updated' });
      expect(fake.rows.get(USER_A)!.payload).toBe(first);
      await vi.advanceTimersByTimeAsync(AUTO_UPLOAD_DELAY_MS);
      vi.useRealTimers();
      await vi.waitFor(() => { expect(fake.rows.get(USER_A)!.payload).not.toBe(first); }, { timeout: 3000 });
      const parsed = parseBackup(fake.rows.get(USER_A)!.payload);
      expect(parsed.ok && parsed.data.teacher).toBe('Teacher Updated');
    } finally {
      stop();
      vi.useRealTimers();
    }
  });
});

describe('emailed backup link', () => {
  beforeEach(() => { vi.stubGlobal('window', { location: { origin: 'https://gradeflow.test' } }); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('asks Supabase to email a sign-in link to the account address that opens the Backup files page', async () => {
    const result = await sendBackupLink();
    expect(result).toEqual({ ok: true, email: 'teacher.a@gmail.com' });
    expect(otp).toHaveBeenCalledWith({
      email: 'teacher.a@gmail.com',
      options: { emailRedirectTo: `https://gradeflow.test${BACKUP_FILES_PATH}`, shouldCreateUser: false }
    });
  });

  it('gives a plain message when emails are being sent too quickly', async () => {
    otp.mockResolvedValue({ error: { message: 'email rate limit exceeded' } });
    const result = await sendBackupLink();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('Wait a minute');
  });

  it('needs a signed-in account', async () => {
    await switchUser(null);
    expect((await sendBackupLink()).ok).toBe(false);
    expect(otp).not.toHaveBeenCalled();
  });
});
