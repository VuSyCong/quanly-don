"use server";

import { revalidatePath } from "next/cache";
import { logActivity, requireUser } from "@/lib/auth";
import { A2K_DEFAULT_BASE, decrypt, encrypt, getA2kSettings, saveA2kSettings } from "@/lib/settings";
import { searchProducts } from "@/lib/a2k";

type State = { error?: string; ok?: string } | undefined;

export async function saveA2k(_p: State, formData: FormData): Promise<State> {
  const user = await requireUser(["ADMIN"]);
  const baseUrl = (String(formData.get("baseUrl") ?? "").trim() || A2K_DEFAULT_BASE).replace(/\/+$/, "");
  const tokenIn = String(formData.get("token") ?? "").trim();
  const hold = Math.round(Number(formData.get("holdMinutes")));
  if (!/^https:\/\/\S+$/.test(baseUrl)) return { error: "Địa chỉ API phải bắt đầu bằng https://" };
  if (!Number.isFinite(hold) || hold < 0 || hold > 1440) return { error: "Thời gian chờ place: 0 – 1440 phút." };
  const cur = await getA2kSettings();
  const token = tokenIn || (cur.token ? decrypt(cur.token) : null);
  if (!token) return { error: "Nhập token A2K." };
  try {
    const list = await searchProducts("G5000", { baseUrl, token });
    await saveA2kSettings({ baseUrl, holdMinutes: hold, ...(tokenIn ? { token: encrypt(tokenIn), tokenLast4: tokenIn.slice(-4) } : {}) });
    await logActivity(user.id, "a2k_saved", undefined, { holdMinutes: hold });
    revalidatePath("/admin/a2k");
    return { ok: `Kết nối được A2K${list.length ? `, tìm thấy ${list.length} sản phẩm G5000` : ""}.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
