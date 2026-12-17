import { z } from "zod";
import { bustMemo } from "@/lib/memo";
import { db, schema } from "@/lib/db";
import { accountFromRequest, checkPageAccount, corsHeaders, json } from "@/lib/extkey";
import { saveFunds } from "@/lib/funds";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

const money = z.number().min(-1e8).max(1e8).nullable();
const bodySchema = z.object({
  pageAccount: z.string().max(100).optional(),
  total: money,
  available: money,
  processing: money,
  onHold: money,
  schedule: z.string().max(40).nullable(),
  currency: z.string().max(10).optional(),
});

/** Tiện ích gửi số tiền trên trang Payments → Summary (ebay.com / ebay.com.au). */
export async function POST(req: Request) {
  const account = await accountFromRequest(req);
  if (!account) return json({ error: "Khoá không đúng hoặc acc đã bị khoá." }, 401);
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Dữ liệu không hợp lệ." }, 400);
  const b = parsed.data;
  if (b.total == null && b.available == null) return json({ error: "Không đọc được số tiền trên trang. Đợi trang tải xong rồi thử lại." }, 400);
  if (b.currency && b.currency !== "USD") return json({ error: `Trang đang hiện tiền ${b.currency}. Web chỉ nhận USD.` }, 400);
  const wrongAcc = await checkPageAccount(account, b.pageAccount);
  if (wrongAcc) return json({ error: wrongAcc, mismatch: true }, 409);
  await saveFunds(account.id, b);
  bustMemo();
  await db.insert(schema.activityLogs).values({ action: "ext_funds_sent", target: account.id, detail: { account: account.name } });
  return json({ ok: true });
}
