// Đi đơn sang Printify và đồng bộ trạng thái / giá vốn / tracking.
import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { db, schema } from "./db";
import type { OrderStatus } from "@/db/schema";
import { countryCode } from "./country";
import { publicFileUrl } from "./pubfile";
import { createOrder, getOrder, PrintifyError, type POrder } from "./printify";
import { DEFAULT_PLACEMENT, resolveVariant, type Placement } from "./products";
import { getPrintifySettings, savePrintifySettings } from "./settings";
import { logActivity } from "./auth";

const { orders, fulfillments } = schema;

/** Trạng thái được phép đi đơn. */
export const CAN_SUBMIT: OrderStatus[] = ["READY", "FAILED"];

const POSITION_MAP: Record<string, string> = {
  FRONT: "front",
  BACK: "back",
  SLEEVE_L: "left_sleeve",
  SLEEVE_R: "right_sleeve",
};

async function loadOrder(orderId: string) {
  return db.query.orders.findFirst({
    where: eq(orders.id, orderId),
    with: {
      account: { columns: { name: true } },
      items: { with: { design: { with: { files: true } }, productType: true } },
      fulfillments: { orderBy: [desc(fulfillments.createdAt)] },
    },
  });
}
type FullOrder = NonNullable<Awaited<ReturnType<typeof loadOrder>>>;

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

export type SubmitResult = { orderId: string; ebayOrderId: string; ok: boolean; message: string };

/** Đi đơn một đơn lên Printify (vào trạng thái On hold). */
export async function submitToPrintify(orderId: string, userId: string): Promise<SubmitResult> {
  const order = await loadOrder(orderId);
  if (!order) return { orderId, ebayOrderId: "?", ok: false, message: "Không tìm thấy đơn." };
  const base = { orderId, ebayOrderId: order.ebayOrderId };
  if (!CAN_SUBMIT.includes(order.status)) return { ...base, ok: false, message: "Đơn chưa ở trạng thái Đủ điều kiện." };
  if (order.fulfillments.some((f) => f.active && f.externalId && f.status !== "canceled"))
    return { ...base, ok: false, message: "Đơn đã đi rồi." };
  // Đơn Printify cũ đã bị huỷ: ngắt liên kết để đi lại
  await db
    .update(fulfillments)
    .set({ active: false })
    .where(and(eq(fulfillments.orderId, orderId), eq(fulfillments.status, "canceled")));
  const settings = await getPrintifySettings();
  if (!settings.shopId) return { ...base, ok: false, message: "Chưa chọn shop Printify (Admin → Kết nối Printify)." };
  if (!process.env.APP_URL) return { ...base, ok: false, message: "Server thiếu APP_URL nên Printify không tải được file design." };

  const { problems, body } = await buildPrintifyOrder(order);
  if (problems.length) return { ...base, ok: false, message: problems.join(" ") };

  try {
    const res = await createOrder(settings.shopId, body);
    const [f] = await db
      .insert(fulfillments)
      .values({ orderId, supplier: "PRINTIFY", externalId: res.id, status: "on-hold", createdBy: userId, raw: { request: body } })
      .returning();
    await db.update(orders).set({ status: "DRAFTED" }).where(eq(orders.id, orderId));
    await logActivity(userId, "printify_submit", orderId, { printifyOrderId: res.id });
    // Lấy giá vốn ngay nếu Printify đã tính xong (lỗi thì để lần đồng bộ sau)
    await syncFulfillment(f.id).catch(() => {});
    return { ...base, ok: true, message: `Đã tạo đơn Printify ${res.id} (On hold).` };
  } catch (e) {
    const msg = e instanceof PrintifyError ? e.message : `Lỗi kết nối Printify: ${(e as Error).message}`;
    await db.insert(fulfillments).values({ orderId, supplier: "PRINTIFY", error: msg, active: false, createdBy: userId, raw: { request: body } });
    await db.update(orders).set({ status: "FAILED" }).where(eq(orders.id, orderId));
    await logActivity(userId, "printify_submit_error", orderId, { error: msg });
    return { ...base, ok: false, message: msg };
  }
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
  const settings = await getPrintifySettings();
  if (!settings.shopId) throw new Error("Chưa chọn shop Printify.");
  const p: POrder = await getOrder(settings.shopId, f.externalId);
  const li = p.line_items ?? [];
  const sum = (xs: (number | undefined)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);
  const hasCost = li.some((l) => typeof l.cost === "number");
  const ship = (p.shipments ?? []).find((s) => s.number) ?? null;

  await db
    .update(fulfillments)
    .set({
      status: p.status,
      costProduction: hasCost ? sum(li.map((l) => l.cost)) : f.costProduction,
      costShipping: typeof p.total_shipping === "number" ? p.total_shipping : hasCost ? sum(li.map((l) => l.shipping_cost)) : f.costShipping,
      costTax: typeof p.total_tax === "number" ? p.total_tax : f.costTax,
      trackingNumber: ship?.number ?? f.trackingNumber,
      carrier: ship?.carrier ?? f.carrier,
      trackingUrl: ship?.url ?? f.trackingUrl,
      lastSyncAt: new Date(),
      error: null,
      raw: { ...((f.raw as object) ?? {}), last: p },
    })
    .where(eq(fulfillments.id, f.id));

  if (!KEEP.includes(f.order.status)) {
    let next: OrderStatus = STATUS_MAP[p.status] ?? f.order.status;
    if (ship?.number) next = "TRACKED";
    if (next !== f.order.status) await db.update(orders).set({ status: next }).where(eq(orders.id, f.orderId));
  }
}

/** Đồng bộ tất cả đơn Printify chưa xong. */
export async function syncAll(source: string) {
  const rows = await db
    .select({ id: fulfillments.id })
    .from(fulfillments)
    .innerJoin(orders, eq(orders.id, fulfillments.orderId))
    .where(
      and(
        eq(fulfillments.active, true),
        eq(fulfillments.supplier, "PRINTIFY"),
        notInArray(orders.status, ["ADDED", "DONE", "CANCELLED"]),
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
