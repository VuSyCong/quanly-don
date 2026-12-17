import { applyEbayCancel } from "@/lib/hold";
import { z } from "zod";
import { and, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { matchOrder } from "@/lib/matching";
import { ensureItemHashes } from "@/lib/imagehash";
import { normalizeSize, sizeFromVariation } from "@/lib/sizes";
import { parseShipBy, shipRef } from "@/lib/shipby";
import { canonicalColor } from "@/lib/products";
import { accountFromRequest, checkPageAccount, corsHeaders, json } from "@/lib/extkey";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

const str = z.string().trim().max(2000).nullish();
const num = z.number().finite().nullish();

const itemSchema = z.object({
  itemId: z.string().min(1).max(40),
  transactionId: str,
  variationId: str,
  title: z.string().max(500),
  imageUrl: str,
  imageNote: str,
  variation: str,
  quantity: z.number().int().min(1).max(999).default(1),
  price: num,
  productTypeId: z.string().max(60).nullish(),
  color: z.string().trim().max(60).nullish(),
  size: z.string().trim().max(20).nullish(),
});

const orderSchema = z.object({
  pageAccount: z.string().optional(),
  ebayOrderId: z.string().min(5).max(40),
  salesRecord: str,
  soldDate: str,
  paidDate: str,
  shipBy: str,
  buyerName: str,
  buyerUsername: str,
  shipName: str,
  address1: str,
  address2: str,
  city: str,
  state: str,
  postalCode: str,
  country: str,
  phone: str,
  shippingService: str,
  orderTotal: num,
  earnings: num,
  currency: z.string().max(10).nullish(),
  // Tiền khách trả (site AU: AU $) có thể khác tiền nhận về (earnings, US $)
  buyerCurrency: z.string().max(10).nullish(),
  buyerNote: str,
  // Trạng thái huỷ đọc trên trang chi tiết eBay
  ebayCancel: z.enum(["REQUESTED", "CANCELED"]).nullish(),
  items: z.array(itemSchema).min(1).max(50),
  raw: z.unknown().optional(),
});

/** Ghi chú dạng "Personalization: ... Text: <nội dung>" → lấy phần nội dung khách muốn in. */
function parsePersonalization(note?: string | null) {
  if (!note || !/personali[sz]ation/i.test(note)) return { personalized: false, text: null };
  const m = note.match(/Text:\s*([\s\S]+)$/i);
  return { personalized: true, text: m ? m[1].trim() : null };
}

const ADDR_KEYS = ["shipName", "address1", "address2", "city", "state", "postalCode", "country", "phone"] as const;

/** Trang Order details: tiện ích gửi đầy đủ đơn khi seller bấm Get. Gọi lại thì cập nhật, không tạo trùng. */
export async function POST(req: Request) {
  const account = await accountFromRequest(req);
  if (!account) return json({ error: "Khoá không đúng hoặc acc đã bị khoá." }, 401);

  const parsed = orderSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return json({ error: "Dữ liệu đơn không hợp lệ.", detail: parsed.error.issues.slice(0, 5) }, 400);
  }
  const { items, pageAccount, raw, ebayCancel, ...o } = parsed.data;
  const wrongAcc = await checkPageAccount(account, pageAccount);
  if (wrongAcc) return json({ error: wrongAcc, mismatch: true }, 409);

  const { orders, orderItems, ebayAccounts, activityLogs, itemPresets, productTypes } = schema;
  const validTypes = new Set((await db.select({ id: productTypes.id }).from(productTypes)).map((t) => t.id));
  const existing = await db.query.orders.findFirst({ where: eq(orders.ebayOrderId, o.ebayOrderId) });
  if (existing && existing.accountId !== account.id) {
    return json({ error: "Đơn này đã được get từ một acc khác." }, 409);
  }

  const p = parsePersonalization(o.buyerNote);
  const money = (n: number | null | undefined) => (n === null || n === undefined ? null : n.toFixed(2));
  const data = {
    ...o,
    orderTotal: money(o.orderTotal),
    earnings: money(o.earnings),
    personalized: p.personalized,
    personalizationText: p.text,
    shipByAt: parseShipBy(o.shipBy, shipRef(o.soldDate, existing?.createdAt)),
    soldAt: shipRef(o.soldDate, existing?.createdAt),
    raw: raw ?? null,
  };
  // Địa chỉ đã sửa tay trên web: giữ nguyên, chỉ cập nhật bản gốc từ eBay
  if (existing?.originalAddress) {
    const orig: Record<string, string | null> = {};
    for (const k of ADDR_KEYS) {
      orig[k] = (data as Record<string, unknown>)[k] as string | null ?? null;
      delete (data as Record<string, unknown>)[k];
    }
    (data as Record<string, unknown>).originalAddress = orig;
  }

  const saved = await db.transaction(async (tx) => {
    const [row] = existing
      ? await tx.update(orders).set(data).where(eq(orders.id, existing.id)).returning()
      : await tx.insert(orders).values({ ...data, accountId: account.id }).returning();

    // Sản phẩm: khớp theo Item ID + transaction ID; cập nhật nếu đã có, thêm nếu chưa
    const current = await tx.select().from(orderItems).where(eq(orderItems.orderId, row.id));
    for (const it of items) {
      // Phôi do fulfill chọn trên web: bỏ qua phôi tiện ích gửi lên (kể cả bản tiện ích cũ)
      const { productTypeId: _ignored, color, size, ...rest } = it;
      void _ignored;
      // Dòng tách ra (splitFrom) không có trên eBay: chỉ khớp với dòng gốc
      const match0 = current.find((c) => !c.splitFrom && c.itemId === it.itemId && (c.transactionId ?? null) === (it.transactionId ?? null));
      // Món mới: lấy lại phôi fulfill đã chọn cho Item ID này lần trước (nếu phôi còn)
      let productTypeId: string | null = match0?.productTypeId ?? null;
      if (!match0) {
        const [pre] = await tx.select({ pt: itemPresets.productTypeId }).from(itemPresets).where(eq(itemPresets.itemId, it.itemId));
        productTypeId = pre?.pt && validTypes.has(pre.pt) ? pre.pt : null;
      }
      const values: Record<string, unknown> = { ...rest, price: money(it.price) };
      if (!match0) values.productTypeId = productTypeId;
      if (color !== undefined) values.color = color ? await canonicalColor(productTypeId, color) : null;
      const sz = size || sizeFromVariation(it.variation);
      if (sz) values.size = normalizeSize(sz);
      // Ảnh đã dùng cho từ 2 listing khác trở lên = ảnh mẫu dùng chung → vẫn lưu & hiện ảnh,
      // chỉ không dùng để ghép design bằng ảnh (trước đây bị xoá ảnh luôn)
      const guid = it.imageUrl?.match(/\/g\/([^/]+)\//)?.[1];
      let shared = false;
      if (guid) {
        const [{ n }] = await tx
          .select({ n: sql<number>`count(distinct ${orderItems.itemId})::int` })
          .from(orderItems)
          .where(and(sql`${orderItems.imageUrl} like ${"%/g/" + guid + "/%"}`, ne(orderItems.itemId, it.itemId)));
        shared = n >= 2;
      }
      values.imageShared = shared;
      if (shared) {
        values.imageHash = null;
        values.printHash = null;
      }
      values.imageNote = it.imageUrl ? null : (it.imageNote ?? "Tiện ích không lấy được ảnh trên trang eBay");
      const match = match0;
      // Dòng gốc đã tách: giữ số lượng / màu / size đã chia trên web
      if (match?.split) {
        delete values.quantity;
        delete values.color;
        delete values.size;
      }
      // Ảnh đổi thì tính lại dấu ảnh
      if (match && (match.imageUrl ?? null) !== ((values.imageUrl as string | null | undefined) ?? null)) {
        values.imageHash = null;
        values.printHash = null;
      }
      if (match) await tx.update(orderItems).set(values).where(eq(orderItems.id, match.id));
      else await tx.insert(orderItems).values({ ...(values as typeof orderItems.$inferInsert), orderId: row.id });
      // Nhớ màu theo Item ID cho lần sau (phôi chỉ do fulfill lưu)
      if (color) {
        await tx.insert(itemPresets).values({ itemId: it.itemId, color }).onConflictDoUpdate({ target: itemPresets.itemId, set: { color } });
      }
    }
    await tx.update(ebayAccounts).set({ lastSeenAt: new Date() }).where(eq(ebayAccounts.id, account.id));
    await tx.insert(activityLogs).values({
      action: existing ? "ext_order_update" : "ext_order_create",
      target: row.id,
      detail: { account: account.name, ebayOrderId: o.ebayOrderId },
    });
    return row;
  });

  // Ghép design ngay khi đơn về; lỗi ghép không làm hỏng việc get đơn
  let status = saved.status;
  try {
    if (ebayCancel !== "CANCELED") {
      await ensureItemHashes(saved.id);
      await matchOrder(saved.id);
    }
  } catch (e) {
    console.error("matchOrder", e);
  }
  // Đơn đã huỷ trên eBay → lưu thẳng Đã huỷ (không vào danh sách đi đơn); khách xin huỷ → tạm giữ
  if (ebayCancel) await applyEbayCancel(account.id, saved.ebayOrderId, ebayCancel);
  const after = await db.query.orders.findFirst({ where: eq(orders.id, saved.id), columns: { status: true } });
  status = after?.status ?? status;
  return json({ ok: true, created: !existing, orderId: saved.id, status });
}
