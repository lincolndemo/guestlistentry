CREATE TABLE IF NOT EXISTS email_batches(
 id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id),count INTEGER NOT NULL CHECK(count BETWEEN 1 AND 25),
 status TEXT NOT NULL CHECK(status IN ('reserved','accepted','needs_review')),created TEXT NOT NULL,updated TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS email_batch_items(
 event_id TEXT NOT NULL REFERENCES events(id),guest_id TEXT NOT NULL,batch_id TEXT NOT NULL REFERENCES email_batches(id),
 PRIMARY KEY(event_id,guest_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS email_batches_day ON email_batches(created);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS enforce_email_batch_limits BEFORE INSERT ON email_batches BEGIN
 SELECT CASE WHEN NEW.count+(SELECT COALESCE(SUM(count),0) FROM email_batches WHERE event_id=NEW.event_id)>
 (SELECT CASE plan WHEN 'free' THEN 25 WHEN 'essential' THEN 150 WHEN 'plus' THEN 500 WHEN 'pro' THEN 2000 WHEN 'max' THEN 5000 ELSE 0 END FROM events WHERE id=NEW.event_id) THEN RAISE(ABORT,'Event email allowance exhausted') END;
 SELECT CASE WHEN NEW.count+(SELECT COALESCE(SUM(count),0) FROM email_batches WHERE SUBSTR(created,1,10)=SUBSTR(NEW.created,1,10))>300 THEN RAISE(ABORT,'Daily email limit reached') END;
END;
