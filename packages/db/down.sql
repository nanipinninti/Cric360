-- Destructive rollback for a disposable test database only.
BEGIN;
SELECT pg_advisory_xact_lock(360001);
DROP TABLE IF EXISTS tournament_fixtures,tournament_entries,tournaments;
DROP TABLE IF EXISTS quick_squads, quick_codes, quick_scorers, quick_changes, quick_matches;
DROP TABLE requests, audit, applications, guests, roles, events, profiles, sessions, users;
DROP FUNCTION enforce_guest_scope();
DROP TABLE schema_migrations;
COMMIT;
