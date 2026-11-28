import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { accountFromRequest, checkPageAccount, corsHeaders, json } from "@/lib/extkey";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

const bodySchema = z.object({ pageAccount: z.string().optional(), ebayOrderId: z.string().max(40) });

/** Seller bấm tracking trên eBay (copy + mở Add tracking) → đánh dấu đơn "Đã add tracking". */
export async function POST(req: Request) {
  const account = await accountFromRequest(req);
  if (!account) return json({ error: "Khoá không đúng hoặc acc đã bị khoá." }, 401);
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Dữ liệu không hợp lệ." }, 400);
  const wrongAcc = await checkPageAccount(account, parsed.data.pageAccount);
  if (wrongAcc) return json({ error: wrongAcc, mismatch: true }, 409);
  const { orders, activityLogs } = schema;
  const rows = await db
    .update(orders)
    .set({ status: "ADDED" })
    .where(and(eq(orders.ebayOrderId, parsed.data.ebayOrderId), eq(orders.accountId, account.id), eq(orders.status, "TRACKED")))
    .returning({ id: orders.id });
  if (rows.length) await db.insert(activityLogs).values({ action: "ext_tracking_added", target: rows[0].id, detail: { account: account.name } });
  return json({ ok: true, updated: rows.length });
}
