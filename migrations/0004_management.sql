ALTER TABLE question_banks ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE question_banks ADD COLUMN create_digest TEXT;
ALTER TABLE editions ADD COLUMN released INTEGER NOT NULL DEFAULT 0;
UPDATE editions SET released=1 WHERE (bank,rev) IN (SELECT id,published FROM question_banks);
CREATE TRIGGER keep_publication AFTER UPDATE OF published ON question_banks WHEN NEW.published IS NOT NULL BEGIN
  UPDATE editions SET released=1 WHERE bank=NEW.id AND rev=NEW.published;
END;
CREATE TRIGGER guard_archived BEFORE INSERT ON editions WHEN (SELECT archived FROM question_banks WHERE id=NEW.bank)<>0 BEGIN
  SELECT RAISE(ABORT,'revision conflict');
END;
CREATE TABLE admin_events(id INTEGER PRIMARY KEY,actor TEXT NOT NULL,target TEXT NOT NULL,action TEXT NOT NULL,result TEXT NOT NULL,created_at INTEGER NOT NULL DEFAULT(unixepoch()));
