"use server";

import { bustMemo } from "@/lib/memo";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowedAccountIds, logActivity, requireUser } from "@/lib/auth";
import { ISSUE_ROLES, ISSUE_TYPES, addBusinessDays, addEvent, isFulfillSide, saveIssueImages } from "@/lib/issues";

type State = { error?: string; ok?: string } | undefined;
const { issues } = schema;
const SELLER_SIDE = ["ADMIN", "SUBADMIN", "SELLER"] as const;

async function loadFor(issueId: string) {
  const user = await requireUser(ISSUE_ROLES);
  const issue = await db.query.issues.findFirst({ where: eq(issues.id, issueId) });
  const allowed = await allowedAccountIds(user);
  if (!issue || (allowed && !allowed.includes(issue.accountId))) throw new Error("Không tìm thấy phiếu.");
  return { user, issue };
}
const done = (id: string) => {
  bustMemo();
  revalidatePath(`/issues/${id}`);
  revalidatePath("/issues");
};

/** Seller báo vấn đề từ trang đơn. */
export async function createIssue(_p: State, fd: FormData): Promise<State> {
  const user = await requireUser(ISSUE_ROLES);
  const orderId = String(fd.get("orderId") ?? "");
  const order = await db.query.orders.findFirst({ where: eq(schema.orders.id, orderId), columns: { id: true, accountId: true } });
  const allowed = await allowedAccountIds(user);
  if (!order || (allowed && !allowed.includes(order.accountId))) return { error: "Không tìm thấy đơn." };
  const type = String(fd.get("type") ?? "INR");
  if (!(type in ISSUE_TYPES)) return { error: "Chọn loại vấn đề." };
  const channel = fd.get("channel") === "CASE" ? "CASE" : "MESSAGE";
  const summary = String(fd.get("summary") ?? "").trim().slice(0, 2000);
  if (!summary) return { error: "Ghi ngắn gọn khách nói gì." };
  const [row] = await db
    .insert(issues)
    .values({
      orderId,
      accountId: order.accountId,
      type,
      channel,
      dueAt: channel === "CASE" ? addBusinessDays(new Date(), 3) : null,
      status: "NEW",
      waitingOn: "FULFILL",
      summary,
      createdBy: user.id,
    })
    .returning({ id: issues.id });
  const images = await saveIssueImages(row.id, fd);
  await addEvent(row.id, user.id, "CREATED", summary, images);
  await logActivity(user.id, "issue_create", row.id, { orderId, type, channel });
  revalidatePath(`/orders/${orderId}`);
  bustMemo();
  redirect(`/issues/${row.id}`);
}

/** Ghi chú / cập nhật (kèm ảnh) — ai cũng ghi được. */
export async function addNote(_p: State, fd: FormData): Promise<State> {
  const id = String(fd.get("issueId"));
  const { user } = await loadFor(id);
  const text = String(fd.get("text") ?? "").trim().slice(0, 2000);
  const images = await saveIssueImages(id, fd);
  if (!text && !images.length) return { error: "Nhập nội dung hoặc thêm ảnh." };
  await addEvent(id, user.id, "NOTE", text, images);
  done(id);
  return { ok: "Đã ghi." };
}

/** Fulfill: ghi kết quả kiểm tra và chuyển bước. */
export async function fulfillStep(_p: State, fd: FormData): Promise<State> {
  const id = String(fd.get("issueId"));
  const { user, issue } = await loadFor(id);
  if (!isFulfillSide(user.role)) return { error: "Chỉ Fulfill / admin làm bước này." };
  const next = String(fd.get("next"));
  const text = String(fd.get("text") ?? "").trim().slice(0, 2000);
  const images = await saveIssueImages(id, fd);
  if (next === "ASK_BUYER") {
    if (!text) return { error: "Ghi kết quả kiểm tra để seller báo khách (vd: thất lạc, đề xuất gửi lại)." };
    await db.update(issues).set({ status: "ASK_BUYER", waitingOn: "SELLER" }).where(eq(issues.id, id));
    await addEvent(id, user.id, "STATUS", `Đề xuất: ${text} → Seller hỏi khách có đồng ý nhận hàng gửi lại không.`, images);
  } else if (next === "CHECKING") {
    await db.update(issues).set({ status: "CHECKING", waitingOn: "FULFILL" }).where(eq(issues.id, id));
    await addEvent(id, user.id, "STATUS", text ? `Đang xử lý: ${text}` : "Fulfill đang kiểm tra / chờ supplier.", images);
  } else if (next === "RESOLVED") {
    await db.update(issues).set({ status: "DONE", waitingOn: "NONE", outcome: "RESOLVED", closedAt: new Date() }).where(eq(issues.id, id));
    await addEvent(id, user.id, "STATUS", text ? `Đã giải quyết: ${text}` : "Đã giải quyết (không cần gửi lại / hoàn tiền).", images);
  } else return { error: "Chọn bước tiếp theo." };
  void issue;
  done(id);
  return { ok: "Đã cập nhật." };
}

/** Seller: ghi câu trả lời của khách — đồng ý gửi lại, hoặc không đồng ý và đã hoàn tiền. */
export async function buyerAnswer(_p: State, fd: FormData): Promise<State> {
  const id = String(fd.get("issueId"));
  const { user } = await loadFor(id);
  if (!(SELLER_SIDE as readonly string[]).includes(user.role)) return { error: "Chỉ seller / admin làm bước này." };
  const answer = String(fd.get("answer"));
  const note = String(fd.get("text") ?? "").trim().slice(0, 1000);
  if (answer === "RESHIP") {
    await db.update(issues).set({ status: "RESHIP", waitingOn: "FULFILL", reshipId: null }).where(eq(issues.id, id));
    await addEvent(id, user.id, "STATUS", `Khách đồng ý nhận hàng gửi lại.${note ? " " + note : ""} → Fulfill tạo lần đi lại.`);
  } else if (answer === "REFUND") {
    const amount = Math.round(parseFloat(String(fd.get("amount") ?? "").replace(/[$,\s]/g, "")) * 100);
    if (!(amount > 0)) return { error: "Nhập số tiền đã hoàn trên eBay (vd 24.50)." };
    await db
      .update(issues)
      .set({ status: "DONE", waitingOn: "NONE", outcome: "REFUNDED", refundAmount: amount, refundedAt: new Date(), closedAt: new Date() })
      .where(eq(issues.id, id));
    await addEvent(id, user.id, "REFUND", `Khách không nhận gửi lại, đã hoàn $${(amount / 100).toFixed(2)} trên eBay.${note ? " " + note : ""}`);
  } else return { error: "Chọn câu trả lời của khách." };
  done(id);
  return { ok: "Đã cập nhật." };
}

/** Seller: đã gửi tracking mới cho khách → xong. */
export async function trackingSent(fd: FormData) {
  const id = String(fd.get("issueId"));
  const { user } = await loadFor(id);
  await db
    .update(issues)
    .set({ status: "DONE", waitingOn: "NONE", outcome: "RESHIPPED", trackingSentAt: new Date(), closedAt: new Date() })
    .where(eq(issues.id, id));
  await addEvent(id, user.id, "STATUS", "Đã gửi tracking mới cho khách. Xong.");
  done(id);
}

/** Khách mở case trên eBay (có hạn trả lời) / chỉ nhắn tin. */
export async function setChannel(fd: FormData) {
  const id = String(fd.get("issueId"));
  const { user } = await loadFor(id);
  const channel = fd.get("channel") === "CASE" ? "CASE" : "MESSAGE";
  const dueRaw = String(fd.get("due") ?? "");
  const due = channel === "CASE" ? (/^\d{4}-\d{2}-\d{2}$/.test(dueRaw) ? new Date(`${dueRaw}T23:59:00+07:00`) : addBusinessDays(new Date(), 3)) : null;
  await db.update(issues).set({ channel, dueAt: due }).where(eq(issues.id, id));
  await addEvent(id, user.id, "STATUS", channel === "CASE" ? `Khách đã mở case trên eBay, hạn trả lời ${due!.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}.` : "Chuyển về: khách chỉ nhắn tin.");
  done(id);
}

/** Đóng phiếu (giải quyết xong / huỷ) hoặc mở lại. */
export async function closeIssue(fd: FormData) {
  const id = String(fd.get("issueId"));
  const { user, issue } = await loadFor(id);
  if (fd.get("reopen")) {
    await db.update(issues).set({ status: "CHECKING", waitingOn: "FULFILL", outcome: null, closedAt: null }).where(eq(issues.id, id));
    await addEvent(id, user.id, "STATUS", "Mở lại phiếu.");
  } else {
    const outcome = fd.get("outcome") === "CANCELLED" ? "CANCELLED" : "RESOLVED";
    await db.update(issues).set({ status: "DONE", waitingOn: "NONE", outcome, closedAt: new Date() }).where(and(eq(issues.id, id)));
    await addEvent(id, user.id, "STATUS", outcome === "CANCELLED" ? "Huỷ phiếu (khách tự rút / báo nhầm)." : "Đóng phiếu: đã giải quyết.");
  }
  void issue;
  done(id);
}
