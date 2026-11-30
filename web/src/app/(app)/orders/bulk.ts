"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowedAccountIds, logActivity, requireUser } from "@/lib/auth";
import { DESIGN_EDITORS } from "@/lib/designs";
import { mergeKey, submitGroupToPrintify, type SubmitResult } from "@/lib/fulfill";
import { deleteOrders, holdOrder, releaseHold } from "@/lib/hold";
import { sendToPink } from "@/lib/designreq";
import { PRE_PRODUCTION, matchOrder } from "@/lib/matching";
import { canonicalColor } from "@/lib/products";

export type BulkState = { results?: SubmitResult[]; error?: string; ok?: string } | undefined;

/** Thao tác hàng loạt trên các đơn đã tick. Nút bấm gửi kèm op = loại thao tác. */
export async function bulkAction(_prev: BulkState, formData: FormData): Promise<BulkState> {
  const user = await requireUser(DESIGN_EDITORS);
  const op = String(formData.get("op") ?? "");
  const ids = [...new Set(formData.getAll("ids").map(String))].slice(0, 200);
  if (!ids.length) return { error: "Chọn ít nhất 1 đơn (tick ô đầu dòng)." };
  const allowed = await allowedAccountIds(user);
  const { orders, orderItems, fulfillments, itemPresets } = schema;
  const rows = (await db.select().from(orders).where(inArray(orders.id, ids))).filter(
    (r) => !allowed || allowed.includes(r.accountId),
  );
  const done = async (msg: string) => {
    revalidatePath("/orders");
    return { ok: msg };
  };

  switch (op) {
    case "submit": {
      const merge = formData.get("merge") === "1";
      const groups = new Map<string, string[]>();
      for (const r of rows) {
        const k = (merge && mergeKey(r)) || r.id;
        groups.set(k, [...(groups.get(k) ?? []), r.id]);
      }
      const results: SubmitResult[] = [];
      for (const g of groups.values()) results.push(...(await submitGroupToPrintify(g, user.id)));
      revalidatePath("/orders");
      return { results };
    }
    case "pink": {
      const results = await sendToPink(rows.map((r) => r.id), user.id);
      revalidatePath("/orders");
      return { results };
    }
    case "designing": {
      let n = 0;
      for (const r of rows)
        if (r.status === "NO_DESIGN" || r.status === "NEW") {
          await db.update(orders).set({ status: "DESIGNING" }).where(eq(orders.id, r.id));
          n++;
        }
      await logActivity(user.id, "bulk_designing", undefined, { n });
      return done(`Đã đánh dấu ${n} đơn đang làm design.`);
    }
    case "delete": {
      if (user.role !== "ADMIN" && user.role !== "SUBADMIN") return { error: "Chỉ admin hoặc admin phụ được xoá đơn." };
      const { deleted, blocked } = await deleteOrders(rows.map((r) => r.id), user.id);
      revalidatePath("/orders");
      const parts = [];
      if (deleted.length) parts.push(`Đã xoá ${deleted.length} đơn.`);
      if (blocked.length) parts.push(`${blocked.length} đơn đã đi sang supplier nên chưa xoá (${blocked.slice(0, 5).join(", ")}${blocked.length > 5 ? "…" : ""}); huỷ bên supplier trước.`);
      return blocked.length && !deleted.length ? { error: parts.join(" ") } : { ok: parts.join(" ") };
    }
    case "hold": {
      let n = 0;
      for (const r of rows) if (await holdOrder(r.id, `Tạm giữ bởi ${user.name}`, user.id)) n++;
      return done(`Đã tạm giữ ${n} đơn.`);
    }
    case "release": {
      let n = 0;
      for (const r of rows)
        if (r.status === "ON_HOLD") {
          await releaseHold(r.id, user.id, { ackCancel: r.ebayCancel === "REQUESTED" });
          n++;
        }
      return done(`Đã bỏ tạm giữ ${n} đơn.`);
    }
    case "priority":
    case "unpriority": {
      await db.update(orders).set({ priority: op === "priority" }).where(inArray(orders.id, rows.map((r) => r.id)));
      return done(op === "priority" ? `Đã đánh dấu ưu tiên ${rows.length} đơn.` : `Đã bỏ ưu tiên ${rows.length} đơn.`);
    }
    case "options": {
      const productTypeId = String(formData.get("productTypeId") ?? "") || null;
      const color = String(formData.get("color") ?? "").trim() || null;
      if (!productTypeId && !color) return { error: "Chọn phôi hoặc nhập màu để đổi." };
      // Không sửa đơn đã đi
      const sent = new Set(
        (
          await db
            .select({ orderId: fulfillments.orderId })
            .from(fulfillments)
            .where(and(inArray(fulfillments.orderId, rows.map((r) => r.id)), eq(fulfillments.active, true), eq(fulfillments.kind, "ORIGINAL")))
        ).map((f) => f.orderId),
      );
      const target = rows.filter((r) => !sent.has(r.id)).map((r) => r.id);
      if (!target.length) return { error: "Các đơn đã chọn đều đã đi đơn." };
      // Từng sản phẩm: đổi phôi/màu, màu viết theo đúng tên của phôi
      const items = await db.select().from(orderItems).where(inArray(orderItems.orderId, target));
      for (const it of items) {
        const pt = productTypeId ?? it.productTypeId;
        const set = { productTypeId: pt, color: await canonicalColor(pt, color ?? it.color) };
        await db.update(orderItems).set(set).where(eq(orderItems.id, it.id));
        await db.insert(itemPresets).values({ itemId: it.itemId, ...set }).onConflictDoUpdate({ target: itemPresets.itemId, set });
      }
      for (const id of target) {
        const r = rows.find((x) => x.id === id)!;
        if (PRE_PRODUCTION.includes(r.status)) await matchOrder(id);
      }
      await logActivity(user.id, "bulk_options", undefined, { n: target.length, productTypeId, color });
      return done(`Đã đổi phôi/màu cho ${target.length} đơn${sent.size ? ` (bỏ qua ${sent.size} đơn đã đi)` : ""}.`);
    }
  }
  return { error: "Thao tác không hợp lệ." };
}
