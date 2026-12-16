"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { recordAttempt } from "@/lib/loginguard";
import { setTwofaRequiredForAdmins } from "@/lib/twofa";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import type { Role } from "@/db/schema";
import { logActivity, requireUser } from "@/lib/auth";

const { users, fulfillAssignments } = schema;
type State = { error?: string; ok?: string } | undefined;

// Admin phụ chỉ được quản lý seller và fulfill; chỉ admin chính tạo được admin, admin phụ
function canManageRole(actorRole: Role, target: Role) {
  if (actorRole === "ADMIN") return true;
  return actorRole === "SUBADMIN" && (target === "SELLER" || target === "FULFILL" || target === "DESIGNER");
}

const createSchema = z.object({
  name: z.string().trim().min(1, "Nhập họ tên"),
  email: z.email("Email không hợp lệ"),
  role: z.enum(["ADMIN", "SUBADMIN", "SELLER", "FULFILL", "DESIGNER"]),
  password: z.string().min(10, "Mật khẩu tạm cần ít nhất 10 ký tự"),
});

const findUser = (id: string) => db.query.users.findFirst({ where: eq(users.id, id) });

export async function createUser(_prev: State, formData: FormData): Promise<State> {
  const actor = await requireUser(["ADMIN", "SUBADMIN"]);
  const parsed = createSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { name, role, password } = parsed.data;
  const email = parsed.data.email.toLowerCase();
  if (!canManageRole(actor.role, role)) return { error: "Bạn không có quyền tạo vai trò này." };

  if (await db.query.users.findFirst({ where: eq(users.email, email) })) {
    return { error: "Email này đã có tài khoản." };
  }
  const [user] = await db
    .insert(users)
    .values({ name, email, role, passwordHash: await bcrypt.hash(password, 12) })
    .returning();
  await logActivity(actor.id, "user_create", user.id, { email, role });
  revalidatePath("/admin/users");
  return { ok: `Đã tạo ${name}. Gửi email và mật khẩu tạm cho họ để đăng nhập.` };
}

export async function toggleActive(formData: FormData) {
  const actor = await requireUser(["ADMIN", "SUBADMIN"]);
  const id = String(formData.get("id"));
  const target = await findUser(id);
  if (!target || target.id === actor.id || !canManageRole(actor.role, target.role)) return;
  await db.update(users).set({ active: !target.active }).where(eq(users.id, id));
  await logActivity(actor.id, target.active ? "user_lock" : "user_unlock", id);
  revalidatePath("/admin/users");
}

export async function resetPassword(_prev: State, formData: FormData): Promise<State> {
  const actor = await requireUser(["ADMIN", "SUBADMIN"]);
  const id = String(formData.get("id"));
  const password = String(formData.get("password") ?? "");
  if (password.length < 10) return { error: "Mật khẩu cần ít nhất 10 ký tự." };
  const target = await findUser(id);
  if (!target || !canManageRole(actor.role, target.role)) return { error: "Không có quyền." };
  // Đặt lại mật khẩu → đăng xuất người đó ở mọi máy, gỡ khoá đăng nhập sai
  await db
    .update(users)
    .set({ passwordHash: await bcrypt.hash(password, 12), sessionVer: sql`${users.sessionVer} + 1` })
    .where(eq(users.id, id));
  await recordAttempt(target.email, null, "UNLOCK", `Admin ${actor.name} đặt lại mật khẩu`);
  await logActivity(actor.id, "user_reset_password", id);
  return { ok: "Đã đặt mật khẩu mới. Người này bị đăng xuất ở mọi máy." };
}

/** Lưu danh sách seller mà một người fulfill phụ trách. */
export async function saveAssignments(formData: FormData) {
  const actor = await requireUser(["ADMIN", "SUBADMIN"]);
  const fulfillId = String(formData.get("fulfillId"));
  const fulfill = await findUser(fulfillId);
  if (!fulfill || fulfill.role !== "FULFILL") return;
  const requested = formData.getAll("sellerIds").map(String);
  const sellers = requested.length
    ? await db
        .select({ id: users.id })
        .from(users)
        .where(and(inArray(users.id, requested), eq(users.role, "SELLER")))
    : [];
  const sellerIds = sellers.map((s) => s.id);
  await db.transaction(async (tx) => {
    await tx.delete(fulfillAssignments).where(eq(fulfillAssignments.fulfillId, fulfillId));
    if (sellerIds.length) {
      await tx.insert(fulfillAssignments).values(sellerIds.map((sellerId) => ({ fulfillId, sellerId })));
    }
  });
  await logActivity(actor.id, "fulfill_assign", fulfillId, { sellerIds });
  revalidatePath("/admin/users");
}

/** Đổi vai trò một người dùng (không đổi được của chính mình). */
export async function changeRole(_prev: State, formData: FormData): Promise<State> {
  const actor = await requireUser(["ADMIN", "SUBADMIN"]);
  const target = await findUser(String(formData.get("userId")));
  const parsed = z.enum(["ADMIN", "SUBADMIN", "SELLER", "FULFILL", "DESIGNER"]).safeParse(formData.get("role"));
  if (!target || !parsed.success) return { error: "Dữ liệu không hợp lệ." };
  const role = parsed.data;
  if (target.id === actor.id) return { error: "Không tự đổi vai trò của chính mình." };
  if (!canManageRole(actor.role, target.role) || !canManageRole(actor.role, role)) return { error: "Bạn không có quyền đổi sang vai trò này." };
  if (role === target.role) return { ok: "Vai trò không đổi." };
  if (target.role === "SELLER") {
    const accs = await db.select({ name: schema.ebayAccounts.name }).from(schema.ebayAccounts).where(eq(schema.ebayAccounts.sellerId, target.id));
    if (accs.length)
      return {
        error: `${target.name} đang có ${accs.length} acc eBay (${accs
          .slice(0, 3)
          .map((a) => a.name)
          .join(", ")}${accs.length > 3 ? "…" : ""}). Chuyển các acc sang seller khác ở trang Seller và acc eBay trước.`,
      };
  }
  await db.transaction(async (tx) => {
    if (target.role === "FULFILL") await tx.delete(fulfillAssignments).where(eq(fulfillAssignments.fulfillId, target.id));
    if (target.role === "SELLER") await tx.delete(fulfillAssignments).where(eq(fulfillAssignments.sellerId, target.id));
    await tx.update(users).set({ role }).where(eq(users.id, target.id));
  });
  await logActivity(actor.id, "user_role_change", target.id, { from: target.role, to: role });
  revalidatePath("/admin/users");
  return { ok: `Đã đổi ${target.name} sang vai trò mới.` };
}

/** Xoá hẳn người dùng đã khoá. Lịch sử giữ nguyên (người làm hiện là "Người dùng đã xoá"). */
export async function deleteUser(_prev: State, formData: FormData): Promise<State> {
  const actor = await requireUser(["ADMIN", "SUBADMIN"]);
  const target = await findUser(String(formData.get("id")));
  if (!target) return { error: "Không tìm thấy người dùng." };
  if (target.id === actor.id) return { error: "Không tự xoá chính mình." };
  if (target.active) return { error: "Khoá tài khoản trước rồi mới xoá." };
  if (!canManageRole(actor.role, target.role)) return { error: "Bạn không có quyền xoá người này." };
  const accs = await db.select({ name: schema.ebayAccounts.name }).from(schema.ebayAccounts).where(eq(schema.ebayAccounts.sellerId, target.id));
  if (accs.length) return { error: `${target.name} còn ${accs.length} acc eBay. Chuyển acc sang seller khác trước.` };
  const { designs, designRequests, fulfillments, activityLogs, importJobs } = schema;
  await db.transaction(async (tx) => {
    await tx.update(designs).set({ createdBy: null }).where(eq(designs.createdBy, target.id));
    await tx.update(designs).set({ checkedBy: null }).where(eq(designs.checkedBy, target.id));
    await tx.update(designRequests).set({ createdBy: null }).where(eq(designRequests.createdBy, target.id));
    await tx.update(fulfillments).set({ createdBy: null }).where(eq(fulfillments.createdBy, target.id));
    await tx.update(activityLogs).set({ userId: null }).where(eq(activityLogs.userId, target.id));
    await tx.update(importJobs).set({ createdBy: null }).where(eq(importJobs.createdBy, target.id));
    await tx.delete(fulfillAssignments).where(or(eq(fulfillAssignments.fulfillId, target.id), eq(fulfillAssignments.sellerId, target.id)));
    await tx.delete(users).where(eq(users.id, target.id));
  });
  await logActivity(actor.id, "user_delete", undefined, { name: target.name, email: target.email, role: target.role });
  revalidatePath("/admin/users");
  return { ok: `Đã xoá ${target.name}.` };
}

/** Tắt xác minh 2 bước giúp người mất điện thoại (họ đăng nhập lại bằng mật khẩu rồi tự bật lại). */
export async function adminDisable2fa(_prev: State, formData: FormData): Promise<State> {
  const actor = await requireUser(["ADMIN", "SUBADMIN"]);
  const target = await findUser(String(formData.get("id")));
  if (!target) return { error: "Không tìm thấy người dùng." };
  if (target.id === actor.id) return { error: "Tự tắt ở trang Tài khoản của tôi." };
  if (!canManageRole(actor.role, target.role)) return { error: "Bạn không có quyền với người này." };
  await db
    .update(users)
    .set({ totpEnabled: false, totpSecret: null, totpBackup: null, totpLastStep: null, sessionVer: sql`${users.sessionVer} + 1` })
    .where(eq(users.id, target.id));
  await logActivity(actor.id, "user_2fa_disable", target.id);
  revalidatePath("/admin/users");
  return { ok: `Đã tắt xác minh 2 bước của ${target.name}.` };
}

/** Mở khoá email bị khoá do đăng nhập sai nhiều lần. */
export async function unlockLogin(formData: FormData) {
  const actor = await requireUser(["ADMIN", "SUBADMIN"]);
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email) return;
  const target = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (target && !canManageRole(actor.role, target.role)) return;
  await recordAttempt(email, null, "UNLOCK", `Admin ${actor.name} mở khoá`);
  await logActivity(actor.id, "login_unlock", target?.id, { email });
  revalidatePath("/admin/users");
}

export async function setRequire2fa(formData: FormData) {
  const actor = await requireUser(["ADMIN"]);
  const on = formData.get("on") === "1";
  if (on && !actor.totpEnabled) return; // phải tự bật trước, kẻo tự khoá mình
  await setTwofaRequiredForAdmins(on);
  await logActivity(actor.id, "2fa_require_admin", undefined, { on });
  revalidatePath("/admin/users");
}
