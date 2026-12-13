import { z } from "zod";
import { bustMemo } from "@/lib/memo";
import { db, schema } from "@/lib/db";
import { accountFromRequest, checkPageAccount, corsHeaders, json } from "@/lib/extkey";
import { assess, saveHealth } from "@/lib/health";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

const ratio = z.object({ rate: z.number().min(0).max(100), num: z.number().int().min(0).max(1e8), den: z.number().int().min(0).max(1e8) });
const str = z.string().max(200);
const counts = z.array(z.number().int().min(0).max(1e6)).max(6);
const bodySchema = z.object({
  pageAccount: z.string().max(100).optional(),
  data: z.object({
    user: str.optional(),
    bbe: z
      .object({
        status: str,
        next: str.optional(),
        rows: z.array(z.object({ key: str, label: str, ratio, market: z.number().min(0).max(100).nullable(), window: str.optional() })).max(10),
      })
      .optional(),
    ship: z
      .object({
        status: str,
        window: str.optional(),
        next: str.optional(),
        rows: z.array(z.object({ label: str, ascan: ratio, ontime: ratio })).max(20),
      })
      .optional(),
    level: z.object({ refresh: str.optional(), sites: z.array(str).max(10), current: z.array(str).max(10), forecast: z.array(str).max(10) }).optional(),
    metrics: z
      .object({
        refresh: str.optional(),
        inad: z.object({ current: counts, forecast: counts }).optional(),
        inr: z.object({ current: counts, forecast: counts }).optional(),
      })
      .optional(),
  }),
});

/** Tiện ích gửi số trên trang CBT Performance Dashboard (BBE, Shipping, cấp người bán, Service metrics). */
export async function POST(req: Request) {
  const account = await accountFromRequest(req);
  if (!account) return json({ error: "Khoá không đúng hoặc acc đã bị khoá." }, 401);
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Dữ liệu không hợp lệ." }, 400);
  const b = parsed.data;
  if (!b.data.bbe && !b.data.ship && !b.data.level) return json({ error: "Không đọc được số trên trang. Đợi trang tải xong rồi thử lại." }, 400);
  const wrongAcc = await checkPageAccount(account, b.pageAccount);
  if (wrongAcc) return json({ error: wrongAcc, mismatch: true }, 409);
  // Không cập nhật lastSeenAt: mở trang sức khoẻ không phải là lấy đơn
  const risk = await saveHealth(account.id, b.data);
  bustMemo();
  await db.insert(schema.activityLogs).values({ action: "ext_health_sent", target: account.id, detail: { account: account.name, risk } });
  const { reasons } = assess(b.data);
  return json({ ok: true, risk, reasons: reasons.slice(0, 3).map((r) => r.text) });
}
