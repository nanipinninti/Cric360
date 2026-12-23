-- Run after seed.sql in a fresh disposable database with ON_ERROR_STOP.
BEGIN;
DO $$
DECLARE
  player uuid := '00000000-0000-4000-8000-000000000002';
  match uuid;
  command uuid := gen_random_uuid();
  marina uuid := '00000000-0000-4000-8000-000000000005';
  city uuid := '00000000-0000-4000-8000-000000000006';
BEGIN
  BEGIN
    INSERT INTO users(subject,name,email) VALUES ('demo:player','Test','test@example.invalid');
    RAISE EXCEPTION 'duplicate subject accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  INSERT INTO quick_matches(creator_id,request_key,setup) VALUES(player,command,'{}') RETURNING id INTO match;
  BEGIN
    INSERT INTO quick_matches(creator_id,request_key,setup) VALUES(player,command,'{}');
    RAISE EXCEPTION 'duplicate match creation accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  INSERT INTO quick_changes(match_id,revision,change_id,actor_id,ball_index,ball)
    VALUES(match,1,command,player,0,'{}');
  BEGIN
    INSERT INTO quick_changes(match_id,revision,change_id,actor_id,ball_index,ball)
      VALUES(match,2,command,player,0,'{}');
    RAISE EXCEPTION 'duplicate delivery accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO quick_changes(match_id,revision,change_id,actor_id,ball_index,ball)
      VALUES(match,1,gen_random_uuid(),player,0,'{}');
    RAISE EXCEPTION 'duplicate revision accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO quick_changes(match_id,revision,change_id,actor_id,ball_index,ball)
      VALUES(match,2,gen_random_uuid(),player,2,'{}');
    RAISE EXCEPTION 'delivery index ahead of history accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO roles VALUES (player,marina,'captain');
  BEGIN
    INSERT INTO roles VALUES (player,marina,'captain');
    RAISE EXCEPTION 'duplicate role accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO roles VALUES (player,city,'admin');
    RAISE EXCEPTION 'platform grant in event scope accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO applications(user_id) VALUES (player);
  BEGIN
    INSERT INTO applications(user_id) VALUES (player);
    RAISE EXCEPTION 'duplicate pending application accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  UPDATE guests SET photo=decode('ff','hex'), photo_id=gen_random_uuid() WHERE event_id=marina;
  IF NOT FOUND THEN RAISE EXCEPTION 'missing fixture'; END IF;
  BEGIN
    UPDATE guests SET event_id=city WHERE event_id=marina;
    RAISE EXCEPTION 'cross-event guest photo transfer accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO guests(event_id,name,photo_public) VALUES (city,'Test',true);
    RAISE EXCEPTION 'missing photo marked public';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
INSERT INTO users(subject,name,email)
SELECT 'fixture:'||n,'Test',n||'@example.invalid' FROM generate_series(1,5000) n;
INSERT INTO roles(user_id,event_id,role)
SELECT id,'00000000-0000-4000-8000-000000000005','scorer'
FROM users WHERE subject LIKE 'fixture:%';
ANALYZE roles;
EXPLAIN (ANALYZE, BUFFERS)
SELECT 1 FROM roles WHERE user_id='00000000-0000-4000-8000-000000000002'
AND event_id='00000000-0000-4000-8000-000000000005' AND role='captain';
ROLLBACK;
