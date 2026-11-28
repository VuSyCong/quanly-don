import { timingSafeEqual } from "node:crypto";
import { and, eq, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getMangoSettings } from "@/lib/settings";
import { applyMangoUpdate } from "@/lib/fulfill";

/**
 * Mango gọi vào khi đơn đổi trạng thái (order.status) hoặc có tracking (order.shipment).
 * Mango chưa có chữ ký webhook, nên địa chỉ chứa mã bí mật riêng để chặn gọi giả.
 */
export async function POST(req: Request, { params }: { params: Promise<{ secret: string }> }) {
  const { secret } = await params;
  const s = await getMangoSettings();
  const want = s.webhookSecret ?? "";
  if (!want || secret.length !== want.length || !timingSafeEqual(Buffer.from(secret), Buffer.from(want)))
    return Response.json({ error: "unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => null)) as {
    event?: string;
    order_id?: string;
    order_fulfill_id?: string;
    current_status?: string;
    tracking_number?: string;
    carrier?: string;
    tracking_status?: string;
  } | null;
  if (!b?.order_id && !b?.order_fulfill_id) return Response.json({ error: "bad payload" }, { status: 400 });
  const ids = [b.order_id, b.order_fulfill_id].filter(Boolean) as string[];
  const { fulfillments } = schema;
  const rows = await db
    .select({ id: fulfillments.id })
    .from(fulfillments)
    .where(
      and(
        eq(fulfillments.supplier, "MANGO"),
        eq(fulfillments.active, true),
        or(...ids.map((id) => or(eq(fulfillments.externalId, id), sql`${fulfillments.raw}->>'mangoOrderId' = ${id}`))),
      ),
    );
  for (const r of rows)
    await applyMangoUpdate(r.id, {
      status: b.event === "order.status" ? b.current_status : undefined,
      tracking: b.tracking_number || undefined,
      carrier: b.carrier || undefined,
    });
  return Response.json({ ok: true, updated: rows.length });
}
