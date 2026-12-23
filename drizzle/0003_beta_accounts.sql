CREATE TABLE accounts(
 id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,name TEXT NOT NULL,password_hash TEXT NOT NULL,salt TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('admin','organizer')),created TEXT NOT NULL,last_active TEXT NOT NULL,
 suspended INTEGER NOT NULL DEFAULT 0,verified INTEGER NOT NULL DEFAULT 1,invite_id TEXT UNIQUE,session_version INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE UNIQUE INDEX accounts_single_admin ON accounts(role) WHERE role='admin';
--> statement-breakpoint
CREATE TABLE beta_invites(id TEXT PRIMARY KEY,email TEXT NOT NULL,token_hash TEXT NOT NULL UNIQUE,plan TEXT NOT NULL,expires TEXT NOT NULL,used TEXT,created TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE account_sessions(token_hash TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES accounts(id),version INTEGER NOT NULL,expires TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX account_sessions_account ON account_sessions(account_id);
--> statement-breakpoint
CREATE TABLE beta_credits(id TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES accounts(id),plan TEXT NOT NULL,created TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX beta_credits_account ON beta_credits(account_id,plan);
--> statement-breakpoint
CREATE TABLE account_resets(id TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES accounts(id),token_hash TEXT NOT NULL UNIQUE,expires TEXT NOT NULL,used TEXT);
--> statement-breakpoint
CREATE TABLE beta_feedback(id TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES accounts(id),category TEXT NOT NULL,message TEXT NOT NULL,created TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE beta_audit(id TEXT PRIMARY KEY,account_id TEXT,action TEXT NOT NULL,created TEXT NOT NULL,event_id TEXT);
--> statement-breakpoint
CREATE INDEX beta_audit_created ON beta_audit(created);
--> statement-breakpoint
CREATE TABLE beta_rates(bucket TEXT PRIMARY KEY,window TEXT NOT NULL,hits INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX beta_rates_window ON beta_rates(window);
--> statement-breakpoint
ALTER TABLE events ADD COLUMN account_id TEXT REFERENCES accounts(id);
--> statement-breakpoint
ALTER TABLE events ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
DROP INDEX events_private_pilot_free;
--> statement-breakpoint
CREATE UNIQUE INDEX events_free_per_account ON events(account_id) WHERE plan='free' AND demo=0 AND account_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX events_account ON events(account_id,deleted);
--> statement-breakpoint
CREATE TRIGGER consume_beta_invite AFTER INSERT ON accounts WHEN NEW.invite_id IS NOT NULL BEGIN
 UPDATE beta_invites SET used=NEW.created WHERE id=NEW.invite_id;
 INSERT INTO beta_credits(id,account_id,plan,created) SELECT NEW.invite_id,NEW.id,plan,NEW.created FROM beta_invites WHERE id=NEW.invite_id AND plan!='free';
END;
--> statement-breakpoint
CREATE TRIGGER invalidate_reset_codes AFTER UPDATE OF password_hash ON accounts BEGIN
 UPDATE account_resets SET used=NEW.last_active WHERE account_id=NEW.id AND used IS NULL;
 DELETE FROM account_sessions WHERE account_id=NEW.id;
END;
