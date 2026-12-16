// Phiên đăng nhập: JWT ký bằng SESSION_SECRET, lưu trong cookie httpOnly.
// File này dùng được cả ở middleware (edge) lẫn server, nên không import Prisma.
import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "qld_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 ngày

export type SessionPayload = {
  uid: string;
  role: "ADMIN" | "SUBADMIN" | "SELLER" | "FULFILL" | "DESIGNER";
  name: string;
  sv?: number; // phiên bản phiên (users.session_ver)
};

// Bước 2 khi đăng nhập có xác minh 2 bước: mật khẩu đã đúng, chờ nhập mã (10 phút)
export const PENDING_2FA_COOKIE = "qld_2fa";
// "Nhớ máy này 30 ngày": không hỏi mã 2 bước trên máy này
export const TRUST_COOKIE = "qld_trust";
const TRUST_DAYS = 30;

function secretKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET chưa được đặt hoặc quá ngắn (cần ít nhất 32 ký tự)");
  }
  return new TextEncoder().encode(secret);
}

export async function signSession(payload: SessionPayload) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE_SECONDS}s`)
    .sign(secretKey());
}

export async function verifySession(token: string | undefined): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    // Mã "chờ 2FA" / "nhớ máy" không phải phiên đăng nhập
    if (payload.k) return null;
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: MAX_AGE_SECONDS,
};

async function signKind(payload: Record<string, unknown>, kind: string, seconds: number) {
  return new SignJWT({ ...payload, k: kind })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${seconds}s`)
    .sign(secretKey());
}

async function verifyKind<T>(token: string | undefined, kind: string): Promise<T | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    return payload.k === kind ? (payload as unknown as T) : null;
  } catch {
    return null;
  }
}

export type Pending2fa = { uid: string; email: string; remember?: boolean };
export const signPending2fa = (p: Pending2fa) => signKind(p, "2fa", 600);
export const verifyPending2fa = (t: string | undefined) => verifyKind<Pending2fa>(t, "2fa");
export const pending2faCookieOptions = { ...sessionCookieOptions, maxAge: 600 };

export type TrustPayload = { uid: string; sv: number };
export const signTrust = (p: TrustPayload) => signKind(p, "trust", TRUST_DAYS * 86400);
export const verifyTrust = (t: string | undefined) => verifyKind<TrustPayload>(t, "trust");
export const trustCookieOptions = { ...sessionCookieOptions, maxAge: TRUST_DAYS * 86400 };
