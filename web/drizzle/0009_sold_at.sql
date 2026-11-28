ALTER TABLE "orders" ADD COLUMN "sold_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "orders_sold_at_idx" ON "orders" USING btree ("sold_at");