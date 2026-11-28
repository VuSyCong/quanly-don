CREATE TABLE "design_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"supplier" text DEFAULT 'PINK' NOT NULL,
	"ref_id" text,
	"task_id" text,
	"status" text,
	"item_id" text,
	"title" text NOT NULL,
	"design_type" text,
	"personalized" boolean DEFAULT false NOT NULL,
	"for_order_id" text,
	"design_id" text,
	"amount" numeric(10, 2),
	"error" text,
	"created_by" text,
	"last_sync_at" timestamp with time zone,
	"raw" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "design_requests_ref_id_unique" UNIQUE("ref_id")
);
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "design_request_id" text;--> statement-breakpoint
ALTER TABLE "design_requests" ADD CONSTRAINT "design_requests_for_order_id_orders_id_fk" FOREIGN KEY ("for_order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_requests" ADD CONSTRAINT "design_requests_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_requests" ADD CONSTRAINT "design_requests_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "design_requests_status_idx" ON "design_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "design_requests_item_idx" ON "design_requests" USING btree ("item_id");--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_design_request_id_design_requests_id_fk" FOREIGN KEY ("design_request_id") REFERENCES "public"."design_requests"("id") ON DELETE set null ON UPDATE no action;