import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENV_PATH = path.join(__dirname, '.env');

// Minimal zero-dependency .env loader (does not overwrite existing process.env)
if (fs.existsSync(ENV_PATH)) {
  const lines = fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) process.env[key] = val;
  }
}

export const config = {
  port: Number(process.env.PORT || 3030),
  supabaseUrl: (process.env.SUPABASE_URL || '').replace(/\/+$/, ''),
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '',
  oauthProviders: (process.env.SUPABASE_OAUTH_PROVIDERS || 'google,github')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  allowedEmailDomain: (process.env.ALLOWED_EMAIL_DOMAIN || 'vvitu.ac.in').toLowerCase().replace(/^@/, ''),
  demoMode: process.env.DEMO_MODE === 'true',
  dbDriver: (process.env.DB_DRIVER || 'sqlite').toLowerCase(),
  databaseUrl: process.env.DATABASE_URL || '',
  r2: {
    accountId: process.env.R2_ACCOUNT_ID || '',
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
    bucket: process.env.R2_BUCKET || 'classhub-files',
  },
  cdnBaseUrl: (process.env.CDN_BASE_URL || '').replace(/\/+$/, ''),
};

export function isSupabaseAuthEnabled() {
  return Boolean(config.supabaseUrl && config.supabaseAnonKey);
}

export function isR2Enabled() {
  return Boolean(
    config.r2.accountId && config.r2.accessKeyId && config.r2.secretAccessKey && config.r2.bucket
  );
}

export function publicStackStatus() {
  return {
    auth: isSupabaseAuthEnabled() ? 'supabase' : 'local-demo',
    allowed_email_domain: config.allowedEmailDomain,
    demo_mode: config.demoMode,
    oauth_providers: isSupabaseAuthEnabled() ? config.oauthProviders : [],
    db: config.databaseUrl ? config.dbDriver : 'sqlite',
    storage: isR2Enabled()
      ? 'cloudflare-r2'
      : isSupabaseAuthEnabled()
        ? 'supabase-storage'
        : 'url-links',
    cdn: config.cdnBaseUrl
      ? 'configured'
      : isSupabaseAuthEnabled()
        ? 'supabase-cdn'
        : 'not-set',
    cms: 'sqlite-pages',
  };
}
