CREATE TABLE events (id TEXT PRIMARY KEY, title TEXT NOT NULL, event_date TEXT NOT NULL, location TEXT NOT NULL, owner_hash TEXT NOT NULL UNIQUE, closed INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE ushers (id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id), label TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, revoked INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE guests (id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id), name TEXT NOT NULL, name_key TEXT NOT NULL, category TEXT NOT NULL, table_no TEXT NOT NULL, companions INTEGER NOT NULL DEFAULT 0, pass TEXT UNIQUE NOT NULL, state TEXT NOT NULL DEFAULT 'approved', arrived_at TEXT, arrived_by TEXT, party_size INTEGER, UNIQUE(event_id,name_key));
--> statement-breakpoint
CREATE INDEX guests_event_state ON guests(event_id,state,arrived_at);
