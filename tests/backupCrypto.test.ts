import { describe, expect, it } from 'vitest';
import { buildBackup, parseBackup } from '@/lib/state/backup';
import {
  ENCRYPTED_FORMAT, ENCRYPTED_VERSION, MIN_PASSPHRASE_LENGTH, PBKDF2_ITERATIONS,
  decryptBackup, encryptBackup, isEncryptedBackup
} from '@/lib/state/backupCrypto';
import { initialState } from '@/lib/state/store';
import type { AppState, Student } from '@/lib/domain/types';

const PASS = 'GradeFlow-Test-Passphrase-2026!';
const learner = { id: 1, name: 'CULLO, PRINCESS FIONA MARCIAL', lrn: '117624130043' } as unknown as Student;

const state: AppState = {
  ...initialState,
  teacher: 'Sarah Collins',
  students: [learner],
  sf10Students: [],
  generated: true,
  generatedAt: new Date('2026-12-20T10:00:00.000Z')
};

describe('encrypted backup files', () => {
  it('locks the backup with the passphrase and opens it again only with that passphrase', async () => {
    const plain = buildBackup(state, new Date('2026-12-21T01:02:03.000Z'));
    const file = await encryptBackup(plain, PASS);
    const envelope = JSON.parse(file);
    expect(envelope.format).toBe(ENCRYPTED_FORMAT);
    expect(envelope.version).toBe(ENCRYPTED_VERSION);
    expect(envelope.kdf).toMatchObject({ name: 'PBKDF2', hash: 'SHA-256', iterations: PBKDF2_ITERATIONS });
    expect(envelope.cipher).toEqual({ name: 'AES-GCM', iv: expect.any(String) });
    expect(isEncryptedBackup(file)).toBe(true);
    expect(isEncryptedBackup(plain)).toBe(false);
    expect(file).not.toContain('CULLO');
    expect(file).not.toContain('117624130043');
    expect(file).not.toContain('"students"');

    const opened = await decryptBackup(file, PASS);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.text).toBe(plain);
    const parsed = parseBackup(opened.text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.students).toEqual([learner]);
      expect(parsed.exportedAt?.toISOString()).toBe('2026-12-21T01:02:03.000Z');
    }
  });

  it('refuses a wrong passphrase and a changed file with the same message', async () => {
    const file = await encryptBackup(buildBackup(state), PASS);
    const wrong = await decryptBackup(file, 'another-passphrase-2026');
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.error).toContain('passphrase is wrong');
    const message = wrong.ok ? '' : wrong.error;

    const envelope = JSON.parse(file);
    envelope.data = envelope.data.slice(0, -1) + (envelope.data.endsWith('A') ? 'B' : 'A');
    const changed = await decryptBackup(JSON.stringify(envelope), PASS);
    expect(changed.ok).toBe(false);
    if (!changed.ok) expect(changed.error).toBe(message);
  });

  it('refuses other files, newer versions and impossible settings', async () => {
    const plain = buildBackup(state);
    for (const text of ['not json', '[]', '{}', plain]) {
      const result = await decryptBackup(text, PASS);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain('not an encrypted');
    }
    const newer = await decryptBackup(JSON.stringify({ format: ENCRYPTED_FORMAT, version: ENCRYPTED_VERSION + 1 }), PASS);
    expect(newer.ok).toBe(false);
    if (!newer.ok) expect(newer.error).toContain('newer version');

    const envelope = JSON.parse(await encryptBackup(plain, PASS));
    const changes = [
      { kdf: { ...envelope.kdf, iterations: 1 } },
      { kdf: { ...envelope.kdf, iterations: 10_000_000 } },
      { kdf: { ...envelope.kdf, salt: 'abc' } },
      { cipher: { ...envelope.cipher, name: 'AES-CBC' } },
      { data: 'not base64!!' }
    ];
    for (const change of changes) {
      const result = await decryptBackup(JSON.stringify({ ...envelope, ...change }), PASS);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain('damaged');
    }
  });

  it('demands a long passphrase and never reuses the salt or IV', async () => {
    const short = 'too-short';
    expect(short.length).toBeLessThan(MIN_PASSPHRASE_LENGTH);
    await expect(encryptBackup(buildBackup(state), short)).rejects.toThrow(`at least ${MIN_PASSPHRASE_LENGTH}`);
    const a = JSON.parse(await encryptBackup(buildBackup(state), PASS));
    const b = JSON.parse(await encryptBackup(buildBackup(state), PASS));
    expect(a.kdf.salt).not.toBe(b.kdf.salt);
    expect(a.cipher.iv).not.toBe(b.cipher.iv);
    expect(a.data).not.toBe(b.data);
  });
});
