"use server";

import { revalidatePath } from "next/cache";
import { logActivity, requireUser } from "@/lib/auth";
import { setPayoutRemindMin } from "@/lib/funds";
import { bustMemo } from "@/lib/memo";

export async function saveRemindMin(fd: FormData) {
  const me = await requireUser(["ADMIN"]);
  const v = Number(String(fd.get("min") ?? "").replace(",", "."));
  if (!Number.isFinite(v) || v < 0 || v > 100000) return;
  await setPayoutRemindMin(Math.round(v));
  bustMemo();
  await logActivity(me.id, "payout_remind_min", undefined, { min: Math.round(v) });
  revalidatePath("/funds");
}
