CREATE TYPE "public"."design_status" AS ENUM('CHECKING', 'ACTIVE', 'REJECTED', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."match_type" AS ENUM('EXACT', 'POSSIBLE', 'CONFIRMED', 'ORDER', 'NONE');--> statement-breakpoint
CREATE TABLE "design_files" (
	"id" text PRIMARY KEY NOT NULL,
	"design_id" text NOT NULL,
	"position" text DEFAULT 'FRONT' NOT NULL,
	"file_name" text NOT NULL,
	"storage_path" text NOT NULL,
	"preview_path" text,
	"mime" text,
	"size_bytes" integer,
	"width" integer,
	"height" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "design_items" (
	"item_id" text PRIMARY KEY NOT NULL,
	"design_id" text NOT NULL,
	"title" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "designs" (
	"id" text PRIMARY KEY NOT NULL,
	"code" integer GENERATED ALWAYS AS IDENTITY (sequence name "designs_code_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"title" text NOT NULL,
	"note" text,
	"status" "design_status" DEFAULT 'ACTIVE' NOT NULL,
	"for_order_id" text,
	"created_by" text,
	"checked_by" text,
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "design_id" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "match_type" "match_type" DEFAULT 'NONE' NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "match_score" integer;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "rejected_design_ids" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "design_files" ADD CONSTRAINT "design_files_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_items" ADD CONSTRAINT "design_items_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_for_order_id_orders_id_fk" FOREIGN KEY ("for_order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_checked_by_users_id_fk" FOREIGN KEY ("checked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "design_files_design_idx" ON "design_files" USING btree ("design_id");--> statement-breakpoint
CREATE INDEX "design_items_design_idx" ON "design_items" USING btree ("design_id");--> statement-breakpoint
CREATE INDEX "designs_status_idx" ON "designs" USING btree ("status");--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_items_match_idx" ON "order_items" USING btree ("match_type");