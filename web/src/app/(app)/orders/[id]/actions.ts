"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { logActivity, requireUser } from "@/lib/auth";
import { DESIGN_EDITORS, orderItemForUser } from "@/lib/designs";
import { PRE_PRODUCTION, matchOrder, rematchOpenOrders } from "@/lib/matching";
import { allowedAccountIds } from "@/lib/auth";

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
  if (!item || !item.designId) return;
  if (item.order.personalized) {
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
  if (item.order.personalized) {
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
  if (!item.order.personalized) await rematchOpenOrders();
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
