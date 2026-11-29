// Đi lại / đi thêm cho một đơn đã đi: tạo đơn supplier mới, không đổi trạng thái đơn eBay.
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { logActivity } from "./auth";
import { buildMangoOrder, buildPrintifyOrder, loadOrder, syncFulfillment, type FullOrder } from "./fulfill";
import { getMangoSettings, getPrintifySettings } from "./settings";
import { PrintifyError, createOrder } from "./printify";
import { MangoError, createOrder as createMango } from "./mango";
import { normalizeSize } from "./sizes";
import { canonicalColor } from "./products";

const { fulfillments } = schema;

export const RESHIP_KIND: Record<string, string> = { RESHIP: "Đi lại", EXTRA: "Đi thêm" };
export const RESHIP_REASONS: Record<string, [string, string][]> = {
  RESHIP: [
    ["DAMAGED", "Hàng lỗi / in sai"],
    ["LOST", "Thất lạc / khách không nhận được"],
    ["WRONG", "Giao nhầm mẫu, màu hoặc size"],
    ["OTHER", "Lý do khác"],
  ],
  EXTRA: [
    ["MORE", "Khách mua thêm"],
    ["GIFT", "Tặng bù / xin lỗi khách"],
    ["OTHER", "Lý do khác"],
  ],
};
export const reasonLabel = (kind: string, reason: string | null) =>
  RESHIP_REASONS[kind]?.find(([k]) => k === reason)?.[1] ?? reason ?? "";

export type ReshipLine = { itemId: string; quantity: number; productTypeId: string | null; color: string | null; size: string | null; designCode: number | null };
export type ReshipInput = {
  kind: "RESHIP" | "EXTRA";
  reason: string;
  note: string;
  lines: ReshipLine[];
  address: { shipName: string; address1: string; address2: string; city: string; state: string; postalCode: string; country: string; phone: string };
};

/** Tạo đơn đi lại / đi thêm. Trả về thông báo hoặc lỗi. */
export async function submitReship(orderId: string, input: ReshipInput, userId: string): Promise<{ ok?: string; error?: string }> {
  const order = await loadOrder(orderId);
  if (!order) return { error: "Không tìm thấy đơn." };
  if (!input.lines.length) return { error: "Chọn ít nhất 1 sản phẩm cần đi." };

  // Dựng lại sản phẩm theo lựa chọn (phôi, màu, size, design, số lượng)
  const items: FullOrder["items"] = [];
  for (const l of input.lines) {
    const it = order.items.find((x) => x.id === l.itemId);
    if (!it) continue;
    const ptId = l.productTypeId || it.productTypeId;
    const productType = ptId ? ((await db.query.productTypes.findFirst({ where: eq(schema.productTypes.id, ptId) })) ?? null) : null;
    let design = it.design;
    if (l.designCode) {
      const d = await db.query.designs.findFirst({ where: eq(schema.designs.code, l.designCode), with: { files: true } });
      if (!d) return { error: `Không có design #${l.designCode}.` };
      design = d;
    }
    items.push({
      ...it,
      quantity: Math.max(1, Math.min(50, l.quantity || 1)),
      productTypeId: ptId,
      productType,
      color: await canonicalColor(ptId, l.color || it.color),
      size: normalizeSize(l.size || it.size || "") || it.size,
      design,
    });
  }
  const suppliers = new Set(items.map((i) => i.productType?.supplier ?? "PRINTIFY"));
  if (suppliers.size !== 1) return { error: "Các sản phẩm phải cùng một supplier (cùng loại phôi Printify hoặc cùng Mango)." };
  const supplier = [...suppliers][0];
  const a = input.address;
  const synthetic: FullOrder = {
    ...order,
    items,
    shipName: a.shipName || order.shipName,
    address1: a.address1 || order.address1,
    address2: a.address2,
    city: a.city || order.city,
    state: a.state,
    postalCode: a.postalCode || order.postalCode,
    country: a.country || order.country,
    phone: a.phone || order.phone,
  };
  const tag = input.kind === "RESHIP" ? "DI LAI" : "DI THEM";
  const meta = { kind: input.kind, reason: input.reason, note: input.note.slice(0, 500) || null, createdBy: userId, active: true };

  if (supplier === "MANGO") {
    const s = await getMangoSettings();
    if (!s.token) return { error: "Chưa kết nối Mango." };
    const { problems, body } = await buildMangoOrder(synthetic);
    if (problems.length) return { error: problems.join(" ") };
    const req = { ...body, note: `${body.note} · ${tag}${input.note ? ` · ${input.note}` : ""}`.slice(0, 250) };
    try {
      const res = await createMango(req);
      const lines = (res as { items?: { base_cost?: number; quantity?: number }[] }).items ?? [];
      await db.insert(fulfillments).values({
        ...meta,
        orderId,
        supplier: "MANGO",
        externalId: res.id ?? req.order_id,
        status: res.status ?? "new_order",
        costProduction: Math.round(lines.reduce((x, y) => x + (y.base_cost ?? 0) * (y.quantity ?? 1), 0) * 100) || Math.round((res.subtotal ?? 0) * 100) || null,
        costShipping: Math.round(((res.shipping_fee ?? 0) + (res.box_fee ?? 0)) * 100),
        costTax: Math.round((res.tax ?? 0) * 100),
        raw: { request: req, mangoOrderId: req.order_id, last: res },
      });
      await logActivity(userId, "reship_submit", orderId, { supplier, kind: input.kind, reason: input.reason, ref: req.order_id });
      return { ok: `Đã tạo đơn ${RESHIP_KIND[input.kind].toLowerCase()} Mango ${req.order_id}.` };
    } catch (e) {
      return { error: e instanceof MangoError ? e.message : `Lỗi kết nối Mango: ${(e as Error).message}` };
    }
  }

  const s = await getPrintifySettings();
  if (!s.shopId) return { error: "Chưa chọn shop Printify." };
  const { problems, body } = await buildPrintifyOrder(synthetic);
  if (problems.length) return { error: problems.join(" ") };
  const req = { ...body, label: `${order.ebayOrderId} ${tag} ${order.account.name}`.slice(0, 100) };
  try {
    const res = await createOrder(s.shopId, req);
    const [f] = await db
      .insert(fulfillments)
      .values({ ...meta, orderId, supplier: "PRINTIFY", externalId: res.id, status: "on-hold", raw: { request: req } })
      .returning();
    await syncFulfillment(f.id).catch(() => {});
    await logActivity(userId, "reship_submit", orderId, { supplier, kind: input.kind, reason: input.reason, printifyOrderId: res.id });
    return { ok: `Đã tạo đơn ${RESHIP_KIND[input.kind].toLowerCase()} Printify ${res.id} (On hold).` };
  } catch (e) {
    return { error: e instanceof PrintifyError ? e.message : `Lỗi kết nối Printify: ${(e as Error).message}` };
  }
}
