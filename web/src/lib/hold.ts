// Tạm giữ / huỷ đơn: seller tự giữ, hoặc tiện ích báo khách yêu cầu huỷ / đơn đã huỷ trên eBay.
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "./db";
import type { OrderStatus } from "@/db/schema";
import { PRE_PRODUCTION, matchOrder } from "./matching";
import { logActivity } from "./auth";
import { getPrintifySettings } from "./settings";
import { cancelOrder } from "./printify";
import { cancelOrder as cancelMango } from "./mango";

const { orders, fulfillments } = schema;
const FINAL: OrderStatus[] = ["CANCELLED", "ADDED", "DONE"];
export const CANCEL_REQUEST_REASON = "Khách yêu cầu huỷ trên eBay";

export async function holdOrder(orderId: string, reason: string, userId: string | null) {
  const o = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  if (!o || FINAL.includes(o.status)) return false;
  await db
    .update(orders)
    .set({ status: "ON_HOLD", prevStatus: o.status === "ON_HOLD" ? o.prevStatus : o.status, holdReason: reason })
    .where(eq(orders.id, orderId));
  await logActivity(userId, "order_hold", orderId, { reason });
  return true;
}

/** Bỏ tạm giữ: trả về trạng thái trước đó rồi tính lại design nếu còn ở giai đoạn design. */
export async function releaseHold(orderId: string, userId: string | null, opts?: { ackCancel?: boolean }) {
  const o = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  if (!o) return false;
  const back: OrderStatus = o.prevStatus && o.prevStatus !== "ON_HOLD" ? o.prevStatus : "NO_DESIGN";
  await db
    .update(orders)
    .set({
      status: o.status === "ON_HOLD" ? back : o.status,
      holdReason: null,
      prevStatus: null,
      ...(opts?.ackCancel ? { cancelAck: true, ebayCancel: null } : {}),
    })
    .where(eq(orders.id, orderId));
  if (PRE_PRODUCTION.includes(back)) await matchOrder(orderId);
  await logActivity(userId, opts?.ackCancel ? "order_keep_after_cancel_request" : "order_release", orderId);
  return true;
}

/** Tiện ích đọc được trạng thái huỷ trên trang All orders. */
export async function applyEbayCancel(accountId: string, ebayOrderId: string, state: "REQUESTED" | "CANCELED") {
  const o = await db.query.orders.findFirst({
    where: and(eq(orders.ebayOrderId, ebayOrderId), eq(orders.accountId, accountId)),
  });
  if (!o) return;
  if (state === "REQUESTED") {
    if (o.cancelAck || o.ebayCancel === "REQUESTED" || FINAL.includes(o.status)) return;
    await db
      .update(orders)
      .set({
        ebayCancel: "REQUESTED",
        status: "ON_HOLD",
        prevStatus: o.status === "ON_HOLD" ? o.prevStatus : o.status,
        holdReason: CANCEL_REQUEST_REASON,
      })
      .where(eq(orders.id, o.id));
    await logActivity(null, "ebay_cancel_requested", o.id);
  } else {
    if (o.status === "CANCELLED") return;
    await db
      .update(orders)
      .set({ ebayCancel: "CANCELED", status: "CANCELLED", holdReason: null, prevStatus: o.status })
      .where(eq(orders.id, o.id));
    await logActivity(null, "ebay_canceled", o.id);
  }
}

/** Huỷ đơn bên Printify (chỉ được khi còn On hold / chưa sản xuất). */
export async function cancelPrintify(fulfillmentId: string, userId: string) {
  const f = await db.query.fulfillments.findFirst({ where: eq(fulfillments.id, fulfillmentId) });
  if (!f?.externalId) return { error: "Không có đơn bên supplier." };
  try {
    if (f.supplier === "MANGO") {
      const ref = (f.raw as { mangoOrderId?: string } | null)?.mangoOrderId ?? f.externalId;
      await cancelMango(ref, "Khách huỷ đơn trên eBay");
    } else if (f.supplier === "MERCHIZE") {
      const { cancelMerchizeOrder } = await import("./fulfill2");
      await cancelMerchizeOrder(f);
    } else if (f.supplier === "A2K") {
      const { cancelA2kOrder } = await import("./fulfill2");
      await cancelA2kOrder(f);
    } else {
      const s = await getPrintifySettings();
      if (!s.shopId) return { error: "Chưa kết nối Printify." };
      await cancelOrder(s.shopId, f.externalId);
    }
  } catch (e) {
    return { error: (e as Error).message };
  }
  // Đơn gộp: các đơn eBay cùng mã Printify đều bị huỷ theo; đơn nào chưa huỷ trên eBay thì quay về chờ đi lại
  const linked = await db.select().from(fulfillments).where(eq(fulfillments.externalId, f.externalId));
  await db.update(fulfillments).set({ status: "canceled", active: false }).where(eq(fulfillments.externalId, f.externalId));
  for (const l of linked) {
    const o = await db.query.orders.findFirst({ where: eq(orders.id, l.orderId), columns: { status: true } });
    if (l.kind === "ORIGINAL" && o && o.status !== "CANCELLED" && o.status !== "ON_HOLD") {
      await db.update(orders).set({ status: "READY" }).where(eq(orders.id, l.orderId));
      await matchOrder(l.orderId);
    }
  }
  await logActivity(userId, "printify_cancel", f.orderId, { printifyOrderId: f.externalId });
  const NAME: Record<string, string> = { MANGO: "Mango", MERCHIZE: "Merchize", A2K: "A2K", PRINTIFY: "Printify" };
  return { ok: `Đã huỷ đơn ${NAME[f.supplier] ?? f.supplier} ${f.externalId}.` };
}

/**
 * Xoá hẳn các đơn (get nhầm, đơn nháp). Đơn đã đi sang supplier mà chưa huỷ thì không xoá.
 * Xoá theo dây chuyền: sản phẩm, lịch sử đi đơn. Design trong thư viện giữ nguyên.
 */
export async function deleteOrders(ids: string[], userId: string) {
  if (!ids.length) return { deleted: [] as string[], blocked: [] as string[] };
  const rows = await db.query.orders.findMany({ where: inArray(orders.id, ids), with: { fulfillments: true } });
  const blocked: string[] = [];
  const ok: typeof rows = [];
  for (const o of rows) {
    const live = o.fulfillments.some((f) => f.active && f.externalId && !["canceled", "cancelled"].includes(f.status ?? ""));
    if (live) blocked.push(o.ebayOrderId);
    else ok.push(o);
  }
  if (ok.length) {
    await db.delete(orders).where(inArray(orders.id, ok.map((o) => o.id)));
    for (const o of ok) await logActivity(userId, "order_delete", o.id, { ebayOrderId: o.ebayOrderId, account: o.accountId, status: o.status });
  }
  return { deleted: ok.map((o) => o.ebayOrderId), blocked };
}
