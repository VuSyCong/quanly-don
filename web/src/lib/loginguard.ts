// Chống dò mật khẩu: sai 5 lần → khoá email 15 phút; một IP sai 20 lần / 15 phút → chặn IP đó 15 phút.
import { headers } from "next/headers";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "./db";

const { loginAttempts } = schema;
export const MAX_FAILS = 5;
export const LOCK_MIN = 15;
const IP_MAX_FAILS = 20;

export async function clientIp() {
  const h = await headers();
  const xff = h.get("x-forwarded-for");
  if (xff) return xff.split(",").map((s) => s.trim()).filter(Boolean).pop() ?? null;
  return h.get("x-real-ip");
}

const since = () => new Date(Date.now() - LOCK_MIN * 60_000);

/** Số lần sai liên tiếp của email trong 15 phút (tính từ lần đăng nhập đúng / mở khoá gần nhất). */
async function recentFails(email: string) {
  const rows = await db
    .select({ kind: loginAttempts.kind, at: loginAttempts.at })
    .from(loginAttempts)
    .where(and(eq(loginAttempts.email, email), gt(loginAttempts.at, since())))
    .orderBy(desc(loginAttempts.at))
    .limit(50);
  const fails: Date[] = [];
  for (const r of rows) {
    if (r.kind !== "FAIL") break;
    fails.push(r.at);
  }
  return fails;
}

/** null = được thử; chuỗi = thông báo bị khoá. */
export async function lockMessage(email: string, ip: string | null): Promise<string | null> {
  const fails = await recentFails(email);
  if (fails.length >= MAX_FAILS) {
    const until = new Date(fails[MAX_FAILS - 1].getTime() + LOCK_MIN * 60_000);
    const min = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60_000));
    return `Đăng nhập sai quá ${MAX_FAILS} lần. Tài khoản tạm khoá, thử lại sau ${min} phút hoặc nhờ admin mở khoá.`;
  }
  if (ip) {
    const [r] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(loginAttempts)
      .where(and(eq(loginAttempts.ip, ip), eq(loginAttempts.kind, "FAIL"), gt(loginAttempts.at, since())));
    if ((r?.n ?? 0) >= IP_MAX_FAILS) return `Máy này nhập sai quá nhiều lần. Thử lại sau ${LOCK_MIN} phút.`;
  }
  return null;
}

export async function recordAttempt(email: string, ip: string | null, kind: "FAIL" | "OK" | "UNLOCK", note?: string) {
  await db.insert(loginAttempts).values({ email, ip, kind, note: note ?? null });
}

/** Còn bao nhiêu lần thử trước khi bị khoá (để báo người dùng). */
export async function failsLeft(email: string) {
  return Math.max(0, MAX_FAILS - (await recentFails(email)).length);
}

export type LockedRow = { email: string; fails: number; lastAt: Date; lastIp: string | null; locked: boolean };

/** Cho trang admin: email có lần sai trong 24 giờ qua. */
export async function recentFailures(): Promise<LockedRow[]> {
  const rows = await db
    .select({ email: loginAttempts.email, kind: loginAttempts.kind, at: loginAttempts.at, ip: loginAttempts.ip })
    .from(loginAttempts)
    .where(gt(loginAttempts.at, new Date(Date.now() - 24 * 3600_000)))
    .orderBy(desc(loginAttempts.at))
    .limit(2000);
  const by = new Map<string, LockedRow & { stop: boolean }>();
  for (const r of rows) {
    let e = by.get(r.email);
    if (!e) {
      e = { email: r.email, fails: 0, lastAt: r.at, lastIp: r.ip, locked: false, stop: false };
      by.set(r.email, e);
    }
    if (e.stop) continue;
    if (r.kind === "FAIL") e.fails++;
    else e.stop = true;
  }
  const out: LockedRow[] = [];
  for (const e of by.values()) {
    if (e.fails === 0) continue;
    const fails = await recentFails(e.email);
    out.push({ email: e.email, fails: e.fails, lastAt: e.lastAt, lastIp: e.lastIp, locked: fails.length >= MAX_FAILS });
  }
  return out.sort((a, b) => Number(b.locked) - Number(a.locked) || b.lastAt.getTime() - a.lastAt.getTime());
}

/** Dọn nhật ký cũ hơn 90 ngày. */
export async function pruneLoginAttempts() {
  await db.delete(loginAttempts).where(sql`${loginAttempts.at} < now() - interval '90 days'`);
}
