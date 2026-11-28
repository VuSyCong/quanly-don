ALTER TYPE "public"."role" ADD VALUE 'DESIGNER';--> statement-breakpoint
ALTER TABLE "design_files" ADD COLUMN "checks" jsonb;--> statement-breakpoint
ALTER TABLE "designs" ADD COLUMN "reject_reason" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "ship_by_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "hold_reason" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "prev_status" "order_status";--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "ebay_cancel" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cancel_ack" boolean DEFAULT false NOT NULL;