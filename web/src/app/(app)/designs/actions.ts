"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { rm } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { logActivity, requireUser } from "@/lib/auth";
import { DESIGN_EDITORS, parseItemIds, setDesignItemIds } from "@/lib/designs";
import { matchOrder, rematchOpenOrders } from "@/lib/matching";
import { UPLOAD_DIR, removeUpload } from "@/lib/storage";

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

export async function deleteDesignFile(formData: FormData) {
  const user = await requireUser(DESIGN_EDITORS);
  const fileId = String(formData.get("fileId"));
  const f = await db.query.designFiles.findFirst({ where: eq(designFiles.id, fileId) });
  if (!f) return;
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
