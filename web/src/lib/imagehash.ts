// "Dấu vân tay" ảnh (dHash 64 bit): ảnh bị resize, nén, đổi tên vẫn cho dấu gần giống nhau.
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";

/** Tính dHash từ dữ liệu ảnh: thu nhỏ 9x8 xám, so từng điểm với điểm bên phải. */
export async function dhash(buf: Buffer): Promise<string> {
  const px = await sharp(buf).flatten({ background: "#ffffff" }).grayscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let hex = "";
  for (let y = 0; y < 8; y++) {
    let byte = 0;
    for (let x = 0; x < 8; x++) byte = (byte << 1) | (px[y * 9 + x] > px[y * 9 + x + 1] ? 1 : 0);
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * Dấu vùng hình in (v2): chỉ lấy phần ngực áo giữa ảnh (bỏ nền, viền áo), tính dHash 16×16 + màu trung bình lưới 3×3.
 * Hai áo khác hình in nhưng cùng kiểu áo / cùng nền sẽ khác nhau rõ, không còn "giống 90%" như dấu cả ảnh.
 */
export async function printHash(buf: Buffer): Promise<string> {
  const img = sharp(buf).flatten({ background: "#ffffff" });
  const meta = await img.metadata();
  const W = meta.width ?? 0;
  const H = meta.height ?? 0;
  if (!W || !H) throw new Error("ảnh lỗi");
  const crop = { left: Math.round(W * 0.27), top: Math.round(H * 0.24), width: Math.round(W * 0.46), height: Math.round(H * 0.42) };
  // Đưa về cùng cỡ + làm mờ nhẹ để ảnh bị nén / thu nhỏ vẫn ra dấu gần giống
  const region = await img.extract(crop).resize(240, 220, { fit: "fill" }).blur(2).toBuffer();
  const g = await sharp(region).grayscale().resize(17, 16, { fit: "fill", kernel: "cubic" }).raw().toBuffer();
  let bits = "";
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) bits += g[y * 17 + x] > g[y * 17 + x + 1] ? "1" : "0";
  let hex = "";
  for (let i = 0; i < 256; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  const c = await sharp(region).resize(3, 3, { fit: "fill" }).removeAlpha().raw().toBuffer();
  let col = "";
  for (const v of c) col += Math.min(15, v >> 4).toString(16);
  return `v2:${hex}:${col}`;
}

/** Độ giống vùng hình in 0–100: hình dạng (70%) + màu (30%). Thiếu dấu → null. */
export function printSimilarity(a: string | null | undefined, b: string | null | undefined): number | null {
  if (!a || !b || !a.startsWith("v2:") || !b.startsWith("v2:")) return null;
  const [, ha, ca] = a.split(":");
  const [, hb, cb] = b.split(":");
  if (ha?.length !== 64 || hb?.length !== 64) return null;
  let diff = 0;
  for (let i = 0; i < 64; i++) diff += POP[parseInt(ha[i], 16) ^ parseInt(hb[i], 16)];
  const shape = ((256 - diff) / 256) * 100;
  let cd = 0;
  const n = Math.min(ca?.length ?? 0, cb?.length ?? 0);
  for (let i = 0; i < n; i++) cd += Math.abs(parseInt(ca[i], 16) - parseInt(cb[i], 16));
  const color = n ? Math.max(0, 100 - (cd / n) * 12) : shape;
  return Math.round(shape * 0.7 + color * 0.3);
}

const POP = Array.from({ length: 256 }, (_, i) => i.toString(2).replace(/0/g, "").length);

/** Độ giống 2 dấu ảnh, 0–100%. */
export function hashSimilarity(a: string, b: string) {
  if (a.length !== 16 || b.length !== 16) return 0;
  let diff = 0;
  for (let i = 0; i < 16; i += 2) diff += POP[parseInt(a.slice(i, i + 2), 16) ^ parseInt(b.slice(i, i + 2), 16)];
  return Math.round(((64 - diff) / 64) * 100);
}

/** Ảnh eBay cỡ vừa (500px) đủ để tính dấu, tải nhanh. */
function mediumEbay(url: string) {
  return url.replace(/s-l\d+(\.\w+)/, "s-l500$1");
}

/** Tải ảnh eBay (bản 500px) và tính cả 2 dấu. */
export async function hashImageBoth(url: string): Promise<{ d: string; p: string | null } | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10_000);
  try {
    let res = await fetch(mediumEbay(url), { signal: ctrl.signal });
    if (!res.ok && mediumEbay(url) !== url) res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return { d: await dhash(buf), p: await printHash(buf).catch(() => null) };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export async function hashImageUrl(url: string): Promise<string | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10_000);
  try {
    let res = await fetch(mediumEbay(url), { signal: ctrl.signal });
    if (!res.ok && mediumEbay(url) !== url) res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    return await dhash(Buffer.from(await res.arrayBuffer()));
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** Tính dấu ảnh cho các sản phẩm trong đơn còn thiếu. */
export async function ensureItemHashes(orderId: string) {
  const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  for (const it of items) {
    if ((it.imageHash && it.printHash) || !it.imageUrl || it.imageShared) continue;
    const h = await hashImageBoth(it.imageUrl);
    if (h) await db.update(schema.orderItems).set({ imageHash: h.d, printHash: h.p }).where(eq(schema.orderItems.id, it.id));
  }
}
