ALTER TABLE "messages" ADD COLUMN "body_search" text GENERATED ALWAYS AS (ar_normalize("messages"."body")) STORED;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "fired_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "direct_key" text;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_reply_to_id_messages_id_fk" FOREIGN KEY ("reply_to_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messages_body_trgm" ON "messages" USING gin ("body_search" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "rooms_one_for_announcements" ON "rooms" USING btree ("kind") WHERE "rooms"."kind" = 'announcements';--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_direct_key_unique" UNIQUE("direct_key");--> statement-breakpoint
-- A customer's talk lives in one room, from the first day to the last, whichever code creates the customer.
CREATE FUNCTION open_customer_room() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO rooms (kind, customer_id) VALUES ('customer', NEW.id) ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER customers_open_room AFTER INSERT ON customers
FOR EACH ROW EXECUTE FUNCTION open_customer_room();
--> statement-breakpoint
-- BR-15: whoever holds a slot is in the room. Whoever gave their last slot away keeps reading, and no longer writes.
CREATE FUNCTION room_follows_owners() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    UPDATE room_members m SET read_only = true
    FROM rooms r
    WHERE r.id = m.room_id AND r.customer_id = OLD.customer_id AND m.user_id = OLD.user_id
      AND NOT EXISTS (
        SELECT 1 FROM customer_owners o WHERE o.customer_id = OLD.customer_id AND o.user_id = OLD.user_id
      );
  END IF;
  IF TG_OP <> 'DELETE' THEN
    -- What was said before they came is there to read, but it is not "new" to them.
    INSERT INTO room_members (room_id, user_id, last_read_at)
    SELECT r.id, NEW.user_id, now() FROM rooms r WHERE r.customer_id = NEW.customer_id
    ON CONFLICT (room_id, user_id) DO UPDATE SET read_only = false;
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER customer_owners_room AFTER INSERT OR UPDATE OR DELETE ON customer_owners
FOR EACH ROW EXECUTE FUNCTION room_follows_owners();
--> statement-breakpoint
INSERT INTO rooms (kind, customer_id) SELECT 'customer', id FROM customers ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO room_members (room_id, user_id, last_read_at)
SELECT DISTINCT r.id, o.user_id, now() FROM customer_owners o JOIN rooms r ON r.customer_id = o.customer_id
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO rooms (kind) VALUES ('announcements') ON CONFLICT DO NOTHING;
