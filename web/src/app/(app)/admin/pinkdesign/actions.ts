"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { logActivity, requireUser } from "@/lib/auth";
import { encrypt, savePinkSettings, setSetting } from "@/lib/settings";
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
    ...sizeFrom(formData),
  });
  revalidatePath("/admin/pinkdesign");
}

export async function newWebhookKey() {
  await requireUser(["ADMIN"]);
  await savePinkSettings({ webhookKey: "whk_" + randomBytes(24).toString("base64url") });
  revalidatePath("/admin/pinkdesign");
}

/** Lưu Google Drive API key (dùng để đọc thư mục Drive bên thiết kế gửi). */
export async function saveDriveKey(_p: State, formData: FormData): Promise<State> {
  const user = await requireUser(["ADMIN"]);
  const key = String(formData.get("driveKey") ?? "").trim();
  if (!key) {
    await setSetting("gdrive", {});
    revalidatePath("/admin/pinkdesign");
    return { ok: "Đã xoá Drive API key." };
  }
  if (!/^AIza[\w-]{20,}$/.test(key)) return { error: "Key Google thường bắt đầu bằng AIza… Kiểm tra lại." };
  await setSetting("gdrive", { apiKey: encrypt(key), apiKeyLast4: key.slice(-4) });
  await logActivity(user.id, "gdrive_key_saved");
  revalidatePath("/admin/pinkdesign");
  return { ok: "Đã lưu Drive API key." };
}

/** Thử tải lại file cho các design Pink đang rỗng. */
export async function retryPinkFiles(_p: State, _f: FormData): Promise<State> {
  await requireUser(["ADMIN", "SUBADMIN", "FULFILL"]);
  const { retryEmptyPink } = await import("@/lib/designreq");
  const n = await retryEmptyPink();
  revalidatePath("/admin/pinkdesign");
  revalidatePath("/designs", "layout");
  return { ok: n ? `Đã thử tải lại ${n} design từ PinkDesign. Xem lỗi (nếu có) ở danh sách yêu cầu.` : "Không có design Pink nào đang thiếu file." };
}

/** Phí design tính vào doanh thu: số USD cố định cho mỗi yêu cầu PinkDesign. */
export async function saveDesignFee(_p: State, formData: FormData): Promise<State> {
  const user = await requireUser(["ADMIN"]);
  const usd = Number(String(formData.get("fee") ?? "").replace(",", "."));
  if (!Number.isFinite(usd) || usd < 0 || usd > 1000) return { error: "Nhập số đô hợp lệ, ví dụ 1 hoặc 1.5." };
  await setSetting("designFee", { usd });
  await logActivity(user.id, "design_fee_saved", undefined, { usd });
  revalidatePath("/admin/pinkdesign");
  revalidatePath("/dashboard");
  return { ok: `Đã lưu phí design $${usd} / yêu cầu.` };
}

/** Hỏi lại Pink trạng thái 1 task ngay (không chờ đồng bộ / webhook). */
export async function refreshPinkTask(fd: FormData) {
  const user = await requireUser(["ADMIN"]);
  const refId = String(fd.get("refId") ?? "");
  if (!refId) return;
  const { getTask } = await import("@/lib/pink");
  const { applyPinkTask } = await import("@/lib/designreq");
  try {
    await applyPinkTask(await getTask(refId));
  } catch (e) {
    const { db, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");
    await db.update(schema.designRequests).set({ error: (e as Error).message, lastSyncAt: new Date() }).where(eq(schema.designRequests.refId, refId));
  }
  await logActivity(user.id, "pink_refresh_task", refId);
  revalidatePath("/admin/pinkdesign");
}

/** Khổ design (px) từ form: bỏ trống / sai thì dùng mặc định 4200 × 4800. */
function sizeFrom(fd: FormData) {
  const w = Math.round(Number(fd.get("designW")));
  const h = Math.round(Number(fd.get("designH")));
  const ok = (n: number) => Number.isFinite(n) && n >= 500 && n <= 20000;
  return { designW: ok(w) ? w : undefined, designH: ok(h) ? h : undefined };
}
