"use server";

import { revalidatePath } from "next/cache";
import { inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowedAccountIds, requireUser } from "@/lib/auth";
import { DESIGN_EDITORS } from "@/lib/designs";
import { submitToPrintify, type SubmitResult } from "@/lib/fulfill";

export type BulkState = { results?: SubmitResult[]; error?: string } | undefined;

/** Đi đơn nhiều đơn cùng lúc (chạy lần lượt). */
export async function bulkSubmit(_prev: BulkState, formData: FormData): Promise<BulkState> {
  const user = await requireUser(DESIGN_EDITORS);
  const ids = [...new Set(formData.getAll("ids").map(String))].slice(0, 100);
  if (!ids.length) return { error: "Chọn ít nhất 1 đơn." };
  const allowed = await allowedAccountIds(user);
  const rows = await db
    .select({ id: schema.orders.id, accountId: schema.orders.accountId })
    .from(schema.orders)
    .where(inArray(schema.orders.id, ids));
  const results: SubmitResult[] = [];
  for (const r of rows) {
    if (allowed && !allowed.includes(r.accountId)) continue;
    results.push(await submitToPrintify(r.id, user.id));
  }
  revalidatePath("/orders");
  return { results };
}
