import { z } from "zod";
import { db, schema } from "@/lib/db";
import { accountFromRequest, checkPageAccount, corsHeaders, json, touchAccount } from "@/lib/extkey";
import { adsToday, daysBetween, isDay, missingDays, saveAds, saveCampaigns } from "@/lib/ads";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

const money = z.number().min(0).max(1_000_000);
const bodySchema = z.object({
  pageAccount: z.string().optional(),
  // Chỉ hỏi ngày còn thiếu (để tiện ích nhắc)
  check: z.boolean().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  priorityFee: money.optional(),
  offsiteFee: money.optional(),
  adSales: money.optional(),
  budget: money.nullish(),
  campaigns: z.number().int().min(0).max(500).optional(),
  // Bảng Campaign overview (tiện ích ≥ 0.4.6)
  rows: z
    .array(
      z.object({
        key: z.string().min(1).max(200),
        name: z.string().max(200),
        type: z.enum(["PRIORITY", "OFFSITE", "GENERAL"]),
        budget: money.nullable(),
        listings: z.number().int().min(0).max(10_000_000).nullable(),
        impressions: z.number().min(0).max(1e10),
        clicks: z.number().min(0).max(1e9),
        sold: z.number().min(0).max(1e7),
        sales: money,
        fees: money,
        limited: z.boolean(),
      }),
    )
    .max(500)
    .optional(),
});

/**
 * Tiện ích trên trang Advertising Dashboard của eBay:
 * - check: trả về các ngày còn thiếu ads của acc (để nhắc seller).
 * - gửi số: chi phí Priority + Offsite, doanh số từ ads, ngân sách của khoảng ngày đang chọn.
 */
export async function POST(req: Request) {
  const account = await accountFromRequest(req);
  if (!account) return json({ error: "Khoá không đúng hoặc acc đã bị khoá." }, 401);
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Dữ liệu không hợp lệ." }, 400);
  const b = parsed.data;
  const wrongAcc = await checkPageAccount(account, b.pageAccount);
  if (wrongAcc) return json({ error: wrongAcc, mismatch: true }, 409);
  await touchAccount(account.id);

  if (!b.check) {
    const from = b.from ?? "";
    const to = b.to ?? from;
    if (!isDay(from) || !isDay(to) || from > to) return json({ error: "Ngày không hợp lệ. Chọn Custom và đúng ngày cần gửi trên eBay." }, 400);
    if (to >= adsToday()) return json({ error: "Số của hôm nay chưa chốt. Chọn ngày hôm qua (hoặc ngày còn thiếu) rồi gửi." }, 400);
    if (daysBetween(from, to).length > 31) return json({ error: "Khoảng ngày quá dài (tối đa 31 ngày)." }, 400);
    const c = (n?: number | null) => Math.round((n ?? 0) * 100);
    const n = b.rows
      ? await saveCampaigns(account.id, from, to, b.rows)
      : await saveAds(account.id, from, to, {
      priorityFee: c(b.priorityFee),
      offsiteFee: c(b.offsiteFee),
      adSales: c(b.adSales),
      budget: b.budget === null || b.budget === undefined ? null : c(b.budget),
    });
    await db.insert(schema.activityLogs).values({
      action: "ext_ads_sent",
      target: account.id,
      detail: { account: account.name, from, to, priorityFee: b.priorityFee, offsiteFee: b.offsiteFee, adSales: b.adSales, budget: b.budget, campaigns: b.campaigns },
    });
    return json({ ok: true, days: n, missing: await missingDays(account.id) });
  }
  return json({ ok: true, missing: await missingDays(account.id) });
}
