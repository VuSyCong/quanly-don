"use server";

import { bustMemo } from "@/lib/memo";
import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowedAccountIds, logActivity, requireUser } from "@/lib/auth";

type State = { error?: string; ok?: string } | undefined;
const refresh = () => {
  bustMemo();
  revalidatePath("/todo");
  revalidatePath("/late");
};

/** Seller báo Fulfill về đơn chậm tracking (ghi chú nhanh). */
export async function pingFulfill(_p: State, fd: FormData): Promise<State> {
  const user = await requireUser(["ADMIN", "SUBADMIN", "SELLER"]);
  const orderId = String(fd.get("orderId") ?? "");
  const note = String(fd.get("note") ?? "").trim().slice(0, 500);
  const o = await db.query.orders.findFirst({ where: eq(schema.orders.id, orderId), columns: { id: true, accountId: true } });
  const allowed = await allowedAccountIds(user);
  if (!o || (allowed && !allowed.includes(o.accountId))) return { error: "Không tìm thấy đơn." };
  const open = await db.query.orderPings.findFirst({ where: and(eq(schema.orderPings.orderId, orderId), isNull(schema.orderPings.repliedAt)) });
  if (open) return { error: "Đơn này đã báo Fulfill, đang chờ trả lời." };
  await db.insert(schema.orderPings).values({ orderId, accountId: o.accountId, note: note || "Đơn chậm tracking, kiểm tra giúp", createdBy: user.id });
  await logActivity(user.id, "ping_fulfill", orderId, { note });
  refresh();
  return { ok: "Đã báo Fulfill." };
}

/** Fulfill trả lời và đánh dấu đã xử lý. */
export async function replyPing(_p: State, fd: FormData): Promise<State> {
  const user = await requireUser(["ADMIN", "SUBADMIN", "FULFILL"]);
  const id = String(fd.get("pingId") ?? "");
  const reply = String(fd.get("reply") ?? "").trim().slice(0, 500);
  if (!reply) return { error: "Ghi ngắn kết quả (vd: nhà in báo mai có tracking)." };
  const p = await db.query.orderPings.findFirst({ where: eq(schema.orderPings.id, id) });
  const allowed = await allowedAccountIds(user);
  if (!p || (allowed && !allowed.includes(p.accountId))) return { error: "Không tìm thấy." };
  await db.update(schema.orderPings).set({ reply, repliedBy: user.id, repliedAt: new Date() }).where(eq(schema.orderPings.id, id));
  await logActivity(user.id, "ping_reply", p.orderId, { reply });
  refresh();
  return { ok: "Đã trả lời seller." };
}
