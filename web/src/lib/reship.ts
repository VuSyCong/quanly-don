// Đi lại / đi thêm cho một đơn đã đi: tạo đơn supplier mới, không đổi trạng thái đơn eBay.
import { and, eq, notInArray } from "drizzle-orm";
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
  if (suppliers.size !== 1) return { error: "Các sản phẩm phải cùng một supplier (vd cùng Printify, cùng Mango, cùng Merchize hoặc cùng A2K)." };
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
  // Đơn chưa có lần đi chính nào còn hiệu lực (đang Lỗi / chưa đi): lần này trở thành lần đi chính —
  // trạng thái đơn đi theo nó, chi phí tính vào giá vốn supplier (không phải chi phí đi lại)
  const promote = !order.fulfillments.some(
    (f) => f.kind === "ORIGINAL" && f.active && f.externalId && !["canceled", "cancelled", "deleted"].includes(f.status ?? ""),
  );
  const meta = { kind: promote ? ("ORIGINAL" as const) : input.kind, reason: input.reason, note: input.note.slice(0, 500) || null, createdBy: userId, active: true };
  const finish = async () => {
    if (!promote) return;
    await db
      .update(schema.orders)
      .set({ status: "DRAFTED" })
      .where(and(eq(schema.orders.id, orderId), notInArray(schema.orders.status, ["ON_HOLD", "CANCELLED", "ADDED", "DONE", "TRACKED"])));
  };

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
      await finish();
      return { ok: `Đã tạo đơn ${RESHIP_KIND[input.kind].toLowerCase()} Mango ${req.order_id}.` };
    } catch (e) {
      return { error: e instanceof MangoError ? e.message : `Lỗi kết nối Mango: ${(e as Error).message}` };
    }
  }

  if (supplier === "MERCHIZE") {
    const { buildMerchizeOrder } = await import("./fulfill2");
    const { importOrder, MerchizeError } = await import("./merchize");
    const { problems, body } = await buildMerchizeOrder(synthetic);
    if (problems.length) return { error: problems.join(" ") };
    const req = { ...body, tags: [...body.tags, tag] };
    try {
      const res = await importOrder(req);
      await db.insert(fulfillments).values({ ...meta, orderId, supplier: "MERCHIZE", externalId: req.order_id, status: "importing", raw: { request: req, importerId: res?._id } });
      await logActivity(userId, "reship_submit", orderId, { supplier, kind: input.kind, reason: input.reason, ref: req.order_id });
      await finish();
      return { ok: `Đã gửi đơn ${RESHIP_KIND[input.kind].toLowerCase()} sang Merchize (${req.order_id}).` };
    } catch (e) {
      return { error: e instanceof MerchizeError ? e.message : `Lỗi kết nối Merchize: ${(e as Error).message}` };
    }
  }

  if (supplier === "A2K") {
    const { buildA2kOrder } = await import("./fulfill2");
    const { createSingle, A2kError } = await import("./a2k");
    const { getA2kSettings } = await import("./settings");
    const { problems, body } = await buildA2kOrder(synthetic);
    if (problems.length) return { error: problems.join(" ") };
    const req = { ...body, items: body.items.map((x) => ({ ...x, note: tag })) };
    const hold = (await getA2kSettings()).holdMinutes ?? 60;
    try {
      const res = await createSingle(req);
      const ref = res?.order_id ?? req.OrderId;
      await db.insert(fulfillments).values({
        ...meta,
        orderId,
        supplier: "A2K",
        externalId: ref,
        status: "New",
        costProduction: typeof res?.cost === "number" ? Math.round(res.cost * 100) : null,
        raw: { request: req, a2kId: res?.id, placeAt: new Date(Date.now() + hold * 60_000).toISOString() },
      });
      await logActivity(userId, "reship_submit", orderId, { supplier, kind: input.kind, reason: input.reason, ref });
      await finish();
      return { ok: `Đã tạo đơn ${RESHIP_KIND[input.kind].toLowerCase()} A2K ${ref} (chờ xác nhận, tự place sau ${hold} phút).` };
    } catch (e) {
      return { error: e instanceof A2kError ? e.message : `Lỗi kết nối A2K: ${(e as Error).message}` };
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
    await finish();
    return { ok: `Đã tạo đơn ${RESHIP_KIND[input.kind].toLowerCase()} Printify ${res.id} (On hold).` };
  } catch (e) {
    return { error: e instanceof PrintifyError ? e.message : `Lỗi kết nối Printify: ${(e as Error).message}` };
  }
}

/**
 * Sửa các đơn bị kẹt ở tab Lỗi: lần đi chính lỗi nhưng đã có lần đi lại / đi thêm thành công
 * → lấy lần đó làm lần đi chính (trạng thái đơn đi theo nó, chi phí tính vào giá vốn).
 */
export async function promoteStuckReships() {
  const { fulfillments, orders } = schema;
  const rows = await db.query.orders.findMany({ where: eq(orders.status, "FAILED"), with: { fulfillments: true } });
  let n = 0;
  for (const o of rows) {
    const live = (f: (typeof o.fulfillments)[number]) => f.active && f.externalId && !["canceled", "cancelled", "deleted"].includes(f.status ?? "");
    if (o.fulfillments.some((f) => f.kind === "ORIGINAL" && live(f))) continue;
    const r = o.fulfillments.filter((f) => f.kind !== "ORIGINAL" && live(f)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
    if (!r) continue;
    await db.update(fulfillments).set({ kind: "ORIGINAL" }).where(eq(fulfillments.id, r.id));
    await db.update(orders).set({ status: "DRAFTED" }).where(eq(orders.id, o.id));
    await logActivity(null, "reship_promoted", o.id, { fulfillmentId: r.id });
    await syncFulfillment(r.id).catch(() => {});
    n++;
  }
  return n;
}
