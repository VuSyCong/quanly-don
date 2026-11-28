import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { accountFromRequest, checkPageAccount, corsHeaders, json, touchAccount } from "@/lib/extkey";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

const bodySchema = z.object({
  pageAccount: z.string().optional(),
  orderIds: z.array(z.string().max(40)).max(500),
});

/**
 * Trang All orders: tiện ích gửi danh sách mã đơn đang hiển thị,
 * web trả về những đơn đã có (kèm trạng thái) để tiện ích gắn nhãn "cần get" cho phần còn lại.
 */
export async function POST(req: Request) {
  const account = await accountFromRequest(req);
  if (!account) return json({ error: "Khoá không đúng hoặc acc đã bị khoá." }, 401);
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Dữ liệu không hợp lệ." }, 400);
  const { pageAccount, orderIds } = parsed.data;
  const wrongAcc = await checkPageAccount(account, pageAccount);
  if (wrongAcc) return json({ error: wrongAcc, mismatch: true }, 409);

  const rows =
    orderIds.length === 0
      ? []
      : await db
          .select({
            ebayOrderId: schema.orders.ebayOrderId,
            status: schema.orders.status,
            tracking: schema.fulfillments.trackingNumber,
            carrier: schema.fulfillments.carrier,
          })
          .from(schema.orders)
          .leftJoin(
            schema.fulfillments,
            and(eq(schema.fulfillments.orderId, schema.orders.id), eq(schema.fulfillments.active, true)),
          )
          .where(and(eq(schema.orders.accountId, account.id), inArray(schema.orders.ebayOrderId, orderIds)));
  await touchAccount(account.id);
  const known: Record<string, { status: string; tracking?: string; carrier?: string }> = {};
  for (const o of rows) {
    const k = (known[o.ebayOrderId] ??= { status: o.status });
    if (o.tracking) Object.assign(k, { tracking: o.tracking, carrier: o.carrier ?? undefined });
  }
  return json({ known });
}
