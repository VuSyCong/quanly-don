"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/lib/db";
import { logActivity, requireUser } from "@/lib/auth";
import { DESIGN_EDITORS } from "@/lib/designs";
import { kickImportWorker } from "@/lib/importer";

const { importJobs } = schema;

/** Xác nhận bước xem trước → bắt đầu nhập chạy nền. */
export async function startImport(formData: FormData) {
  const user = await requireUser(DESIGN_EDITORS);
  const id = String(formData.get("id"));
  const dupMode = formData.get("dupMode") === "add" ? "add" : "skip";
  await db
    .update(importJobs)
    .set({ status: "RUNNING", dupMode, startedAt: new Date() })
    .where(and(eq(importJobs.id, id), eq(importJobs.status, "PREVIEW")));
  await logActivity(user.id, "design.import.start", id, { dupMode });
  kickImportWorker();
  revalidatePath("/designs/import");
  redirect(`/designs/import?job=${id}`);
}

/** Huỷ phiên nhập (design đã thêm vẫn giữ). */
export async function cancelImport(formData: FormData) {
  const user = await requireUser(DESIGN_EDITORS);
  const id = String(formData.get("id"));
  await db.update(importJobs).set({ status: "CANCELLED", finishedAt: new Date() }).where(eq(importJobs.id, id));
  await logActivity(user.id, "design.import.cancel", id);
  revalidatePath("/designs/import");
  redirect(`/designs/import?job=${id}`);
}
