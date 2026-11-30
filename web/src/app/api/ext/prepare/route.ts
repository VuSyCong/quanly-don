import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { accountFromRequest, checkPageAccount, corsHeaders, json } from "@/lib/extkey";
import { catalogForExtension } from "@/lib/products";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

const bodySchema = z.object({
  pageAccount: z.string().optional(),
  ebayOrderId: z.string().max(40).optional(),
  itemIds: z.array(z.string().max(40)).max(50),
});

/** Trước khi Get: trả danh sách loại phôi + màu, và lựa chọn đã nhớ theo Item ID để điền sẵn. */
export async function POST(req: Request) {
  const account = await accountFromRequest(req);
  if (!account) return json({ error: "Khoá không đúng hoặc acc đã bị khoá." }, 401);
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Dữ liệu không hợp lệ." }, 400);
  const wrongAcc = await checkPageAccount(account, parsed.data.pageAccount);
  if (wrongAcc) return json({ error: wrongAcc, mismatch: true }, 409);

  const { itemIds, ebayOrderId } = parsed.data;
  // Không còn phôi mặc định: ô phôi để trống, người làm phải tự chọn
  const defaultTypeId = null;
  const [types, presets] = await Promise.all([
    catalogForExtension(),
    itemIds.length ? db.select().from(schema.itemPresets).where(inArray(schema.itemPresets.itemId, itemIds)) : [],
  ]);

  // Đơn đã get trước đó: lấy lại đúng lựa chọn của đơn
  const existing: Record<string, { productTypeId: string | null; color: string | null; size: string | null }> = {};
  if (ebayOrderId) {
    const rows = await db
      .select({ itemId: schema.orderItems.itemId, productTypeId: schema.orderItems.productTypeId, color: schema.orderItems.color, size: schema.orderItems.size })
      .from(schema.orderItems)
      .innerJoin(schema.orders, eq(schema.orders.id, schema.orderItems.orderId))
      .where(and(eq(schema.orders.ebayOrderId, ebayOrderId), eq(schema.orders.accountId, account.id)));
    for (const r of rows) existing[r.itemId] = { productTypeId: r.productTypeId, color: r.color, size: r.size };
  }

  return json({
    // Seller không chọn phôi nữa (fulfill chọn trên web): gửi danh sách rỗng để tiện ích ẩn ô Phôi
    productTypes: [] as typeof types,
    defaultTypeId,
    presets: Object.fromEntries(presets.map((p) => [p.itemId, { productTypeId: p.productTypeId, color: p.color }])),
    existing,
  });
}
