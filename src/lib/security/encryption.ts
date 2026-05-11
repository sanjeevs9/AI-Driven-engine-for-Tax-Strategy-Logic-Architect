/**
 * AES-256-GCM envelope for taxpayer PII at rest.
 *
 * Layout (base64-encoded):  iv (12B) ‖ ciphertext ‖ authTag (16B)
 *
 * The KEK is read from ENCRYPTION_KEY at boot. In prod, this should be sourced
 * from a KMS (Vercel env-encrypted secret or AWS KMS) and rotated regularly.
 */
import crypto from 'node:crypto';

const ALG = 'aes-256-gcm';

function key(): Buffer {
  const hex = process.env.ENCRYPTION_KEY;
  if (!hex) throw new Error('ENCRYPTION_KEY is required');
  const buf = Buffer.from(hex, 'hex');
  if (buf.length !== 32) throw new Error('ENCRYPTION_KEY must be 32 bytes (64 hex chars)');
  return buf;
}

export function encrypt(plaintext: string | null | undefined): string | null {
  if (plaintext == null || plaintext === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALG, key(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, enc, tag]).toString('base64');
}

export function decrypt(payload: string | null | undefined): string | null {
  if (!payload) return null;
  const data = Buffer.from(payload, 'base64');
  const iv = data.subarray(0, 12);
  const tag = data.subarray(data.length - 16);
  const ct = data.subarray(12, data.length - 16);
  const decipher = crypto.createDecipheriv(ALG, key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

/** Mask everything but the last `n` chars. Use in logs/UI for safe display. */
export function maskTail(value: string | null | undefined, n = 4): string {
  if (!value) return '';
  if (value.length <= n) return '*'.repeat(value.length);
  return '*'.repeat(value.length - n) + value.slice(-n);
}
