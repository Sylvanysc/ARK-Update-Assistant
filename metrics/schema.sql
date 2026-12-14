CREATE TABLE IF NOT EXISTS totals (
  id INTEGER PRIMARY KEY CHECK (id=1),
  total INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL,
  daily INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO totals(id,updated) VALUES(1,unixepoch());
CREATE TABLE IF NOT EXISTS events (digest TEXT PRIMARY KEY, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS events_created ON events(created);
CREATE TRIGGER IF NOT EXISTS count_success AFTER INSERT ON events
BEGIN
  UPDATE totals SET total=total+1,
    daily=CASE WHEN updated/86400=NEW.created/86400 THEN daily+1 ELSE 1 END,
    updated=NEW.created WHERE id=1;
END;
