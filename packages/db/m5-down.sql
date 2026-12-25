-- Disposable test databases only. Preserve matches, deliveries and tournaments.
BEGIN;
SELECT pg_advisory_xact_lock(360001);
DROP TABLE IF EXISTS tournament_awards,match_awards,match_players;
DROP INDEX IF EXISTS entries_by_account;
ALTER TABLE tournament_entries DROP COLUMN IF EXISTS user_id;
ALTER TABLE profiles DROP COLUMN IF EXISTS player_code;
ALTER TABLE tournaments DROP COLUMN IF EXISTS award_rules;
ALTER TABLE quick_matches DROP COLUMN IF EXISTS award_rules;
DELETE FROM schema_migrations WHERE version=7;
COMMIT;
