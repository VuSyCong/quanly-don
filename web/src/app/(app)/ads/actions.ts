"use server";

import { bustMemo } from "@/lib/memo";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowedAccountIds, logActivity, requireUser } from "@/lib/auth";
import { adsToday } from "@/lib/ads";

/** Đánh dấu acc không chạy ads / bật lại (bật lại thì chỉ nhắc thiếu ads từ hôm nay trở đi). */
export async function setAdsOff(fd: FormData) {
  const user = await requireUser(["ADMIN", "SUBADMIN", "SELLER"]);
  const id = String(fd.get("accountId") ?? "");
  const off = fd.get("off") === "1";
  const allowed = await allowedAccountIds(user);
  if (allowed && !allowed.includes(id)) return;
  await db
    .update(schema.ebayAccounts)
    .set(off ? { adsOff: true } : { adsOff: false, adsFrom: adsToday() })
    .where(eq(schema.ebayAccounts.id, id));
  await logActivity(user.id, off ? "ads_off" : "ads_on", id);
  revalidatePath("/ads");
  bustMemo();
  revalidatePath("/todo");
  revalidatePath("/dashboard");
}
