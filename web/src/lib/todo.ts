// "Việc cần làm" của seller: việc hằng ngày (lấy đơn, gửi ads, add tracking), việc gấp, việc nên xem.
import { and, asc, count, eq, gte, inArray, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "./db";
import { memo } from "./memo";
import { todayVN } from "./revenue";
import { issues } from "@/db/schema";
import { waitingCond } from "./issues";
import { LATE_DAYS, lateCount } from "./late";

const { orders, ebayAccounts } = schema;
const NOT_SHIPPED = sql`${orders.status} not in ('TRACKED','ADDED','DONE','CANCELLED')`;

export type TodoItem = { key: string; text: string; n: number; href: string; tone: "bad" | "warn" | "blue"; lines?: string[]; hint?: string };
export type Daily = { key: string; label: string; done: boolean; detail: string; href: string; accs?: { name: string; ok: boolean; at: Date | null }[] };

const startOfTodayVN = () => new Date(`${todayVN()}T00:00:00+07:00`);

/** accountIds = null: mọi acc (admin). */
export async function loadTodo(accountIds: string[] | null) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const inAcc = (col: any): SQL => (accountIds ? (accountIds.length ? inArray(col, accountIds) : sql`false`) : sql`true`);
  const n = async (...c: SQL[]) => (await db.select({ n: count() }).from(orders).where(and(inAcc(orders.accountId), ...c)))[0].n;
  const now = new Date();
  const today0 = startOfTodayVN();

  const accs = await db
    .select({ id: ebayAccounts.id, name: ebayAccounts.name, at: ebayAccounts.lastSeenAt })
    .from(ebayAccounts)
    .where(and(eq(ebayAccounts.active, true), inAcc(ebayAccounts.id)))
    .orderBy(asc(ebayAccounts.name));

  const { accountsMissingYesterday, adsYesterday, adsRows, overBudget } = await import("./ads");
  const y = adsYesterday();
  const [missAds, adsY, tracked, overdue, soon, hold, failed, unclear, stale, issueSeller, issueDue] = await Promise.all([
    accountsMissingYesterday(accountIds),
    adsRows({ from: y, to: y, accountIds }),
    n(eq(orders.status, "TRACKED")),
    n(isNotNull(orders.shipByAt), lt(orders.shipByAt, now), NOT_SHIPPED),
    n(gte(orders.shipByAt, now), lt(orders.shipByAt, new Date(now.getTime() + 86400_000)), NOT_SHIPPED),
    n(eq(orders.status, "ON_HOLD")),
    n(eq(orders.status, "FAILED")),
    // Đơn cá nhân hoá chưa có nội dung khách yêu cầu → cần hỏi khách
    n(eq(orders.personalized, true), or(isNull(orders.personalizationText), sql`btrim(${orders.personalizationText}) = ''`)!, NOT_SHIPPED, sql`${orders.status} <> 'ON_HOLD'`),
    lateCount(accountIds),
    db.select({ n: count() }).from(issues).where(and(inAcc(issues.accountId), waitingCond("SELLER"))).then((r) => r[0].n),
    db
      .select({ n: count() })
      .from(issues)
      .where(and(inAcc(issues.accountId), sql`${issues.status} <> 'DONE'`, isNotNull(issues.dueAt), lt(issues.dueAt, new Date(now.getTime() + 86400_000))))
      .then((r) => r[0].n),
  ]);

  const pulled = accs.map((a) => ({ name: a.name, ok: !!a.at && a.at >= today0, at: a.at }));
  const pulledN = pulled.filter((p) => p.ok).length;
  const daily: Daily[] = [
    {
      key: "pull",
      label: "Lấy đơn mới cho từng acc",
      done: accs.length > 0 && pulledN === accs.length,
      detail: accs.length ? `${pulledN}/${accs.length} acc đã lấy hôm nay` : "Chưa có acc",
      href: "/orders",
      accs: pulled,
    },
    {
      key: "ads",
      label: "Gửi số quảng cáo hôm qua",
      done: missAds.length === 0,
      detail: missAds.length ? `Còn ${missAds.length} acc: ${missAds.slice(0, 4).map((m) => m.name).join(", ")}${missAds.length > 4 ? "…" : ""}` : "Đã đủ",
      href: "/ads",
    },
    {
      key: "tracking",
      label: "Add tracking lên eBay",
      done: tracked === 0,
      detail: tracked ? `${tracked} đơn có tracking chưa add` : "Không còn đơn nào",
      href: "/orders?tab=tracked",
    },
  ];
  if (issueSeller || issueDue)
    daily.push({ key: "issues", label: "Trả lời khách (Hỗ trợ khách)", done: issueSeller === 0, detail: issueSeller ? `${issueSeller} phiếu chờ bạn` : "Đã xử lý hết", href: "/issues" });

  const urgent: TodoItem[] = [];
  if (issueDue) urgent.push({ key: "issue-due", text: "case eBay sắp / đã hết hạn trả lời", n: issueDue, href: "/issues?tab=open", tone: "bad" });
  if (overdue) urgent.push({ key: "overdue", text: "đơn đã quá hạn ship", n: overdue, href: "/orders?ship=overdue", tone: "bad" });
  if (soon) urgent.push({ key: "soon", text: "đơn hết hạn ship trong 24 giờ", n: soon, href: "/orders?ship=soon", tone: "warn" });
  if (hold) urgent.push({ key: "hold", text: "đơn tạm giữ (khách xin huỷ…)", n: hold, href: "/orders?tab=hold", tone: "warn" });
  if (unclear) urgent.push({ key: "unclear", text: "đơn cá nhân hoá chưa có nội dung khách — cần hỏi khách", n: unclear, href: "/orders?tab=design", tone: "warn" });
  if (stale) urgent.push({ key: "late", text: `đơn đặt quá ${LATE_DAYS} ngày chưa có tracking trên eBay`, n: stale, href: "/late", tone: "warn" });

  const { healthCounts } = await import("./health");
  const hc = await healthCounts(accountIds);
  if (hc.bad) urgent.unshift({ key: "health-bad", text: "acc có chỉ số eBay vượt ngưỡng (Sức khoẻ acc)", n: hc.bad, href: "/health?f=bad", tone: "bad" });

  const watch: TodoItem[] = [];
  if (hc.warn) watch.push({ key: "health-warn", text: "acc có chỉ số eBay cần chú ý", n: hc.warn, href: "/health?f=bad", tone: "warn" });
  if (hc.stale) watch.push({ key: "health-old", text: "acc chưa cập nhật Sức khoẻ acc tuần này", n: hc.stale, href: "/health?f=old", tone: "blue" });
  const over = adsY.filter(overBudget);
  if (over.length) watch.push({ key: "ads-over", text: "acc vượt ngân sách ads hôm qua", n: over.length, href: "/ads", tone: "bad" });
  const low = adsY.filter((r) => r.priorityFee + r.offsiteFee >= 1 && r.adSales / (r.priorityFee + r.offsiteFee) < 1.5);
  if (low.length) watch.push({ key: "ads-roas", text: "acc có ROAS hôm qua dưới 1.5", n: low.length, href: "/ads", tone: "warn" });
  if (failed) watch.push({ key: "failed", text: "đơn lỗi khi gửi nhà in", n: failed, href: "/orders?tab=failed", tone: "bad" });

  // Tiền có thể rút trên ngưỡng mà payout chưa để Daily → nhắc chuyển (không ghi số tiền)
  const { payoutReminders } = await import("./funds");
  const pay = await payoutReminders(accountIds);
  if (pay.length)
    watch.push({
      key: "payout",
      text: "acc nên chuyển lịch payout sang Daily",
      n: pay.length,
      href: "/todo",
      tone: "warn",
      lines: pay.map((p) => `${p.name} · đang ${p.schedule || "chưa rõ lịch"}`),
      hint: "Trên eBay: Payments → Payouts → Payout schedule → Daily. Đổi xong mở lại trang Payments → Summary để cập nhật.",
    });

  return { daily, urgent, watch, doneN: daily.filter((d) => d.done).length };
}

/** Admin: việc còn tồn của từng seller (hộp "Việc của seller" trên Tổng quan). Nhớ tạm 1 phút, các seller tính song song. */
export async function sellerTodos(sellerId?: string) {
  return memo(`sellerTodos:${sellerId ?? "all"}`, 60_000, () => sellerTodosRaw(sellerId));
}

async function sellerTodosRaw(sellerId?: string) {
  const sellers = await db.query.users.findMany({
    where: and(eq(schema.users.role, "SELLER"), eq(schema.users.active, true), sellerId ? eq(schema.users.id, sellerId) : undefined),
    columns: { id: true, name: true },
    orderBy: asc(schema.users.name),
  });
  const accs = await db.select({ id: ebayAccounts.id, sellerId: ebayAccounts.sellerId }).from(ebayAccounts);
  const res = await Promise.all(
    sellers.map(async (s) => {
      const accIds = accs.filter((a) => a.sellerId === s.id).map((a) => a.id);
      if (!accIds.length) return null;
      return { id: s.id, name: s.name, ...(await loadTodo(accIds)) };
    }),
  );
  return res.filter((x): x is NonNullable<typeof x> => !!x);
}
