ALTER TABLE guests ADD COLUMN phone TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE guests ADD COLUMN email TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE guests ADD COLUMN preferred_channel TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE guests ADD COLUMN invitation_status TEXT NOT NULL DEFAULT 'not_shared';
--> statement-breakpoint
ALTER TABLE guests ADD COLUMN invitation_channel TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE guests ADD COLUMN invitation_at TEXT;
