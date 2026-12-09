"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowedAccountIds, logActivity, requireUser } from "@/lib/auth";
import { PRE_PRODUCTION, matchOrder } from "@/lib/matching";
import { saveShots } from "@/lib/issues";

type State = { error?: string; ok?: string } | undefined;
const { orders, orderItems } = schema;
const ROLES = ["ADMIN", "SUBADMIN", "SELLER", "FULFILL"] as const;

async function load(itemId: string) {
  const user = await requireUser([...ROLES]);
  const item = await db.query.orderItems.findFirst({ where: eq(orderItems.id, itemId), with: { order: true } });
  const allowed = await allowedAccountIds(user);
  if (!item || (allowed && !allowed.includes(item.order.accountId))) return { user, item: null, err: "Không tìm thấy sản phẩm." };
  if (!PRE_PRODUCTION.includes(item.order.status)) return { user, item: null, err: "Đơn đã gửi nhà in, không tách / gộp được nữa." };
  return { user, item, err: null };
}

/**
 * Tách 1 dòng sản phẩm (khách mua N cái) thành nhiều dòng, mỗi dòng có design / màu / size riêng.
 * "1+1+1+1" → dòng gốc giữ 1 cái, thêm 3 dòng mới mỗi dòng 1 cái. Tổng phải bằng số lượng khách mua.
 */
export async function splitItem(_p: State, fd: FormData): Promise<State> {
  const { user, item, err } = await load(String(fd.get("orderItemId") ?? ""));
  if (!item) return { error: err! };
  if (item.splitFrom) return { error: "Đây là dòng đã tách ra — tách từ dòng gốc." };
  const parts = String(fd.get("parts") ?? "")
    .split(/[+,\s]+/)
    .filter(Boolean)
    .map(Number);
  if (parts.length < 2 || parts.some((n) => !Number.isInteger(n) || n < 1)) return { error: "Nhập cách chia, ví dụ 1+1+1+1 hoặc 2+2." };
  const sum = parts.reduce((a, b) => a + b, 0);
  if (sum !== item.quantity) return { error: `Tổng ${sum} cái khác số khách mua (${item.quantity} cái).` };
  const note = String(fd.get("note") ?? "").trim().slice(0, 2000);

  const { id: _id, ...base } = item;
  void _id;
  await db.transaction(async (tx) => {
    await tx.update(orderItems).set({ quantity: parts[0], split: true }).where(eq(orderItems.id, item.id));
    for (const q of parts.slice(1)) {
      const { order: _o, ...row } = base;
      void _o;
      await tx.insert(orderItems).values({ ...row, quantity: q, split: true, splitFrom: item.id, designRequestId: null, matchCandidates: null });
    }
  });
  const images = await saveShots(`splits/${item.orderId.slice(0, 12)}`, fd);
  const o = item.order;
  await db
    .update(orders)
    .set({
      splitNote: [o.splitNote, note || "Khách yêu cầu nhiều mẫu / màu / size khác nhau"].filter(Boolean).join("\n"),
      splitImages: [...(o.splitImages ?? []), ...images],
    })
    .where(eq(orders.id, o.id));
  await matchOrder(o.id);
  await logActivity(user.id, "item_split", o.id, { itemId: item.itemId, parts });
  revalidatePath(`/orders/${o.id}`);
  revalidatePath("/orders");
  return { ok: `Đã tách thành ${parts.length} dòng. Gắn design, màu, size cho từng dòng.` };
}

/** Bỏ tách: gộp các dòng tách ra về lại dòng gốc. */
export async function unsplitItem(fd: FormData) {
  const { user, item } = await load(String(fd.get("orderItemId") ?? ""));
  if (!item) return;
  const rootId = item.splitFrom ?? item.id;
  const kids = await db.query.orderItems.findMany({ where: and(eq(orderItems.orderId, item.orderId), eq(orderItems.splitFrom, rootId)) });
  const root = item.splitFrom ? await db.query.orderItems.findFirst({ where: eq(orderItems.id, rootId) }) : item;
  if (!root) return;
  const total = root.quantity + kids.reduce((a, k) => a + k.quantity, 0);
  await db.transaction(async (tx) => {
    for (const k of kids) await tx.delete(orderItems).where(eq(orderItems.id, k.id));
    await tx.update(orderItems).set({ quantity: total, split: false }).where(eq(orderItems.id, root.id));
  });
  // Không còn dòng nào tách: bỏ ghi chú tách (giữ ảnh tin nhắn trong lịch sử thao tác)
  const still = await db.query.orderItems.findFirst({ where: and(eq(orderItems.orderId, item.orderId), eq(orderItems.split, true)), columns: { id: true } });
  if (!still) await db.update(orders).set({ splitNote: null, splitImages: [] }).where(eq(orders.id, item.orderId));
  await matchOrder(item.orderId);
  await logActivity(user.id, "item_unsplit", item.orderId, { itemId: root.itemId, quantity: total });
  revalidatePath(`/orders/${item.orderId}`);
}
