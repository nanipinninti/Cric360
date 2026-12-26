-- M1 baseline. Use a dedicated database. The version row serializes concurrent bootstraps.
BEGIN;
SELECT pg_advisory_xact_lock(360001);
CREATE TABLE IF NOT EXISTS schema_migrations (
  version integer PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

-- Provider-prefixed subject is the identity key. Email is a mutable attribute.
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject text NOT NULL UNIQUE CHECK (subject ~ '^[a-z]+:.+$'),
  email text NOT NULL,
  name text NOT NULL,
  admin boolean NOT NULL DEFAULT false,
  organizer boolean NOT NULL DEFAULT false,
  suspended boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS profiles (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(data) = 'object'),
  visible boolean NOT NULL DEFAULT false,
  photo bytea,
  photo_id uuid UNIQUE,
  photo_public boolean NOT NULL DEFAULT false,
  CHECK ((photo IS NULL) = (photo_id IS NULL)),
  CHECK (NOT photo_public OR photo IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  owner_id uuid REFERENCES users
);
CREATE TABLE IF NOT EXISTS roles (
  user_id uuid NOT NULL REFERENCES users,
  event_id uuid NOT NULL REFERENCES events,
  role text NOT NULL CHECK (role IN ('organizer','owner','captain','auctioneer','scorer')),
  PRIMARY KEY (user_id,event_id,role)
);
CREATE INDEX IF NOT EXISTS roles_event ON roles(event_id,user_id,role);

-- Store M1 photos on their owner to avoid any cross-event media references.
CREATE TABLE IF NOT EXISTS guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  photo bytea,
  photo_id uuid UNIQUE,
  photo_public boolean NOT NULL DEFAULT false,
  CHECK ((photo IS NULL) = (photo_id IS NULL)),
  CHECK (NOT photo_public OR photo IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS guests_event ON guests(event_id);
CREATE OR REPLACE FUNCTION enforce_guest_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.event_id <> OLD.event_id THEN
    RAISE EXCEPTION 'Guest event is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER guests_keep_scope BEFORE UPDATE OF event_id ON guests
  FOR EACH ROW EXECUTE FUNCTION enforce_guest_scope();

CREATE TABLE IF NOT EXISTS applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users,
  data jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(data) = 'object'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS applications_pending ON applications(user_id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS applications_history ON applications(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES users,
  action text NOT NULL,
  target_id uuid,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_recent ON audit(created_at DESC);
CREATE TABLE IF NOT EXISTS requests (
  user_id uuid NOT NULL REFERENCES users,
  key text NOT NULL,
  digest text NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY (user_id,key)
);
INSERT INTO schema_migrations(version) VALUES (1) ON CONFLICT DO NOTHING;
-- Quick matches are independent of events. Keep guest names in this roster only.
CREATE TABLE IF NOT EXISTS quick_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES users,
  request_key uuid NOT NULL,
  setup jsonb NOT NULL CHECK (jsonb_typeof(setup)='object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, request_key)
);
CREATE INDEX IF NOT EXISTS quick_creator_recent ON quick_matches(creator_id, created_at DESC);

-- Append both deliveries and corrections. Revision orders writes, ball_index identifies
-- the logical delivery, and change_id survives retries from a disconnected device.
CREATE TABLE IF NOT EXISTS quick_changes (
  match_id uuid NOT NULL REFERENCES quick_matches,
  revision integer NOT NULL CHECK (revision > 0),
  change_id uuid NOT NULL,
  actor_id uuid NOT NULL REFERENCES users,
  ball_index integer NOT NULL CHECK (ball_index >= 0 AND ball_index < revision),
  ball jsonb NOT NULL CHECK (jsonb_typeof(ball)='object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (match_id, revision),
  UNIQUE (match_id, change_id)
);
CREATE TABLE IF NOT EXISTS quick_scorers (
  match_id uuid NOT NULL REFERENCES quick_matches,
  user_id uuid NOT NULL REFERENCES users,
  PRIMARY KEY (match_id,user_id)
);
CREATE INDEX IF NOT EXISTS quick_assigned ON quick_scorers(user_id,match_id);
CREATE TABLE IF NOT EXISTS quick_codes (
  match_id uuid PRIMARY KEY REFERENCES quick_matches,
  digest text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts_left smallint NOT NULL DEFAULT 5 CHECK (attempts_left BETWEEN 0 AND 5)
);
INSERT INTO schema_migrations(version) VALUES (2) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS quick_squads (
  owner_id uuid NOT NULL REFERENCES users,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 50),
  team jsonb NOT NULL CHECK (jsonb_typeof(team)='object'),
  PRIMARY KEY(owner_id,name)
);
INSERT INTO schema_migrations(version) VALUES (3) ON CONFLICT DO NOTHING;
-- M3 is additive. Existing events stay independent until explicitly configured.
CREATE TABLE IF NOT EXISTS tournaments (
  event_id uuid PRIMARY KEY REFERENCES events,
  creator_id uuid NOT NULL REFERENCES users,
  request_key uuid NOT NULL,
  format text NOT NULL CHECK (format IN ('league','round-robin','knockout','groups','custom')),
  overs integer NOT NULL CHECK (overs BETWEEN 1 AND 50),
  open boolean NOT NULL DEFAULT true,
  UNIQUE(creator_id,request_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS guests_by_event_id ON guests(event_id,id);
CREATE TABLE IF NOT EXISTS tournament_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES tournaments,
  request_key uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('player','team')),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 50),
  email text NOT NULL CHECK (length(email) BETWEEN 3 AND 254 AND email=lower(trim(email))),
  players jsonb NOT NULL CHECK (jsonb_typeof(players)='array'),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  guest_id uuid UNIQUE,
  CHECK ((kind='player' AND jsonb_array_length(players)=0) OR
         (kind='team' AND jsonb_array_length(players) BETWEEN 2 AND 15)),
  CHECK ((guest_id IS NOT NULL)=(kind='player' AND status='approved')),
  FOREIGN KEY(event_id,guest_id) REFERENCES guests(event_id,id),
  UNIQUE(event_id,request_key),
  UNIQUE(event_id,kind,email),
  UNIQUE(event_id,id,kind,status)
);
CREATE UNIQUE INDEX IF NOT EXISTS approved_team_names ON tournament_entries(event_id,lower(name))
  WHERE kind='team' AND status='approved';
CREATE TABLE IF NOT EXISTS tournament_fixtures (
  quick_id uuid PRIMARY KEY REFERENCES quick_matches,
  event_id uuid NOT NULL REFERENCES tournaments,
  request_key uuid NOT NULL,
  home uuid NOT NULL,
  away uuid NOT NULL CHECK (away<>home),
  starts_at timestamptz NOT NULL,
  stage text NOT NULL CHECK (length(trim(stage)) BETWEEN 1 AND 50),
  knockout boolean NOT NULL,
  team_kind text GENERATED ALWAYS AS ('team'::text) STORED,
  team_status text GENERATED ALWAYS AS ('approved'::text) STORED,
  FOREIGN KEY(event_id,home,team_kind,team_status) REFERENCES tournament_entries(event_id,id,kind,status),
  FOREIGN KEY(event_id,away,team_kind,team_status) REFERENCES tournament_entries(event_id,id,kind,status),
  UNIQUE(event_id,request_key)
);
CREATE INDEX IF NOT EXISTS tournament_schedule ON tournament_fixtures(event_id,starts_at);
INSERT INTO schema_migrations(version) VALUES (4) ON CONFLICT DO NOTHING;

-- Each auction is scoped to one tournament. The service locks that event
-- before validating the expected version and applying a command.
CREATE OR REPLACE FUNCTION valid_auction_bands(bands jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE
  band jsonb;
  previous integer := -1;
BEGIN
  IF jsonb_typeof(bands) <> 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(bands) > 20 THEN RETURN false; END IF;
  FOR band IN SELECT value FROM jsonb_array_elements(bands) LOOP
    IF jsonb_typeof(band->'from') IS DISTINCT FROM 'number'
       OR jsonb_typeof(band->'step') IS DISTINCT FROM 'number'
       OR band->>'from' !~ '^[0-9]{1,9}$'
       OR band->>'step' !~ '^[0-9]{1,9}$' THEN RETURN false; END IF;
    IF (previous = -1 AND (band->>'from')::integer <> 0)
       OR (band->>'from')::integer NOT BETWEEN previous + 1 AND 100000000
       OR (band->>'step')::integer NOT BETWEEN 1 AND 100000000 THEN RETURN false; END IF;
    previous := (band->>'from')::integer;
  END LOOP;
  RETURN previous >= 0;
END $$;

CREATE TABLE IF NOT EXISTS auctions (
  event_id uuid PRIMARY KEY REFERENCES tournaments,
  mode text NOT NULL CHECK (mode IN ('physical','online','hybrid')),
  budget integer NOT NULL CHECK (budget BETWEEN 1 AND 100000000),
  base integer NOT NULL CHECK (base BETWEEN 1 AND budget),
  bands jsonb NOT NULL CHECK (valid_auction_bands(bands)),
  retention boolean NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  finished boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Snapshot membership only. Names and photo permissions stay with M3.
CREATE TABLE IF NOT EXISTS auction_teams (
  event_id uuid NOT NULL REFERENCES auctions,
  team_id uuid NOT NULL,
  balance integer NOT NULL CHECK (balance BETWEEN 0 AND 100000000),
  kind text GENERATED ALWAYS AS ('team'::text) STORED,
  status text GENERATED ALWAYS AS ('approved'::text) STORED,
  PRIMARY KEY(event_id,team_id),
  FOREIGN KEY(event_id,team_id,kind,status) REFERENCES tournament_entries(event_id,id,kind,status)
);
CREATE TABLE IF NOT EXISTS auction_players (
  event_id uuid NOT NULL REFERENCES auctions,
  player_id uuid NOT NULL,
  category text NOT NULL DEFAULT 'Open' CHECK (length(trim(category)) BETWEEN 1 AND 50),
  kind text GENERATED ALWAYS AS ('player'::text) STORED,
  status text GENERATED ALWAYS AS ('approved'::text) STORED,
  PRIMARY KEY(event_id,player_id),
  FOREIGN KEY(event_id,player_id,kind,status) REFERENCES tournament_entries(event_id,id,kind,status)
);

CREATE TABLE IF NOT EXISTS auction_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES auctions,
  role text NOT NULL CHECK (role IN ('owner','auctioneer')),
  team_id uuid,
  digest text NOT NULL UNIQUE CHECK (length(digest)>0),
  expires_at timestamptz NOT NULL,
  user_id uuid REFERENCES users,
  revoked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((role='auctioneer') = (team_id IS NULL)),
  FOREIGN KEY(event_id,team_id) REFERENCES auction_teams
);
-- The null team is the auctioneer slot. A replacement explicitly revokes
-- the prior invitation or assignment, including an expired unclaimed code.
CREATE UNIQUE INDEX IF NOT EXISTS auction_active_slots
  ON auction_grants(event_id,team_id) NULLS NOT DISTINCT WHERE NOT revoked;
CREATE UNIQUE INDEX IF NOT EXISTS auction_active_users
  ON auction_grants(event_id,user_id) WHERE NOT revoked AND user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS auction_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  player_id uuid NOT NULL,
  opened integer NOT NULL CHECK (opened>0),
  closed integer CHECK (closed>opened),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','sold','unsold')),
  team_id uuid,
  amount integer CHECK (amount BETWEEN 1 AND 100000000),
  UNIQUE(event_id,id),
  UNIQUE(event_id,opened),
  CHECK ((closed IS NULL) = (status='open')),
  CHECK ((team_id IS NULL) = (amount IS NULL)),
  CHECK (status='open' OR (status='sold') = (team_id IS NOT NULL)),
  FOREIGN KEY(event_id,player_id) REFERENCES auction_players,
  FOREIGN KEY(event_id,team_id) REFERENCES auction_teams,
  UNIQUE(event_id,id,player_id,team_id,amount,closed)
);
CREATE UNIQUE INDEX IF NOT EXISTS auction_open_lot ON auction_lots(event_id) WHERE status='open';

CREATE TABLE IF NOT EXISTS auction_bids (
  event_id uuid NOT NULL,
  version integer NOT NULL CHECK (version>0),
  lot_id uuid NOT NULL,
  team_id uuid NOT NULL,
  amount integer NOT NULL CHECK (amount BETWEEN 1 AND 100000000),
  actor_id uuid NOT NULL REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(event_id,version),
  FOREIGN KEY(event_id,lot_id) REFERENCES auction_lots(event_id,id),
  FOREIGN KEY(event_id,team_id) REFERENCES auction_teams,
  UNIQUE(event_id,lot_id,amount)
);

-- A non-null lot references the exact winning tuple. A null lot represents
-- a retention. Both occupy the same unique player slot in the final squad.
CREATE TABLE IF NOT EXISTS auction_sales (
  event_id uuid NOT NULL,
  player_id uuid NOT NULL,
  team_id uuid NOT NULL,
  amount integer NOT NULL CHECK (amount BETWEEN 1 AND 100000000),
  version integer NOT NULL CHECK (version>0),
  lot_id uuid,
  actor_id uuid NOT NULL REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(event_id,player_id),
  UNIQUE(event_id,version),
  FOREIGN KEY(event_id,player_id) REFERENCES auction_players,
  FOREIGN KEY(event_id,team_id) REFERENCES auction_teams,
  FOREIGN KEY(event_id,lot_id,player_id,team_id,amount,version)
    REFERENCES auction_lots(event_id,id,player_id,team_id,amount,closed)
);

-- Lock in the order the room reads, so a deploy cannot deadlock with viewers.
LOCK TABLE auction_lots,auction_bids,auction_sales IN ACCESS EXCLUSIVE MODE;
-- An organizer may put a player into a team without a lot, also for nothing.
ALTER TABLE auction_sales ADD COLUMN IF NOT EXISTS assigned boolean NOT NULL DEFAULT false;
-- The version of the correction that took a bid back. The row itself stays.
ALTER TABLE auction_bids ADD COLUMN IF NOT EXISTS voided integer;

-- AFTER INSERT only fires for a new allocation, including on conflict retries.
-- The conditional UPDATE locks the purse and checks the latest committed amount.
CREATE OR REPLACE FUNCTION debit_auction_sale() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.lot_id IS NULL AND NOT NEW.assigned AND NOT (SELECT retention FROM auctions WHERE event_id=NEW.event_id) THEN
    RAISE EXCEPTION 'Retention disabled' USING ERRCODE='23514';
  END IF;
  UPDATE auction_teams SET balance=balance-NEW.amount
    WHERE event_id=NEW.event_id AND team_id=NEW.team_id AND balance>=NEW.amount;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Insufficient auction purse' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER auction_debit AFTER INSERT ON auction_sales
  FOR EACH ROW EXECUTE FUNCTION debit_auction_sale();

-- Taking a player out of a team gives the points back.
CREATE OR REPLACE FUNCTION refund_auction_sale() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE auction_teams SET balance=balance+OLD.amount
    WHERE event_id=OLD.event_id AND team_id=OLD.team_id;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER auction_refund AFTER DELETE ON auction_sales
  FOR EACH ROW EXECUTE FUNCTION refund_auction_sale();

CREATE OR REPLACE FUNCTION check_auction_close() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  leader auction_bids%ROWTYPE;
BEGIN
  SELECT * INTO leader FROM auction_bids WHERE event_id=NEW.event_id AND lot_id=NEW.id AND voided IS NULL
    ORDER BY amount DESC LIMIT 1;
  IF leader.team_id IS DISTINCT FROM NEW.team_id OR leader.amount IS DISTINCT FROM NEW.amount THEN
    RAISE EXCEPTION 'Lot outcome differs from highest bid' USING ERRCODE='23514';
  END IF;
  IF NEW.status='sold' AND NOT EXISTS (
    SELECT 1 FROM auction_sales WHERE event_id=NEW.event_id AND player_id=NEW.player_id AND lot_id=NEW.id
  ) THEN
    RAISE EXCEPTION 'Sold lot requires a settlement' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
-- The application closes a lot then inserts the sale in the same transaction.
DROP TRIGGER IF EXISTS auction_close ON auction_lots;
CREATE CONSTRAINT TRIGGER auction_close AFTER INSERT OR UPDATE ON auction_lots
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.status <> 'open')
  EXECUTE FUNCTION check_auction_close();

CREATE TABLE IF NOT EXISTS auction_receipts (
  event_id uuid NOT NULL REFERENCES auctions,
  user_id uuid NOT NULL REFERENCES users,
  request_key uuid NOT NULL,
  digest text NOT NULL CHECK (length(digest)>0),
  result jsonb NOT NULL CHECK (jsonb_typeof(result)='object'),
  PRIMARY KEY(event_id,user_id,request_key)
);
INSERT INTO schema_migrations(version) VALUES (5) ON CONFLICT DO NOTHING;
COMMIT;

-- Ordered entry IDs for exact fixture replay. The public scorecard keeps its
-- original name snapshot in quick_matches.setup even after a guest is edited.
BEGIN;
SELECT pg_advisory_xact_lock(360001);
ALTER TABLE tournament_fixtures ADD COLUMN IF NOT EXISTS lineups jsonb
  CHECK (lineups IS NULL OR jsonb_typeof(lineups)='object');
INSERT INTO schema_migrations(version) VALUES (6) ON CONFLICT DO NOTHING;
COMMIT;

-- Player statistics are derived from deliveries on read. Store only what replay
-- cannot know: explicit account links, published award weights and overrides.
BEGIN;
SELECT pg_advisory_xact_lock(360001);
ALTER TABLE quick_matches ADD COLUMN IF NOT EXISTS award_rules smallint NOT NULL DEFAULT 1
  CHECK (award_rules > 0);
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS award_rules smallint NOT NULL DEFAULT 1
  CHECK (award_rules > 0);
-- The last version of an auction that was reset. The next one counts on from
-- here, so a late command can never fit an auction it was not meant for.
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS auction_version integer NOT NULL DEFAULT 0
  CHECK (auction_version >= 0);
-- A player shares this code to let a match manager link a lineup place.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS player_code text UNIQUE
  CHECK (length(player_code)=10);
-- Set only when a signed-in player asks for it while registering.
ALTER TABLE tournament_entries ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES users
  CHECK (user_id IS NULL OR kind='player');
CREATE UNIQUE INDEX IF NOT EXISTS entries_by_account ON tournament_entries(event_id,user_id)
  WHERE user_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS match_players (
  match_id uuid NOT NULL REFERENCES quick_matches,
  side smallint NOT NULL CHECK (side IN (0,1)),
  slot smallint NOT NULL CHECK (slot BETWEEN 0 AND 14),
  user_id uuid NOT NULL REFERENCES users,
  PRIMARY KEY(match_id,side,slot),
  UNIQUE(match_id,user_id)
);
CREATE INDEX IF NOT EXISTS matches_by_player ON match_players(user_id,match_id);
-- Append-only organizer decisions. A null player returns to the recommendation.
CREATE TABLE IF NOT EXISTS match_awards (
  match_id uuid NOT NULL REFERENCES quick_matches,
  version integer NOT NULL CHECK (version > 0),
  side smallint CHECK (side IN (0,1)),
  slot smallint CHECK (slot BETWEEN 0 AND 14),
  actor_id uuid NOT NULL REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(match_id,version),
  CHECK ((side IS NULL) = (slot IS NULL))
);
CREATE TABLE IF NOT EXISTS tournament_awards (
  event_id uuid NOT NULL REFERENCES tournaments,
  kind text NOT NULL CHECK (kind IN ('player','batting','bowling','fielding','allRound')),
  version integer NOT NULL CHECK (version > 0),
  player_key text CHECK (length(player_key) BETWEEN 1 AND 200),
  actor_id uuid NOT NULL REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(event_id,kind,version)
);
INSERT INTO schema_migrations(version) VALUES (7) ON CONFLICT DO NOTHING;
COMMIT;

-- Personal updates. Follows and settings belong to one account and are never
-- part of a public response.
BEGIN;
SELECT pg_advisory_xact_lock(360001);
CREATE TABLE IF NOT EXISTS follows (
  user_id uuid NOT NULL REFERENCES users,
  kind text NOT NULL CHECK (kind IN ('event','team','player')),
  target_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,kind,target_id)
);
CREATE INDEX IF NOT EXISTS followers ON follows(target_id,kind,user_id);
CREATE TABLE IF NOT EXISTS notification_settings (
  user_id uuid PRIMARY KEY REFERENCES users,
  matches boolean NOT NULL DEFAULT true,
  auctions boolean NOT NULL DEFAULT true,
  email boolean NOT NULL DEFAULT false
);
-- One row per account and subject. A retry or a changed result reuses it.
CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users,
  key text NOT NULL CHECK (length(key) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN ('match','auction','account')),
  title text NOT NULL,
  body text NOT NULL,
  path text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  UNIQUE(user_id,key)
);
CREATE INDEX IF NOT EXISTS notifications_recent ON notifications(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_by_key ON notifications(key);
-- Written with the update itself, then delivered by a worker. The text is a
-- copy so a later correction cannot change a message that is being sent.
CREATE TABLE IF NOT EXISTS email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES notifications,
  title text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','skipped','failed')),
  attempts integer NOT NULL DEFAULT 0,
  next_at timestamptz NOT NULL DEFAULT now(),
  error text
);
CREATE INDEX IF NOT EXISTS outbox_due ON email_outbox(next_at) WHERE status='pending';
INSERT INTO schema_migrations(version) VALUES (8) ON CONFLICT DO NOTHING;

-- Sharing a photo is a standing choice, so it exists before any photo does and
-- survives a replacement. New profiles start public. Saved choices are kept: a
-- profile that already has a photo keeps the permission its owner gave.
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM schema_migrations WHERE version=9) THEN
    ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_check1;
    ALTER TABLE profiles ALTER COLUMN visible SET DEFAULT true;
    ALTER TABLE profiles ALTER COLUMN photo_public SET DEFAULT true;
    UPDATE profiles SET photo_public=true WHERE photo IS NULL;
    INSERT INTO schema_migrations(version) VALUES (9);
  END IF;
END $$;
-- Logos of a tournament (no team) and of its approved teams.
CREATE TABLE IF NOT EXISTS logos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES tournaments,
  team_id uuid,
  image bytea NOT NULL,
  kind text GENERATED ALWAYS AS ('team'::text) STORED,
  status text GENERATED ALWAYS AS ('approved'::text) STORED,
  UNIQUE NULLS NOT DISTINCT (event_id,team_id),
  FOREIGN KEY(event_id,team_id,kind,status) REFERENCES tournament_entries(event_id,id,kind,status)
);
INSERT INTO schema_migrations(version) VALUES (10) ON CONFLICT DO NOTHING;
-- An image's bytes may live in a bucket instead. Its ID stays here either way,
-- so an ID without bytes means the bucket has them.
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM schema_migrations WHERE version=11) THEN
    ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_check;
    ALTER TABLE guests DROP CONSTRAINT IF EXISTS guests_check;
    ALTER TABLE guests DROP CONSTRAINT IF EXISTS guests_check1;
    ALTER TABLE profiles ADD CONSTRAINT profiles_photo_id CHECK (photo IS NULL OR photo_id IS NOT NULL);
    ALTER TABLE guests ADD CONSTRAINT guests_photo_id CHECK (photo IS NULL OR photo_id IS NOT NULL);
    ALTER TABLE guests ADD CONSTRAINT guests_consent CHECK (NOT photo_public OR photo_id IS NOT NULL);
    ALTER TABLE logos ALTER COLUMN image DROP NOT NULL;
    INSERT INTO schema_migrations(version) VALUES (11);
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS image_trash (id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION discard_photo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO image_trash(id) VALUES (OLD.photo_id) ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION discard_logo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO image_trash(id) VALUES (OLD.id) ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER profiles_replaced AFTER UPDATE OF photo_id ON profiles FOR EACH ROW
  WHEN (OLD.photo_id IS NOT NULL AND OLD.photo IS NULL AND NEW.photo_id IS DISTINCT FROM OLD.photo_id)
  EXECUTE FUNCTION discard_photo();
CREATE OR REPLACE TRIGGER profiles_removed AFTER DELETE ON profiles FOR EACH ROW
  WHEN (OLD.photo_id IS NOT NULL AND OLD.photo IS NULL) EXECUTE FUNCTION discard_photo();
CREATE OR REPLACE TRIGGER guests_replaced AFTER UPDATE OF photo_id ON guests FOR EACH ROW
  WHEN (OLD.photo_id IS NOT NULL AND OLD.photo IS NULL AND NEW.photo_id IS DISTINCT FROM OLD.photo_id)
  EXECUTE FUNCTION discard_photo();
CREATE OR REPLACE TRIGGER guests_removed AFTER DELETE ON guests FOR EACH ROW
  WHEN (OLD.photo_id IS NOT NULL AND OLD.photo IS NULL) EXECUTE FUNCTION discard_photo();
CREATE OR REPLACE TRIGGER logos_removed AFTER DELETE ON logos FOR EACH ROW
  WHEN (OLD.image IS NULL) EXECUTE FUNCTION discard_logo();
CREATE INDEX IF NOT EXISTS outbox_notification ON email_outbox(notification_id);

-- An organizer adds people without knowing their email. A team can join before
-- its players are known. A match still needs two on each side.
DO $$
DECLARE
  old text;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM schema_migrations WHERE version=12) THEN
    ALTER TABLE tournament_entries ALTER COLUMN email DROP NOT NULL;
    FOR old IN SELECT conname FROM pg_constraint WHERE conrelid='tournament_entries'::regclass
      AND contype='c' AND pg_get_constraintdef(oid) LIKE '%jsonb_array_length%' LOOP
      EXECUTE format('ALTER TABLE tournament_entries DROP CONSTRAINT %I',old);
    END LOOP;
    ALTER TABLE tournament_entries ADD CONSTRAINT entries_roster
      CHECK (jsonb_array_length(players) <= CASE kind WHEN 'team' THEN 15 ELSE 0 END);
    -- Someone whose entry was rejected can correct it and enter again.
    ALTER TABLE tournament_entries DROP CONSTRAINT IF EXISTS tournament_entries_event_id_kind_email_key;
    CREATE UNIQUE INDEX entries_by_email ON tournament_entries(event_id,kind,email) WHERE status<>'rejected';
    DROP INDEX IF EXISTS entries_by_account;
    CREATE UNIQUE INDEX entries_by_account ON tournament_entries(event_id,user_id)
      WHERE user_id IS NOT NULL AND status<>'rejected';
    INSERT INTO schema_migrations(version) VALUES (12);
  END IF;
END $$;

-- Who registered, so they see their own entry and an approved player shows the
-- photo they made public. user_id still means a wish to count statistics.
ALTER TABLE tournament_entries ADD COLUMN IF NOT EXISTS account_id uuid REFERENCES users;
CREATE INDEX IF NOT EXISTS entries_by_owner ON tournament_entries(event_id,account_id) WHERE account_id IS NOT NULL;
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM schema_migrations WHERE version=13) THEN
    -- Earlier entries kept only an email that anyone could type. Accept it as
    -- the account's own only if one account has it and the name agrees.
    UPDATE tournament_entries e SET account_id=COALESCE(e.user_id,
      (SELECT (array_agg(u.id))[1] FROM users u LEFT JOIN profiles p ON p.user_id=u.id
       WHERE lower(trim(u.email))=e.email HAVING count(*)=1
         AND bool_or(lower(trim(e.name)) IN (lower(trim(u.name)),lower(trim(p.data->>'name'))))));
    INSERT INTO schema_migrations(version) VALUES (13);
  END IF;
END $$;

-- Player categories belong to the tournament, so they exist before an auction.
-- Setting up the auction copies the names, and they stay fixed there.
CREATE TABLE IF NOT EXISTS tournament_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES tournaments,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 50)
);
CREATE UNIQUE INDEX IF NOT EXISTS category_names ON tournament_categories(event_id,lower(name));
ALTER TABLE tournament_entries ADD COLUMN IF NOT EXISTS category_id uuid
  REFERENCES tournament_categories ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS entries_by_category ON tournament_entries(category_id) WHERE category_id IS NOT NULL;
INSERT INTO schema_migrations(version) VALUES (14) ON CONFLICT DO NOTHING;

-- What an organizer or auctioneer put right. Together with lots and bids it is
-- the history of the room.
CREATE TABLE IF NOT EXISTS auction_changes (
  event_id uuid NOT NULL REFERENCES auctions,
  version integer NOT NULL CHECK (version>0),
  action text NOT NULL CHECK (action IN ('undo','correct','assign','release')),
  player_id uuid NOT NULL,
  team_id uuid,
  amount integer CHECK (amount BETWEEN 0 AND 100000000),
  actor_id uuid NOT NULL REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(event_id,version),
  FOREIGN KEY(event_id,player_id) REFERENCES auction_players,
  FOREIGN KEY(event_id,team_id) REFERENCES auction_teams
);
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM schema_migrations WHERE version=15) THEN
    ALTER TABLE auction_sales DROP CONSTRAINT IF EXISTS auction_sales_amount_check;
    ALTER TABLE auction_sales ADD CONSTRAINT auction_sales_amount_check
      CHECK (amount BETWEEN 0 AND 100000000 AND (amount>0 OR assigned)),
      ADD CONSTRAINT auction_sales_assigned CHECK (NOT assigned OR lot_id IS NULL);
    -- A bid taken back no longer occupies its amount.
    ALTER TABLE auction_bids DROP CONSTRAINT IF EXISTS auction_bids_event_id_lot_id_amount_key;
    CREATE UNIQUE INDEX auction_bid_amounts ON auction_bids(event_id,lot_id,amount) WHERE voided IS NULL;
    INSERT INTO schema_migrations(version) VALUES (15);
  END IF;
END $$;

-- Captain, vice-captain and wicketkeeper of a team: an entry's ID after an
-- auction, or a name from the team's own list.
ALTER TABLE tournament_entries ADD COLUMN IF NOT EXISTS leaders jsonb NOT NULL DEFAULT '{}'
  CONSTRAINT entries_leaders CHECK (jsonb_typeof(leaders)='object' AND (kind='team' OR leaders='{}'));
INSERT INTO schema_migrations(version) VALUES (16) ON CONFLICT DO NOTHING;

-- The organizer names the match whose winner is the champion.
ALTER TABLE tournament_fixtures ADD COLUMN IF NOT EXISTS final boolean NOT NULL DEFAULT false
  CONSTRAINT fixtures_final CHECK (knockout OR NOT final);
CREATE UNIQUE INDEX IF NOT EXISTS tournament_final ON tournament_fixtures(event_id) WHERE final;
INSERT INTO schema_migrations(version) VALUES (17) ON CONFLICT DO NOTHING;

-- How someone plays is separate from the set they are auctioned in. Sets have an
-- order, and a running auction keeps its own in one list: [{"name","base"}].
-- Empty means nobody arranged them, as in every auction before this.
ALTER TABLE tournament_entries ADD COLUMN IF NOT EXISTS playing_role text
  CONSTRAINT entries_playing_role CHECK (playing_role IS NULL OR (kind='player'
    AND playing_role IN ('Batter','Bowler','All-rounder','Wicketkeeper-batter')));
COMMIT;

-- One table at a time. Whoever reads a room holds its auction and then waits for
-- the entries, so locking both here would stop a deploy during an auction.
BEGIN;
SELECT pg_advisory_xact_lock(360001);
ALTER TABLE tournament_categories ADD COLUMN IF NOT EXISTS position integer;
COMMIT;
BEGIN;
SELECT pg_advisory_xact_lock(360001);
ALTER TABLE auctions ADD COLUMN IF NOT EXISTS sets jsonb NOT NULL DEFAULT '[]'
  CONSTRAINT auctions_sets CHECK (jsonb_typeof(sets)='array');
INSERT INTO schema_migrations(version) VALUES (18) ON CONFLICT DO NOTHING;
COMMIT;
