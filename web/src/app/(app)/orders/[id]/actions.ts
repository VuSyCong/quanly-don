"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { logActivity, requireUser } from "@/lib/auth";
import { DESIGN_EDITORS, orderItemForUser } from "@/lib/designs";
import { PRE_PRODUCTION, matchOrder, rematchOpenOrders } from "@/lib/matching";
import { allowedAccountIds } from "@/lib/auth";
import { normalizeSize } from "@/lib/sizes";
import { canonicalColor, resolveVariant } from "@/lib/products";
import { submitToPrintify, syncFulfillment } from "@/lib/fulfill";
import { cancelPrintify, holdOrder, releaseHold } from "@/lib/hold";
import { sendToPink } from "@/lib/designreq";

const { orderItems, designItems, designs, orders } = schema;
type State = { error?: string; ok?: string } | undefined;

async function itemFromForm(formData: FormData) {
  const user = await requireUser(DESIGN_EDITORS);
  const item = await orderItemForUser(user, String(formData.get("orderItemId")));
  return { user, item };
}

/** Đồng ý design gợi ý (tiêu đề giống): gắn Item ID vào design để lần sau khớp chắc chắn. */
export async function confirmMatch(formData: FormData) {
  const { user, item } = await itemFromForm(formData);
  if (!item) return;
  // Chọn một design khác trong danh sách ứng viên
  const chosen = String(formData.get("designId") ?? "");
  if (chosen && chosen !== item.designId) {
    const d = await db.query.designs.findFirst({ where: eq(schema.designs.id, chosen), columns: { id: true } });
    if (!d) return;
    await db.update(orderItems).set({ designId: chosen }).where(eq(orderItems.id, item.id));
    item.designId = chosen;
  }
  if (!item.designId) return;
  if ((item.order.personalized || item.split)) {
    await db.update(orderItems).set({ matchType: "ORDER" }).where(eq(orderItems.id, item.id));
    await matchOrder(item.orderId);
  } else {
    await db
      .insert(designItems)
      .values({ itemId: item.itemId, designId: item.designId, title: item.title })
      .onConflictDoUpdate({ target: designItems.itemId, set: { designId: item.designId, title: item.title } });
    await db.update(orderItems).set({ matchType: "CONFIRMED", matchScore: 100 }).where(eq(orderItems.id, item.id));
    await matchOrder(item.orderId);
    await rematchOpenOrders();
  }
  await logActivity(user.id, "match_confirm", item.orderId, { itemId: item.itemId, designId: item.designId });
  revalidatePath(`/orders/${item.orderId}`);
}

/** Không phải design này: bỏ gợi ý và không gợi ý lại design đó cho sản phẩm này. */
export async function rejectMatch(formData: FormData) {
  const { user, item } = await itemFromForm(formData);
  if (!item || !item.designId) return;
  await db
    .update(orderItems)
    .set({
      rejectedDesignIds: [...new Set([...item.rejectedDesignIds, item.designId])],
      designId: null,
      matchType: "NONE",
      matchScore: null,
    })
    .where(eq(orderItems.id, item.id));
  // Đang gắn theo Item ID → gỡ luôn liên kết Item ID → design này, để đơn mới của listing không bị gắn sai lại
  if (!(item.order.personalized || item.split))
    await db.delete(designItems).where(and(eq(designItems.itemId, item.itemId), eq(designItems.designId, item.designId)));
  await matchOrder(item.orderId);
  await logActivity(user.id, "match_reject", item.orderId, { itemId: item.itemId, designId: item.designId });
  revalidatePath(`/orders/${item.orderId}`);
}

/** Chọn một design có sẵn theo mã #. */
export async function linkDesign(_prev: State, formData: FormData): Promise<State> {
  const { user, item } = await itemFromForm(formData);
  if (!item) return { error: "Không tìm thấy sản phẩm." };
  const code = Number(String(formData.get("code") ?? "").replace(/[^0-9]/g, ""));
  if (!code) return { error: "Nhập mã design, ví dụ 12." };
  const d = await db.query.designs.findFirst({ where: eq(designs.code, code) });
  if (!d || d.status !== "ACTIVE") return { error: `Không có design #${code} đang dùng.` };
  if ((item.order.personalized || item.split)) {
    await db.update(orderItems).set({ designId: d.id, matchType: "ORDER", matchScore: 100 }).where(eq(orderItems.id, item.id));
  } else {
    if (d.forOrderId) return { error: `Design #${code} là design riêng của một đơn khác.` };
    await db
      .insert(designItems)
      .values({ itemId: item.itemId, designId: d.id, title: item.title })
      .onConflictDoUpdate({ target: designItems.itemId, set: { designId: d.id, title: item.title } });
    await db.update(orderItems).set({ designId: d.id, matchType: "CONFIRMED", matchScore: 100 }).where(eq(orderItems.id, item.id));
  }
  await matchOrder(item.orderId);
  if (!(item.order.personalized || item.split)) await rematchOpenOrders();
  await logActivity(user.id, "match_link", item.orderId, { itemId: item.itemId, code });
  revalidatePath(`/orders/${item.orderId}`);
  return { ok: `Đã gắn design #${code}.` };
}

/** Bỏ design đang gắn với sản phẩm này (chỉ trong đơn này). */
export async function unlinkDesign(formData: FormData) {
  const { user, item } = await itemFromForm(formData);
  if (!item || !item.designId) return;
  await db
    .update(orderItems)
    .set({
      rejectedDesignIds: [...new Set([...item.rejectedDesignIds, item.designId])],
      designId: null,
      matchType: "NONE",
      matchScore: null,
    })
    .where(eq(orderItems.id, item.id));
  // Đang gắn theo Item ID → gỡ luôn liên kết Item ID → design này, để đơn mới của listing không bị gắn sai lại
  if (!(item.order.personalized || item.split))
    await db.delete(designItems).where(and(eq(designItems.itemId, item.itemId), eq(designItems.designId, item.designId)));
  await matchOrder(item.orderId);
  await logActivity(user.id, "match_unlink", item.orderId, { itemId: item.itemId, designId: item.designId });
  revalidatePath(`/orders/${item.orderId}`);
}

/** Đánh dấu đơn đã gửi đi làm design / bỏ đánh dấu. */
export async function setDesigning(formData: FormData) {
  const user = await requireUser(DESIGN_EDITORS);
  const orderId = String(formData.get("orderId"));
  const on = formData.get("on") === "1";
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  const allowed = await allowedAccountIds(user);
  if (!order || (allowed && !allowed.includes(order.accountId)) || !PRE_PRODUCTION.includes(order.status)) return;
  await db.update(orders).set({ status: on ? "DESIGNING" : "NO_DESIGN" }).where(eq(orders.id, orderId));
  await matchOrder(orderId);
  await logActivity(user.id, on ? "order_designing" : "order_designing_off", orderId);
  revalidatePath(`/orders/${orderId}`);
}

/** Fulfill sửa phôi / màu / size của sản phẩm trước khi đi đơn. */
export async function saveItemOptions(_prev: State, formData: FormData): Promise<State> {
  const { user, item } = await itemFromForm(formData);
  if (!item) return { error: "Không tìm thấy sản phẩm." };
  const productTypeId = String(formData.get("productTypeId") ?? "") || null;
  const color = await canonicalColor(productTypeId, String(formData.get("color") ?? "").trim() || null);
  const size = normalizeSize(String(formData.get("size") ?? "")) || null;
  await db.update(orderItems).set({ productTypeId, color, size }).where(eq(orderItems.id, item.id));
  // Dòng đã tách có màu riêng theo yêu cầu khách: không lưu làm mặc định cho listing
  if ((color || productTypeId) && !item.split) {
    await db
      .insert(schema.itemPresets)
      .values({ itemId: item.itemId, productTypeId, color })
      .onConflictDoUpdate({ target: schema.itemPresets.itemId, set: { productTypeId, color } });
  }
  await logActivity(user.id, "item_options", item.orderId, { itemId: item.itemId, productTypeId, color, size });
  revalidatePath(`/orders/${item.orderId}`);
  const v = await resolveVariant(productTypeId, color, size);
  return v ? { ok: "Đã lưu." } : { error: "Đã lưu, nhưng phôi đang chọn không có màu/size này — chọn màu trong danh sách gợi ý." };
}

/** Đi đơn một đơn lên Printify. */
export async function submitOne(_prev: State, formData: FormData): Promise<State> {
  const user = await requireUser(DESIGN_EDITORS);
  const orderId = String(formData.get("orderId"));
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  const allowed = await allowedAccountIds(user);
  if (!order || (allowed && !allowed.includes(order.accountId))) return { error: "Không tìm thấy đơn." };
  const r = await submitToPrintify(orderId, user.id);
  revalidatePath(`/orders/${orderId}`);
  return r.ok ? { ok: r.message } : { error: r.message };
}

/** Đồng bộ riêng đơn này với Printify. */
export async function syncOne(formData: FormData) {
  await requireUser(DESIGN_EDITORS);
  const id = String(formData.get("fulfillmentId"));
  const f = await db.query.fulfillments.findFirst({ where: eq(schema.fulfillments.id, id) });
  if (!f) return;
  try {
    await syncFulfillment(id);
  } catch (e) {
    await db.update(schema.fulfillments).set({ error: (e as Error).message }).where(eq(schema.fulfillments.id, id));
  }
  revalidatePath(`/orders/${f.orderId}`);
}

/** Đơn mà người dùng (kể cả seller) được thao tác. */
async function orderForUser(orderId: string) {
  const user = await requireUser(["ADMIN", "SUBADMIN", "FULFILL", "SELLER"]);
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  const allowed = await allowedAccountIds(user);
  if (!order || (allowed && !allowed.includes(order.accountId))) return { user, order: null };
  return { user, order };
}

export async function holdAction(formData: FormData) {
  const { user, order } = await orderForUser(String(formData.get("orderId")));
  if (!order) return;
  await holdOrder(order.id, String(formData.get("reason") ?? "").trim() || `Tạm giữ bởi ${user.name}`, user.id);
  revalidatePath(`/orders/${order.id}`);
  revalidatePath("/orders");
}

/** Bỏ tạm giữ; nếu đơn bị giữ do khách yêu cầu huỷ thì đây là "Khách vẫn lấy". */
export async function releaseAction(formData: FormData) {
  const { user, order } = await orderForUser(String(formData.get("orderId")));
  if (!order) return;
  await releaseHold(order.id, user.id, { ackCancel: order.ebayCancel === "REQUESTED" });
  revalidatePath(`/orders/${order.id}`);
  revalidatePath("/orders");
}

export async function priorityAction(formData: FormData) {
  const { user, order } = await orderForUser(String(formData.get("orderId")));
  if (!order) return;
  await db.update(orders).set({ priority: !order.priority }).where(eq(orders.id, order.id));
  await logActivity(user.id, order.priority ? "order_unpriority" : "order_priority", order.id);
  revalidatePath(`/orders/${order.id}`);
  revalidatePath("/orders");
}

export async function cancelPrintifyAction(_prev: State, formData: FormData): Promise<State> {
  const user = await requireUser(DESIGN_EDITORS);
  const r = await cancelPrintify(String(formData.get("fulfillmentId")), user.id);
  revalidatePath("/orders", "layout");
  return r;
}

/** "Không phải" cho cả nhóm cùng Item ID (dùng ở chế độ duyệt lướt). */
export async function rejectMatchGroup(formData: FormData) {
  const user = await requireUser(DESIGN_EDITORS);
  const itemId = String(formData.get("itemId"));
  const designId = String(formData.get("designId"));
  const allowed = await allowedAccountIds(user);
  const items = await db.query.orderItems.findMany({
    where: and(eq(orderItems.itemId, itemId), eq(orderItems.designId, designId), eq(orderItems.matchType, "POSSIBLE")),
    with: { order: { columns: { id: true, accountId: true } } },
  });
  for (const it of items) {
    if (allowed && !allowed.includes(it.order.accountId)) continue;
    await db
      .update(orderItems)
      .set({ rejectedDesignIds: [...new Set([...it.rejectedDesignIds, designId])], designId: null, matchType: "NONE", matchScore: null })
      .where(eq(orderItems.id, it.id));
    await matchOrder(it.orderId);
  }
  await db.delete(designItems).where(and(eq(designItems.itemId, itemId), eq(designItems.designId, designId)));
  await logActivity(user.id, "match_reject_group", undefined, { itemId, designId, n: items.length });
}

/** Gửi PinkDesign cho 1 đơn. */
export async function sendPinkOne(_prev: State, formData: FormData): Promise<State> {
  const user = await requireUser(DESIGN_EDITORS);
  const orderId = String(formData.get("orderId"));
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  const allowed = await allowedAccountIds(user);
  if (!order || (allowed && !allowed.includes(order.accountId))) return { error: "Không tìm thấy đơn." };
  const [r] = await sendToPink([orderId], user.id);
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/orders");
  return r.ok ? { ok: r.message } : { error: r.message };
}

/** Đi lại / đi thêm cho đơn đã đi. */
export async function reshipAction(_prev: State, formData: FormData): Promise<State> {
  const user = await requireUser(DESIGN_EDITORS);
  const orderId = String(formData.get("orderId"));
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId), with: { items: { columns: { id: true } } } });
  const allowed = await allowedAccountIds(user);
  if (!order || (allowed && !allowed.includes(order.accountId))) return { error: "Không tìm thấy đơn." };
  const g = (k: string) => String(formData.get(k) ?? "").trim();
  const kind = g("kind") === "EXTRA" ? "EXTRA" : "RESHIP";
  const lines = order.items
    .filter((it) => formData.get(`use_${it.id}`) === "on")
    .map((it) => ({
      itemId: it.id,
      quantity: Number(g(`qty_${it.id}`)) || 1,
      productTypeId: g(`pt_${it.id}`) || null,
      color: g(`color_${it.id}`) || null,
      size: g(`size_${it.id}`) || null,
      designCode: Number(g(`design_${it.id}`).replace("#", "")) || null,
    }));
  const { submitReship } = await import("@/lib/reship");
  const r = await submitReship(
    orderId,
    {
      kind,
      reason: g("reason") || "OTHER",
      note: g("note"),
      lines,
      address: {
        shipName: g("a_shipName"),
        address1: g("a_address1"),
        address2: g("a_address2"),
        city: g("a_city"),
        state: g("a_state"),
        postalCode: g("a_postalCode"),
        country: g("a_country"),
        phone: g("a_phone"),
      },
    },
    user.id,
  );
  // Đi lại từ phiếu Hỗ trợ khách: gắn lần đi lại vào phiếu
  // (kể cả khi bấm "Đi lại" thường: tự gắn vào phiếu đang chờ đi lại của đơn)
  if (r && !("error" in r && r.error)) {
    const { attachLatestReship } = await import("@/lib/issues");
    const waiting = await db.query.issues.findFirst({
      where: and(eq(schema.issues.orderId, orderId), eq(schema.issues.status, "RESHIP"), isNull(schema.issues.reshipId)),
      columns: { id: true },
    });
    const issueId = g("issueId") || waiting?.id;
    if (issueId) {
      await attachLatestReship(issueId, orderId, user.id);
      revalidatePath(`/issues/${issueId}`);
    }
  }
  revalidatePath(`/orders/${orderId}`);
  return r;
}

/** Xoá hẳn một đơn (admin / admin phụ). */
export async function deleteOrderAction(_prev: State, formData: FormData): Promise<State> {
  const user = await requireUser(["ADMIN", "SUBADMIN"]);
  const orderId = String(formData.get("orderId"));
  const { deleteOrders } = await import("@/lib/hold");
  const r = await deleteOrders([orderId], user.id);
  if (r.blocked.length) return { error: "Đơn đã đi sang supplier. Huỷ bên supplier trước rồi mới xoá được." };
  revalidatePath("/orders");
  redirect("/orders");
}

const ADDR_KEYS = ["shipName", "address1", "address2", "city", "state", "postalCode", "country", "phone"] as const;

/** Sửa địa chỉ giao (khách nhắn qua eBay). Chỉ khi đơn chưa đi sang supplier. Giữ lại địa chỉ gốc eBay. */
export async function updateAddress(_prev: State, formData: FormData): Promise<State> {
  const user = await requireUser(DESIGN_EDITORS);
  const orderId = String(formData.get("orderId"));
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId), with: { fulfillments: true } });
  const allowed = await allowedAccountIds(user);
  if (!order || (allowed && !allowed.includes(order.accountId))) return { error: "Không tìm thấy đơn." };
  const live = order.fulfillments.find((f) => f.active && f.externalId && f.kind === "ORIGINAL");
  let note = "";
  if (live) {
    if (live.supplier !== "A2K" || (live.status ?? "").toLowerCase() !== "new")
      return { error: "Đơn đã đi sang supplier. Sửa địa chỉ trực tiếp trên trang supplier hoặc huỷ đơn bên supplier trước." };
    // Đơn A2K chưa place: xoá bên A2K để đi lại với địa chỉ mới
    const r = await cancelPrintify(live.id, user.id);
    if (r.error) return { error: `Chưa xoá được đơn A2K: ${r.error}` };
    note = " Đơn A2K cũ đã bị xoá, bấm Đi đơn lại để gửi với địa chỉ mới.";
  }
  const next: Record<string, string | null> = {};
  for (const k of ADDR_KEYS) next[k] = String(formData.get(k) ?? "").trim() || null;
  if (!next.shipName || !next.address1 || !next.city || !next.country) return { error: "Cần ít nhất người nhận, địa chỉ, thành phố và nước." };
  const current: Record<string, string | null> = {};
  for (const k of ADDR_KEYS) current[k] = order[k] ?? null;
  if (ADDR_KEYS.every((k) => current[k] === next[k])) return { ok: "Địa chỉ không đổi." };
  await db
    .update(orders)
    .set({ ...next, originalAddress: order.originalAddress ?? current })
    .where(eq(orders.id, orderId));
  await logActivity(user.id, "order_address_edit", orderId, { from: current, to: next });
  revalidatePath(`/orders/${orderId}`);
  return { ok: `Đã lưu địa chỉ mới.${note}` };
}

/** Place ngay đơn A2K đang chờ (không đợi hết thời gian chờ). */
export async function placeNowAction(_prev: State, formData: FormData): Promise<State> {
  const user = await requireUser(DESIGN_EDITORS);
  const f = await db.query.fulfillments.findFirst({ where: eq(schema.fulfillments.id, String(formData.get("fulfillmentId"))) });
  if (!f?.externalId || f.supplier !== "A2K") return { error: "Không tìm thấy đơn A2K." };
  const allowed = await allowedAccountIds(user);
  const o = await db.query.orders.findFirst({ where: eq(orders.id, f.orderId), columns: { accountId: true } });
  if (!o || (allowed && !allowed.includes(o.accountId))) return { error: "Không tìm thấy đơn." };
  const { placeA2k } = await import("@/lib/fulfill2");
  const r = await placeA2k(f.externalId, user.id);
  revalidatePath("/orders", "layout");
  return r;
}

/** Gỡ một design khỏi danh sách "nhiều design giống nhau" của sản phẩm này (không gợi ý lại design đó cho sản phẩm này). */
export async function dropCandidate(orderItemId: string, designId: string, undo = false) {
  const fd = new FormData();
  fd.set("orderItemId", orderItemId);
  const { user, item } = await itemFromForm(fd);
  if (!item) return { error: "Không tìm thấy sản phẩm." };
  const rejected = undo ? item.rejectedDesignIds.filter((x) => x !== designId) : [...new Set([...item.rejectedDesignIds, designId])];
  const patch: Partial<typeof orderItems.$inferInsert> = { rejectedDesignIds: rejected };
  let rematch = true;
  if (!undo) {
    const left = (item.matchCandidates ?? []).filter((x) => x !== designId);
    if (item.matchType === "POSSIBLE" && left.length) {
      // Còn design trong danh sách → giữ gợi ý, chuyển sang design còn lại nếu vừa gỡ đúng design đang gợi ý
      patch.matchCandidates = left.length > 1 ? left : null;
      if (item.designId === designId) patch.designId = left[0];
      rematch = false;
    } else if (item.designId === designId && item.matchType === "POSSIBLE") {
      patch.designId = null;
      patch.matchType = "NONE";
      patch.matchScore = null;
      patch.matchCandidates = null;
    }
  } else if (item.matchType === "POSSIBLE" || item.matchType === "NONE") {
    // Hoàn tác: đưa design vừa gỡ về lại danh sách
    const back = [...new Set([...(item.matchCandidates ?? (item.designId ? [item.designId] : [])), designId])];
    patch.matchType = "POSSIBLE";
    patch.designId = item.designId ?? designId;
    patch.matchCandidates = back.length > 1 ? back : null;
    rematch = false;
  }
  await db.update(orderItems).set(patch).where(eq(orderItems.id, item.id));
  // Còn gợi ý thì giữ nguyên danh sách đã lọc (ghép lại từ đầu có thể đưa design khác vào)
  if (rematch) await matchOrder(item.orderId);
  await logActivity(user.id, undo ? "match_candidate_undo" : "match_candidate_drop", item.orderId, { itemId: item.itemId, designId });
  revalidatePath(`/orders/${item.orderId}`);
  return { ok: true };
}
