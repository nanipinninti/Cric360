-- Disposable test databases only. Preserve tournaments, registrations and match data.
BEGIN;
SELECT pg_advisory_xact_lock(360001);
ALTER TABLE tournament_fixtures DROP COLUMN IF EXISTS lineups;
DELETE FROM schema_migrations WHERE version=6;
DROP TABLE IF EXISTS auction_changes,auction_receipts,auction_sales,auction_bids,auction_lots,
  auction_grants,auction_players,auction_teams,auctions;
DROP FUNCTION IF EXISTS debit_auction_sale(),refund_auction_sale(),check_auction_close(),valid_auction_bands(jsonb);
DELETE FROM schema_migrations WHERE version IN (5,15);
COMMIT;
