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
COMMIT;
