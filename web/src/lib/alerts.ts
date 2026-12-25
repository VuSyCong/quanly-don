// Thông báo cho chuông trên thanh trên cùng: việc cần chú ý theo vai trò.
import { COUNT_TTL, memo } from "./memo";
import { and, count, eq, gte, inArray, isNotNull, lt, notInArray, sql, type SQL } from "drizzle-orm";
import { db, schema } from "./db";
import { allowedAccountIds } from "./auth";
import { canEditDesigns } from "./designs";
import type { Role } from "@/db/schema";

export type Alert = { key: string; text: string; n: number; href: string; tone: "bad" | "warn" | "blue" };

const NOT_SHIPPED = sql`${schema.orders.status} not in ('TRACKED','ADDED','DONE','CANCELLED')`;

export async function loadAlertsRaw(user: { id: string; role: Role }): Promise<Alert[]> {
  const { orders, designs } = schema;
  const allowed = await allowedAccountIds(user);
  const scope: SQL[] = allowed ? [allowed.length ? inArray(orders.accountId, allowed) : sql`false`] : [];
  const n = async (...c: SQL[]) => (await db.select({ n: count() }).from(orders).where(and(...scope, ...c)))[0].n;
  const now = new Date();
  const designer = user.role === "DESIGNER";
  const out: Alert[] = [];
  if (designer) {
    const need = await n(inArray(orders.status, ["NO_DESIGN", "DESIGNING"]));
    if (need) out.push({ key: "design", text: "đơn cần làm design", n: need, href: "/orders?tab=design", tone: "warn" });
  } else {
    const [overdue, soon, hold, failed, tracked] = await Promise.all([
      n(isNotNull(orders.shipByAt), lt(orders.shipByAt, now), NOT_SHIPPED),
      n(gte(orders.shipByAt, now), lt(orders.shipByAt, new Date(now.getTime() + 86400_000)), NOT_SHIPPED),
      n(eq(orders.status, "ON_HOLD")),
      n(eq(orders.status, "FAILED")),
      n(eq(orders.status, "TRACKED")),
    ]);
    if (overdue) out.push({ key: "overdue", text: "đơn đã quá hạn ship", n: overdue, href: "/orders?ship=overdue", tone: "bad" });
    if (soon) out.push({ key: "soon", text: "đơn hết hạn ship trong 24 giờ", n: soon, href: "/orders?ship=soon", tone: "warn" });
    if (failed) out.push({ key: "failed", text: "đơn lỗi khi gửi supplier", n: failed, href: "/orders?tab=failed", tone: "bad" });
    if (hold) out.push({ key: "hold", text: "đơn tạm giữ (khách xin huỷ…)", n: hold, href: "/orders?tab=hold", tone: "warn" });
    // Đơn Mango có trạng thái web chưa biết
    if (user.role !== "SELLER") {
      const { MANGO_KNOWN } = await import("./fulfill");
      const [{ n: odd }] = await db
        .select({ n: count() })
        .from(schema.fulfillments)
        .innerJoin(orders, eq(orders.id, schema.fulfillments.orderId))
        .where(and(...scope, eq(schema.fulfillments.supplier, "MANGO"), eq(schema.fulfillments.active, true), isNotNull(schema.fulfillments.status), notInArray(schema.fulfillments.status, MANGO_KNOWN)));
      if (odd) out.push({ key: "mango-odd", text: "đơn Mango có trạng thái lạ, cần kiểm tra trên Mango", n: odd, href: "/orders?tab=producing", tone: "warn" });
    }
    if (tracked) out.push({ key: "tracked", text: "đơn có tracking, chưa add lên eBay", n: tracked, href: "/orders?tab=tracked", tone: "blue" });
  }
  // Ads: thiếu ngày hôm qua / vượt ngân sách (seller: acc của mình; admin, admin phụ: mọi acc)
  if (user.role === "SELLER" || user.role === "ADMIN" || user.role === "SUBADMIN") {
    const { accountsMissingYesterday, adsYesterday, adsRows, overBudget } = await import("./ads");
    const miss = await accountsMissingYesterday(allowed);
    if (miss.length)
      out.push({
        key: "ads-missing",
        text: `acc chưa gửi ads hôm qua${miss.length <= 3 ? ` (${miss.map((m) => m.name).join(", ")})` : ""}`,
        n: miss.length,
        href: "/ads",
        tone: "warn",
      });
    const y = adsYesterday();
    const over = (await adsRows({ from: y, to: y, accountIds: allowed })).filter(overBudget);
    if (over.length) out.push({ key: "ads-over", text: "acc vượt ngân sách ads hôm qua", n: over.length, href: "/ads", tone: "bad" });
  }
  // Sức khoẻ acc (trang Performance Dashboard eBay)
  if (user.role === "ADMIN" || user.role === "SUBADMIN" || user.role === "SELLER") {
    const { healthCounts } = await import("./health");
    const hc = await healthCounts(await allowedAccountIds(user));
    if (hc.bad) out.unshift({ key: "health-bad", text: "acc có chỉ số eBay vượt ngưỡng", n: hc.bad, href: "/health?f=bad", tone: "bad" });
    if (hc.warn) out.push({ key: "health-warn", text: "acc có chỉ số eBay cần chú ý", n: hc.warn, href: "/health?f=bad", tone: "warn" });
  }
  // Seller báo Fulfill về đơn chậm tracking
  if (user.role === "ADMIN" || user.role === "SUBADMIN" || user.role === "FULFILL") {
    const { openPingCount } = await import("./late");
    const pc = await openPingCount(await allowedAccountIds(user));
    if (pc) out.push({ key: "pings", text: "đơn seller báo chậm tracking, chờ Fulfill trả lời", n: pc, href: "/late?f=pinged", tone: "warn" });
  }
  // Hỗ trợ khách: phiếu đang chờ người này (seller: trả lời khách / gửi tracking mới; fulfill: kiểm tra, đi lại)
  const { ISSUE_ROLES, issueCounts } = await import("./issues");
  if (ISSUE_ROLES.includes(user.role)) {
    const ic = await issueCounts(user);
    if (ic.overdue) out.unshift({ key: "issue-due", text: "case eBay sắp / đã hết hạn trả lời", n: ic.overdue, href: "/issues?tab=open", tone: "bad" });
    if (ic.mine) out.push({ key: "issues", text: "phiếu Hỗ trợ khách chờ bạn", n: ic.mine, href: "/issues", tone: "warn" });
  }
  if (canEditDesigns(user.role)) {
    const [{ c }] = await db.select({ c: count() }).from(designs).where(eq(designs.status, "CHECKING"));
    if (c) out.push({ key: "checking", text: "design chờ kiểm tra", n: c, href: "/designs?tab=CHECKING", tone: "warn" });
  }
  return out;
}

/** Thông báo của người dùng (nhớ tạm 20 giây, dùng chung cho menu, chuông, trang Báo). */
export async function loadAlerts(user: { id: string; role: Role }): Promise<Alert[]> {
  return memo(`loadAlerts:${user.id}`, COUNT_TTL, () => loadAlertsRaw(user));
}
