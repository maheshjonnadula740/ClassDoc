#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import mysql from 'mysql2/promise';

const TABLES = [
  'academic_terms',
  'departments',
  'sections',
  'profiles',
  'students',
  'student_section_enrollments',
  'user_roles',
  'role_permissions',
  'user_permission_overrides',
  'allowed_roll_numbers',
  'audit_logs',
  'faculty_profiles',
  'section_branding',
  'subjects',
  'subject_offerings',
  'faculty_subject_assignments',
  'syllabus_versions',
  'modules',
  'materials',
  'material_section_targets',
  'announcements',
  'announcement_section_targets',
  'assignments',
  'assignment_section_targets',
  'assignment_questions',
  'assignment_question_keys',
  'submissions',
  'submission_answers',
  'submission_grades',
  'submission_answer_grades',
  'submission_events',
  'timetable_versions',
  'timetable_entries',
  'timetable_files',
  'timetable_requests',
  'personal_timetable_entries',
  'notifications',
  'notification_outbox',
  'device_tokens',
  'user_notification_preferences',
  '_internal_timetable_sync_tokens',
  'auth_rate_limits',
  'auth_reconciliation_queue',
  'auth_cleanup_fences',
  'faculty_invitations',
  'approved_institutional_domains',
];

function getPgCount(databaseUrl, table) {
  const sql = `SELECT count(*)::bigint FROM public.${table};`;
  if (databaseUrl) {
    return Number(
      execFileSync('psql', [databaseUrl, '-Atq', '-c', sql], { encoding: 'utf8' }).trim()
    );
  }
  return Number(
    execFileSync(
      'docker',
      ['exec', '-i', 'supabase_db_classhub', 'psql', '-U', 'postgres', '-d', 'postgres', '-Atq'],
      { input: sql, encoding: 'utf8' }
    ).trim()
  );
}

async function main() {
  const host = process.env.TIDB_HOST;
  const port = Number(process.env.TIDB_PORT || 4000);
  const user = process.env.TIDB_USER;
  const password = process.env.TIDB_PASSWORD;
  const database = process.env.TIDB_DATABASE || 'classhub';
  const sslCaPath = process.env.TIDB_SSL_CA;
  const databaseUrl = process.env.DATABASE_URL;

  if (!host || !user || !password) {
    console.error('Missing TIDB_HOST, TIDB_USER, or TIDB_PASSWORD.');
    process.exit(1);
  }

  const ssl = {
    rejectUnauthorized: true,
    ...(sslCaPath ? { ca: fs.readFileSync(sslCaPath, 'utf8') } : {}),
  };

  const conn = await mysql.createConnection({ host, port, user, password, database, ssl });
  let mismatches = 0;

  try {
    console.log(`Comparing ${TABLES.length} tables (Postgres -> TiDB ${database})...`);
    for (const table of TABLES) {
      const pgCount = getPgCount(databaseUrl, table);
      const [rows] = await conn.query(`SELECT COUNT(*) AS cnt FROM \`${table}\``);
      const tidbCount = Number(rows[0].cnt);
      const ok = pgCount === tidbCount;
      if (!ok) mismatches += 1;
      console.log(`${ok ? 'OK  ' : 'DIFF'} ${table.padEnd(32)} pg=${pgCount} tidb=${tidbCount}`);
    }
  } finally {
    await conn.end();
  }

  if (mismatches > 0) {
    console.error(`\nFound ${mismatches} table count mismatch(es).`);
    process.exit(1);
  }
  console.log('\nAll 46 tables match.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
