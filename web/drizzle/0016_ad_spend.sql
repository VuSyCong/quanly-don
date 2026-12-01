CREATE TABLE "ad_spend" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"day" text NOT NULL,
	"priority_fee" integer DEFAULT 0 NOT NULL,
	"offsite_fee" integer DEFAULT 0 NOT NULL,
	"ad_sales" integer DEFAULT 0 NOT NULL,
	"budget" integer,
	"spread_days" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ad_spend" ADD CONSTRAINT "ad_spend_account_id_ebay_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ebay_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ad_spend_acc_day" ON "ad_spend" USING btree ("account_id","day");