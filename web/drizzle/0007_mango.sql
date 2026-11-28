ALTER TABLE "product_types" ADD COLUMN "external_product_id" text;--> statement-breakpoint
ALTER TABLE "product_types" ADD COLUMN "production_line_id" text;--> statement-breakpoint
ALTER TABLE "product_types" ADD COLUMN "facility" text;--> statement-breakpoint
ALTER TABLE "product_types" ADD COLUMN "shipping_method" text;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "sku" text;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "external_variant_id" text;