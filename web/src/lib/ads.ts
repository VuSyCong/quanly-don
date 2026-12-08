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
  const acc = await db.query.ebayAccounts.findFirst({ where: eq(schema.ebayAccounts.id, accountId), columns: { adsOff: true, adsFrom: true } });
  if (acc?.adsOff) return [];
  const from = [await adsStart(), addDays(y, -(MAX_BACK - 1)), acc?.adsFrom ?? ""].sort().at(-1)!;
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
    .where(
      and(
        eq(schema.ebayAccounts.active, true),
        eq(schema.ebayAccounts.adsOff, false),
        sql`(${schema.ebayAccounts.adsFrom} is null or ${schema.ebayAccounts.adsFrom} <= ${y})`,
        accountIds ? (accountIds.length ? inArray(schema.ebayAccounts.id, accountIds) : sql`false`) : undefined,
      ),
    );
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

export type CampaignIn = {
  key: string;
  name: string;
  type: "PRIORITY" | "OFFSITE" | "GENERAL";
  budget: number | null; // USD
  listings: number | null;
  impressions: number;
  clicks: number;
  sold: number;
  sales: number; // USD
  fees: number; // USD
  limited: boolean;
};

/**
 * Lưu bảng Campaign overview cho khoảng ngày (nhiều ngày thì chia đều), ghi đè ngày đã có,
 * và cập nhật tổng Priority + Offsite theo ngày (dùng cho lợi nhuận).
 */
export async function saveCampaigns(accountId: string, from: string, to: string, list: CampaignIn[]) {
  const days = daysBetween(from, to);
  const n = days.length;
  const part = (total: number, i: number) => Math.floor(total / n) + (i < total % n ? 1 : 0);
  const c = (x: number) => Math.round(x * 100);
  for (let i = 0; i < n; i++) {
    const day = days[i];
    await db.delete(schema.adCampaignDays).where(and(eq(schema.adCampaignDays.accountId, accountId), eq(schema.adCampaignDays.day, day)));
    const rows = list.map((x) => ({
      accountId,
      day,
      campaignKey: x.key.slice(0, 200),
      name: x.name.slice(0, 200),
      type: x.type,
      budget: x.budget === null ? null : c(x.budget),
      listings: x.listings,
      impressions: part(Math.round(x.impressions), i),
      clicks: part(Math.round(x.clicks), i),
      sold: part(Math.round(x.sold), i),
      sales: part(c(x.sales), i),
      fees: part(c(x.fees), i),
      limited: x.limited,
      spreadDays: n,
    }));
    // Trùng khoá (2 chiến dịch cùng tên) → gộp
    const merged = new Map<string, (typeof rows)[number]>();
    for (const r of rows) {
      const m = merged.get(r.campaignKey);
      if (!m) merged.set(r.campaignKey, { ...r });
      else for (const k of ["impressions", "clicks", "sold", "sales", "fees"] as const) m[k] += r[k];
    }
    if (merged.size) await db.insert(schema.adCampaignDays).values([...merged.values()]);
    const po = [...merged.values()].filter((r) => r.type !== "GENERAL");
    const sum = (t: string, k: "fees" | "sales") => po.filter((r) => r.type === t).reduce((a, r) => a + r[k], 0);
    const budgets = po.filter((r) => r.budget !== null && r.fees >= 0).map((r) => r.budget!);
    const agg = {
      priorityFee: sum("PRIORITY", "fees"),
      offsiteFee: sum("OFFSITE", "fees"),
      adSales: sum("PRIORITY", "sales") + sum("OFFSITE", "sales"),
      budget: budgets.length ? budgets.reduce((a, b) => a + b, 0) : null,
      spreadDays: n,
      updatedAt: new Date(),
    };
    await db.insert(adSpend).values({ accountId, day, ...agg }).onConflictDoUpdate({ target: [adSpend.accountId, adSpend.day], set: agg });
  }
  return n;
}

export type CampaignRow = Omit<typeof schema.adCampaignDays.$inferSelect, "id" | "createdAt">;

/** Dòng chiến dịch theo ngày trong khoảng (tiền đổi sang USD). */
export async function campaignRows(f: { from: string; to: string; accountIds: string[] | null }) {
  const t = schema.adCampaignDays;
  const rows = await db
    .select()
    .from(t)
    .where(and(gte(t.day, f.from), lte(t.day, f.to), f.accountIds ? (f.accountIds.length ? inArray(t.accountId, f.accountIds) : sql`false`) : undefined));
  return rows.map((r) => ({ ...r, sales: r.sales / 100, fees: r.fees / 100, budget: r.budget === null ? null : r.budget / 100 }));
}

/** Acc có ads 7 ngày gần nhất đều bằng 0 (gợi ý đánh dấu "không chạy ads"). */
export async function zeroAdsAccounts(accountIds: string[]) {
  if (!accountIds.length) return new Set<string>();
  const y = adsYesterday();
  const from = addDays(y, -6);
  const rows = await db
    .select({
      acc: adSpend.accountId,
      n: sql<number>`count(distinct ${adSpend.day})`.mapWith(Number),
      fee: sql<number>`coalesce(sum(${adSpend.priorityFee} + ${adSpend.offsiteFee}), 0)`.mapWith(Number),
    })
    .from(adSpend)
    .where(and(inArray(adSpend.accountId, accountIds), gte(adSpend.day, from), lte(adSpend.day, y)))
    .groupBy(adSpend.accountId);
  return new Set(rows.filter((r) => r.n >= 7 && r.fee === 0).map((r) => r.acc));
}
