ALTER TABLE "order_items" ADD COLUMN "image_shared" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "image_note" text;--> statement-breakpoint
UPDATE "order_items" SET "image_note" = 'Ảnh có thể đã bị bỏ do bản cũ coi là ảnh dùng chung · get lại đơn bằng tiện ích để lấy ảnh' WHERE "image_url" IS NULL;
