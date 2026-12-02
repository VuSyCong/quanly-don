CREATE TABLE "ad_campaign_days" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"day" text NOT NULL,
	"campaign_key" text NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"budget" integer,
	"listings" integer,
	"impressions" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"sold" integer DEFAULT 0 NOT NULL,
	"sales" integer DEFAULT 0 NOT NULL,
	"fees" integer DEFAULT 0 NOT NULL,
	"limited" boolean DEFAULT false NOT NULL,
	"spread_days" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ad_campaign_days" ADD CONSTRAINT "ad_campaign_days_account_id_ebay_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ebay_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ad_campaign_days_key" ON "ad_campaign_days" USING btree ("account_id","day","campaign_key");