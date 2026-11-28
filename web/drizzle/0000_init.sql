CREATE TYPE "public"."order_status" AS ENUM('NEW', 'NO_DESIGN', 'DESIGNING', 'CHECKING', 'READY', 'DRAFTED', 'PRODUCING', 'TRACKED', 'ADDED', 'DONE', 'ON_HOLD', 'FAILED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('ADMIN', 'SUBADMIN', 'SELLER', 'FULFILL');--> statement-breakpoint
CREATE TABLE "activity_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"action" text NOT NULL,
	"target" text,
	"detail" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ebay_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"note" text,
	"seller_id" text NOT NULL,
	"key_hash" text NOT NULL,
	"key_last4" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ebay_accounts_name_unique" UNIQUE("name"),
	CONSTRAINT "ebay_accounts_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "fulfill_assignments" (
	"fulfill_id" text NOT NULL,
	"seller_id" text NOT NULL,
	CONSTRAINT "fulfill_assignments_fulfill_id_seller_id_pk" PRIMARY KEY("fulfill_id","seller_id")
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"item_id" text NOT NULL,
	"transaction_id" text,
	"variation_id" text,
	"title" text NOT NULL,
	"image_url" text,
	"variation" text,
	"quantity" integer DEFAULT 1 NOT NULL,
	"price" numeric(12, 2)
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" text PRIMARY KEY NOT NULL,
	"ebay_order_id" text NOT NULL,
	"account_id" text NOT NULL,
	"sales_record" text,
	"sold_date" text,
	"paid_date" text,
	"ship_by" text,
	"buyer_name" text,
	"buyer_username" text,
	"ship_name" text,
	"address1" text,
	"address2" text,
	"city" text,
	"state" text,
	"postal_code" text,
	"country" text,
	"phone" text,
	"shipping_service" text,
	"order_total" numeric(12, 2),
	"earnings" numeric(12, 2),
	"currency" text,
	"buyer_note" text,
	"personalized" boolean DEFAULT false NOT NULL,
	"personalization_text" text,
	"status" "order_status" DEFAULT 'NEW' NOT NULL,
	"priority" boolean DEFAULT false NOT NULL,
	"raw" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_ebay_order_id_unique" UNIQUE("ebay_order_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" "role" NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ebay_accounts" ADD CONSTRAINT "ebay_accounts_seller_id_users_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfill_assignments" ADD CONSTRAINT "fulfill_assignments_fulfill_id_users_id_fk" FOREIGN KEY ("fulfill_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfill_assignments" ADD CONSTRAINT "fulfill_assignments_seller_id_users_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_account_id_ebay_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ebay_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_logs_created_idx" ON "activity_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "order_items_order_idx" ON "order_items" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "order_items_item_idx" ON "order_items" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "orders_account_created_idx" ON "orders" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_status_idx" ON "orders" USING btree ("status");