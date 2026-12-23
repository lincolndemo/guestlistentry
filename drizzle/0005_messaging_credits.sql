CREATE TABLE IF NOT EXISTS beta_messaging_credits (
 request_id TEXT PRIMARY KEY,
 event_id TEXT NOT NULL REFERENCES events(id),
 cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 10000),
 granted_at TEXT NOT NULL,
 granted_by TEXT NOT NULL REFERENCES accounts(id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS beta_messaging_credits_event ON beta_messaging_credits(event_id);
