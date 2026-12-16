"use server";

import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { logActivity, requireUser, type CurrentUser } from "@/lib/auth";
import { SESSION_COOKIE, TRUST_COOKIE, sessionCookieOptions, signSession, signTrust, trustCookieOptions, verifyTrust } from "@/lib/session";
import { decrypt, encrypt } from "@/lib/settings";
import { consumeBackupCode, newBackupCodes, newTotpSecret, verifyTotp } from "@/lib/totp";
import { twofaRequired } from "@/lib/twofa";

const { users } = schema;
export type State = { error?: string; ok?: string; codes?: string[] } | undefined;

/** Tăng phiên bản phiên: mọi máy khác bị đăng xuất, máy này nhận phiên mới. keepTrust: giữ "nhớ máy" cho máy này. */
async function rotateSessions(user: CurrentUser, keepTrust: boolean) {
  const [u] = await db
    .update(users)
    .set({ sessionVer: sql`${users.sessionVer} + 1` })
    .where(eq(users.id, user.id))
    .returning({ sv: users.sessionVer });
  const store = await cookies();
  store.set(SESSION_COOKIE, await signSession({ uid: user.id, role: user.role, name: user.name, sv: u.sv }), sessionCookieOptions);
  const trust = await verifyTrust(store.get(TRUST_COOKIE)?.value);
  if (keepTrust && trust?.uid === user.id) store.set(TRUST_COOKIE, await signTrust({ uid: user.id, sv: u.sv }), trustCookieOptions);
  else store.delete(TRUST_COOKIE);
}

/** Kiểm tra mã 6 số (hoặc mã dự phòng nếu cho phép). Trả về lỗi hoặc null. */
async function checkCode(user: CurrentUser, code: string, allowBackup: boolean): Promise<string | null> {
  const c = code.trim();
  if (!c) return "Nhập mã xác minh.";
  const secret = user.totpSecret ? decrypt(user.totpSecret) : null;
  if (!secret) return "Chưa có khoá xác minh.";
  const st = verifyTotp(secret, c, user.totpLastStep);
  if (st != null) {
    await db.update(users).set({ totpLastStep: st }).where(eq(users.id, user.id));
    return null;
  }
  if (allowBackup && user.totpEnabled) {
    const left = consumeBackupCode(user.totpBackup, c);
    if (left) {
      await db.update(users).set({ totpBackup: left }).where(eq(users.id, user.id));
      return null;
    }
  }
  return "Mã không đúng. Kiểm tra giờ trên điện thoại và nhập mã mới nhất.";
}

export async function changeMyPassword(_prev: State, fd: FormData): Promise<State> {
  const me = await requireUser();
  const current = String(fd.get("current") ?? "");
  const next = String(fd.get("next") ?? "");
  const confirm = String(fd.get("confirm") ?? "");
  if (!(await bcrypt.compare(current, me.passwordHash))) return { error: "Mật khẩu hiện tại không đúng." };
  if (next.length < 10) return { error: "Mật khẩu mới cần ít nhất 10 ký tự." };
  if (next !== confirm) return { error: "Hai lần nhập mật khẩu mới không giống nhau." };
  if (next === current) return { error: "Mật khẩu mới phải khác mật khẩu cũ." };
  await db.update(users).set({ passwordHash: await bcrypt.hash(next, 12) }).where(eq(users.id, me.id));
  await rotateSessions(me, true);
  await logActivity(me.id, "password_change");
  return { ok: "Đã đổi mật khẩu. Các máy khác đang đăng nhập tài khoản này đã bị đăng xuất." };
}

/** Bắt đầu bật 2FA: tạo khoá mới (chưa có hiệu lực cho tới khi nhập đúng mã). */
export async function start2fa() {
  const me = await requireUser();
  if (me.totpEnabled) return;
  await db.update(users).set({ totpSecret: encrypt(newTotpSecret()), totpLastStep: null }).where(eq(users.id, me.id));
  revalidatePath("/account");
}

export async function cancel2faSetup() {
  const me = await requireUser();
  if (me.totpEnabled) return;
  await db.update(users).set({ totpSecret: null }).where(eq(users.id, me.id));
  revalidatePath("/account");
}

export async function confirm2fa(_prev: State, fd: FormData): Promise<State> {
  const me = await requireUser();
  if (me.totpEnabled) return { error: "Xác minh 2 bước đã bật rồi." };
  const err = await checkCode(me, String(fd.get("code") ?? ""), false);
  if (err) return { error: err };
  const { codes, hashes } = newBackupCodes();
  await db.update(users).set({ totpEnabled: true, totpBackup: hashes }).where(eq(users.id, me.id));
  // Bật 2FA → đăng xuất các máy khác (chúng phải đăng nhập lại với mã)
  await rotateSessions({ ...me, totpEnabled: true }, false);
  await logActivity(me.id, "2fa_enable");
  return { ok: "Đã bật xác minh 2 bước.", codes };
}

export async function regenBackupCodes(_prev: State, fd: FormData): Promise<State> {
  const me = await requireUser();
  if (!me.totpEnabled) return { error: "Chưa bật xác minh 2 bước." };
  const err = await checkCode(me, String(fd.get("code") ?? ""), false);
  if (err) return { error: err };
  const { codes, hashes } = newBackupCodes();
  await db.update(users).set({ totpBackup: hashes }).where(eq(users.id, me.id));
  await logActivity(me.id, "2fa_backup_regen");
  return { ok: "Đã tạo 10 mã dự phòng mới. Các mã cũ không dùng được nữa.", codes };
}

export async function disable2fa(_prev: State, fd: FormData): Promise<State> {
  const me = await requireUser();
  if (!me.totpEnabled) return { error: "Chưa bật xác minh 2 bước." };
  if (await twofaRequired(me.role)) return { error: "Admin đang bắt buộc vai trò của bạn phải bật xác minh 2 bước." };
  if (!(await bcrypt.compare(String(fd.get("password") ?? ""), me.passwordHash))) return { error: "Mật khẩu không đúng." };
  const err = await checkCode(me, String(fd.get("code") ?? ""), true);
  if (err) return { error: err };
  await db.update(users).set({ totpEnabled: false, totpSecret: null, totpBackup: null, totpLastStep: null }).where(eq(users.id, me.id));
  await rotateSessions(me, false);
  await logActivity(me.id, "2fa_disable");
  revalidatePath("/account");
  return { ok: "Đã tắt xác minh 2 bước." };
}

/** Quên các máy đã nhớ & đăng xuất mọi máy khác. */
export async function signOutOthers(): Promise<void> {
  const me = await requireUser();
  await rotateSessions(me, false);
  await logActivity(me.id, "sessions_revoke");
  revalidatePath("/account");
}
