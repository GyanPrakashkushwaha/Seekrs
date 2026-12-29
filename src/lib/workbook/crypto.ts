import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const HEX_KEY_RE = /^[0-9a-fA-F]{64}$/;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

function decodeStrictBase64(value: string, label: string): Buffer {
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
  if (!normalized || !BASE64_RE.test(normalized)) {
    throw new Error(`${label} is not valid base64`);
  }
  const padLength = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLength);
  return Buffer.from(padded, 'base64');
}

function resolveEncryptionKey(): Buffer {
  const raw = process.env.WORKBOOK_CREDENTIALS_KEY?.trim();
  if (!raw) {
    throw new Error(
      'WORKBOOK_CREDENTIALS_KEY is not configured. Provide a 64-character hex string or a 32-byte base64 key.',
    );
  }

  if (HEX_KEY_RE.test(raw)) {
    return Buffer.from(raw, 'hex');
  }

  const normalized = raw.replaceAll('-', '+').replaceAll('_', '/');
  if (!BASE64_RE.test(normalized)) {
    throw new Error(
      'WORKBOOK_CREDENTIALS_KEY must be a 64-character hex string or a 32-byte base64 key.',
    );
  }

  const padLength = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLength);
  const key = Buffer.from(padded, 'base64');

  if (key.length !== KEY_BYTES) {
    throw new Error(
      `WORKBOOK_CREDENTIALS_KEY must decode to exactly ${KEY_BYTES} bytes (got ${key.length}).`,
    );
  }

  return key;
}

export function isCredentialsEncryptionConfigured(): boolean {
  try {
    resolveEncryptionKey();
    return true;
  } catch {
    return false;
  }
}

export function encryptCredentials(plaintext: string): string {
  const key = resolveEncryptionKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptCredentials(ciphertext: string): string {
  const key = resolveEncryptionKey();
  const parts = ciphertext.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted credentials format (expected iv:tag:ciphertext).');
  }

  const [ivB64, tagB64, dataB64] = parts;
  if (!ivB64 || !tagB64 || dataB64 === undefined) {
    throw new Error('Invalid encrypted credentials format (missing iv, tag, or ciphertext).');
  }

  const iv = decodeStrictBase64(ivB64, 'Encrypted credentials IV');
  const tag = decodeStrictBase64(tagB64, 'Encrypted credentials auth tag');
  const data = dataB64.length === 0 ? Buffer.alloc(0) : decodeStrictBase64(dataB64, 'Encrypted credentials payload');

  if (iv.length !== IV_BYTES) {
    throw new Error(`Invalid encrypted credentials IV length (expected ${IV_BYTES} bytes).`);
  }
  if (tag.length !== AUTH_TAG_BYTES) {
    throw new Error(`Invalid encrypted credentials auth tag length (expected ${AUTH_TAG_BYTES} bytes).`);
  }

  try {
    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    throw new Error('Failed to decrypt workbook credentials (invalid key or tampered payload).');
  }
}

export interface ParsedServiceAccountCredentials {
  client_email: string;
  private_key: string;
}

export function parseServiceAccountJson(raw: string): ParsedServiceAccountCredentials {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Service account JSON is empty.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('Service account JSON could not be parsed as valid JSON.');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Service account JSON must be a JSON object.');
  }

  const record = parsed as Record<string, unknown>;

  if (record.type !== undefined && record.type !== 'service_account') {
    throw new Error('Invalid service account JSON: expected "type" to be "service_account".');
  }

  const clientEmail = typeof record.client_email === 'string' ? record.client_email.trim() : '';
  if (!clientEmail || !clientEmail.includes('@') || /\s/.test(clientEmail)) {
    throw new Error('Invalid service account JSON: missing or invalid "client_email".');
  }

  const rawPrivateKey = typeof record.private_key === 'string' ? record.private_key : '';
  const privateKey =
    rawPrivateKey.includes('\\n') && !rawPrivateKey.includes('\n')
      ? rawPrivateKey.replaceAll('\\n', '\n')
      : rawPrivateKey;

  if (
    !privateKey.trim() ||
    !/-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/.test(privateKey) ||
    !/-----END (?:RSA |EC )?PRIVATE KEY-----/.test(privateKey)
  ) {
    throw new Error('Invalid service account JSON: missing or malformed "private_key".');
  }

  return {
    client_email: clientEmail,
    private_key: privateKey,
  };
}
