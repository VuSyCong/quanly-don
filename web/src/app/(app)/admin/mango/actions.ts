"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { logActivity, requireUser } from "@/lib/auth";
import { encrypt, getMangoSettings, saveMangoSettings } from "@/lib/settings";
import { createWebhook, deleteWebhook, productionLines } from "@/lib/mango";

type State = { error?: string; ok?: string } | undefined;

export async function saveMangoToken(_p: State, formData: FormData): Promise<State> {
  const user = await requireUser(["ADMIN"]);
  const token = String(formData.get("token") ?? "").trim();
  if (token.length < 10) return { error: "API key không hợp lệ." };
  try {
    const lines = await productionLines(token);
    await saveMangoSettings({ token: encrypt(token), tokenLast4: token.slice(-4) });
    await logActivity(user.id, "mango_token_saved");
    revalidatePath("/admin/mango");
    return { ok: `Kết nối được Mango, có ${lines.length} dây chuyền sản xuất.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Đăng ký webhook bên Mango trỏ về web (địa chỉ có mã bí mật riêng). */
export async function registerMangoWebhook(_p: State): Promise<State> {
  const user = await requireUser(["ADMIN"]);
  if (!process.env.APP_URL) return { error: "Server thiếu APP_URL." };
  const s = await getMangoSettings();
  try {
    if (s.webhookId) await deleteWebhook(s.webhookId).catch(() => {});
    const secret = randomBytes(24).toString("base64url");
    const url = `${process.env.APP_URL.replace(/\/+$/, "")}/api/mango/webhook/${secret}`;
    const w = await createWebhook(url);
    await saveMangoSettings({ webhookSecret: secret, webhookId: w?.id });
    await logActivity(user.id, "mango_webhook_registered");
    revalidatePath("/admin/mango");
    return { ok: "Đã đăng ký webhook với Mango: đơn đổi trạng thái hoặc có tracking sẽ báo về ngay." };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
