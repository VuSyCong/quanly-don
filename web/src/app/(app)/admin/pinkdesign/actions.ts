"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { logActivity, requireUser } from "@/lib/auth";
import { encrypt, savePinkSettings } from "@/lib/settings";
import { boardList } from "@/lib/pink";

type State = { error?: string; ok?: string } | undefined;

export async function savePinkToken(_p: State, formData: FormData): Promise<State> {
  const user = await requireUser(["ADMIN"]);
  const token = String(formData.get("token") ?? "").trim();
  if (token.length < 20) return { error: "API key không hợp lệ." };
  try {
    const boards = await boardList(token);
    const patch: Record<string, unknown> = { token: encrypt(token), tokenLast4: token.slice(-4) };
    if (boards.length === 1) Object.assign(patch, { boardId: boards[0].id, boardTitle: boards[0].title });
    await savePinkSettings(patch);
    await logActivity(user.id, "pink_token_saved");
    revalidatePath("/admin/pinkdesign");
    return { ok: `Kết nối được PinkDesign, có ${boards.length} board.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function savePinkDefaults(formData: FormData) {
  await requireUser(["ADMIN"]);
  const [boardId, ...bt] = String(formData.get("board") ?? "").split("|");
  const [productType, ...pt] = String(formData.get("productType") ?? "").split("|");
  await savePinkSettings({
    ...(boardId ? { boardId, boardTitle: bt.join("|") } : {}),
    productType: productType || undefined,
    productTypeTitle: productType ? pt.join("|") : undefined,
  });
  revalidatePath("/admin/pinkdesign");
}

export async function newWebhookKey() {
  await requireUser(["ADMIN"]);
  await savePinkSettings({ webhookKey: "whk_" + randomBytes(24).toString("base64url") });
  revalidatePath("/admin/pinkdesign");
}
