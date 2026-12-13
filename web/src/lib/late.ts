// Đơn quá 4 ngày (tính từ ngày khách đặt trên eBay) mà eBay chưa có tracking.
// Chia 3 loại: web đã có tracking (cần add ngay) · đã gửi nhà in, chờ tracking · chưa gửi nhà in.
import { COUNT_TTL, memo } from "./memo";
import { and, desc, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db, schema } from "./db";

export const LATE_DAYS = 4;
export type LateKind = "ADD" | "PRINTER" | "NOTSENT";
export const LATE_KIND: Record<LateKind, string> = {
  ADD: "Có tracking, cần add ngay",
  PRINTER: "Chờ nhà in",
  NOTSENT: "Chưa gửi nhà in",
};

const { orders, orderPings } = schema;
const soldAt = sql`coalesce(${orders.soldAt}, ${orders.createdAt})`;

/** Điều kiện SQL: đơn đặt quá LATE_DAYS ngày, eBay chưa có tracking. */
export function lateCond(): SQL {
  return and(
    sql`${soldAt} < now() - make_interval(days => ${LATE_DAYS})`,
    sql`${orders.status} not in ('ADDED','DONE','CANCELLED','ON_HOLD')`,
  )!;
}

export const kindOf = (status: string): LateKind => (status === "TRACKED" ? "ADD" : status === "DRAFTED" || status === "PRODUCING" ? "PRINTER" : "NOTSENT");

const accCond = (accountIds: string[] | null): SQL =>
  accountIds ? (accountIds.length ? inArray(orders.accountId, accountIds) : sql`false`) : sql`true`;

export async function lateCountRaw(accountIds: string[] | null) {
  const [r] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(orders).where(and(accCond(accountIds), lateCond()));
  return r?.n ?? 0;
}

/** (nhớ tạm COUNT_TTL) */
export async function lateCount(accountIds: string[] | null) {
  return memo(`lateCount:${JSON.stringify(accountIds)}`, COUNT_TTL, () => lateCountRaw(accountIds));
}

export type LatePing = { id: string; note: string; createdAt: Date; by: string | null; reply: string | null; repliedAt: Date | null; replyBy: string | null };
export type LateOrder = {
  id: string;
  ebayOrderId: string;
  account: string;
  accountId: string;
  days: number;
  kind: LateKind;
  status: string;
  image: string | null;
  supplier: string | null;
  sentAt: Date | null;
  tracking: string | null;
  ping: LatePing | null;
};

/** Danh sách đơn chậm tracking (lâu nhất lên đầu), kèm lần báo Fulfill gần nhất. */
export async function lateOrders(accountIds: string[] | null, opts: { orderIds?: string[]; limit?: number } = {}): Promise<LateOrder[]> {
  const rows = await db.query.orders.findMany({
    where: and(accCond(accountIds), lateCond(), opts.orderIds ? inArray(orders.id, opts.orderIds.length ? opts.orderIds : ["-"]) : undefined),
    orderBy: sql`${soldAt} asc`,
    limit: opts.limit ?? 300,
    columns: { id: true, ebayOrderId: true, accountId: true, status: true, soldAt: true, createdAt: true },
    with: {
      account: { columns: { name: true } },
      items: { columns: { imageUrl: true }, limit: 1 },
      fulfillments: { columns: { supplier: true, createdAt: true, trackingNumber: true, kind: true, active: true }, orderBy: desc(schema.fulfillments.createdAt) },
    },
  });
  const pings = rows.length
    ? await db
        .select({
          id: orderPings.id,
          orderId: orderPings.orderId,
          note: orderPings.note,
          createdAt: orderPings.createdAt,
          reply: orderPings.reply,
          repliedAt: orderPings.repliedAt,
          by: sql<string | null>`(select name from users u where u.id = ${orderPings.createdBy})`,
          replyBy: sql<string | null>`(select name from users u where u.id = ${orderPings.repliedBy})`,
        })
        .from(orderPings)
        .where(inArray(orderPings.orderId, rows.map((r) => r.id)))
        .orderBy(desc(orderPings.createdAt))
    : [];
  const pingOf = new Map<string, (typeof pings)[number]>();
  for (const p of pings) if (!pingOf.has(p.orderId)) pingOf.set(p.orderId, p);
  const now = Date.now();
  return rows.map((o) => {
    const f = o.fulfillments.find((x) => x.active && x.kind === "ORIGINAL") ?? o.fulfillments.find((x) => x.kind === "ORIGINAL") ?? null;
    const p = pingOf.get(o.id);
    return {
      id: o.id,
      ebayOrderId: o.ebayOrderId,
      account: o.account.name,
      accountId: o.accountId,
      days: Math.floor((now - (o.soldAt ?? o.createdAt).getTime()) / 86400_000),
      kind: kindOf(o.status),
      status: o.status,
      image: o.items[0]?.imageUrl ?? null,
      supplier: f?.supplier ?? null,
      sentAt: f?.createdAt ?? null,
      tracking: f?.trackingNumber ?? null,
      ping: p
        ? { id: p.id, note: p.note, createdAt: p.createdAt, by: p.by, reply: p.reply, repliedAt: p.repliedAt, replyBy: p.replyBy }
        : null,
    };
  });
}

/** Số lần seller báo Fulfill chưa được trả lời. */
export async function openPingCountRaw(accountIds: string[] | null) {
  const [r] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(orderPings)
    .where(and(isNull(orderPings.repliedAt), accountIds ? (accountIds.length ? inArray(orderPings.accountId, accountIds) : sql`false`) : undefined));
  return r?.n ?? 0;
}

/** (nhớ tạm COUNT_TTL) */
export async function openPingCount(accountIds: string[] | null) {
  return memo(`openPingCount:${JSON.stringify(accountIds)}`, COUNT_TTL, () => openPingCountRaw(accountIds));
}
