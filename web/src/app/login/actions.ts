"use server";

import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import {
  PENDING_2FA_COOKIE,
  SESSION_COOKIE,
  TRUST_COOKIE,
  pending2faCookieOptions,
  sessionCookieOptions,
  signPending2fa,
  signSession,
  signTrust,
  trustCookieOptions,
  verifyPending2fa,
  verifyTrust,
} from "@/lib/session";
import { logActivity } from "@/lib/auth";
import { clientIp, failsLeft, lockMessage, recordAttempt } from "@/lib/loginguard";
import { decrypt } from "@/lib/settings";
import { consumeBackupCode, verifyTotp } from "@/lib/totp";

export type FormState = { error?: string; step?: "code"; email?: string } | undefined;

// Băm giả để thời gian trả lời như nhau khi email không tồn tại
let dummyHash: string | null = null;
const dummy = async () => (dummyHash ??= await bcrypt.hash("qld-dummy-password", 12));

async function failMsg(email: string, base: string) {
  const left = await failsLeft(email);
  if (left === 0) return (await lockMessage(email, null)) ?? base;
  return left <= 2 ? `${base} Còn ${left} lần thử trước khi bị khoá 15 phút.` : base;
}

async function finishLogin(user: typeof schema.users.$inferSelect, ip: string | null, via: string) {
  const store = await cookies();
  const token = await signSession({ uid: user.id, role: user.role, name: user.name, sv: user.sessionVer });
  store.set(SESSION_COOKIE, token, sessionCookieOptions);
  store.delete(PENDING_2FA_COOKIE);
  await recordAttempt(user.email, ip, "OK", via);
  await logActivity(user.id, "login", undefined, { ip, via });
}

export async function login(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Nhập email và mật khẩu." };

  const ip = await clientIp();
  const locked = await lockMessage(email, ip);
  if (locked) return { error: locked };

  const user = await db.query.users.findFirst({ where: eq(schema.users.email, email) });
  const pwOk = await bcrypt.compare(password, user?.passwordHash ?? (await dummy()));
  if (!user || !user.active || !pwOk) {
    await recordAttempt(email, ip, "FAIL", "Sai mật khẩu");
    return { error: await failMsg(email, "Email hoặc mật khẩu không đúng.") };
  }

  if (user.totpEnabled && user.totpSecret) {
    const store = await cookies();
    // Máy đã được nhớ 30 ngày → bỏ qua bước nhập mã
    const trust = await verifyTrust(store.get(TRUST_COOKIE)?.value);
    if (trust && trust.uid === user.id && trust.sv === user.sessionVer) {
      await finishLogin(user, ip, "máy đã nhớ");
      redirect("/");
    }
    const remember = formData.get("remember") === "on";
    store.set(PENDING_2FA_COOKIE, await signPending2fa({ uid: user.id, email: user.email, remember }), pending2faCookieOptions);
    return { step: "code", email: user.email };
  }

  await finishLogin(user, ip, "mật khẩu");
  redirect("/");
}

export async function verifyCode(_prev: FormState, formData: FormData): Promise<FormState> {
  const store = await cookies();
  const pending = await verifyPending2fa(store.get(PENDING_2FA_COOKIE)?.value);
  if (!pending) return { error: "Hết thời gian nhập mã. Đăng nhập lại từ đầu." };
  const email = pending.email;
  const ip = await clientIp();
  const locked = await lockMessage(email, ip);
  if (locked) {
    store.delete(PENDING_2FA_COOKIE);
    return { error: locked };
  }

  const user = await db.query.users.findFirst({ where: eq(schema.users.id, pending.uid) });
  if (!user || !user.active || !user.totpEnabled || !user.totpSecret) return { error: "Tài khoản không hợp lệ. Đăng nhập lại." };

  const useBackup = formData.get("mode") === "backup";
  const code = String(formData.get("code") ?? "").trim();
  if (!code) return { step: "code", email, error: "Nhập mã." };

  let via = "mã 2 bước";
  if (useBackup) {
    const left = consumeBackupCode(user.totpBackup, code);
    if (!left) {
      await recordAttempt(email, ip, "FAIL", "Sai mã dự phòng");
      return { step: "code", email, error: await failMsg(email, "Mã dự phòng không đúng hoặc đã dùng.") };
    }
    await db.update(schema.users).set({ totpBackup: left }).where(eq(schema.users.id, user.id));
    via = `mã dự phòng (còn ${left.length})`;
  } else {
    const secret = decrypt(user.totpSecret);
    const step = secret ? verifyTotp(secret, code, user.totpLastStep) : null;
    if (step == null) {
      await recordAttempt(email, ip, "FAIL", "Sai mã 2 bước");
      return { step: "code", email, error: await failMsg(email, "Mã không đúng. Kiểm tra giờ trên điện thoại và nhập mã mới nhất.") };
    }
    await db.update(schema.users).set({ totpLastStep: step }).where(eq(schema.users.id, user.id));
  }

  if (pending.remember || formData.get("remember") === "on") {
    store.set(TRUST_COOKIE, await signTrust({ uid: user.id, sv: user.sessionVer }), trustCookieOptions);
  }
  await finishLogin(user, ip, via);
  redirect("/");
}

export async function cancel2fa() {
  (await cookies()).delete(PENDING_2FA_COOKIE);
  redirect("/login");
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
