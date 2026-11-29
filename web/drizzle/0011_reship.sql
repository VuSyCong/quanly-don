ALTER TABLE "fulfillments" ADD COLUMN "kind" text DEFAULT 'ORIGINAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "fulfillments" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "fulfillments" ADD COLUMN "note" text;--> statement-breakpoint
CREATE INDEX "fulfillments_kind_idx" ON "fulfillments" USING btree ("kind");