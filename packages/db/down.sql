-- Destructive rollback for a disposable M1 database only.
BEGIN;
SELECT pg_advisory_xact_lock(360001);
DROP TABLE requests, audit, applications, guests, roles, events, profiles, sessions, users;
DROP FUNCTION enforce_guest_scope();
DROP TABLE schema_migrations;
COMMIT;
