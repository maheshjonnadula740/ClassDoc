import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { config } from '../config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(__dirname, 'schema.tidb.sql');

if (!config.databaseUrl) {
  console.error('Missing DATABASE_URL in prototype/.env');
  process.exit(1);
}

const adminUrl = config.databaseUrl.replace(/\/classhub$/, '/test');
const conn = await mysql.createConnection({
  uri: adminUrl,
  ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
  multipleStatements: true,
});

const [[ver]] = await conn.query('SELECT VERSION() AS version');
console.log('Connected to TiDB:', ver.version);

await conn.query('CREATE DATABASE IF NOT EXISTS classhub');
await conn.query('USE classhub');

const rawSql = fs.readFileSync(schemaPath, 'utf8');
const statements = rawSql
  .split(';')
  .map((s) => s.replace(/^--.*$/gm, '').trim())
  .filter(Boolean);

for (const stmt of statements) {
  const safeStmt = stmt.replace(/^CREATE TABLE\s+/i, 'CREATE TABLE IF NOT EXISTS ');
  await conn.query(safeStmt);
}

await conn.query(`
  INSERT IGNORE INTO sections (id, slug, name, semester) VALUES
    ('sec-a', 'a', 'CSE (AI & ML) — Section A', 'Sem 5 · 2026'),
    ('sec-b', 'b', 'CSE (AI & ML) — Section B', 'Sem 5 · 2026'),
    ('sec-c', 'c', 'CSE (AI & ML) — Section C', 'Sem 5 · 2026')
`);

const [tables] = await conn.query('SHOW TABLES');
const [sections] = await conn.query('SELECT id, slug, name FROM sections ORDER BY slug');
console.log('Tables ready:', tables.length);
console.log('Sections seeded:', sections.length, sections.map((s) => s.slug).join(', '));

await conn.end();
