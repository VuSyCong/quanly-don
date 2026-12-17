CREATE TABLE "account_funds" (
	"account_id" text PRIMARY KEY NOT NULL,
	"total" numeric(12, 2),
	"available" numeric(12, 2),
	"processing" numeric(12, 2),
	"on_hold" numeric(12, 2),
	"schedule" text,
	"currency" text DEFAULT 'USD' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account_funds" ADD CONSTRAINT "account_funds_account_id_ebay_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ebay_accounts"("id") ON DELETE cascade ON UPDATE no action;