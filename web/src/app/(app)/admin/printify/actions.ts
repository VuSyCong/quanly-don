"use server";

import { revalidatePath } from "next/cache";
import { logActivity, requireUser } from "@/lib/auth";
import { encrypt, getA2kSettings, getMangoSettings, getMerchizeSettings, getPrintifySettings, savePrintifySettings } from "@/lib/settings";
import { shops } from "@/lib/printify";
import { syncAll } from "@/lib/fulfill";
import { syncPink } from "@/lib/designreq";
import { DESIGN_EDITORS } from "@/lib/designs";

type State = { error?: string; ok?: string } | undefined;

export async function saveToken(_p: State, formData: FormData): Promise<State> {
  const user = await requireUser(["ADMIN"]);
  const token = String(formData.get("token") ?? "").trim();
  if (token.length < 20) return { error: "API key không hợp lệ." };
  try {
    const list = await shops(token);
    const patch: Record<string, unknown> = { token: encrypt(token), tokenLast4: token.slice(-4) };
    if (list.length === 1) Object.assign(patch, { shopId: list[0].id, shopTitle: list[0].title });
    await savePrintifySettings(patch);
    await logActivity(user.id, "printify_token_saved");
    revalidatePath("/admin/printify");
    return { ok: `Kết nối được Printify, có ${list.length} shop.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function saveShop(formData: FormData) {
  await requireUser(["ADMIN"]);
  const [id, ...title] = String(formData.get("shop") ?? "").split("|");
  if (!Number(id)) return;
  await savePrintifySettings({ shopId: Number(id), shopTitle: title.join("|") });
  revalidatePath("/admin/printify");
}

export async function saveSyncTimes(_p: State, formData: FormData): Promise<State> {
  await requireUser(["ADMIN"]);
  const raw = String(formData.get("times") ?? "");
  const times = [...new Set(raw.split(/[^0-9:]+/).filter(Boolean))];
  const bad = times.filter((t) => !/^([01]?\d|2[0-3]):[0-5]\d$/.test(t));
  if (bad.length) return { error: `Giờ không hợp lệ: ${bad.join(", ")}. Ví dụ đúng: 08:00, 20:00` };
  const norm = times.map((t) => t.padStart(5, "0")).sort();
  await savePrintifySettings({ syncTimes: norm });
  revalidatePath("/admin/printify");
  return { ok: norm.length ? `Sẽ tự đồng bộ lúc ${norm.join(", ")} (giờ Việt Nam).` : "Đã tắt tự đồng bộ." };
}

/** Đồng bộ ngay (admin và fulfill đều bấm được). */
export type SyncState = { ok?: string; error?: string; failed?: boolean } | undefined;

/** Nút "Làm mới": hỏi lại supplier các đơn đã đi chưa xong + PinkDesign các yêu cầu đang làm. */
export async function syncNow(_p: SyncState): Promise<SyncState> {
  const user = await requireUser(DESIGN_EDITORS);
  const [s, m, mz, a2k] = await Promise.all([getPrintifySettings(), getMangoSettings(), getMerchizeSettings(), getA2kSettings()]);
  const parts: string[] = [];
  let failed = false;
  if ((s.token && s.shopId) || m.token || mz.apiKey || a2k.token) {
    const r = await syncAll(`Làm mới bấm tay (${user.name})`, { skipRecentMin: 5 });
    parts.push(`${r.ok} đơn supplier${r.fail ? ` (lỗi ${r.fail})` : ""}`);
    failed ||= r.fail > 0;
  }
  const p = await syncPink(`PinkDesign bấm tay (${user.name})`, { skipRecentMin: 5 });
  if (p.result !== "Chưa kết nối PinkDesign") {
    parts.push(`${p.ok} yêu cầu PinkDesign${p.fail ? ` (lỗi ${p.fail})` : ""}`);
    failed ||= p.fail > 0;
  }
  revalidatePath("/orders");
  if (!parts.length) return { error: "Chưa kết nối supplier hay PinkDesign nào." };
  const text = `${failed ? "Làm mới xong, có lỗi" : "Đã làm mới"}: ${parts.join(" · ")}`;
  return failed ? { error: text, failed: true } : { ok: text };
}
