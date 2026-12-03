// Đi đơn sang Merchize (đơn AU, đẩy sản xuất luôn) và A2K (đơn US, giữ New rồi tự "place" sau một khoảng chờ).
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "./db";
import type { OrderStatus } from "@/db/schema";
import { ensureLocal } from "./filecache";
import { publicFileUrl } from "./pubfile";
import { fitToPrintSize, printSizeOf } from "./printcanvas";
import { countryCode } from "./country";
import { resolveVariant } from "./products";
import { logActivity } from "./auth";
import { getA2kSettings } from "./settings";
import { MERCHIZE_IDENTIFIER, MerchizeError, cancelMerchize, importOrder, orderDetail, orderTracking, pickTracking } from "./merchize";
import { A2kError, createSingle, deleteA2kOrder, getA2kOrder, pickPrintSize, pickShippingMethod, placeOrder } from "./a2k";
import type { FullOrder, SubmitResult } from "./fulfill";

const { orders, fulfillments } = schema;
const KEEP: OrderStatus[] = ["ADDED", "DONE", "CANCELLED"];
const bigEbay = (url: string | null) => (url ? url.replace(/s-l\d+(\.\w+)/, "s-l1600$1") : null);
const cents = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 100) : null);

function splitName(order: FullOrder) {
  const full = (order.shipName ?? order.buyerName ?? "").trim();
  const sp = full.lastIndexOf(" ");
  return { full: full || "Customer", first: sp > 0 ? full.slice(0, sp) : full || "Customer", last: sp > 0 ? full.slice(sp + 1) : "." };
}

/** File in của 1 món: link công khai theo vị trí (FRONT/BACK/SLEEVE_L/SLEEVE_R/HOOD). */
async function printFiles(it: FullOrder["items"][number], problems: string[], name: string) {
  const out: Record<string, string> = {};
  for (const f of it.design?.files ?? []) {
    try {
      await ensureLocal(f);
    } catch (e) {
      problems.push(`${name}: không tải được file design từ link (${(e as Error).message}).`);
      continue;
    }
    try {
      out[f.position] = publicFileUrl(await fitToPrintSize(f, it.productType));
    } catch (e) {
      problems.push(`${name}: không canh được design vào khổ in (${(e as Error).message}).`);
    }
  }
  return out;
}

/** Kiểm tra chung + tìm biến thể (SKU) cho từng món. */
async function linesOf(order: FullOrder, problems: string[]) {
  const lines: { it: FullOrder["items"][number]; sku: string; files: Record<string, string>; name: string }[] = [];
  for (const it of order.items) {
    const name = `"${it.title.slice(0, 40)}…"`;
    if (!it.productType) problems.push(`${name}: chưa chọn loại phôi.`);
    if (!it.color) problems.push(`${name}: chưa có màu áo.`);
    if (!it.size) problems.push(`${name}: chưa có size.`);
    if (!it.design || !it.design.files.length) problems.push(`${name}: chưa có design.`);
    if (!it.productType || !it.color || !it.size || !it.design) continue;
    const v = await resolveVariant(it.productType.id, it.color, it.size);
    if (!v?.sku) {
      problems.push(`${name}: phôi ${it.productType.name} không có màu "${it.color}" size "${it.size}".`);
      continue;
    }
    const files = await printFiles(it, problems, name);
    if (!Object.keys(files).length) continue;
    lines.push({ it, sku: v.sku, files, name });
  }
  if (!order.address1 || !order.city || !order.postalCode) problems.push("Địa chỉ giao hàng thiếu (địa chỉ, thành phố hoặc mã bưu điện).");
  if (!countryCode(order.country)) problems.push(`Không nhận ra nước "${order.country ?? ""}".`);
  return lines;
}

const refId = (order: FullOrder) => `${order.ebayOrderId}-${Date.now().toString(36)}`;

// ───────────────────────── Merchize ─────────────────────────

export async function buildMerchizeOrder(order: FullOrder) {
  const problems: string[] = [];
  const lines = await linesOf(order, problems);
  const items = lines.map(({ it, sku, files, name }) => {
    if (!files.FRONT && !files.BACK) problems.push(`${name}: design cần có mặt trước hoặc mặt sau.`);
    const image = bigEbay(it.imageUrl) ?? files.FRONT ?? files.BACK;
    return {
      name: it.title.slice(0, 200),
      merchize_sku: sku,
      quantity: it.quantity,
      ...((it.productType?.config as { printingMethod?: string } | null)?.printingMethod
        ? { printing_method: (it.productType!.config as { printingMethod: string }).printingMethod }
        : {}),
      image,
      ...(files.FRONT ? { design_front: files.FRONT } : {}),
      ...(files.BACK ? { design_back: files.BACK } : {}),
      ...(files.SLEEVE_L || files.SLEEVE_R ? { design_sleeve: files.SLEEVE_L ?? files.SLEEVE_R } : {}),
      ...(files.HOOD ? { design_hood: files.HOOD } : {}),
    };
  });
  const n = splitName(order);
  const body = {
    order_id: refId(order),
    identifier: MERCHIZE_IDENTIFIER,
    shipping_info: {
      full_name: n.full,
      address_1: order.address1,
      address_2: order.address2 ?? "",
      city: order.city,
      state: order.state ?? "",
      postcode: order.postalCode,
      country: countryCode(order.country) ?? "",
      phone: order.phone ?? "",
    },
    tags: ["ebay", order.account.name],
    items,
  };
  return { problems, body };
}

/** Dựng nhóm đơn (gộp cùng địa chỉ thành 1 đơn supplier). */
function mergeBodies<T extends { items: unknown[] }>(good: { order: FullOrder; body: T }[]) {
  const ranges: { start: number; count: number }[] = [];
  const items: unknown[] = [];
  for (const g of good) {
    ranges.push({ start: items.length, count: g.body.items.length });
    items.push(...g.body.items);
  }
  return { ranges, body: { ...good[0].body, items } };
}

async function unlinkCanceled(orderId: string) {
  await db
    .update(fulfillments)
    .set({ active: false })
    .where(and(eq(fulfillments.orderId, orderId), eq(fulfillments.kind, "ORIGINAL"), inArray(fulfillments.status, ["canceled", "cancelled", "deleted"])));
}

export async function submitMerchizeGroup(group: FullOrder[], userId: string): Promise<SubmitResult[]> {
  const results: SubmitResult[] = [];
  const fail = (o: FullOrder, message: string): SubmitResult => ({ orderId: o.id, ebayOrderId: o.ebayOrderId, ok: false, message });
  if (!process.env.APP_URL) return group.map((o) => fail(o, "Server thiếu APP_URL nên Merchize không tải được file design."));
  const good: { order: FullOrder; body: Awaited<ReturnType<typeof buildMerchizeOrder>>["body"] }[] = [];
  for (const order of group) {
    const { problems, body } = await buildMerchizeOrder(order);
    if (problems.length) results.push(fail(order, problems.join(" ")));
    else good.push({ order, body });
  }
  if (!good.length) return results;
  for (const g of good) await unlinkCanceled(g.order.id);
  const { ranges, body } = mergeBodies(good);
  const merged = good.length > 1;
  try {
    const res = await importOrder(body);
    for (let i = 0; i < good.length; i++) {
      const g = good[i];
      await db.insert(fulfillments).values({
        orderId: g.order.id,
        supplier: "MERCHIZE",
        externalId: body.order_id,
        status: "importing",
        createdBy: userId,
        raw: { request: body, importerId: res?._id, lineStart: ranges[i].start, lineCount: ranges[i].count, groupSize: good.length },
      });
      await db.update(orders).set({ status: "DRAFTED" }).where(eq(orders.id, g.order.id));
      await logActivity(userId, "merchize_submit", g.order.id, { ref: body.order_id, merged });
      results.push({
        orderId: g.order.id,
        ebayOrderId: g.order.ebayOrderId,
        ok: true,
        message: merged ? `Đã gộp ${good.length} đơn gửi Merchize (${body.order_id}).` : `Đã gửi đơn sang Merchize (${body.order_id}).`,
      });
    }
  } catch (e) {
    const msg = e instanceof MerchizeError ? e.message : `Lỗi kết nối Merchize: ${(e as Error).message}`;
    for (const g of good) {
      await db.insert(fulfillments).values({ orderId: g.order.id, supplier: "MERCHIZE", error: msg, active: false, createdBy: userId, raw: { request: body } });
      await db.update(orders).set({ status: "FAILED" }).where(eq(orders.id, g.order.id));
      await logActivity(userId, "merchize_submit_error", g.order.id, { error: msg });
      results.push(fail(g.order, msg));
    }
  }
  return results;
}

type F = typeof fulfillments.$inferSelect & { order: typeof orders.$inferSelect };

async function setOrderStatus(f: F, next: OrderStatus) {
  if (f.kind === "ORIGINAL" && !KEEP.includes(f.order.status) && f.order.status !== "ON_HOLD" && next !== f.order.status)
    await db.update(orders).set({ status: next }).where(eq(orders.id, f.orderId));
}

export async function syncMerchize(f: F, markCanceled: (f: F) => Promise<void>) {
  const ref = f.externalId!;
  const meta = (f.raw ?? {}) as { groupSize?: number; code?: string };
  const share = Math.max(1, meta.groupSize ?? 1);
  let d;
  try {
    d = await orderDetail(ref);
  } catch (e) {
    // Merchize nhập đơn không đồng bộ: chưa thấy đơn thì chờ, quá 2 giờ thì báo lỗi để người làm kiểm tra
    if (e instanceof MerchizeError && (e.status === 404 || /not found/i.test(e.message))) {
      const late = Date.now() - f.createdAt.getTime() > 2 * 3600_000;
      await db
        .update(fulfillments)
        .set({ lastSyncAt: new Date(), error: late ? "Merchize chưa có đơn này sau 2 giờ — có thể nhập đơn lỗi, kiểm tra trên Merchize." : null })
        .where(eq(fulfillments.id, f.id));
      return;
    }
    throw e;
  }
  if (!d) return;
  const status = (d.order_status ?? "unfulfilled").toLowerCase();
  const fc = d.fulfillment_cost ?? {};
  const total = typeof fc.total === "number" ? fc.total : null;
  const prod = typeof fc.fulfillment_cost === "number" ? fc.fulfillment_cost : null;
  const ship = typeof fc.shipping_cost === "number" ? fc.shipping_cost : null;
  let t: { number?: string; carrier?: string; url?: string } = {};
  try {
    t = pickTracking(await orderTracking(ref));
  } catch {}
  await db
    .update(fulfillments)
    .set({
      status,
      costProduction: prod !== null ? cents(prod / share) : f.costProduction,
      costShipping: ship !== null ? cents(ship / share) : f.costShipping,
      costTax: total !== null ? cents(Math.max(0, total - (prod ?? 0) - (ship ?? 0)) / share) : f.costTax,
      trackingNumber: t.number ?? f.trackingNumber,
      carrier: t.carrier ?? f.carrier,
      trackingUrl: t.url ?? f.trackingUrl,
      lastSyncAt: new Date(),
      error: null,
      raw: { ...meta, ...((f.raw as object) ?? {}), code: d.code ?? meta.code, last: d },
    })
    .where(eq(fulfillments.id, f.id));
  if (/cancel|refund/.test(status)) return markCanceled({ ...f, status: "canceled" });
  await setOrderStatus(f, t.number ?? f.trackingNumber ? "TRACKED" : "PRODUCING");
}

export async function cancelMerchizeOrder(f: { externalId: string | null; raw: unknown }) {
  const code = (f.raw as { code?: string } | null)?.code ?? "";
  await cancelMerchize(code, f.externalId ?? "");
}

// ───────────────────────── A2K ─────────────────────────

export async function buildA2kOrder(order: FullOrder) {
  const problems: string[] = [];
  const lines = await linesOf(order, problems);
  let pt: FullOrder["items"][number]["productType"] = null;
  const items = [];
  for (const { it, sku, files } of lines) {
    pt ??= it.productType;
    const tech = (it.productType?.config as { printTech?: string } | null)?.printTech || "DTG Print";
    // A2K bắt buộc khổ in (inch) cho mặt nào có design; tính từ khổ in px của phôi ở 300 DPI
    const size = files.FRONT || files.BACK ? await pickPrintSize(printSizeOf(it.productType)) : null;
    items.push({
      sku,
      quantity: it.quantity,
      front_url: files.FRONT ?? "",
      mockup_front_url: bigEbay(it.imageUrl) ?? "",
      back_url: files.BACK ?? "",
      mockup_back_url: "",
      left_sleeve: files.SLEEVE_L ?? "",
      right_sleeve: files.SLEEVE_R ?? "",
      mockup_left_sleeve: "",
      mockup_right_sleeve: "",
      note: "",
      print_tech: tech,
      ...(files.FRONT && size ? { print_size_front: size } : {}),
      ...(files.BACK && size ? { print_size_back: size } : {}),
    });
  }
  const n = splitName(order);
  const p = pt as FullOrder["items"][number]["productType"];
  const body = {
    OrderId: refId(order),
    FirstName: n.first,
    LastName: n.last,
    Phone: order.phone ?? "",
    AddressLine1: order.address1 ?? "",
    AddressLine2: order.address2 ?? "",
    City: order.city ?? "",
    StateOrRegion: order.state ?? "",
    Zip: order.postalCode ?? "",
    CountryCode: countryCode(order.country) ?? "",
    order_source: "eBay",
    seller: order.account.name,
    shipping_method: await pickShippingMethod(p?.shippingMethod),
    items,
  };
  return { problems, body };
}

export async function submitA2kGroup(group: FullOrder[], userId: string): Promise<SubmitResult[]> {
  const results: SubmitResult[] = [];
  const fail = (o: FullOrder, message: string): SubmitResult => ({ orderId: o.id, ebayOrderId: o.ebayOrderId, ok: false, message });
  if (!process.env.APP_URL) return group.map((o) => fail(o, "Server thiếu APP_URL nên A2K không tải được file design."));
  const s = await getA2kSettings();
  const holdMin = s.holdMinutes ?? 60;
  const good: { order: FullOrder; body: Awaited<ReturnType<typeof buildA2kOrder>>["body"] }[] = [];
  for (const order of group) {
    const { problems, body } = await buildA2kOrder(order);
    if (problems.length) results.push(fail(order, problems.join(" ")));
    else good.push({ order, body });
  }
  if (!good.length) return results;
  for (const g of good) await unlinkCanceled(g.order.id);
  const { ranges, body } = mergeBodies(good);
  const merged = good.length > 1;
  const placeAt = new Date(Date.now() + holdMin * 60_000).toISOString();
  try {
    const res = await createSingle(body);
    const ref = res?.order_id ?? body.OrderId;
    for (let i = 0; i < good.length; i++) {
      const g = good[i];
      const [f] = await db
        .insert(fulfillments)
        .values({
          orderId: g.order.id,
          supplier: "A2K",
          externalId: ref,
          status: "New",
          createdBy: userId,
          costProduction: typeof res?.cost === "number" ? cents(res.cost / good.length) : null,
          raw: { request: body, a2kId: res?.id, placeAt, lineStart: ranges[i].start, lineCount: ranges[i].count, groupSize: good.length },
        })
        .returning();
      await db.update(orders).set({ status: "DRAFTED" }).where(eq(orders.id, g.order.id));
      await logActivity(userId, "a2k_submit", g.order.id, { ref, merged, fulfillmentId: f.id });
      const at = new Date(placeAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
      results.push({
        orderId: g.order.id,
        ebayOrderId: g.order.ebayOrderId,
        ok: true,
        message: `${merged ? `Đã gộp ${good.length} đơn vào` : "Đã tạo"} đơn A2K ${ref} (chờ xác nhận, tự place lúc ${at}).`,
      });
    }
  } catch (e) {
    const msg = e instanceof A2kError ? e.message : `Lỗi kết nối A2K: ${(e as Error).message}`;
    for (const g of good) {
      await db.insert(fulfillments).values({ orderId: g.order.id, supplier: "A2K", error: msg, active: false, createdBy: userId, raw: { request: body } });
      await db.update(orders).set({ status: "FAILED" }).where(eq(orders.id, g.order.id));
      await logActivity(userId, "a2k_submit_error", g.order.id, { error: msg });
      results.push(fail(g.order, msg));
    }
  }
  return results;
}

const isNew = (s: string | null | undefined) => (s ?? "").toLowerCase() === "new";

export async function syncA2k(f: F, markCanceled: (f: F) => Promise<void>) {
  let o;
  try {
    o = await getA2kOrder(f.externalId!);
  } catch (e) {
    if (e instanceof A2kError && e.status === 404) return markCanceled({ ...f, status: "deleted" });
    throw e;
  }
  if (!o) return;
  const meta = (f.raw ?? {}) as { groupSize?: number };
  const share = Math.max(1, meta.groupSize ?? 1);
  const status = o.Status ?? f.status ?? "New";
  await db
    .update(fulfillments)
    .set({
      status,
      costProduction: typeof o.product_fee === "number" ? cents(o.product_fee / share) : f.costProduction,
      costShipping: typeof o.ship_fee === "number" ? cents(o.ship_fee / share) : f.costShipping,
      costTax: typeof o.surcharge_box_fee === "number" ? cents(o.surcharge_box_fee / share) : f.costTax,
      trackingNumber: o.tracking_number ?? f.trackingNumber,
      carrier: o.carrier ?? f.carrier,
      trackingUrl: o.tracking_url ?? f.trackingUrl,
      lastSyncAt: new Date(),
      error: null,
      raw: { ...meta, ...((f.raw as object) ?? {}), last: o },
    })
    .where(eq(fulfillments.id, f.id));
  if (/cancel/i.test(status)) return markCanceled({ ...f, status: "canceled" });
  await setOrderStatus(f, o.tracking_number ? "TRACKED" : isNew(status) ? "DRAFTED" : "PRODUCING");
}

/** Place 1 đơn A2K (xác nhận, trừ tiền, sản xuất). Đơn gộp: place 1 lần cho mã chung. */
export async function placeA2k(externalId: string, userId: string | null) {
  const rows = await db.query.fulfillments.findMany({ where: and(eq(fulfillments.supplier, "A2K"), eq(fulfillments.externalId, externalId), eq(fulfillments.active, true)) });
  if (!rows.length) return { error: "Không tìm thấy đơn A2K." };
  if (!rows.some((r) => isNew(r.status))) return { error: "Đơn A2K này đã được xác nhận rồi." };
  try {
    const r = await placeOrder(externalId);
    await db
      .update(fulfillments)
      .set({ status: r?.status ?? "Confirmed", error: null, lastSyncAt: new Date() })
      .where(and(eq(fulfillments.supplier, "A2K"), eq(fulfillments.externalId, externalId)));
    for (const x of rows) {
      await db.update(orders).set({ status: "PRODUCING" }).where(and(eq(orders.id, x.orderId), eq(orders.status, "DRAFTED")));
      await logActivity(userId, "a2k_place", x.orderId, { ref: externalId });
    }
    return { ok: `Đã xác nhận đơn A2K ${externalId}${typeof r?.total === "number" ? ` ($${r.total.toFixed(2)})` : ""}.` };
  } catch (e) {
    const msg = (e as Error).message;
    await db.update(fulfillments).set({ error: msg, lastSyncAt: new Date() }).where(and(eq(fulfillments.supplier, "A2K"), eq(fulfillments.externalId, externalId)));
    return { error: msg };
  }
}

/** Tự place các đơn A2K đã hết thời gian chờ. Đơn eBay đang tạm giữ / đã huỷ thì không place. */
export async function placeDueA2k() {
  const due = await db
    .select({ externalId: fulfillments.externalId, orderStatus: orders.status })
    .from(fulfillments)
    .innerJoin(orders, eq(orders.id, fulfillments.orderId))
    .where(
      and(
        eq(fulfillments.supplier, "A2K"),
        eq(fulfillments.active, true),
        eq(fulfillments.status, "New"),
        sql`(${fulfillments.raw}->>'placeAt')::timestamptz <= now()`,
      ),
    );
  const blocked = new Set(due.filter((d) => d.orderStatus === "ON_HOLD" || d.orderStatus === "CANCELLED").map((d) => d.externalId));
  const refs = [...new Set(due.map((d) => d.externalId).filter((x): x is string => !!x && !blocked.has(x)))];
  let n = 0;
  for (const ref of refs) if ((await placeA2k(ref, null)).ok) n++;
  return n;
}

/** Huỷ đơn A2K: chỉ xoá được khi còn New (chưa place). */
export async function cancelA2kOrder(f: { externalId: string | null; status: string | null }) {
  if (!isNew(f.status)) throw new Error("Đơn A2K đã xác nhận (place) nên không huỷ qua API được — liên hệ A2K để huỷ.");
  await deleteA2kOrder(f.externalId!);
}

export const placeAtOf = (raw: unknown) => {
  const p = (raw as { placeAt?: string } | null)?.placeAt;
  return p ? new Date(p) : null;
};
