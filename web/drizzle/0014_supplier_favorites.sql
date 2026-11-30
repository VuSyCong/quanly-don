ALTER TABLE "product_types" ADD COLUMN "favorite" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "product_types" ADD COLUMN "config" jsonb;--> statement-breakpoint
UPDATE "product_types" SET "favorite" = true WHERE "is_default" = true;
