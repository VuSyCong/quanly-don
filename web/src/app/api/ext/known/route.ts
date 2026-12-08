import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { LATE_DAYS, lateOrders } from "@/lib/late";
import { db, schema } from "@/lib/db";
import { applyEbayCancel } from "@/lib/hold";
import { accountFromRequest, checkPageAccount, corsHeaders, json, touchAccount } from "@/lib/extkey";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

const bodySchema = z.object({
  pageAccount: z.string().optional(),
  orderIds: z.array(z.string().max(40)).max(500),
  // Trạng thái huỷ tiện ích đọc được trên trang All orders
  cancels: z.record(z.string().max(40), z.enum(["REQUESTED", "CANCELED"])).optional(),
  // Tracking tiện ích đọc được trên từng đơn eBay: các số đang hiện + còn nút "Add tracking" hay không
  tracking: z.record(z.string().max(40), z.object({ numbers: z.array(z.string().max(60)).max(10), addButton: z.boolean() })).optional(),
});

const norm = (t: string) => t.toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * "Đã add lên eBay" chỉ khi số tracking của web đã nằm trên đơn eBay.
 * Đơn đang "Đã add" mà eBay chưa có tracking (còn nút Add tracking) → về "Có tracking".
 */
async function applyTracking(accountId: string, tracking: Record<string, { numbers: string[]; addButton: boolean }>) {
  const ids = Object.keys(tracking);
  if (!ids.length) return;
  const rows = await db.query.orders.findMany({
    where: and(eq(schema.orders.accountId, accountId), inArray(schema.orders.ebayOrderId, ids)),
    columns: { id: true, ebayOrderId: true, status: true, ebayTracking: true },
    with: { fulfillments: { columns: { trackingNumber: true, active: true } } },
  });
  for (const o of rows) {
    const t = tracking[o.ebayOrderId];
    const ebayNums = t.numbers.map(norm).filter((x) => x.length >= 8);
    const webNums = o.fulfillments.filter((f) => f.active && f.trackingNumber).map((f) => norm(f.trackingNumber!));
    const ebayText = ebayNums.length ? ebayNums.join(", ") : null;
    const patch: { status?: "ADDED" | "TRACKED"; ebayTracking?: string | null } = {};
    if (ebayText !== (o.ebayTracking ?? null)) patch.ebayTracking = ebayText;
    const match = ebayNums.some((n) => webNums.includes(n));
    if (match && o.status === "TRACKED") patch.status = "ADDED";
    if (!ebayNums.length && t.addButton && o.status === "ADDED" && webNums.length) patch.status = "TRACKED";
    if (Object.keys(patch).length) {
      await db.update(schema.orders).set(patch).where(eq(schema.orders.id, o.id));
      if (patch.status)
        await db.insert(schema.activityLogs).values({ action: patch.status === "ADDED" ? "ebay_tracking_seen" : "ebay_tracking_missing", target: o.id, detail: { ebay: ebayText } });
    }
  }
}

/**
 * Trang All orders: tiện ích gửi danh sách mã đơn đang hiển thị,
 * web trả về những đơn đã có (kèm trạng thái) để tiện ích gắn nhãn "cần get" cho phần còn lại.
 */
export async function POST(req: Request) {
  const account = await accountFromRequest(req);
  if (!account) return json({ error: "Khoá không đúng hoặc acc đã bị khoá." }, 401);
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Dữ liệu không hợp lệ." }, 400);
  const { pageAccount, orderIds, cancels, tracking } = parsed.data;
  const wrongAcc = await checkPageAccount(account, pageAccount);
  if (wrongAcc) return json({ error: wrongAcc, mismatch: true }, 409);

  for (const [id, state] of Object.entries(cancels ?? {})) await applyEbayCancel(account.id, id, state);
  if (tracking) await applyTracking(account.id, tracking);

  const rows =
    orderIds.length === 0
      ? []
      : await db
          .select({
            ebayOrderId: schema.orders.ebayOrderId,
            status: schema.orders.status,
            holdReason: schema.orders.holdReason,
            ebayTracking: schema.orders.ebayTracking,
            tracking: schema.fulfillments.trackingNumber,
            carrier: schema.fulfillments.carrier,
          })
          .from(schema.orders)
          .leftJoin(
            schema.fulfillments,
            and(eq(schema.fulfillments.orderId, schema.orders.id), eq(schema.fulfillments.active, true), eq(schema.fulfillments.kind, "ORIGINAL")),
          )
          .where(and(eq(schema.orders.accountId, account.id), inArray(schema.orders.ebayOrderId, orderIds)));
  await touchAccount(account.id);
  const known: Record<string, { status: string; tracking?: string; carrier?: string; hold?: string; mismatch?: string }> = {};
  for (const o of rows) {
    const k = (known[o.ebayOrderId] ??= { status: o.status, hold: o.holdReason ?? undefined });
    if (o.tracking) Object.assign(k, { tracking: o.tracking, carrier: o.carrier ?? undefined });
    // eBay đang có số tracking khác số của web
    if (o.tracking && o.ebayTracking && !o.ebayTracking.split(", ").includes(norm(o.tracking))) k.mismatch = o.ebayTracking;
  }
  // Đơn đặt quá 4 ngày chưa có tracking trên eBay (cả acc, không chỉ các đơn đang hiện trên trang)
  const late = await lateOrders([account.id], { limit: 200 });
  const lateMap: Record<string, { days: number; kind: string; ping?: "open" | "replied"; reply?: string }> = {};
  for (const o of late)
    lateMap[o.ebayOrderId] = {
      days: o.days,
      kind: o.kind,
      ping: o.ping ? (o.ping.repliedAt ? "replied" : "open") : undefined,
      reply: o.ping?.reply ?? undefined,
    };
  return json({ known, late: lateMap, lateDays: LATE_DAYS });
}
