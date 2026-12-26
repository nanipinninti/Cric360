-- Destructive rollback for a disposable test database only.
BEGIN;
SELECT pg_advisory_xact_lock(360001);
DROP TABLE IF EXISTS logos,image_trash;
DROP TABLE IF EXISTS email_outbox,notifications,notification_settings,follows;
DROP TABLE IF EXISTS tournament_awards,match_awards,match_players;
DROP TABLE IF EXISTS auction_changes,auction_receipts,auction_sales,auction_bids,auction_lots,
  auction_grants,auction_players,auction_teams,auctions;
DROP FUNCTION IF EXISTS debit_auction_sale(),refund_auction_sale(),check_auction_close(),valid_auction_bands(jsonb);
DROP TABLE IF EXISTS tournament_fixtures,tournament_entries,tournament_categories,tournaments;
DROP TABLE IF EXISTS quick_squads, quick_codes, quick_scorers, quick_changes, quick_matches;
DROP TABLE requests, audit, applications, guests, roles, events, profiles, sessions, users;
DROP FUNCTION enforce_guest_scope();
DROP FUNCTION IF EXISTS discard_photo(),discard_logo();
DROP TABLE schema_migrations;
COMMIT;
