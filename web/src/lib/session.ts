// Phiên đăng nhập: JWT ký bằng SESSION_SECRET, lưu trong cookie httpOnly.
// File này dùng được cả ở middleware (edge) lẫn server, nên không import Prisma.
import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "qld_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 ngày

export type SessionPayload = {
  uid: string;
  role: "ADMIN" | "SUBADMIN" | "SELLER" | "FULFILL" | "DESIGNER";
  name: string;
};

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
