"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { rm } from "node:fs/promises";
import path from "node:path";
import { count, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { logActivity, requireUser } from "@/lib/auth";
import { DESIGN_EDITORS, DESIGN_UPLOADERS, canEditDesigns, parseItemIds, setDesignItemIds } from "@/lib/designs";
import { matchOrder, rematchOpenOrders } from "@/lib/matching";
import { UPLOAD_DIR, removeUpload } from "@/lib/storage";
import { reportReview } from "@/lib/designreq";
import { setSetting } from "@/lib/settings";
import { saveReviewShots } from "@/lib/reviewshots";

const { designs, designFiles, orderItems } = schema;

export async function updateDesign(formData: FormData) {
  const user = await requireUser(DESIGN_EDITORS);
  const id = String(formData.get("id"));
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return;
  await db
    .update(designs)
    .set({ title: title.slice(0, 300), note: String(formData.get("note") ?? "").trim() || null })
    .where(eq(designs.id, id));
  const d = await db.query.designs.findFirst({ where: eq(designs.id, id), columns: { forOrderId: true } });
  if (!d?.forOrderId) await setDesignItemIds(id, parseItemIds(String(formData.get("itemIds") ?? "")));
  await rematchOpenOrders();
  await logActivity(user.id, "design_update", id);
  revalidatePath(`/designs/${id}`);
}

export async function setDesignStatus(formData: FormData) {
  const user = await requireUser(DESIGN_EDITORS);
  const id = String(formData.get("id"));
  const status = String(formData.get("status"));
  if (status !== "ACTIVE" && status !== "ARCHIVED") return;
  await db.update(designs).set({ status }).where(eq(designs.id, id));
  await rematchOpenOrders();
  await logActivity(user.id, "design_status", id, { status });
  revalidatePath(`/designs/${id}`);
}

/** Tính lại trạng thái các đơn đang dùng design này. */
async function recalcOrdersOf(designId: string) {
  const rows = await db.selectDistinct({ orderId: orderItems.orderId }).from(orderItems).where(eq(orderItems.designId, designId));
  for (const r of rows) await matchOrder(r.orderId);
}

/** Designer chỉ được đụng vào design của mình khi đang chờ kiểm tra / bị trả lại. */
async function designForUser(designId: string) {
  const user = await requireUser(DESIGN_UPLOADERS);
  const d = await db.query.designs.findFirst({ where: eq(designs.id, designId) });
  if (!d) return { user, d: null };
  if (!canEditDesigns(user.role) && (d.createdBy !== user.id || !["CHECKING", "REJECTED"].includes(d.status))) return { user, d: null };
  return { user, d };
}

/** Kiểm tra đạt: design được dùng, các đơn chờ design này chuyển sang đủ điều kiện. */
export async function approveDesign(formData: FormData) {
  const user = await requireUser(DESIGN_EDITORS);
  const id = String(formData.get("id"));
  // Design chưa có file thì chưa duyệt được
  const [{ n }] = await db.select({ n: count() }).from(designFiles).where(eq(designFiles.designId, id));
  if (!n) return;
  await db
    .update(designs)
    .set({ status: "ACTIVE", checkedBy: user.id, checkedAt: new Date(), rejectReason: null })
    .where(eq(designs.id, id));
  await recalcOrdersOf(id);
  await rematchOpenOrders();
  await reportReview(id, true);
  await logActivity(user.id, "design_approve", id);
  revalidatePath(`/designs/${id}`);
  revalidatePath("/designs");
}

/** Kiểm tra không đạt: trả lại kèm lý do để làm lại. */
export async function rejectDesign(_prev: { error?: string; ok?: string } | undefined, formData: FormData) {
  const user = await requireUser(DESIGN_EDITORS);
  const id = String(formData.get("id"));
  const reason = String(formData.get("reason") ?? "").trim();
  if (!reason) return { error: "Ghi lý do để người làm design biết sửa gì." };
  await db
    .update(designs)
    .set({ status: "REJECTED", checkedBy: user.id, checkedAt: new Date(), rejectReason: reason.slice(0, 1000) })
    .where(eq(designs.id, id));
  await recalcOrdersOf(id);
  const shots = await saveReviewShots(id, formData);
  const sent = await reportReview(id, false, reason, shots);
  await logActivity(user.id, "design_reject", id, { reason, ...(shots.length ? { shots } : {}) });
  revalidatePath(`/designs/${id}`);
  revalidatePath("/designs");
  return { ok: shots.length && sent ? `Đã trả lại design, gửi kèm ${shots.length} ảnh cho PinkDesign.` : "Đã trả lại design." };
}

/** Sửa xong, gửi kiểm tra lại. */
export async function resubmitDesign(formData: FormData) {
  const { user, d } = await designForUser(String(formData.get("id")));
  if (!d) return;
  await db.update(designs).set({ status: "CHECKING" }).where(eq(designs.id, d.id));
  await recalcOrdersOf(d.id);
  await logActivity(user.id, "design_resubmit", d.id);
  revalidatePath(`/designs/${d.id}`);
}

export async function deleteDesignFile(formData: FormData) {
  const fileId = String(formData.get("fileId"));
  const f = await db.query.designFiles.findFirst({ where: eq(designFiles.id, fileId) });
  if (!f) return;
  const { user, d } = await designForUser(f.designId);
  if (!d) return;
  await db.delete(designFiles).where(eq(designFiles.id, fileId));
  await removeUpload(f.storagePath);
  await removeUpload(f.previewPath);
  await logActivity(user.id, "design_delete_file", f.designId, { file: f.fileName });
  revalidatePath(`/designs/${f.designId}`);
}

/** Xoá hẳn design (chỉ admin). Các đơn đang dùng sẽ được ghép lại. */
export async function deleteDesign(formData: FormData) {
  const user = await requireUser(["ADMIN"]);
  const id = String(formData.get("id"));
  const affected = await db
    .selectDistinct({ orderId: orderItems.orderId })
    .from(orderItems)
    .where(eq(orderItems.designId, id));
  await db
    .update(orderItems)
    .set({ designId: null, matchType: "NONE", matchScore: null })
    .where(eq(orderItems.designId, id));
  await db.delete(designs).where(eq(designs.id, id));
  await rm(path.join(UPLOAD_DIR, "designs", id), { recursive: true, force: true });
  for (const a of affected) await matchOrder(a.orderId);
  await logActivity(user.id, "design_delete", id);
  redirect("/designs");
}

/** Admin chỉnh các mốc ghép design rồi ghép lại các đơn đang chờ. */
export async function saveMatchSettings(formData: FormData) {
  const user = await requireUser(["ADMIN", "SUBADMIN"]);
  const n = (k: string, d: number) => Math.min(100, Math.max(1, Math.round(Number(formData.get(k)) || d)));
  const cfg = { titleStrong: n("titleStrong", 70), titleWeak: n("titleWeak", 30), image: n("image", 90) };
  if (cfg.titleWeak > cfg.titleStrong) cfg.titleWeak = cfg.titleStrong;
  await setSetting("matching", cfg);
  await rematchOpenOrders();
  await logActivity(user.id, "match_settings", undefined, cfg);
  revalidatePath("/designs");
}

/** Đổi vị trí in của một file. Vị trí mới đã có file khác thì hai file đổi chỗ cho nhau. */
export async function changeFilePosition(formData: FormData) {
  const fileId = String(formData.get("fileId"));
  const position = String(formData.get("position"));
  const { POSITIONS } = await import("@/lib/storage");
  if (!POSITIONS[position]) return;
  const f = await db.query.designFiles.findFirst({ where: eq(designFiles.id, fileId) });
  if (!f || f.position === position) return;
  const { user, d } = await designForUser(f.designId);
  if (!d) return;
  const other = await db.query.designFiles.findFirst({
    where: (t, { and, eq: e }) => and(e(t.designId, f.designId), e(t.position, position)),
  });
  if (other && position !== "OTHER") await db.update(designFiles).set({ position: f.position }).where(eq(designFiles.id, other.id));
  await db.update(designFiles).set({ position }).where(eq(designFiles.id, fileId));
  await logActivity(user.id, "design_change_position", f.designId, { file: f.fileName, from: f.position, to: position });
  revalidatePath(`/designs/${f.designId}`);
}

/** Tải lại file design hiện có trong link Pink (thợ thay file sau khi đã nộp). */
export async function reloadPinkDesign(designId: string): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser(DESIGN_EDITORS);
  const { reloadFromPink } = await import("@/lib/designreq");
  try {
    const r = await reloadFromPink(designId, user.id);
    revalidatePath(`/designs/${designId}`);
    revalidatePath("/designs");
    revalidatePath("/orders");
    return r;
  } catch (e) {
    return { ok: false, message: `Không tải được từ Pink: ${(e as Error).message}` };
  }
}
