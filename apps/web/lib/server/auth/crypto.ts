import 'server-only';
import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem?: number }
) => Promise<Buffer>;

const DEFAULT_SCRYPT_N = 16384;
const DEFAULT_SCRYPT_R = 8;
const DEFAULT_SCRYPT_P = 1;
const SCRYPT_KEY_LEN = 32;

/**
 * Generates a `$scrypt$N$r$p$<saltHex>$<derivedHex>` hash for registration codes.
 */
export async function hashRegistrationCode(plaintext: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scryptAsync(plaintext.normalize('NFKC'), salt, SCRYPT_KEY_LEN, {
    N: DEFAULT_SCRYPT_N,
    r: DEFAULT_SCRYPT_R,
    p: DEFAULT_SCRYPT_P,
  });
  return `$scrypt$${DEFAULT_SCRYPT_N}$${DEFAULT_SCRYPT_R}$${DEFAULT_SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

/**
 * Constant-time `scrypt` verification supporting:
 * - `$scrypt$N$r$p$<saltHex>$<hashHex>`
 * - `$scrypt$<saltHex>$<hashHex>` (default N=16384, r=8, p=1)
 */
export async function verifyRegistrationCode(plaintext: string, storedHash: string): Promise<boolean> {
  if (!plaintext || !storedHash || !storedHash.startsWith('$scrypt$')) {
    return false;
  }

  const parts = storedHash.split('$').filter(Boolean);
  let N = DEFAULT_SCRYPT_N;
  let r = DEFAULT_SCRYPT_R;
  let p = DEFAULT_SCRYPT_P;
  let saltHex: string;
  let expectedHex: string;

  if (parts.length === 6 && parts[0] === 'scrypt') {
    const [, nStr, rStr, pStr, sHex, eHex] = parts;
    if (!nStr || !rStr || !pStr || !sHex || !eHex) {
      return false;
    }
    N = Number.parseInt(nStr, 10);
    r = Number.parseInt(rStr, 10);
    p = Number.parseInt(pStr, 10);
    saltHex = sHex;
    expectedHex = eHex;
  } else if (parts.length === 3 && parts[0] === 'scrypt') {
    const [, sHex, eHex] = parts;
    if (!sHex || !eHex) {
      return false;
    }
    saltHex = sHex;
    expectedHex = eHex;
  } else {
    return false;
  }

  if (
    !Number.isInteger(N) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    N < 1024 ||
    r < 1 ||
    p < 1 ||
    !/^[0-9a-f]+$/i.test(saltHex) ||
    !/^[0-9a-f]+$/i.test(expectedHex)
  ) {
    return false;
  }

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const saltBuf = Buffer.from(saltHex, 'hex');
  if (expectedBuf.length === 0 || saltBuf.length === 0) {
    return false;
  }

  const derivedBuf = await scryptAsync(plaintext.normalize('NFKC'), saltBuf, expectedBuf.length, {
    N,
    r,
    p,
    maxmem: 64 * 1024 * 1024,
  });

  return derivedBuf.length === expectedBuf.length && timingSafeEqual(derivedBuf, expectedBuf);
}

/**
 * Computes versioned `v1:<64-char-hex-sha256>` HMAC for audit logs without storing raw roll numbers.
 */
export function computeRollHmac(rollNumber: string): string {
  const secret = process.env.CLASSHUB_ROLL_HMAC_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('Missing or weak CLASSHUB_ROLL_HMAC_SECRET');
  }
  const hex = createHmac('sha256', secret).update(rollNumber.trim()).digest('hex');
  return `v1:${hex}`;
}
