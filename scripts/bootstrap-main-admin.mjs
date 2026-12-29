import { execFileSync } from 'node:child_process';

/**
 * Bootstrap the one-time Main Admin account with ambiguous-commit recovery.
 * Never deletes an Auth user blindly on DB timeout/error; reconnects and verifies
 * admin.bootstrapped + main_admin user_role + profiles before deciding.
 */
export async function runMainAdminBootstrap({
  email,
  password,
  displayName,
  confirmEnv,
  expectedEnv,
  authAdmin,
  db,
}) {
  if (!confirmEnv || confirmEnv !== expectedEnv) {
    throw new Error(`Environment confirmation mismatch: expected --confirm-env=${expectedEnv}`);
  }
  if (!email || !password || !displayName) {
    throw new Error('email, password, and displayName are required');
  }

  const { userId } = await authAdmin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { classhub_flow: 'main_admin_bootstrap' },
  });

  try {
    await db.bootstrapMainAdmin(userId, displayName);
    return { status: 'bootstrapped', userId, recoveredFromAmbiguousCommit: false };
  } catch (bootstrapError) {
    // Ambiguous commit: reconnect and inspect DB truth before any destructive cleanup
    let state;
    try {
      state = await db.inspectBootstrapState(userId);
    } catch (inspectError) {
      throw new Error(
        `BOOTSTRAP_INCONCLUSIVE: Failed to verify DB state for auth user ${userId}. Leaving Auth user intact for manual recovery. Cause: ${inspectError.message}`
      );
    }

    if (
      state?.hasAuditBootstrapped === true &&
      state?.hasMainAdminRole === true &&
      state?.hasProfile === true
    ) {
      return { status: 'bootstrapped', userId, recoveredFromAmbiguousCommit: true };
    }

    if (
      state?.hasAuditBootstrapped === false &&
      state?.hasMainAdminRole === false &&
      state?.hasProfile === false
    ) {
      await authAdmin.deleteUser(userId);
      throw new Error(`Bootstrap DB transaction did not commit; cleaned up Auth user ${userId}. Cause: ${bootstrapError.message}`);
    }

    throw new Error(
      `BOOTSTRAP_PARTIAL_STATE: Partial or malformed DB state detected for auth user ${userId} (audit=${String(state?.hasAuditBootstrapped)}, role=${String(state?.hasMainAdminRole)}, profile=${String(state?.hasProfile)}). Stopping for manual operational recovery.`
    );
  }
}

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const eqIdx = token.indexOf('=');
    if (eqIdx !== -1) {
      args[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      args[token.slice(2)] = argv[i + 1];
      i += 1;
    } else {
      args[token.slice(2)] = 'true';
    }
  }
  return args;
}

function parseStrictPgBool(token) {
  if (token === 't' || token === 'true') return true;
  if (token === 'f' || token === 'false') return false;
  return undefined;
}

function createSupabaseAuthAdminClient(supabaseUrl, serviceRoleKey) {
  const baseUrl = supabaseUrl.replace(/\/+$/, '');
  const headers = {
    'Content-Type': 'application/json',
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
  };

  return {
    async createUser({ email, password, email_confirm, app_metadata }) {
      const res = await fetch(`${baseUrl}/auth/v1/admin/users`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ email, password, email_confirm, app_metadata }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.id) {
        throw new Error(`Auth Admin createUser failed (${res.status}): ${body?.msg || body?.message || 'unknown error'}`);
      }
      return { userId: body.id };
    },
    async deleteUser(userId) {
      const res = await fetch(`${baseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Auth Admin deleteUser failed (${res.status}): ${body}`);
      }
    },
  };
}

function createPsqlBootstrapDbClient(databaseUrl) {
  return {
    async bootstrapMainAdmin(userId, displayName) {
      execFileSync(
        'psql',
        [
          databaseUrl,
          '-v',
          'ON_ERROR_STOP=1',
          '-Atq',
          '-v',
          `user_id=${userId}`,
          '-v',
          `display_name=${displayName}`,
        ],
        {
          input:
            "BEGIN;\nSET LOCAL ROLE classhub_bootstrap;\nSELECT public.bootstrap_main_admin(:'user_id'::uuid, :'display_name');\nCOMMIT;\n",
          encoding: 'utf8',
          stdio: ['pipe', 'pipe', 'pipe'],
        }
      );
    },
    async inspectBootstrapState(userId) {
      const stdout = execFileSync(
        'psql',
        [databaseUrl, '-v', 'ON_ERROR_STOP=1', '-Atq', '-v', `user_id=${userId}`],
        {
          input: [
            "SELECT",
            "  EXISTS (SELECT 1 FROM public.audit_logs WHERE action = 'admin.bootstrapped' AND actor_id = :'user_id'::uuid),",
            "  EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = :'user_id'::uuid AND role = 'main_admin'),",
            "  EXISTS (SELECT 1 FROM public.profiles WHERE id = :'user_id'::uuid);",
          ].join('\n'),
          encoding: 'utf8',
          stdio: ['pipe', 'pipe', 'pipe'],
        }
      ).trim();

      const parts = stdout.split('|');
      if (parts.length !== 3) {
        throw new Error(`Unexpected inspectBootstrapState output: ${stdout}`);
      }
      return {
        hasAuditBootstrapped: parseStrictPgBool(parts[0]),
        hasMainAdminRole: parseStrictPgBool(parts[1]),
        hasProfile: parseStrictPgBool(parts[2]),
      };
    },
  };
}

// CLI entrypoint (when invoked directly)
if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}`) {
  const args = parseCliArgs(process.argv.slice(2));
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const databaseUrl = process.env.DATABASE_URL;

  if (!supabaseUrl || !serviceRoleKey || !databaseUrl) {
    console.error('Missing required environment variables: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL');
    process.exit(1);
  }

  const expectedEnv = args['expected-env'] || process.env.CLASSHUB_EXPECTED_ENV || 'local';
  const confirmEnv = args['confirm-env'];
  const email = args.email || process.env.CLASSHUB_BOOTSTRAP_EMAIL;
  const password = args.password || process.env.CLASSHUB_BOOTSTRAP_PASSWORD;
  const displayName = args['display-name'] || process.env.CLASSHUB_BOOTSTRAP_NAME;

  try {
    const result = await runMainAdminBootstrap({
      email,
      password,
      displayName,
      confirmEnv,
      expectedEnv,
      authAdmin: createSupabaseAuthAdminClient(supabaseUrl, serviceRoleKey),
      db: createPsqlBootstrapDbClient(databaseUrl),
    });
    console.log(JSON.stringify(result));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
