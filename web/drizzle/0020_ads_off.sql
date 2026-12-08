ALTER TABLE "ebay_accounts" ADD COLUMN "ads_off" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ebay_accounts" ADD COLUMN "ads_from" text;