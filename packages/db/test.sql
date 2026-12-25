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

-- Auction invariants independent of HTTP validation.
DO $$
DECLARE
  actor uuid := '00000000-0000-4000-8000-000000000002';
  marina uuid := '00000000-0000-4000-8000-000000000005';
  city uuid := '00000000-0000-4000-8000-000000000006';
  club uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  candidate uuid := gen_random_uuid();
  second_player uuid := gen_random_uuid();
  lot uuid;
  key uuid := gen_random_uuid();
BEGIN
  INSERT INTO tournaments(event_id,creator_id,request_key,format,overs)
    VALUES(marina,actor,gen_random_uuid(),'league',1),(city,actor,gen_random_uuid(),'league',1);
  INSERT INTO tournament_entries(id,event_id,request_key,kind,name,email,players,status)
    VALUES (club,marina,gen_random_uuid(),'team','Club','team@example.invalid','["A","B"]','approved'),
           (outsider,city,gen_random_uuid(),'team','City','team@example.invalid','["A","B"]','approved');
  INSERT INTO guests(event_id,name) VALUES (marina,'Reserve');
  INSERT INTO tournament_entries(id,event_id,request_key,kind,name,email,players,status,guest_id)
    SELECT CASE name WHEN 'Reserve' THEN second_player ELSE candidate END,marina,gen_random_uuid(),
      'player',name,lower(name)||'@example.invalid','[]','approved',id FROM guests WHERE event_id=marina;
  INSERT INTO auctions(event_id,mode,budget,base,bands,retention)
    VALUES (marina,'hybrid',100,40,'[{"from":0,"step":5},{"from":50,"step":10}]',true);
  BEGIN
    UPDATE auctions SET bands='[{"from":0,"step":5},{"from":0,"step":10}]' WHERE event_id=marina;
    RAISE EXCEPTION 'overlapping increments accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO auction_teams(event_id,team_id,balance) VALUES(marina,club,100);
  BEGIN
    INSERT INTO auction_teams(event_id,team_id,balance) VALUES(marina,outsider,100);
    RAISE EXCEPTION 'wrong event team accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO auction_players(event_id,player_id) VALUES(marina,club);
    RAISE EXCEPTION 'team accepted in player pool';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  INSERT INTO auction_players(event_id,player_id) VALUES(marina,candidate),(marina,second_player);
  INSERT INTO auction_grants(event_id,role,team_id,digest,user_id,expires_at)
    VALUES(marina,'owner',club,'test-owner',actor,now()+interval '1 hour');
  BEGIN
    INSERT INTO auction_grants(event_id,role,digest,user_id,expires_at)
      VALUES(marina,'auctioneer','test-second',actor,now()+interval '1 hour');
    RAISE EXCEPTION 'two active assignments accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  INSERT INTO auction_receipts(event_id,user_id,request_key,digest,result)
    VALUES(marina,actor,key,'test','{"version":1}');
  BEGIN
    INSERT INTO auction_receipts(event_id,user_id,request_key,digest,result)
      VALUES(marina,actor,key,'different','{"version":2}');
    RAISE EXCEPTION 'duplicate request accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  INSERT INTO auction_lots(event_id,player_id,opened) VALUES(marina,candidate,2) RETURNING id INTO lot;
  BEGIN
    INSERT INTO auction_lots(event_id,player_id,opened) VALUES(marina,second_player,3);
    RAISE EXCEPTION 'second open lot accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  UPDATE auction_lots SET status='unsold', closed=3 WHERE id=lot;
  INSERT INTO auction_lots(event_id,player_id,opened) VALUES(marina,candidate,4) RETURNING id INTO lot;
  INSERT INTO auction_bids(event_id,version,lot_id,team_id,amount,actor_id)
    VALUES(marina,5,lot,club,40,actor);
  BEGIN
    INSERT INTO auction_bids(event_id,version,lot_id,team_id,amount,actor_id)
      VALUES(marina,6,lot,club,40,actor);
    RAISE EXCEPTION 'duplicate bid amount accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    UPDATE auction_lots SET status='sold',team_id=club,amount=40,closed=6 WHERE id=lot;
    SET CONSTRAINTS auction_close IMMEDIATE;
    RAISE EXCEPTION 'sale without allocation accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE auction_lots SET status='sold',team_id=club,amount=40,closed=6 WHERE id=lot;
  BEGIN
    INSERT INTO auction_sales(event_id,player_id,team_id,amount,version,lot_id,actor_id)
      VALUES(marina,candidate,club,41,6,lot,actor);
    RAISE EXCEPTION 'wrong settlement amount accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  INSERT INTO auction_sales(event_id,player_id,team_id,amount,version,lot_id,actor_id)
    VALUES(marina,candidate,club,40,6,lot,actor);
  SET CONSTRAINTS auction_close IMMEDIATE;
  INSERT INTO auction_sales(event_id,player_id,team_id,amount,version,lot_id,actor_id)
    VALUES(marina,candidate,club,40,6,lot,actor) ON CONFLICT DO NOTHING;
  BEGIN
    INSERT INTO auction_sales(event_id,player_id,team_id,amount,version,actor_id)
      VALUES(marina,second_player,club,61,7,actor);
    RAISE EXCEPTION 'overspend accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF (SELECT balance FROM auction_teams WHERE event_id=marina AND team_id=club) <> 60 THEN
    RAISE EXCEPTION 'purse changed on retry or rejection';
  END IF;
  INSERT INTO auction_sales(event_id,player_id,team_id,amount,version,actor_id)
    VALUES(marina,second_player,club,60,7,actor);
  IF (SELECT balance FROM auction_teams WHERE event_id=marina AND team_id=club) <> 0 THEN
    RAISE EXCEPTION 'retention did not use exact remaining purse';
  END IF;
END $$;
ROLLBACK;
