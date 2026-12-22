-- Synthetic fixture identities. Running this again preserves local edits.
BEGIN;
INSERT INTO users(id,subject,email,name,admin,organizer,suspended)
SELECT ('00000000-0000-4000-8000-00000000000'||n)::uuid, 'demo:'||kind,
       kind||'@example.invalid', label, n=1, n=7, n=4
FROM (VALUES (1,'admin','Maya Das'),(2,'player','Arun Rao'),
             (3,'organizer','Kiran Roy'),(4,'suspended','Ari Shah'),
             (7,'other','Sana Ali')) AS fixtures(n,kind,label)
ON CONFLICT DO NOTHING;
INSERT INTO events(id,name,owner_id) VALUES
  ('00000000-0000-4000-8000-000000000005','Marina Cup',NULL),
  ('00000000-0000-4000-8000-000000000006','City League','00000000-0000-4000-8000-000000000007')
ON CONFLICT DO NOTHING;
INSERT INTO roles(user_id,event_id,role) VALUES
  ('00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000006','scorer'),
  ('00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000006','organizer')
ON CONFLICT DO NOTHING;
INSERT INTO guests(id,event_id,name) VALUES
  ('00000000-0000-4000-8000-000000000008','00000000-0000-4000-8000-000000000005','Neel Sen'),
  ('00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000006','Dev Kumar')
ON CONFLICT DO NOTHING;
COMMIT;
