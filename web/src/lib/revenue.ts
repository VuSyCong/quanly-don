// Số liệu doanh thu: earnings eBay (đã trừ phí eBay), giá vốn supplier, phí design, lợi nhuận.
// Chi phí chưa có dữ liệu (quảng cáo…) để trống, thêm sau.
import { sql, type SQL } from "drizzle-orm";
import { db } from "./db";
import { getSetting } from "./settings";

export const VN_TZ = "Asia/Ho_Chi_Minh";

export type Filter = { from: string; to: string; accountIds: string[] | null };

export type Row = {
  day: string;
  accountId: string;
  orders: number;
  cancelled: number;
  items: number;
  gross: number;
  earnings: number;
  supplierCost: number;
  noCost: number;
  noCostEarnings: number;
};

const USD = sql`(coalesce(o.currency, '') in ('', 'USD', 'US $', '$', 'US$'))`;

function accCond(f: Filter, col: SQL) {
  if (!f.accountIds) return sql`true`;
  if (!f.accountIds.length) return sql`false`;
  return sql`${col} in (${sql.join(
    f.accountIds.map((a) => sql`${a}`),
    sql`, `,
  )})`;
}

/** Ngày [from, to] theo giờ Việt Nam → điều kiện trên một cột thời điểm. */
const inRange = (col: SQL, f: Filter) =>
  sql`${col} >= (${f.from}::date)::timestamp at time zone ${VN_TZ} and ${col} < ((${f.to}::date + 1)::timestamp at time zone ${VN_TZ})`;

/** Gom theo ngày bán × acc. */
export async function revenueRows(f: Filter): Promise<Row[]> {
  const rows = await db.execute<Record<string, string | number | null>>(sql`
    select to_char(o.sold_at at time zone ${VN_TZ}, 'YYYY-MM-DD') as day,
           o.account_id as "accountId",
           count(*)::int as orders,
           count(*) filter (where o.status = 'CANCELLED')::int as cancelled,
           coalesce(sum(it.qty) filter (where o.status <> 'CANCELLED'), 0)::int as items,
           coalesce(sum(o.order_total) filter (where o.status <> 'CANCELLED'), 0)::float8 as gross,
           coalesce(sum(o.earnings) filter (where o.status <> 'CANCELLED'), 0)::float8 as earnings,
           coalesce(sum(fc.cost), 0)::float8 / 100 as "supplierCost",
           count(*) filter (where o.status <> 'CANCELLED' and fc.cost is null)::int as "noCost",
           coalesce(sum(o.earnings) filter (where o.status <> 'CANCELLED' and fc.cost is null), 0)::float8 as "noCostEarnings"
    from orders o
    left join lateral (select sum(i.quantity) as qty from order_items i where i.order_id = o.id) it on true
    left join lateral (
      select sum(coalesce(x.cost_production, 0) + coalesce(x.cost_shipping, 0) + coalesce(x.cost_tax, 0)) as cost
      from fulfillments x
      where x.order_id = o.id and x.active and x.kind = 'ORIGINAL' and (x.cost_production is not null or x.cost_shipping is not null)
    ) fc on true
    where ${USD} and ${inRange(sql`o.sold_at`, f)} and ${accCond(f, sql`o.account_id`)}
    group by 1, 2
    order by 1`);
  return rows.map((r) => ({
    day: String(r.day),
    accountId: String(r.accountId),
    orders: Number(r.orders),
    cancelled: Number(r.cancelled),
    items: Number(r.items),
    gross: Number(r.gross),
    earnings: Number(r.earnings),
    supplierCost: Number(r.supplierCost),
    noCost: Number(r.noCost),
    noCostEarnings: Number(r.noCostEarnings),
  }));
}

/** Phí design (PinkDesign báo) theo ngày gửi × acc (acc của đơn cá nhân hoá, hoặc acc đơn đầu tiên có Item ID đó). */
export async function designCostRows(f: Filter) {
  const rows = await db.execute<{ day: string; accountId: string | null; amount: number; n: number }>(sql`
    select to_char(r.created_at at time zone ${VN_TZ}, 'YYYY-MM-DD') as day, r.acc as "accountId",
           count(*)::int as n
    from (
      select d.created_at,
             coalesce(
               (select o.account_id from orders o where o.id = d.for_order_id),
               (select o.account_id from order_items i join orders o on o.id = i.order_id where i.item_id = d.item_id order by o.created_at limit 1)
             ) as acc
      from design_requests d
      where coalesce(d.status, '') <> 'cancelled' and ${inRange(sql`d.created_at`, f)}
    ) r
    where ${f.accountIds ? accCond(f, sql`r.acc`) : sql`true`}
    group by 1, 2`);
  const fee = await designFeeUsd();
  return rows.map((r) => ({ day: r.day, accountId: r.accountId, amount: Number(r.n) * fee, n: Number(r.n) }));
}

/** Phí design cố định mỗi yêu cầu PinkDesign (USD), admin đặt ở trang Kết nối PinkDesign. Mặc định $1. */
export async function designFeeUsd() {
  const v = await getSetting<{ usd?: number }>("designFee");
  return typeof v?.usd === "number" ? v.usd : 1;
}

/** Chi phí đi lại / đi thêm theo ngày tạo × acc (giá vốn supplier của các lần đi đó). */
export async function reshipCostRows(f: Filter) {
  const rows = await db.execute<{ day: string; accountId: string; amount: number; n: number }>(sql`
    select to_char(x.created_at at time zone ${VN_TZ}, 'YYYY-MM-DD') as day, o.account_id as "accountId",
           coalesce(sum(coalesce(x.cost_production, 0) + coalesce(x.cost_shipping, 0) + coalesce(x.cost_tax, 0)), 0)::float8 / 100 as amount,
           count(*)::int as n
    from fulfillments x join orders o on o.id = x.order_id
    where x.kind <> 'ORIGINAL' and x.active and x.external_id is not null
      and ${inRange(sql`x.created_at`, f)} and ${accCond(f, sql`o.account_id`)}
    group by 1, 2`);
  return rows.map((r) => ({ day: r.day, accountId: r.accountId, amount: Number(r.amount), n: Number(r.n) }));
}

/** Tiền hoàn cho khách (phiếu Hỗ trợ khách) theo ngày hoàn × acc — trừ vào lợi nhuận. */
export async function refundRows(f: Filter) {
  const rows = await db.execute<{ day: string; accountId: string; amount: number; n: number }>(sql`
    select to_char(i.refunded_at at time zone ${VN_TZ}, 'YYYY-MM-DD') as day, i.account_id as "accountId",
           coalesce(sum(i.refund_amount), 0)::float8 / 100 as amount, count(*)::int as n
    from issues i
    where i.refund_amount is not null and i.refunded_at is not null
      and ${inRange(sql`i.refunded_at`, f)} and ${accCond(f, sql`i.account_id`)}
    group by 1, 2`);
  return rows.map((r) => ({ day: r.day, accountId: r.accountId, amount: Number(r.amount), n: Number(r.n) }));
}

/** Số đơn ngoại tệ (không phải USD) bị loại khỏi số liệu. */
export async function nonUsdCount(f: Filter) {
  const [r] = await db.execute<{ n: number }>(sql`
    select count(*)::int as n from orders o
    where not ${USD} and ${inRange(sql`o.sold_at`, f)} and ${accCond(f, sql`o.account_id`)}`);
  return Number(r?.n ?? 0);
}

/** Ngày hôm nay theo giờ VN dạng YYYY-MM-DD. */
export function todayVN(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: VN_TZ }).format(d);
}

/** Khoảng ngày theo lựa chọn nhanh. */
export function presetRange(p: string | undefined, from?: string, to?: string) {
  const t = todayVN();
  const [y, m] = t.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  const ok = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  switch (p) {
    case "today":
      return { preset: p, from: t, to: t };
    case "yesterday":
      return { preset: p, from: todayVN(-1), to: todayVN(-1) };
    case "7d":
      return { preset: p, from: todayVN(-6), to: t };
    case "31d":
      return { preset: p, from: todayVN(-30), to: t };
    case "month":
      return { preset: p, from: `${y}-${pad(m)}-01`, to: t };
    case "lastmonth": {
      const ly = m === 1 ? y - 1 : y;
      const lm = m === 1 ? 12 : m - 1;
      const last = new Date(Date.UTC(ly, lm, 0)).getUTCDate();
      return { preset: p, from: `${ly}-${pad(lm)}-01`, to: `${ly}-${pad(lm)}-${pad(last)}` };
    }
    case "custom":
      if (ok(from) && ok(to)) return from! <= to! ? { preset: p, from: from!, to: to! } : { preset: p, from: to!, to: from! };
      return { preset: "31d", from: todayVN(-30), to: t };
    case "30d":
      return { preset: p, from: todayVN(-29), to: t };
    default:
      return { preset: "31d", from: todayVN(-30), to: t };
  }
}

/** Khoảng "Thời gian" ở trang Đơn hàng (tuần tính từ thứ Hai). Không chọn → không lọc. */
export function orderTimeRange(t: string | undefined, from?: string, to?: string): { from?: string; to?: string } {
  const today = todayVN();
  const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 = thứ Hai
  const ok = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  switch (t) {
    case "today":
      return { from: today, to: today };
    case "week":
      return { from: todayVN(-dow), to: today };
    case "lastweek":
      return { from: todayVN(-dow - 7), to: todayVN(-dow - 1) };
    case "month":
    case "lastmonth": {
      const r = presetRange(t);
      return { from: r.from, to: r.to };
    }
    case "custom":
      return { from: ok(from) ? from : undefined, to: ok(to) ? to : undefined };
    default:
      return {};
  }
}

/** Số đơn theo ngày bán × acc (mọi loại tiền) — cho biểu đồ số đơn và thống kê của seller. */
export async function orderCountRows(f: Filter) {
  const rows = await db.execute<Record<string, string | number | null>>(sql`
    select to_char(o.sold_at at time zone ${VN_TZ}, 'YYYY-MM-DD') as day,
           o.account_id as "accountId",
           count(*) filter (where o.status <> 'CANCELLED')::int as orders,
           count(*) filter (where o.status = 'CANCELLED')::int as cancelled,
           coalesce(sum(it.qty) filter (where o.status <> 'CANCELLED'), 0)::int as items
    from orders o
    left join lateral (select sum(i.quantity) as qty from order_items i where i.order_id = o.id) it on true
    where ${inRange(sql`o.sold_at`, f)} and ${accCond(f, sql`o.account_id`)}
    group by 1, 2
    order by 1`);
  return rows.map((r) => ({ day: String(r.day), accountId: String(r.accountId), orders: Number(r.orders), cancelled: Number(r.cancelled), items: Number(r.items) }));
}

/** Kỳ trước để so tăng trưởng: cùng độ dài, ngay trước kỳ đang xem (tháng thì so cùng kỳ tháng trước). */
export function previousRange(r: { preset: string; from: string; to: string }): { from: string; to: string; label: string } {
  const day = (s: string) => Date.parse(`${s}T00:00:00Z`);
  const fmt = (t: number) => new Date(t).toISOString().slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, "0");
  const monthBack = (s: string, k: number) => {
    const [y, m, d] = s.split("-").map(Number);
    const total = y * 12 + (m - 1) - k;
    const ny = Math.floor(total / 12);
    const nm = (total % 12) + 1;
    const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
    return `${ny}-${pad(nm)}-${pad(Math.min(d, last))}`;
  };
  if (r.preset === "month") return { from: monthBack(r.from, 1), to: monthBack(r.to, 1), label: "cùng kỳ tháng trước" };
  if (r.preset === "lastmonth") {
    const from = monthBack(r.from, 1);
    const [y, m] = from.split("-").map(Number);
    return { from, to: `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`, label: "tháng trước nữa" };
  }
  const n = Math.round((day(r.to) - day(r.from)) / 86400_000) + 1;
  const label = r.preset === "today" ? "hôm qua" : r.preset === "yesterday" ? "hôm kia" : `${n} ngày trước đó`;
  return { from: fmt(day(r.from) - n * 86400_000), to: fmt(day(r.from) - 86400_000), label };
}
