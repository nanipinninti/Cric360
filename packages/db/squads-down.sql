-- Disposable test databases only. Preserve all recorded matches and changes.
BEGIN;
SELECT pg_advisory_xact_lock(360001);
DROP TABLE IF EXISTS quick_squads;
DELETE FROM schema_migrations WHERE version=3;
COMMIT;
