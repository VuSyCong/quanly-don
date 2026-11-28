"use server";

import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { hasAnyUser } from "@/lib/users";
import { SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/session";
import { logActivity } from "@/lib/auth";

const formSchema = z.object({
  name: z.string().trim().min(1, "Nhập họ tên"),
  email: z.email("Email không hợp lệ"),
  password: z.string().min(10, "Mật khẩu cần ít nhất 10 ký tự"),
});

export async function createFirstAdmin(
  _prev: { error?: string } | undefined,
  formData: FormData,
): Promise<{ error?: string } | undefined> {
  const parsed = formSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  // Chặn tạo thêm nếu đã có người dùng (tránh ai đó vào /setup sau khi đã cài)
  if (await hasAnyUser()) return { error: "Hệ thống đã có admin." };

  const [user] = await db
    .insert(schema.users)
    .values({
      name: parsed.data.name,
      email: parsed.data.email.toLowerCase(),
      passwordHash: await bcrypt.hash(parsed.data.password, 12),
      role: "ADMIN",
    })
    .returning();
  await logActivity(user.id, "setup_first_admin");
  const token = await signSession({ uid: user.id, role: user.role, name: user.name });
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions);
  redirect("/");
}
