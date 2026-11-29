-- Chỉ mục tìm kiếm chữ (tìm design theo tên khi đang gõ, thư viện lớn)
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "designs_title_trgm_idx" ON "designs" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "design_items_title_trgm_idx" ON "design_items" USING gin ("title" gin_trgm_ops);
