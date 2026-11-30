import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { accountFromRequest, checkPageAccount, corsHeaders, json } from "@/lib/extkey";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

const bodySchema = z.object({ pageAccount: z.string().optional(), ebayOrderId: z.string().max(40) });

/** Seller bấm tracking trên eBay (copy + mở Add tracking): chỉ ghi lịch sử, không đổi trạng thái. */
export async function POST(req: Request) {
  const account = await accountFromRequest(req);
  if (!account) return json({ error: "Khoá không đúng hoặc acc đã bị khoá." }, 401);
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Dữ liệu không hợp lệ." }, 400);
  const wrongAcc = await checkPageAccount(account, parsed.data.pageAccount);
  if (wrongAcc) return json({ error: wrongAcc, mismatch: true }, 409);
  // Bấm nút tracking chỉ copy + mở hộp Add tracking. Trạng thái "Đã add lên eBay" do tiện ích đọc thấy
  // tracking trên đơn eBay (xem /api/ext/known), nên bản tiện ích cũ gọi vào đây cũng không đổi gì.
  const o = await db.query.orders.findFirst({
    where: and(eq(schema.orders.ebayOrderId, parsed.data.ebayOrderId), eq(schema.orders.accountId, account.id)),
    columns: { id: true },
  });
  if (o) await db.insert(schema.activityLogs).values({ action: "ext_tracking_copied", target: o.id, detail: { account: account.name } });
  return json({ ok: true, updated: 0 });
}
