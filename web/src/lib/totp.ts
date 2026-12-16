// Xác minh 2 bước kiểu TOTP (Google Authenticator, Authy, Microsoft Authenticator…) — RFC 6238, 6 số, 30 giây.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer) {
  let bits = 0,
    value = 0,
    out = "";
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string) {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0,
    value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const newTotpSecret = () => base32Encode(randomBytes(20));

export function totpAt(secret: string, step: number) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
}

export const currentStep = (now = Date.now()) => Math.floor(now / 30_000);

/** Trả về bước thời gian khớp (lệch ±1 bước = ±30 giây) hoặc null. Không nhận lại bước đã dùng. */
export function verifyTotp(secret: string, code: string, lastStep?: number | null, now = Date.now()): number | null {
  const c = code.replace(/\D/g, "");
  if (c.length !== 6) return null;
  const cur = currentStep(now);
  for (const st of [cur, cur - 1, cur + 1]) {
    if (lastStep != null && st <= lastStep) continue;
    const want = Buffer.from(totpAt(secret, st));
    if (timingSafeEqual(want, Buffer.from(c))) return st;
  }
  return null;
}

export function otpauthUrl(secret: string, email: string, issuer = "EcomOps") {
  const label = encodeURIComponent(`${issuer}:${email}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

// Mã dự phòng: 10 mã dạng xxxx-xxxx, chỉ lưu bản băm, mỗi mã dùng 1 lần
const hashCode = (c: string) => createHash("sha256").update(`qld-backup:${c.toLowerCase().replace(/[^a-z0-9]/g, "")}`).digest("hex");

export function newBackupCodes() {
  const codes = Array.from({ length: 10 }, () => {
    const s = randomBytes(5).toString("hex").slice(0, 8);
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
  return { codes, hashes: codes.map(hashCode) };
}

/** Trả về danh sách băm còn lại nếu mã đúng, null nếu sai. */
export function consumeBackupCode(hashes: string[] | null | undefined, code: string): string[] | null {
  if (!hashes?.length) return null;
  const h = hashCode(code);
  const i = hashes.indexOf(h);
  if (i < 0) return null;
  return hashes.filter((_, j) => j !== i);
}
