ALTER TABLE "order_items" ADD COLUMN "split" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "split_from" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "split_note" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "split_images" jsonb DEFAULT '[]'::jsonb NOT NULL;