-- ClassHub TiDB Cloud Least-Privilege Roles & Grants
-- Run as your TiDB Cloud Admin/Root user AFTER applying 001_schema.sql.
-- Replace placeholder passwords before executing, and store the runtime
-- `classhub_app` credentials in .env / server-only secrets (never commit real passwords).
--
-- Note: On TiDB Cloud Serverless, user names are prefixed with your cluster's
-- tenant prefix (e.g. '2abcXYZ.classhub_app'@'%' and '2abcXYZ.classhub_migrator'@'%').

-- 1. Migration / DDL / Bootstrap Role
CREATE USER IF NOT EXISTS 'classhub_migrator'@'%' IDENTIFIED BY '<CHANGE_ME_MIGRATOR_PASSWORD>';
GRANT ALL PRIVILEGES ON classhub.* TO 'classhub_migrator'@'%';

-- 2. Runtime Application Role (minimal DML; audit tables are append-only)
CREATE USER IF NOT EXISTS 'classhub_app'@'%' IDENTIFIED BY '<CHANGE_ME_APP_PASSWORD>';

-- Grant standard DML on all application tables
GRANT SELECT, INSERT, UPDATE, DELETE ON classhub.* TO 'classhub_app'@'%';

-- Restrict append-only audit & event tables (no UPDATE or DELETE for runtime app)
REVOKE UPDATE, DELETE ON classhub.audit_logs FROM 'classhub_app'@'%';
REVOKE UPDATE, DELETE ON classhub.submission_events FROM 'classhub_app'@'%';

FLUSH PRIVILEGES;
