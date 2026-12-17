// Tiền eBay của từng acc (Payments → Summary) và lời nhắc chuyển payout sang Daily.
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { memo } from "./memo";
import { getSetting, setSetting } from "./settings";

const { accountFunds, ebayAccounts, users } = schema;
export const FUNDS_STALE_DAYS = 7;
const REMIND_KEY = "payoutRemindMin";

export async function payoutRemindMin() {
  const v = await getSetting<number>(REMIND_KEY);
  return typeof v === "number" && v >= 0 ? v : 100;
}
export const setPayoutRemindMin = (v: number) => setSetting(REMIND_KEY, v);

export type FundsInput = { total: number | null; available: number | null; processing: number | null; onHold: number | null; schedule: string | null };

const dec = (v: number | null) => (v == null ? null : v.toFixed(2));
const num = (v: string | null) => (v == null ? null : Number(v));

export async function saveFunds(accountId: string, f: FundsInput) {
  const row = {
    total: dec(f.total),
    available: dec(f.available),
    processing: dec(f.processing),
    onHold: dec(f.onHold),
    schedule: f.schedule,
    currency: "USD",
    updatedAt: new Date(),
  };
  await db.insert(accountFunds).values({ accountId, ...row }).onConflictDoUpdate({ target: accountFunds.accountId, set: row });
}

export const isDaily = (s: string | null | undefined) => !!s && /daily|hằng ngày|hàng ngày/i.test(s);

export type FundsRow = {
  id: string;
  name: string;
  sellerName: string | null;
  total: number | null;
  available: number | null;
  processing: number | null;
  onHold: number | null;
  schedule: string | null;
  updatedAt: Date | null;
  stale: boolean;
  remind: boolean;
};

export async function fundsRows(accountIds: string[] | null): Promise<FundsRow[]> {
  const min = await payoutRemindMin();
  const rows = await db
    .select({
      id: ebayAccounts.id,
      name: ebayAccounts.name,
      sellerName: users.name,
      total: accountFunds.total,
      available: accountFunds.available,
      processing: accountFunds.processing,
      onHold: accountFunds.onHold,
      schedule: accountFunds.schedule,
      updatedAt: accountFunds.updatedAt,
    })
    .from(ebayAccounts)
    .leftJoin(accountFunds, eq(accountFunds.accountId, ebayAccounts.id))
    .leftJoin(users, eq(users.id, ebayAccounts.sellerId))
    .where(and(eq(ebayAccounts.active, true), accountIds ? (accountIds.length ? inArray(ebayAccounts.id, accountIds) : sql`false`) : undefined))
    .orderBy(asc(ebayAccounts.name));
  const cut = Date.now() - FUNDS_STALE_DAYS * 86400_000;
  return rows.map((r) => {
    const available = num(r.available);
    return {
      ...r,
      total: num(r.total),
      available,
      processing: num(r.processing),
      onHold: num(r.onHold),
      stale: !!r.updatedAt && r.updatedAt.getTime() < cut,
      remind: available != null && available > min && !isDaily(r.schedule),
    };
  });
}

/** Acc cần nhắc chuyển payout sang Daily (cho Việc cần làm). Nhớ tạm 20 giây. */
export async function payoutReminders(accountIds: string[] | null) {
  return memo(`payoutRemind:${accountIds ? accountIds.slice().sort().join(",") : "all"}`, 20_000, async () =>
    (await fundsRows(accountIds)).filter((r) => r.remind).map((r) => ({ name: r.name, schedule: r.schedule })),
  );
}
