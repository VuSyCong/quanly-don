// Đi đơn sang Printify và đồng bộ trạng thái / giá vốn / tracking.
import { ensureLocal } from "./filecache";
import { and, desc, eq, inArray, isNotNull, isNull, lt, ne, notInArray, or } from "drizzle-orm";
import { db, schema } from "./db";
import type { OrderStatus } from "@/db/schema";
import { countryCode } from "./country";
import { fitToPrintSize } from "./printcanvas";
import { publicFileUrl } from "./pubfile";
import { createOrder, getOrder, PrintifyError, type POrder } from "./printify";
import { DEFAULT_PLACEMENT, resolveVariant, type Placement } from "./products";
import { getMangoSettings, getPrintifySettings, savePrintifySettings } from "./settings";
import { MANGO_STATUS_LABEL, MangoError, createOrder as createMango, getOrder as getMango, type MangoOrder } from "./mango";
import { logActivity } from "./auth";
import { submitA2kGroup, submitMerchizeGroup, syncA2k, syncMerchize } from "./fulfill2";
import { MERCHIZE_STATUS_LABEL } from "./merchize";
import { A2K_STATUS_LABEL } from "./a2k";

const { orders, fulfillments } = schema;

/** Trạng thái được phép đi đơn. */
export const CAN_SUBMIT: OrderStatus[] = ["READY", "FAILED"];

const POSITION_MAP: Record<string, string> = {
  FRONT: "front",
  BACK: "back",
  SLEEVE_L: "left_sleeve",
  SLEEVE_R: "right_sleeve",
};

export async function loadOrder(orderId: string) {
  return db.query.orders.findFirst({
    where: eq(orders.id, orderId),
    with: {
      account: { columns: { name: true } },
      items: { with: { design: { with: { files: true } }, productType: true } },
      fulfillments: { orderBy: [desc(fulfillments.createdAt)] },
    },
  });
}
export type FullOrder = NonNullable<Awaited<ReturnType<typeof loadOrder>>>;

/**
 * Vị trí ảnh trong vùng in theo kiểu Printify (x, y là tâm ảnh, tính theo tỉ lệ vùng in; scale theo chiều rộng vùng in).
 * Mặc định: vừa khít vùng in, canh sát mép trên.
 */
export function placementFor(
  img: { width: number | null; height: number | null },
  area: { width: number; height: number },
  p: Placement,
) {
  const ratio = img.width && img.height ? img.height / img.width : area.height / area.width;
  const fit = Math.min(1, area.height / (area.width * ratio)); // scale để ảnh nằm gọn trong vùng in
  const scale = Math.max(0.05, fit * (p.scale / 100));
  const hRel = (scale * area.width * ratio) / area.height; // chiều cao ảnh / chiều cao vùng in
  let y = p.mode === "top" ? hRel / 2 : 0.5;
  y += p.offsetY / 100;
  return { x: 0.5, y: Math.round(y * 10000) / 10000, scale: Math.round(scale * 10000) / 10000, angle: 0 };
}

/** Kiểm tra đơn và dựng nội dung gửi Printify. Trả về danh sách lỗi nếu chưa đủ. */
export async function buildPrintifyOrder(order: FullOrder) {
  const problems: string[] = [];
  const line_items: unknown[] = [];
  for (const it of order.items) {
    const name = `"${it.title.slice(0, 40)}…"`;
    if (!it.productType) problems.push(`${name}: chưa chọn loại phôi.`);
    if (!it.color) problems.push(`${name}: chưa có màu áo.`);
    if (!it.size) problems.push(`${name}: chưa có size.`);
    if (!it.design || !it.design.files.length) problems.push(`${name}: chưa có design.`);
    if (!it.productType || !it.color || !it.size || !it.design) continue;
    const v = await resolveVariant(it.productType.id, it.color, it.size);
    if (!v) {
      problems.push(`${name}: phôi ${it.productType.name} không có màu "${it.color}" size "${it.size}".`);
      continue;
    }
    const areas = (v.placeholders ?? {}) as Record<string, { width: number; height: number }>;
    const placement = { ...DEFAULT_PLACEMENT, ...((it.productType.placement as Placement | null) ?? {}) };
    const print_areas: Record<string, unknown[]> = {};
    for (const f of it.design.files) {
      const pos = POSITION_MAP[f.position];
      if (!pos) continue;
      const area = areas[pos];
      if (!area) {
        problems.push(`${name}: phôi không in được vị trí "${pos}".`);
        continue;
      }
      try {
        await ensureLocal(f);
      } catch (e) {
        problems.push(`${name}: không tải được file design từ link (${(e as Error).message}).`);
        continue;
      }
      print_areas[pos] = [{ src: publicFileUrl(f.storagePath), ...placementFor(f, area, placement) }];
    }
    if (!Object.keys(print_areas).length) {
      problems.push(`${name}: design không có file ở vị trí in được.`);
      continue;
    }
    line_items.push({
      blueprint_id: it.productType.blueprintId,
      print_provider_id: it.productType.providerId,
      variant_id: v.variantId,
      quantity: it.quantity,
      print_areas,
    });
  }

  const country = countryCode(order.country);
  if (!country) problems.push(`Không nhận ra nước "${order.country ?? ""}".`);
  if (!order.address1 || !order.city || !order.postalCode) problems.push("Địa chỉ giao hàng thiếu (địa chỉ, thành phố hoặc mã bưu điện).");
  const full = (order.shipName ?? order.buyerName ?? "").trim();
  const sp = full.lastIndexOf(" ");
  const body = {
    external_id: `${order.ebayOrderId}-${Date.now().toString(36)}`,
    label: `${order.ebayOrderId} ${order.account.name}`.slice(0, 100),
    line_items,
    shipping_method: 1,
    send_shipping_notification: false,
    address_to: {
      first_name: sp > 0 ? full.slice(0, sp) : full || "Customer",
      last_name: sp > 0 ? full.slice(sp + 1) : ".",
      phone: order.phone ?? undefined,
      country,
      region: order.state ?? "",
      address1: order.address1,
      address2: order.address2 ?? "",
      city: order.city,
      zip: order.postalCode,
    },
  };
  return { problems, body };
}

const MANGO_KEYS: Record<string, string> = { FRONT: "front", BACK: "back", SLEEVE_L: "left_sleeve", SLEEVE_R: "right_sleeve" };
const bigEbay = (url: string | null) => (url ? url.replace(/s-l\d+(\.\w+)/, "s-l1600$1") : null);

/** Dựng đơn Mango: đi theo SKU của biến thể, file in theo vị trí front/back… (file in đúng khổ của Mango). */
export async function buildMangoOrder(order: FullOrder) {
  const problems: string[] = [];
  const items: unknown[] = [];
  let pt: FullOrder["items"][number]["productType"] = null;
  for (const it of order.items) {
    const name = `"${it.title.slice(0, 40)}…"`;
    if (!it.productType) problems.push(`${name}: chưa chọn loại phôi.`);
    if (!it.color) problems.push(`${name}: chưa có màu áo.`);
    if (!it.size) problems.push(`${name}: chưa có size.`);
    if (!it.design || !it.design.files.length) problems.push(`${name}: chưa có design.`);
    if (!it.productType || !it.color || !it.size || !it.design) continue;
    pt ??= it.productType;
    const v = await resolveVariant(it.productType.id, it.color, it.size);
    if (!v?.sku) {
      problems.push(`${name}: phôi ${it.productType.name} không có màu "${it.color}" size "${it.size}".`);
      continue;
    }
    const areas = Object.keys((v.placeholders ?? {}) as object);
    const print_files: { key: string; url: string }[] = [];
    for (const f of it.design.files) {
      const key = MANGO_KEYS[f.position];
      if (!key) continue;
      if (areas.length && !areas.includes(key)) {
        problems.push(`${name}: phôi không in được vị trí "${key}".`);
        continue;
      }
      try {
        await ensureLocal(f);
      } catch (e) {
        problems.push(`${name}: không tải được file design từ link (${(e as Error).message}).`);
        continue;
      }
      try {
        print_files.push({ key, url: publicFileUrl(await fitToPrintSize(f, it.productType)) });
      } catch (e) {
        problems.push(`${name}: không canh được design vào khổ in (${(e as Error).message}).`);
      }
    }
    if (!print_files.length) {
      problems.push(`${name}: design không có file ở vị trí in được.`);
      continue;
    }
    const mock = bigEbay(it.imageUrl);
    items.push({
      sku: v.sku,
      quantity: it.quantity,
      production_config: "default",
      print_files,
      ...(mock ? { preview_files: [{ key: "front", url: mock }] } : {}),
    });
  }
  if (!order.address1 || !order.city || !order.postalCode) problems.push("Địa chỉ giao hàng thiếu (địa chỉ, thành phố hoặc mã bưu điện).");
  // Mango nhận mã nước (tối đa 3 ký tự, vd US) chứ không nhận tên nước
  const country = countryCode(order.country ?? "United States");
  if (!country) problems.push(`Không nhận ra nước "${order.country ?? ""}".`);
  const full = (order.shipName ?? order.buyerName ?? "").trim();
  const sp = full.lastIndexOf(" ");
  const body = {
    order_id: `${order.ebayOrderId}-${Date.now().toString(36)}`,
    first_name: sp > 0 ? full.slice(0, sp) : full || "Customer",
    last_name: sp > 0 ? full.slice(sp + 1) : ".",
    phone: order.phone ?? "",
    address_line_1: order.address1,
    address_line_2: order.address2 ?? "",
    city: order.city,
    state: order.state ?? "",
    zip: order.postalCode,
    country: country ?? "",
    // Dây chuyền đã nằm trong SKU biến thể (đồng bộ theo dây chuyền của phôi); Mango không nhận production_line_id trong đơn
    facility: pt?.facility ?? undefined,
    shipping_method: pt?.shippingMethod ?? "standard",
    seller: order.account.name,
    note: `eBay ${order.ebayOrderId}`,
    items,
  };
  return { problems, body };
}

/** Supplier của đơn = supplier của loại phôi; các sản phẩm trong 1 đơn phải cùng supplier. */
function supplierOf(order: FullOrder): string | null {
  const set = new Set(order.items.map((i) => i.productType?.supplier ?? "PRINTIFY"));
  return set.size === 1 ? [...set][0] : null;
}

/** Trạng thái đơn supplier còn huỷ được (chưa vào sản xuất). */
export const CANCELABLE = ["on-hold", "pending", "cost-calculation", "new_order", "on_hold", "New", "importing", "unfulfilled"];
/** Đơn A2K còn đang chờ place. */
export const isA2kWaiting = (f: { supplier: string; status: string | null } | null | undefined) => !!f && f.supplier === "A2K" && (f.status ?? "").toLowerCase() === "new";

export const SUPPLIER_NAME: Record<string, string> = { PRINTIFY: "Printify", MANGO: "Mango", MERCHIZE: "Merchize", A2K: "A2K" };

export type SubmitResult = { orderId: string; ebayOrderId: string; ok: boolean; message: string };

/** Đi đơn một đơn lên Printify (vào trạng thái On hold). */
export async function submitToPrintify(orderId: string, userId: string): Promise<SubmitResult> {
  return (await submitGroupToPrintify([orderId], userId))[0];
}

/** Khoá gộp đơn: cùng acc + cùng người nhận + cùng địa chỉ. */
export function mergeKey(o: {
  accountId: string;
  shipName: string | null;
  address1: string | null;
  address2: string | null;
  postalCode: string | null;
}) {
  const n = (x: string | null) => (x ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!o.address1 || !o.postalCode) return null;
  return [o.accountId, n(o.shipName), n(o.address1), n(o.address2), n(o.postalCode)].join("|");
}

/**
 * Đi đơn nhiều đơn eBay thành MỘT đơn Printify (gộp cùng địa chỉ, cùng acc) — hoặc một đơn lẻ nếu chỉ có 1.
 * Mỗi đơn eBay vẫn có bản ghi riêng trỏ cùng mã đơn Printify; giá vốn được chia theo sản phẩm của từng đơn.
 */
// Khoá chống đi trùng: đơn đang được gửi (một tiến trình server) thì lần bấm thứ hai bị chặn
const sending = new Set<string>();

export async function submitGroupToPrintify(orderIds: string[], userId: string): Promise<SubmitResult[]> {
  const busy = orderIds.filter((id) => sending.has(id));
  const mine = orderIds.filter((id) => !sending.has(id));
  mine.forEach((id) => sending.add(id));
  try {
    const res = await submitGroupInner(mine, userId);
    for (const id of busy) res.push({ orderId: id, ebayOrderId: "?", ok: false, message: "Đơn đang được gửi (có người vừa bấm Đi đơn)." });
    return res;
  } finally {
    mine.forEach((id) => sending.delete(id));
  }
}

/** Đi nhiều nhóm đơn, song song tối đa `limit` nhóm một lúc. */
export async function submitGroupsParallel(groups: string[][], userId: string, limit = 4): Promise<SubmitResult[]> {
  const out: SubmitResult[][] = new Array(groups.length);
  let next = 0;
  const worker = async () => {
    while (next < groups.length) {
      const i = next++;
      out[i] = await submitGroupToPrintify(groups[i], userId).catch((e) =>
        groups[i].map((id) => ({ orderId: id, ebayOrderId: "?", ok: false, message: `Lỗi: ${(e as Error).message}` })),
      );
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, groups.length) }, worker));
  return out.flat();
}

async function submitGroupInner(orderIds: string[], userId: string): Promise<SubmitResult[]> {
  const loaded = [];
  const results: SubmitResult[] = [];
  for (const id of orderIds) {
    const order = await loadOrder(id);
    if (!order) {
      results.push({ orderId: id, ebayOrderId: "?", ok: false, message: "Không tìm thấy đơn." });
      continue;
    }
    const base = { orderId: id, ebayOrderId: order.ebayOrderId };
    if (!CAN_SUBMIT.includes(order.status)) {
      results.push({ ...base, ok: false, message: "Đơn chưa ở trạng thái Đủ điều kiện." });
      continue;
    }
    if (order.fulfillments.some((f) => f.kind === "ORIGINAL" && f.active && f.externalId && !["canceled", "cancelled"].includes(f.status ?? ""))) {
      results.push({ ...base, ok: false, message: "Đơn đã đi rồi." });
      continue;
    }
    loaded.push(order);
  }
  if (!loaded.length) return results;

  // Tách theo supplier: đơn Mango đi đường riêng
  const mixed = loaded.filter((o) => !supplierOf(o));
  for (const o of mixed)
    results.push({ orderId: o.id, ebayOrderId: o.ebayOrderId, ok: false, message: "Đơn có sản phẩm thuộc 2 supplier khác nhau, hãy chọn cùng một loại phôi." });
  const mango = loaded.filter((o) => supplierOf(o) === "MANGO");
  if (mango.length) results.push(...(await submitMangoGroup(mango, userId)));
  const merchize = loaded.filter((o) => supplierOf(o) === "MERCHIZE");
  if (merchize.length) results.push(...(await submitMerchizeGroup(merchize, userId)));
  const a2k = loaded.filter((o) => supplierOf(o) === "A2K");
  if (a2k.length) results.push(...(await submitA2kGroup(a2k, userId)));
  loaded.splice(0, loaded.length, ...loaded.filter((o) => supplierOf(o) === "PRINTIFY"));
  if (!loaded.length) return results;

  const settings = await getPrintifySettings();
  const fail = (o: FullOrder, message: string): SubmitResult => ({ orderId: o.id, ebayOrderId: o.ebayOrderId, ok: false, message });
  if (!settings.shopId) return [...results, ...loaded.map((o) => fail(o, "Chưa chọn shop Printify (Admin → Kết nối Printify)."))];
  if (!process.env.APP_URL) return [...results, ...loaded.map((o) => fail(o, "Server thiếu APP_URL nên Printify không tải được file design."))];

  // Dựng từng đơn; đơn nào lỗi thì loại khỏi nhóm
  const good: { order: FullOrder; body: Awaited<ReturnType<typeof buildPrintifyOrder>>["body"] }[] = [];
  for (const order of loaded) {
    const { problems, body } = await buildPrintifyOrder(order);
    if (problems.length) results.push(fail(order, problems.join(" ")));
    else good.push({ order, body });
  }
  if (!good.length) return results;

  // Đơn Printify cũ đã bị huỷ: ngắt liên kết để đi lại
  for (const g of good)
    await db
      .update(fulfillments)
      .set({ active: false })
      .where(and(eq(fulfillments.orderId, g.order.id), eq(fulfillments.kind, "ORIGINAL"), inArray(fulfillments.status, ["canceled", "cancelled"])));

  const first = good[0];
  const ranges: { start: number; count: number }[] = [];
  const line_items: unknown[] = [];
  for (const g of good) {
    ranges.push({ start: line_items.length, count: g.body.line_items.length });
    line_items.push(...g.body.line_items);
  }
  const merged = good.length > 1;
  const body = {
    ...first.body,
    line_items,
    label: merged ? `${good.map((g) => g.order.ebayOrderId).join(", ")} ${first.order.account.name}`.slice(0, 100) : first.body.label,
  };

  try {
    const res = await createOrder(settings.shopId, body);
    const ids: string[] = [];
    for (let i = 0; i < good.length; i++) {
      const g = good[i];
      const [f] = await db
        .insert(fulfillments)
        .values({
          orderId: g.order.id,
          supplier: "PRINTIFY",
          externalId: res.id,
          status: "on-hold",
          createdBy: userId,
          raw: { request: body, lineStart: ranges[i].start, lineCount: ranges[i].count, groupSize: good.length },
        })
        .returning();
      ids.push(f.id);
      await db.update(orders).set({ status: "DRAFTED" }).where(eq(orders.id, g.order.id));
      await logActivity(userId, "printify_submit", g.order.id, { printifyOrderId: res.id, merged });
      results.push({
        orderId: g.order.id,
        ebayOrderId: g.order.ebayOrderId,
        ok: true,
        message: merged ? `Đã gộp ${good.length} đơn vào đơn Printify ${res.id} (On hold).` : `Đã tạo đơn Printify ${res.id} (On hold).`,
      });
    }
    // Lấy giá vốn ngay nếu Printify đã tính xong (lỗi thì để lần đồng bộ sau)
    for (const id of ids) await syncFulfillment(id).catch(() => {});
  } catch (e) {
    const msg = e instanceof PrintifyError ? e.message : `Lỗi kết nối Printify: ${(e as Error).message}`;
    for (const g of good) {
      await db.insert(fulfillments).values({ orderId: g.order.id, supplier: "PRINTIFY", error: msg, active: false, createdBy: userId, raw: { request: body } });
      await db.update(orders).set({ status: "FAILED" }).where(eq(orders.id, g.order.id));
      await logActivity(userId, "printify_submit_error", g.order.id, { error: msg });
      results.push(fail(g.order, msg));
    }
  }
  return results;
}

async function submitMangoGroup(group: FullOrder[], userId: string): Promise<SubmitResult[]> {
  const results: SubmitResult[] = [];
  const fail = (o: FullOrder, message: string): SubmitResult => ({ orderId: o.id, ebayOrderId: o.ebayOrderId, ok: false, message });
  const s = await getMangoSettings();
  if (!s.token) return group.map((o) => fail(o, "Chưa kết nối Mango (Admin → Kết nối Mango)."));
  if (!process.env.APP_URL) return group.map((o) => fail(o, "Server thiếu APP_URL nên Mango không tải được file design."));
  const good: { order: FullOrder; body: Awaited<ReturnType<typeof buildMangoOrder>>["body"] }[] = [];
  for (const order of group) {
    const { problems, body } = await buildMangoOrder(order);
    if (problems.length) results.push(fail(order, problems.join(" ")));
    else good.push({ order, body });
  }
  if (!good.length) return results;
  for (const g of good)
    await db.update(fulfillments).set({ active: false }).where(and(eq(fulfillments.orderId, g.order.id), eq(fulfillments.kind, "ORIGINAL"), inArray(fulfillments.status, ["canceled", "cancelled"])));

  const first = good[0];
  const ranges: { start: number; count: number }[] = [];
  const items: unknown[] = [];
  for (const g of good) {
    ranges.push({ start: items.length, count: g.body.items.length });
    items.push(...g.body.items);
  }
  const merged = good.length > 1;
  const body = { ...first.body, items, note: merged ? `eBay ${good.map((g) => g.order.ebayOrderId).join(", ")}` : first.body.note };
  try {
    const res = await createMango(body);
    const ids: string[] = [];
    for (let i = 0; i < good.length; i++) {
      const g = good[i];
      const share = good.length;
      const [f] = await db
        .insert(fulfillments)
        .values({
          orderId: g.order.id,
          supplier: "MANGO",
          externalId: res.id ?? body.order_id,
          status: res.status ?? "new_order",
          createdBy: userId,
          // Giá vốn: phần sản phẩm theo dòng của đơn này, ship/thuế chia đều nếu gộp
          costProduction: Math.round(
            ((res as { items?: { base_cost?: number; quantity?: number }[] }).items ?? [])
              .slice(ranges[i].start, ranges[i].start + ranges[i].count)
              .reduce((a, x) => a + (x.base_cost ?? 0) * (x.quantity ?? 1), 0) * 100,
          ) || (merged ? null : Math.round((res.subtotal ?? 0) * 100)),
          costShipping: Math.round((((res.shipping_fee ?? 0) + (res.box_fee ?? 0)) / share) * 100),
          costTax: Math.round(((res.tax ?? 0) / share) * 100),
          raw: { request: body, mangoOrderId: body.order_id, lineStart: ranges[i].start, lineCount: ranges[i].count, groupSize: share, last: res },
        })
        .returning();
      ids.push(f.id);
      await db.update(orders).set({ status: "DRAFTED" }).where(eq(orders.id, g.order.id));
      await logActivity(userId, "mango_submit", g.order.id, { mangoId: res.id, orderRef: body.order_id, merged });
      results.push({
        orderId: g.order.id,
        ebayOrderId: g.order.ebayOrderId,
        ok: true,
        message: merged ? `Đã gộp ${good.length} đơn vào đơn Mango ${body.order_id}.` : `Đã tạo đơn Mango ${body.order_id}.`,
      });
    }
  } catch (e) {
    const msg = e instanceof MangoError ? e.message : `Lỗi kết nối Mango: ${(e as Error).message}`;
    for (const g of good) {
      await db.insert(fulfillments).values({ orderId: g.order.id, supplier: "MANGO", error: msg, active: false, createdBy: userId, raw: { request: body } });
      await db.update(orders).set({ status: "FAILED" }).where(eq(orders.id, g.order.id));
      await logActivity(userId, "mango_submit_error", g.order.id, { error: msg });
      results.push(fail(g.order, msg));
    }
  }
  return results;
}

const MANGO_MAP: Record<string, OrderStatus> = {
  new_order: "DRAFTED",
  on_hold: "DRAFTED",
  pending: "DRAFTED",
  in_production: "PRODUCING",
  processing: "PRODUCING",
  shipped: "PRODUCING",
  delivered: "PRODUCING",
  completed: "PRODUCING",
  cancelled: "FAILED",
  canceled: "FAILED",
};
/** Trạng thái Mango web đã biết; trạng thái khác sẽ được báo để bổ sung. */
export const MANGO_KNOWN = [...Object.keys(MANGO_MAP), "rejected", "refunded"];
const MANGO_REJECT = ["rejected", "refunded"];

/** Cập nhật đơn Mango (từ đồng bộ hoặc webhook): trạng thái, tracking; đổi trạng thái đơn eBay theo. */
export async function applyMangoUpdate(fulfillmentId: string, u: { status?: string; tracking?: string; carrier?: string; trackingUrl?: string; last?: unknown }) {
  const f = await db.query.fulfillments.findFirst({ where: eq(fulfillments.id, fulfillmentId), with: { order: true } });
  if (!f) return;
  await db
    .update(fulfillments)
    .set({
      status: u.status ?? f.status,
      trackingNumber: u.tracking ?? f.trackingNumber,
      carrier: u.carrier ?? f.carrier,
      trackingUrl: u.trackingUrl ?? f.trackingUrl,
      lastSyncAt: new Date(),
      error: null,
      ...(u.last ? { raw: { ...((f.raw as object) ?? {}), last: u.last } } : {}),
    })
    .where(eq(fulfillments.id, f.id));
  if (["cancelled", "canceled"].includes(u.status ?? "")) return markSupplierCanceled({ ...f, status: u.status ?? "cancelled" });
  // Mango từ chối đơn → Lỗi gửi nhà in (đi lại được sau khi sửa)
  if (MANGO_REJECT.includes(u.status ?? "")) {
    await db
      .update(fulfillments)
      .set({ active: false, error: `Mango từ chối đơn (${u.status}). Xem lý do trên Mango, sửa design / phôi rồi đi lại.` })
      .where(eq(fulfillments.id, f.id));
    if (f.kind === "ORIGINAL" && !KEEP.includes(f.order.status) && f.order.status !== "ON_HOLD")
      await db.update(orders).set({ status: "FAILED" }).where(eq(orders.id, f.orderId));
    return;
  }
  // Trạng thái lạ: không đoán, giữ trạng thái đơn và ghi lại để báo
  if (u.status && !MANGO_KNOWN.includes(u.status))
    await db.update(fulfillments).set({ error: `Mango báo trạng thái lạ: "${u.status}". Kiểm tra đơn trên Mango.` }).where(eq(fulfillments.id, f.id));
  if (f.kind === "ORIGINAL" && !KEEP.includes(f.order.status)) {
    let next: OrderStatus = MANGO_MAP[u.status ?? f.status ?? ""] ?? f.order.status;
    if (u.tracking ?? f.trackingNumber) next = "TRACKED";
    if (next !== f.order.status) await db.update(orders).set({ status: next }).where(eq(orders.id, f.orderId));
  }
}

async function syncMango(f: { id: string; externalId: string | null; raw: unknown }) {
  const ref = (f.raw as { mangoOrderId?: string } | null)?.mangoOrderId;
  let o: MangoOrder | null = null;
  for (const id of [ref, f.externalId].filter(Boolean) as string[]) {
    try {
      o = await getMango(id);
      break;
    } catch (e) {
      if (!(e instanceof MangoError) || e.status !== 404) throw e;
    }
  }
  if (!o) throw new Error("Mango không tìm thấy đơn.");
  const t = [...(o.trackings ?? []), ...(o.tracking_events ?? [])].find((x) => x.tracking_number && x.primary !== false);
  await applyMangoUpdate(f.id, {
    status: o.status,
    tracking: o.tracking_number ?? t?.tracking_number,
    carrier: o.carrier ?? t?.carrier,
    trackingUrl: o.tracking_url ?? t?.tracking_url,
    last: o,
  });
}

const STATUS_MAP: Record<string, OrderStatus> = {
  pending: "DRAFTED",
  "on-hold": "DRAFTED",
  "cost-calculation": "DRAFTED",
  "payment-not-received": "ON_HOLD",
  "sending-to-production": "PRODUCING",
  sending_to_production_delegate: "PRODUCING",
  sending_to_production_delegate_sync: "PRODUCING",
  "in-production": "PRODUCING",
  "partially-fulfilled": "PRODUCING",
  fulfilled: "PRODUCING",
  canceled: "FAILED",
  "has-issues": "FAILED",
  unfulfillable: "FAILED",
  "source-check-failed": "FAILED",
};
const KEEP: OrderStatus[] = ["ADDED", "DONE", "CANCELLED"];

export function supplierStatusLabel(supplier: string, status: string | null) {
  if (!status) return "—";
  if (supplier === "MANGO") return MANGO_STATUS_LABEL[status] ?? status;
  if (supplier === "MERCHIZE") return MERCHIZE_STATUS_LABEL[status] ?? status;
  if (supplier === "A2K") return A2K_STATUS_LABEL[status] ?? status;
  return PRINTIFY_STATUS_LABEL[status] ?? status;
}

export const PRINTIFY_STATUS_LABEL: Record<string, string> = {
  pending: "Đang chờ",
  "on-hold": "On hold (chờ duyệt)",
  "cost-calculation": "Đang tính giá",
  "payment-not-received": "Chưa thanh toán",
  "sending-to-production": "Đang gửi sản xuất",
  "in-production": "Đang sản xuất",
  "partially-fulfilled": "Đã gửi một phần",
  fulfilled: "Đã gửi hàng",
  canceled: "Đã huỷ",
  "has-issues": "Có vấn đề",
  unfulfillable: "Không sản xuất được",
  "source-check-failed": "Lỗi kiểm tra file",
};

/** Cập nhật một đơn Printify: trạng thái, giá vốn, tracking. */
export async function syncFulfillment(fulfillmentId: string) {
  const f = await db.query.fulfillments.findFirst({ where: eq(fulfillments.id, fulfillmentId), with: { order: true } });
  if (!f || !f.externalId) return;
  if (f.supplier === "MANGO") return syncMango(f);
  if (f.supplier === "MERCHIZE") return syncMerchize(f, markSupplierCanceled);
  if (f.supplier === "A2K") return syncA2k(f, markSupplierCanceled);
  const settings = await getPrintifySettings();
  if (!settings.shopId) throw new Error("Chưa chọn shop Printify.");
  let p: POrder;
  try {
    p = await getOrder(settings.shopId, f.externalId);
  } catch (e) {
    // Đơn đã bị xoá bên Printify: coi như đã huỷ
    if (e instanceof PrintifyError && e.status === 404) return markSupplierCanceled(f);
    throw e;
  }
  const meta = (f.raw ?? {}) as { lineStart?: number; lineCount?: number; groupSize?: number };
  const all = p.line_items ?? [];
  // Đơn gộp: chỉ tính các dòng sản phẩm của đơn eBay này; ship và thuế chia đều
  const li = typeof meta.lineStart === "number" && meta.lineCount ? all.slice(meta.lineStart, meta.lineStart + meta.lineCount) : all;
  const share = Math.max(1, meta.groupSize ?? 1);
  const sum = (xs: (number | undefined)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);
  const hasCost = li.some((l) => typeof l.cost === "number");
  const ship = (p.shipments ?? []).find((s) => s.number) ?? null;

  await db
    .update(fulfillments)
    .set({
      status: p.status,
      costProduction: hasCost ? sum(li.map((l) => l.cost)) : f.costProduction,
      costShipping:
        typeof p.total_shipping === "number" ? Math.round(p.total_shipping / share) : hasCost ? sum(li.map((l) => l.shipping_cost)) : f.costShipping,
      costTax: typeof p.total_tax === "number" ? Math.round(p.total_tax / share) : f.costTax,
      trackingNumber: ship?.number ?? f.trackingNumber,
      carrier: ship?.carrier ?? f.carrier,
      trackingUrl: ship?.url ?? f.trackingUrl,
      lastSyncAt: new Date(),
      error: null,
      raw: { ...meta, last: p },
    })
    .where(eq(fulfillments.id, f.id));

  if (p.status === "canceled") return markSupplierCanceled({ ...f, status: p.status });
  if (f.kind === "ORIGINAL" && !KEEP.includes(f.order.status)) {
    let next: OrderStatus = STATUS_MAP[p.status] ?? f.order.status;
    if (ship?.number) next = "TRACKED";
    if (next !== f.order.status) await db.update(orders).set({ status: next }).where(eq(orders.id, f.orderId));
  }
}

/** Đồng bộ tất cả đơn Printify chưa xong. */
/** skipRecentMin: bỏ qua đơn vừa cập nhật trong N phút (nút Làm mới bấm tay, để nhanh hơn). */
export async function syncAll(source: string, opts?: { skipRecentMin?: number }) {
  const since = opts?.skipRecentMin ? new Date(Date.now() - opts.skipRecentMin * 60_000) : null;
  const rows = await db
    .select({ id: fulfillments.id })
    .from(fulfillments)
    .innerJoin(orders, eq(orders.id, fulfillments.orderId))
    .where(
      and(
        eq(fulfillments.active, true),
        or(
          notInArray(orders.status, ["ADDED", "DONE", "CANCELLED"]),
          // Lần đi lại / đi thêm: theo dõi tới khi có tracking hoặc bị huỷ
          and(ne(fulfillments.kind, "ORIGINAL"), isNull(fulfillments.trackingNumber)),
        ),
        since ? or(isNull(fulfillments.lastSyncAt), lt(fulfillments.lastSyncAt, since), isNotNull(fulfillments.error)) : undefined,
      ),
    );
  let ok = 0;
  let fail = 0;
  for (const r of rows) {
    try {
      await syncFulfillment(r.id);
      ok++;
    } catch (e) {
      fail++;
      await db
        .update(fulfillments)
        .set({ error: (e as Error).message, lastSyncAt: new Date() })
        .where(eq(fulfillments.id, r.id));
    }
  }
  const result = `${source}: cập nhật ${ok} đơn${fail ? `, lỗi ${fail}` : ""}`;
  await savePrintifySettings({ lastSyncAt: new Date().toISOString(), lastSyncResult: result });
  return { ok, fail, result };
}

export async function activeFulfillmentsOf(orderIds: string[]) {
  if (!orderIds.length) return [];
  return db
    .select()
    .from(fulfillments)
    .where(and(inArray(fulfillments.orderId, orderIds), eq(fulfillments.active, true)));
}


/**
 * Đơn bên supplier đã huỷ (huỷ trên web, trên trang supplier, hoặc bị xoá): ngắt liên kết để đơn eBay
 * được sửa phôi/màu và đi lại. Đơn eBay chưa giao thì về tab Lỗi ("Đi đơn lại").
 */
export async function markSupplierCanceled(f: { id: string; orderId: string; kind: string; status: string | null; order: { status: OrderStatus } }) {
  await db
    .update(fulfillments)
    .set({ status: f.status && /cancel/.test(f.status) ? f.status : "canceled", active: false, error: null, lastSyncAt: new Date() })
    .where(eq(fulfillments.id, f.id));
  if (f.kind === "ORIGINAL" && !KEEP.includes(f.order.status) && f.order.status !== "ON_HOLD")
    await db.update(orders).set({ status: "FAILED" }).where(eq(orders.id, f.orderId));
}
