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
    if (it.imageHash || !it.imageUrl) continue;
    const h = await hashImageUrl(it.imageUrl);
    if (h) await db.update(schema.orderItems).set({ imageHash: h }).where(eq(schema.orderItems.id, it.id));
  }
}
