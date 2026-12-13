CREATE INDEX "ad_spend_day_idx" ON "ad_spend" USING btree ("day");--> statement-breakpoint
CREATE INDEX "design_requests_ref_idx" ON "design_requests" USING btree ("ref_id");--> statement-breakpoint
CREATE INDEX "design_requests_design_idx" ON "design_requests" USING btree ("design_id");--> statement-breakpoint
CREATE INDEX "ebay_accounts_seller_idx" ON "ebay_accounts" USING btree ("seller_id");--> statement-breakpoint
CREATE INDEX "order_items_design_idx" ON "order_items" USING btree ("design_id");--> statement-breakpoint
CREATE INDEX "orders_acc_status_idx" ON "orders" USING btree ("account_id","status");--> statement-breakpoint
CREATE INDEX "orders_ship_by_idx" ON "orders" USING btree ("ship_by_at");