import assert from 'node:assert/strict';
import test from 'node:test';
import { runMainAdminBootstrap } from './bootstrap-main-admin.mjs';

test('ambiguous commit: treats lost DB response as success when audit, role, and profile committed', async () => {
  let deleted = false;
  const result = await runMainAdminBootstrap({
    email: 'admin@college.edu',
    password: 'StrongPassword!123',
    displayName: 'Main Admin',
    confirmEnv: 'local',
    expectedEnv: 'local',
    authAdmin: {
      createUser: async () => ({ userId: '18000000-0000-0000-0000-000000000001' }),
      deleteUser: async () => { deleted = true; },
    },
    db: {
      bootstrapMainAdmin: async () => { throw new Error('ETIMEDOUT: lost DB response after commit'); },
      inspectBootstrapState: async () => ({
        hasAuditBootstrapped: true,
        hasMainAdminRole: true,
        hasProfile: true,
      }),
    },
  });

  assert.equal(result.status, 'bootstrapped');
  assert.equal(result.recoveredFromAmbiguousCommit, true);
  assert.equal(deleted, false);
});

test('confirmed non-commit: deletes Auth user only when all three records are absent', async () => {
  let deletedId = null;
  await assert.rejects(
    () => runMainAdminBootstrap({
      email: 'admin@college.edu',
      password: 'StrongPassword!123',
      displayName: 'Main Admin',
      confirmEnv: 'local',
      expectedEnv: 'local',
      authAdmin: {
        createUser: async () => ({ userId: '18000000-0000-0000-0000-000000000099' }),
        deleteUser: async (id) => { deletedId = id; },
      },
      db: {
        bootstrapMainAdmin: async () => { throw new Error('23505: already bootstrapped'); },
        inspectBootstrapState: async () => ({
          hasAuditBootstrapped: false,
          hasMainAdminRole: false,
          hasProfile: false,
        }),
      },
    }),
    /cleaned up Auth user 18000000-0000-0000-0000-000000000099/
  );
  assert.equal(deletedId, '18000000-0000-0000-0000-000000000099');
});

test('inconclusive or partial state: stops without deleting Auth user', async () => {
  let deleted = false;
  await assert.rejects(
    () => runMainAdminBootstrap({
      email: 'admin@college.edu',
      password: 'StrongPassword!123',
      displayName: 'Main Admin',
      confirmEnv: 'local',
      expectedEnv: 'local',
      authAdmin: {
        createUser: async () => ({ userId: '18000000-0000-0000-0000-000000000077' }),
        deleteUser: async () => { deleted = true; },
      },
      db: {
        bootstrapMainAdmin: async () => { throw new Error('ECONNRESET'); },
        inspectBootstrapState: async () => { throw new Error('DB unreachable'); },
      },
    }),
    /BOOTSTRAP_INCONCLUSIVE/
  );
  assert.equal(deleted, false);
});

test('missing or malformed inspection fields: stops without deleting Auth user', async () => {
  let deleted = false;
  await assert.rejects(
    () => runMainAdminBootstrap({
      email: 'admin@college.edu',
      password: 'StrongPassword!123',
      displayName: 'Main Admin',
      confirmEnv: 'local',
      expectedEnv: 'local',
      authAdmin: {
        createUser: async () => ({ userId: '18000000-0000-0000-0000-000000000088' }),
        deleteUser: async () => { deleted = true; },
      },
      db: {
        bootstrapMainAdmin: async () => { throw new Error('ETIMEDOUT'); },
        inspectBootstrapState: async () => ({
          hasAuditBootstrapped: false,
          hasMainAdminRole: undefined,
          hasProfile: null,
        }),
      },
    }),
    /BOOTSTRAP_PARTIAL_STATE/
  );
  assert.equal(deleted, false);
});
