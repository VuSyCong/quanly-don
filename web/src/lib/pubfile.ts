// Link tải file design công khai có chữ ký + hạn dùng, để Printify tự tải ảnh in về.
import { createHmac, timingSafeEqual } from "node:crypto";

const secret = () => `${process.env.SESSION_SECRET ?? ""}:pubfile`;
const sign = (data: string) => createHmac("sha256", secret()).update(data).digest("base64url");

export function publicFileUrl(storagePath: string, days = 14) {
  const base = (process.env.APP_URL ?? "").replace(/\/+$/, "");
  const exp = Math.floor(Date.now() / 1000) + days * 86400;
  const payload = Buffer.from(JSON.stringify({ p: storagePath, e: exp })).toString("base64url");
  const ext = storagePath.split(".").pop() ?? "png";
  return `${base}/api/pub/${payload}.${sign(payload)}/design.${ext}`;
}

export function verifyPublicToken(token: string): string | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const good = Buffer.from(sign(payload));
  const got = Buffer.from(sig);
  if (good.length !== got.length || !timingSafeEqual(good, got)) return null;
  try {
    const { p, e } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof p !== "string" || typeof e !== "number" || e < Date.now() / 1000) return null;
    return p;
  } catch {
    return null;
  }
}
