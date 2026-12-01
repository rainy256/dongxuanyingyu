ALTER TABLE learning ADD COLUMN seq INTEGER NOT NULL DEFAULT 0;
UPDATE learning SET seq=rowid;
CREATE INDEX learning_changes ON learning(user_id,seq);
CREATE INDEX learning_last_seq ON learning(seq DESC);
CREATE TRIGGER learning_insert_seq AFTER INSERT ON learning BEGIN
 UPDATE learning SET seq=(SELECT coalesce(max(seq),0)+1 FROM learning) WHERE rowid=NEW.rowid;
END;
CREATE TRIGGER learning_update_seq AFTER UPDATE OF value,stamp ON learning BEGIN
 UPDATE learning SET seq=(SELECT coalesce(max(seq),0)+1 FROM learning) WHERE rowid=NEW.rowid;
END;
