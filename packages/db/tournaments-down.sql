-- Disposable test databases only. Preserve M1 guests, roles and M2 match history.
BEGIN;
SELECT pg_advisory_xact_lock(360001);
DROP TABLE IF EXISTS tournament_fixtures,tournament_entries,tournament_categories,tournaments;
DROP INDEX IF EXISTS guests_by_event_id;
DELETE FROM schema_migrations WHERE version IN (4,12,13,14);
COMMIT;
