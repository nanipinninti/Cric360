-- Disposable test databases only. Preserve matches, tournaments and statistics.
BEGIN;
SELECT pg_advisory_xact_lock(360001);
DROP TABLE IF EXISTS email_outbox,notifications,notification_settings,follows;
DELETE FROM schema_migrations WHERE version=8;
COMMIT;
