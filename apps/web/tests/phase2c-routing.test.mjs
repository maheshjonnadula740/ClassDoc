import assert from 'node:assert/strict';
import test from 'node:test';
import { getDefaultWorkspacePath, sanitizeRedirectPath } from '../lib/auth/routing.ts';

test('sanitizeRedirectPath accepts safe relative paths', () => {
  assert.equal(sanitizeRedirectPath('/admin'), '/admin');
  assert.equal(sanitizeRedirectPath('/faculty/accept-invite?step=1'), '/faculty/accept-invite?step=1');
  assert.equal(sanitizeRedirectPath('  /student  '), '/student');
});

test('sanitizeRedirectPath rejects protocol-relative, external, and malformed paths', () => {
  assert.equal(sanitizeRedirectPath(null), null);
  assert.equal(sanitizeRedirectPath(undefined), null);
  assert.equal(sanitizeRedirectPath(''), null);
  assert.equal(sanitizeRedirectPath('//evil.com'), null);
  assert.equal(sanitizeRedirectPath('/\\evil.com'), null);
  assert.equal(sanitizeRedirectPath('https://evil.com/admin'), null);
  assert.equal(sanitizeRedirectPath('http://localhost:3000/admin'), null);
  assert.equal(sanitizeRedirectPath('javascript:alert(1)'), null);
  assert.equal(sanitizeRedirectPath('/foo:bar'), null);
  assert.equal(sanitizeRedirectPath('/admin\nSet-Cookie: a=b'), null);
});

test('getDefaultWorkspacePath resolves highest-privilege workspace and handles multi-role users', () => {
  assert.equal(getDefaultWorkspacePath(['main_admin']), '/admin');
  assert.equal(getDefaultWorkspacePath(['student', 'main_admin']), '/admin');
  assert.equal(getDefaultWorkspacePath(['faculty']), '/faculty');
  assert.equal(getDefaultWorkspacePath(['student']), '/student');
  assert.equal(getDefaultWorkspacePath(['student', 'cr_admin']), '/student');
  assert.equal(getDefaultWorkspacePath([]), '/account-status');
});
