-- An edition becomes immutable once its draft pointer is advanced.
-- Compute its size once per save, so catalog reads do not scan questions.
ALTER TABLE editions ADD COLUMN question_count INTEGER NOT NULL DEFAULT 0;

UPDATE editions SET question_count = (
  SELECT count(*) FROM questions q
  WHERE q.bank = editions.bank AND q.rev = editions.rev
);

CREATE TRIGGER record_edition_size AFTER UPDATE OF draft ON question_banks
BEGIN
  UPDATE editions SET question_count = (
    SELECT count(*) FROM questions WHERE bank = NEW.id AND rev = NEW.draft
  ) WHERE bank = NEW.id AND rev = NEW.draft;
END;
