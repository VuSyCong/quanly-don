"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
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
  await db
    .update(users)
    .set({ passwordHash: await bcrypt.hash(password, 12) })
    .where(eq(users.id, id));
  await logActivity(actor.id, "user_reset_password", id);
  return { ok: "Đã đặt mật khẩu mới." };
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
