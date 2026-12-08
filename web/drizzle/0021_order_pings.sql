CREATE TABLE "order_pings" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"account_id" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_by" text,
	"reply" text,
	"replied_by" text,
	"replied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "order_pings" ADD CONSTRAINT "order_pings_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_pings" ADD CONSTRAINT "order_pings_account_id_ebay_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ebay_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_pings" ADD CONSTRAINT "order_pings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_pings" ADD CONSTRAINT "order_pings_replied_by_users_id_fk" FOREIGN KEY ("replied_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_pings_order_idx" ON "order_pings" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "order_pings_open_idx" ON "order_pings" USING btree ("replied_at");