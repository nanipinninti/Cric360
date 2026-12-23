-- M2 rollback only. Discards all Quick Cricket data, preserving M1.
BEGIN;
SELECT pg_advisory_xact_lock(360001);
DROP TABLE IF EXISTS quick_squads, quick_codes, quick_scorers, quick_changes, quick_matches;
DELETE FROM schema_migrations WHERE version IN (2,3);
COMMIT;
