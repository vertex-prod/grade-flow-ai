/**
 * Passphrase encryption for backups (Settings). The browser locks the backup JSON with AES-256-GCM before it is saved
 * or uploaded, so the file or cloud copy alone cannot be read without the passphrase. The passphrase and the derived
 * key never leave this browser; if it is lost, the backup is lost.
 */

export const ENCRYPTED_FORMAT = 'gradeflow-backup-encrypted';
export const ENCRYPTED_VERSION = 1;
export const MIN_PASSPHRASE_LENGTH = 12;
/** Work factor for new backups (PBKDF2-HMAC-SHA-256). It is stored in each backup so older backups still open. */
export const PBKDF2_ITERATIONS = 600_000;
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 5_000_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

type Bytes = Uint8Array<ArrayBuffer>;

interface EncryptedEnvelope {
  format: typeof ENCRYPTED_FORMAT;
  version: number;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
  data: string;
}

/** A derived key kept in memory so automatic uploads do not have to run PBKDF2 again. */
export interface BackupKey {
  key: CryptoKey;
  salt: Bytes;
  iterations: number;
}

export type DecryptedBackup = { ok: true; text: string } | { ok: false; error: string };
export type OpenedBackup = { ok: true; text: string; backupKey: BackupKey } | { ok: false; error: string };

const notEncrypted = 'This file is not an encrypted GradeFlow backup.';
const damaged = 'This backup file is damaged. Download a new backup and try that.';
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function subtle(): SubtleCrypto {
  const value = globalThis.crypto?.subtle;
  if (!value) throw new Error('This browser cannot encrypt or open backups.');
  return value;
}

function randomBytes(length: number): Bytes {
  const bytes = new Uint8Array(new ArrayBuffer(length));
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    const chunk = bytes.subarray(i, i + 0x8000);
    for (let j = 0; j < chunk.length; j += 1) binary += String.fromCharCode(chunk[j]);
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Bytes | null {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch { return null; }
}

/** Binds the ciphertext to this format and version, so an edited header cannot be reused with other data. */
const header = (version: number) => encoder.encode(`${ENCRYPTED_FORMAT}:v${version}`);

async function deriveKey(passphrase: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  const raw = await subtle().importKey('raw', encoder.encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

interface ParsedEnvelope {
  version: number;
  iterations: number;
  salt: Bytes;
  iv: Bytes;
  data: Bytes;
}

/** Checks everything in the envelope before any key derivation, so a hostile file cannot make PBKDF2 run for minutes. */
function parseEnvelope(text: string): { ok: true; envelope: ParsedEnvelope } | { ok: false; error: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: notEncrypted }; }
  if (!isObject(raw) || raw.format !== ENCRYPTED_FORMAT) return { ok: false, error: notEncrypted };
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) return { ok: false, error: damaged };
  if (raw.version > ENCRYPTED_VERSION) return { ok: false, error: 'This backup was made by a newer version of GradeFlow. Update the app, then try again.' };
  if (!globalThis.crypto?.subtle) return { ok: false, error: 'This browser cannot open encrypted backups.' };
  const { kdf, cipher } = raw;
  if (!isObject(kdf) || !isObject(cipher) || typeof raw.data !== 'string') return { ok: false, error: damaged };
  if (kdf.name !== 'PBKDF2' || kdf.hash !== 'SHA-256' || cipher.name !== 'AES-GCM') return { ok: false, error: damaged };
  const iterations = kdf.iterations;
  if (typeof iterations !== 'number' || !Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) return { ok: false, error: damaged };
  if (typeof kdf.salt !== 'string' || typeof cipher.iv !== 'string') return { ok: false, error: damaged };
  const salt = base64ToBytes(kdf.salt), iv = base64ToBytes(cipher.iv), data = base64ToBytes(raw.data);
  if (!salt || salt.length !== SALT_BYTES || !iv || iv.length !== IV_BYTES || !data) return { ok: false, error: damaged };
  return { ok: true, envelope: { version: raw.version, iterations, salt, iv, data } };
}

async function decryptEnvelope(envelope: ParsedEnvelope, key: CryptoKey): Promise<DecryptedBackup> {
  try {
    const plain = await subtle().decrypt({ name: 'AES-GCM', iv: envelope.iv, additionalData: header(envelope.version) }, key, envelope.data);
    return { ok: true, text: decoder.decode(plain) };
  } catch {
    return { ok: false, error: 'That passphrase is wrong, or the backup file was changed.' };
  }
}

/** Makes a new key from the passphrase with a fresh random salt (used once, when cloud backup is first turned on). */
export async function createBackupKey(passphrase: string, iterations: number = PBKDF2_ITERATIONS): Promise<BackupKey> {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  const salt = randomBytes(SALT_BYTES);
  const key = await deriveKey(passphrase, salt, iterations);
  return { key, salt, iterations };
}

/** Locks the backup text with an already derived key (a new random IV every time) and returns the JSON text. */
export async function encryptBackupWithKey(plainText: string, backupKey: BackupKey): Promise<string> {
  const iv = randomBytes(IV_BYTES);
  const ciphertext = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: header(ENCRYPTED_VERSION) }, backupKey.key, encoder.encode(plainText));
  const envelope: EncryptedEnvelope = {
    format: ENCRYPTED_FORMAT,
    version: ENCRYPTED_VERSION,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: backupKey.iterations, salt: bytesToBase64(backupKey.salt) },
    cipher: { name: 'AES-GCM', iv: bytesToBase64(iv) },
    data: bytesToBase64(new Uint8Array(ciphertext))
  };
  return JSON.stringify(envelope);
}

/** Locks the backup text with the passphrase and returns the file's JSON text (only ciphertext is inside). */
export async function encryptBackup(plainText: string, passphrase: string, iterations: number = PBKDF2_ITERATIONS): Promise<string> {
  return encryptBackupWithKey(plainText, await createBackupKey(passphrase, iterations));
}

/** Whether the text is an encrypted backup file (a plain backup is read by `parseBackup` instead). */
export function isEncryptedBackup(text: string): boolean {
  try {
    const raw: unknown = JSON.parse(text);
    return isObject(raw) && raw.format === ENCRYPTED_FORMAT;
  } catch { return false; }
}

/**
 * Opens an encrypted backup and also returns the key derived for it (same salt and work factor), so an unlocked
 * browser can keep uploading with that key. A wrong passphrase and a changed backup give the same error.
 */
export async function openBackupWithKey(text: string, passphrase: string): Promise<OpenedBackup> {
  const parsed = parseEnvelope(text);
  if (!parsed.ok) return parsed;
  const { version, iterations, salt, iv, data } = parsed.envelope;
  const key = await deriveKey(passphrase, salt, iterations);
  const opened = await decryptEnvelope({ version, iterations, salt, iv, data }, key);
  if (!opened.ok) return opened;
  return { ok: true, text: opened.text, backupKey: { key, salt, iterations } };
}

/** Opens an encrypted backup file with its passphrase. */
export async function decryptBackup(text: string, passphrase: string): Promise<DecryptedBackup> {
  const opened = await openBackupWithKey(text, passphrase);
  return opened.ok ? { ok: true, text: opened.text } : opened;
}

/** Opens an encrypted backup with a key that is already in memory (automatic restore while cloud backup is unlocked). */
export async function decryptBackupWithKey(text: string, key: CryptoKey): Promise<DecryptedBackup> {
  const parsed = parseEnvelope(text);
  if (!parsed.ok) return parsed;
  return decryptEnvelope(parsed.envelope, key);
}
