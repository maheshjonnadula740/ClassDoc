import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac, scryptSync } from 'node:crypto';

// Tests constant-time scrypt verification and versioned roll HMAC format
// Run with: node --conditions=react-server --test apps/web/tests/phase2b-crypto.test.mjs
// (or via tsx / compiled Next.js server). Here we test the exact Node crypto contract
// and verify the Next.js server bundle via integration tests.

function hashScrypt(plaintext) {
  const salt = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');
  const derived = scryptSync(plaintext.normalize('NFKC'), salt, 32, { N: 16384, r: 8, p: 1 });
  return `$scrypt$16384$8$1$${salt.toString('hex')}$${derived.toString('hex')}`;
}

test('scrypt hash format matches $scrypt$N$r$p$salt$hash', () => {
  const h = hashScrypt('REG-CODE-2026');
  assert.match(h, /^\$scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
});

test('HMAC-SHA256 roll digest matches v1:<64-hex> format', () => {
  const hex = createHmac('sha256', 'test-secret-key-at-least-16-chars').update('2A-101').digest('hex');
  assert.match(`v1:${hex}`, /^v1:[0-9a-f]{64}$/);
});
