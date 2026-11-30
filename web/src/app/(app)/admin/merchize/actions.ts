"use server";

import { revalidatePath } from "next/cache";
import { logActivity, requireUser } from "@/lib/auth";
import { encrypt, getMerchizeSettings, saveMerchizeSettings, decrypt } from "@/lib/settings";
import { searchCatalog } from "@/lib/merchize";

type State = { error?: string; ok?: string } | undefined;

/** Lưu Base URL + API key Merchize (để trống ô key = giữ key cũ), kiểm tra bằng cách đọc catalog. */
export async function saveMerchize(_p: State, formData: FormData): Promise<State> {
  const user = await requireUser(["ADMIN"]);
  const baseUrl = String(formData.get("baseUrl") ?? "").trim().replace(/\/+$/, "");
  const keyIn = String(formData.get("apiKey") ?? "").trim();
  if (!/^https:\/\/\S+$/.test(baseUrl)) return { error: "Base URL phải bắt đầu bằng https:// (copy ở Merchize → Integrations → API)." };
  const cur = await getMerchizeSettings();
  const apiKey = keyIn || (cur.apiKey ? decrypt(cur.apiKey) : null);
  if (!apiKey) return { error: "Nhập API key Merchize." };
  try {
    const list = await searchCatalog("G5000", { baseUrl, apiKey });
    await saveMerchizeSettings({ baseUrl, ...(keyIn ? { apiKey: encrypt(keyIn), apiKeyLast4: keyIn.slice(-4) } : {}) });
    await logActivity(user.id, "merchize_saved");
    revalidatePath("/admin/merchize");
    return { ok: `Kết nối được Merchize${list.length ? `, tìm thấy ${list.length} sản phẩm G5000 trong catalog` : ""}.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
