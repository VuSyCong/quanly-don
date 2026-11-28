import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { accountFromRequest, corsHeaders, json, touchAccount } from "@/lib/extkey";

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
  if (pageAccount && pageAccount.toLowerCase() !== account.name.toLowerCase()) {
    return json(
      { error: `Trình duyệt đang đăng nhập ${pageAccount}, nhưng tiện ích cài cho ${account.name}.`, mismatch: true },
      409,
    );
  }

  const rows =
    orderIds.length === 0
      ? []
      : await db
          .select({ ebayOrderId: schema.orders.ebayOrderId, status: schema.orders.status })
          .from(schema.orders)
          .where(and(eq(schema.orders.accountId, account.id), inArray(schema.orders.ebayOrderId, orderIds)));
  await touchAccount(account.id);
  return json({ known: Object.fromEntries(rows.map((o) => [o.ebayOrderId, { status: o.status }])) });
}
