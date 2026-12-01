// Chi phí quảng cáo eBay (Priority + Offsite) theo ngày. Ngày tính theo eBay (giờ Mỹ Pacific),
// tiện ích đọc từ trang Advertising Dashboard rồi gửi về. Gửi lại cùng ngày = ghi đè.
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { getSetting, setSetting } from "./settings";

const { adSpend } = schema;
export const ADS_TZ = "America/Los_Angeles";
const MAX_BACK = 30; // chỉ nhắc tối đa 30 ngày gần nhất

const fmt = (d: Date, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Hôm nay / hôm qua theo ngày của eBay. */
export const adsToday = () => fmt(new Date(), ADS_TZ);
export const adsYesterday = () => addDays(adsToday(), -1);

export function daysBetween(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Ngày bắt đầu theo dõi ads (lần đầu dùng tính năng = hôm qua), để không nhắc hàng trăm ngày cũ. */
export async function adsStart() {
  const s = await getSetting<{ start?: string }>("ads");
  if (s?.start) return s.start;
  const start = adsYesterday();
  await setSetting("ads", { ...(s ?? {}), start });
  return start;
}

/** Các ngày còn thiếu ads của 1 acc (từ ngày bắt đầu theo dõi, tối đa 30 ngày, đến hôm qua). */
export async function missingDays(accountId: string) {
  const y = adsYesterday();
  const from = [await adsStart(), addDays(y, -(MAX_BACK - 1))].sort().at(-1)!;
  if (from > y) return [];
  const have = await db
    .select({ day: adSpend.day })
    .from(adSpend)
    .where(and(eq(adSpend.accountId, accountId), gte(adSpend.day, from), lte(adSpend.day, y)));
  const got = new Set(have.map((h) => h.day));
  return daysBetween(from, y).filter((d) => !got.has(d));
}

/** Acc nào còn thiếu ads hôm qua. */
export async function accountsMissingYesterday(accountIds: string[] | null) {
  const y = adsYesterday();
  if (y < (await adsStart())) return [];
  const accs = await db
    .select({ id: schema.ebayAccounts.id, name: schema.ebayAccounts.name })
    .from(schema.ebayAccounts)
    .where(and(eq(schema.ebayAccounts.active, true), accountIds ? (accountIds.length ? inArray(schema.ebayAccounts.id, accountIds) : sql`false`) : undefined));
  if (!accs.length) return [];
  const have = await db
    .select({ acc: adSpend.accountId })
    .from(adSpend)
    .where(and(eq(adSpend.day, y), inArray(adSpend.accountId, accs.map((a) => a.id))));
  const got = new Set(have.map((h) => h.acc));
  return accs.filter((a) => !got.has(a.id));
}

/** Lưu ads của 1 khoảng ngày (tiền theo cent). Nhiều ngày thì chia đều cho từng ngày. Ghi đè ngày đã có. */
export async function saveAds(
  accountId: string,
  from: string,
  to: string,
  v: { priorityFee: number; offsiteFee: number; adSales: number; budget: number | null },
) {
  const days = daysBetween(from, to);
  const n = days.length;
  const split = (total: number, i: number) => Math.floor(total / n) + (i < total % n ? 1 : 0);
  for (let i = 0; i < n; i++) {
    const row = {
      priorityFee: split(v.priorityFee, i),
      offsiteFee: split(v.offsiteFee, i),
      adSales: split(v.adSales, i),
      budget: v.budget,
      spreadDays: n,
      updatedAt: new Date(),
    };
    await db
      .insert(adSpend)
      .values({ accountId, day: days[i], ...row })
      .onConflictDoUpdate({ target: [adSpend.accountId, adSpend.day], set: row });
  }
  return n;
}

export type AdRow = { day: string; accountId: string; priorityFee: number; offsiteFee: number; adSales: number; budget: number | null; spreadDays: number; updatedAt: Date };

/** Ads trong khoảng ngày (USD, không phải cent) theo acc. */
export async function adsRows(f: { from: string; to: string; accountIds: string[] | null }): Promise<AdRow[]> {
  const rows = await db
    .select()
    .from(adSpend)
    .where(
      and(
        gte(adSpend.day, f.from),
        lte(adSpend.day, f.to),
        f.accountIds ? (f.accountIds.length ? inArray(adSpend.accountId, f.accountIds) : sql`false`) : undefined,
      ),
    );
  return rows.map((r) => ({
    day: r.day,
    accountId: r.accountId,
    priorityFee: r.priorityFee / 100,
    offsiteFee: r.offsiteFee / 100,
    adSales: r.adSales / 100,
    budget: r.budget === null ? null : r.budget / 100,
    spreadDays: r.spreadDays,
    updatedAt: r.updatedAt,
  }));
}

/** Gom ads: tổng phí, ad sales, ROAS. */
export function sumAds(rows: AdRow[]) {
  const p = rows.reduce((a, r) => a + r.priorityFee, 0);
  const o = rows.reduce((a, r) => a + r.offsiteFee, 0);
  const s = rows.reduce((a, r) => a + r.adSales, 0);
  return { priority: p, offsite: o, fee: p + o, sales: s, roas: p + o > 0 ? s / (p + o) : null };
}

/** Ngày vượt ngân sách: phí Priority + Offsite của ngày > tổng daily budget. */
export const overBudget = (r: AdRow) => r.budget !== null && r.budget > 0 && r.priorityFee + r.offsiteFee > r.budget + 0.005;
