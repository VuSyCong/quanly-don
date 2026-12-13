// Sức khoẻ acc eBay (trang CBT Performance Dashboard): đánh giá mức rủi ro và đọc bản mới nhất của từng acc.
import { COUNT_TTL, memo } from "./memo";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "./db";
import type { HealthData } from "@/db/schema";
import { todayVN } from "./revenue";

export const HEALTH_URL = "https://export.dashboard.ebay.com/sellercenter/hipo/index";
/** Quá số ngày này chưa gửi lại thì nhắc cập nhật. */
export const HEALTH_STALE_DAYS = 7;
export type Risk = "BAD" | "WARN" | "OK";
export type Reason = { tone: "bad" | "warn"; text: string };

const LEVEL_RANK: Record<string, number> = { "top rated": 3, "above standard": 2, "below standard": 0 };
const rank = (s: string) => LEVEL_RANK[s.trim().toLowerCase()] ?? -1;
const pct = (n: number) => `${n.toFixed(1)}%`;
const compliant = (s?: string) => !s || /compliant/i.test(s) && !/non[- ]?compliant/i.test(s);

/** Lý do acc cần chú ý (đỏ trước, vàng sau). */
export function assess(d: HealthData): { risk: Risk; reasons: Reason[] } {
  const r: Reason[] = [];
  if (d.bbe) {
    if (!compliant(d.bbe.status)) r.push({ tone: "bad", text: `Trải nghiệm khách (BBE): ${d.bbe.status}` });
    for (const x of d.bbe.rows) {
      if (x.market == null || !x.ratio.num) continue;
      if (x.ratio.rate > x.market) r.push({ tone: "bad", text: `${x.label} ${pct(x.ratio.rate)} vượt TB ${pct(x.market)}` });
      else if (x.ratio.rate >= x.market * 0.75) r.push({ tone: "warn", text: `${x.label} ${pct(x.ratio.rate)} gần TB ${pct(x.market)}` });
    }
  }
  if (d.ship && !compliant(d.ship.status)) r.push({ tone: "bad", text: `Shipping: ${d.ship.status}` });
  if (d.level) {
    d.level.sites.forEach((site, i) => {
      const cur = d.level!.current[i] ?? "";
      const fc = d.level!.forecast[i] ?? "";
      if (/below/i.test(cur)) r.push({ tone: "bad", text: `Cấp ${site}: ${cur}` });
      else if (/below/i.test(fc)) r.push({ tone: "bad", text: `Cấp ${site} dự báo tụt xuống ${fc}` });
      else if (rank(fc) >= 0 && rank(cur) >= 0 && rank(fc) < rank(cur)) r.push({ tone: "warn", text: `Cấp ${site} dự báo tụt: ${cur} → ${fc}` });
    });
  }
  for (const [k, label] of [
    ["inr", "Service metrics INR"],
    ["inad", "Service metrics trả hàng"],
  ] as const) {
    const m = d.metrics?.[k];
    if (!m) continue;
    const vh = Math.max(m.current[0] ?? 0, m.forecast[0] ?? 0);
    const hi = Math.max(m.current[1] ?? 0, m.forecast[1] ?? 0);
    if (vh) r.push({ tone: "bad", text: `${label}: ${vh} mục Very high` });
    else if (hi) r.push({ tone: "warn", text: `${label}: ${hi} mục High` });
  }
  r.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "bad" ? -1 : 1));
  return { risk: r.some((x) => x.tone === "bad") ? "BAD" : r.length ? "WARN" : "OK", reasons: r };
}

export async function saveHealth(accountId: string, data: HealthData) {
  const { risk } = assess(data);
  const day = todayVN();
  await db
    .insert(schema.accountHealth)
    .values({ accountId, day, data, risk })
    .onConflictDoUpdate({ target: [schema.accountHealth.accountId, schema.accountHealth.day], set: { data, risk, updatedAt: new Date() } });
  return risk;
}

/** Bản mới nhất của từng acc. */
export async function latestHealth(accountIds: string[] | null) {
  if (accountIds && !accountIds.length) return new Map<string, { data: HealthData; risk: string; updatedAt: Date }>();
  const rows = await db
    .selectDistinctOn([schema.accountHealth.accountId], {
      accountId: schema.accountHealth.accountId,
      data: schema.accountHealth.data,
      risk: schema.accountHealth.risk,
      updatedAt: schema.accountHealth.updatedAt,
    })
    .from(schema.accountHealth)
    .where(accountIds ? inArray(schema.accountHealth.accountId, accountIds) : undefined)
    .orderBy(schema.accountHealth.accountId, desc(schema.accountHealth.day));
  return new Map(rows.map((r) => [r.accountId, r]));
}

export const isStale = (d: Date) => Date.now() - d.getTime() > HEALTH_STALE_DAYS * 86400_000;

/** Đếm cho chuông / Việc cần làm: acc đỏ, acc vàng, acc lâu chưa cập nhật (chỉ acc đang hoạt động). */
export async function healthCountsRaw(accountIds: string[] | null) {
  const accs = await db
    .select({ id: schema.ebayAccounts.id })
    .from(schema.ebayAccounts)
    .where(and(eq(schema.ebayAccounts.active, true), accountIds ? (accountIds.length ? inArray(schema.ebayAccounts.id, accountIds) : sql`false`) : undefined));
  const m = await latestHealth(accs.map((a) => a.id));
  let bad = 0,
    warn = 0,
    stale = 0;
  for (const a of accs) {
    const h = m.get(a.id);
    if (!h || isStale(h.updatedAt)) stale++;
    else if (h.risk === "BAD") bad++;
    else if (h.risk === "WARN") warn++;
  }
  return { bad, warn, stale, total: accs.length };
}

/** (nhớ tạm COUNT_TTL) */
export async function healthCounts(accountIds: string[] | null) {
  return memo(`healthCounts:${JSON.stringify(accountIds)}`, COUNT_TTL, () => healthCountsRaw(accountIds));
}
