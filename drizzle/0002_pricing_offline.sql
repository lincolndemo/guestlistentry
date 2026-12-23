-- Existing pilot events remain fully functional. The new free entitlement is
-- scoped to this owner-private deployment until verified organizer accounts
-- and payment provider webhooks are integrated.
ALTER TABLE events ADD COLUMN plan TEXT NOT NULL DEFAULT 'legacy';
--> statement-breakpoint
ALTER TABLE events ADD COLUMN demo INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE UNIQUE INDEX events_private_pilot_free ON events(plan) WHERE plan='free' AND demo=0;
--> statement-breakpoint
ALTER TABLE guests ADD COLUMN last_operation TEXT;
--> statement-breakpoint
CREATE TABLE checkin_operations (
 event_id TEXT NOT NULL REFERENCES events(id),
 operation_id TEXT NOT NULL,
 guest_id TEXT NOT NULL REFERENCES guests(id),
 party_size INTEGER NOT NULL,
 occurred_at TEXT NOT NULL,
 PRIMARY KEY(event_id,operation_id)
);
--> statement-breakpoint
CREATE TRIGGER record_checkin_operation
AFTER UPDATE OF arrived_at ON guests
WHEN OLD.arrived_at IS NULL AND NEW.arrived_at IS NOT NULL AND NEW.last_operation IS NOT NULL
BEGIN
 INSERT INTO checkin_operations(event_id,operation_id,guest_id,party_size,occurred_at)
 VALUES(NEW.event_id,NEW.last_operation,NEW.id,NEW.party_size,NEW.arrived_at);
END;
