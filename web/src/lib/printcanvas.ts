// Canh design vào đúng khổ in của nhà in không có vùng in qua API (A2K, Mango, Merchize).
// Dựng 1 file PNG nền trong suốt đúng khổ, đặt design theo cách đặt của phôi (sát mép trên / giữa, cỡ %, dịch xuống %).
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { UPLOAD_DIR, resolveUpload } from "./storage";
import { DEFAULT_PLACEMENT, type Placement } from "./products";
import { placementFor } from "./fulfill";

/** Khổ in mặc định (px) theo nhà in. Phôi có thể đặt khổ riêng trong config (printW, printH). */
export const DEFAULT_PRINT_SIZE: Record<string, { w: number; h: number }> = {
  A2K: { w: 4200, h: 4800 },
  MANGO: { w: 4200, h: 4800 },
  MERCHIZE: { w: 4677, h: 5291 },
};

/** Chỉ canh mặt trước / mặt sau; tay áo, mũ gửi nguyên file. */
const FIT_POSITIONS = new Set(["FRONT", "BACK"]);

type PT = { supplier: string; config: unknown; placement: unknown } | null | undefined;

export function printSizeOf(pt: PT): { w: number; h: number } | null {
  if (!pt) return null;
  const cfg = (pt.config ?? {}) as Record<string, string>;
  const w = Number(cfg.printW);
  const h = Number(cfg.printH);
  if (w >= 100 && h >= 100) return { w: Math.round(w), h: Math.round(h) };
  return DEFAULT_PRINT_SIZE[pt.supplier] ?? null;
}

const DIR = "print";
const KEEP_DAYS = 21; // link công khai sống 14 ngày; giữ lâu hơn chút rồi xoá cho nhẹ ổ
let lastPrune = 0;

async function prune() {
  if (Date.now() - lastPrune < 6 * 3600_000) return;
  lastPrune = Date.now();
  const root = path.join(UPLOAD_DIR, DIR);
  const old = Date.now() - KEEP_DAYS * 86400_000;
  try {
    for (const f of await readdir(root)) {
      const abs = path.join(root, f);
      const s = await stat(abs).catch(() => null);
      if (s && s.mtimeMs < old) await rm(abs, { force: true });
    }
  } catch {}
}

/**
 * Trả về đường dẫn (trong UPLOAD_DIR) của file in đã canh đúng khổ.
 * File gốc phải có sẵn trên ổ (gọi ensureLocal trước). Không cần canh thì trả lại file gốc.
 */
export async function fitToPrintSize(
  f: { id: string; position: string; storagePath: string; width: number | null; height: number | null },
  pt: PT,
): Promise<string> {
  const size = printSizeOf(pt);
  if (!size || !FIT_POSITIONS.has(f.position)) return f.storagePath;
  const p: Placement = { ...DEFAULT_PLACEMENT, ...((pt?.placement as Placement | null) ?? {}) };
  if (f.width === size.w && f.height === size.h && p.mode === "top" && p.scale === 100 && !p.offsetY) return f.storagePath;

  const key = createHash("sha1").update(JSON.stringify([f.id, f.storagePath, size, p])).digest("hex").slice(0, 16);
  const rel = path.join(DIR, `${f.id}-${size.w}x${size.h}-${key}.png`);
  const abs = resolveUpload(rel)!;
  if (await stat(abs).catch(() => null)) return rel;

  const src = resolveUpload(f.storagePath);
  if (!src) throw new Error("File design không hợp lệ.");
  const meta = await sharp(src, { limitInputPixels: false }).metadata();
  const iw = meta.width ?? f.width ?? size.w;
  const ih = meta.height ?? f.height ?? size.h;
  const pl = placementFor({ width: iw, height: ih }, { width: size.w, height: size.h }, p);
  const w = Math.max(1, Math.round(pl.scale * size.w));
  const h = Math.max(1, Math.round((w * ih) / iw));
  let left = Math.round(pl.x * size.w - w / 2);
  let top = Math.round(pl.y * size.h - h / 2);

  let img = sharp(src, { limitInputPixels: false }).ensureAlpha().resize(w, h, { fit: "fill" });
  // Phần lọt ra ngoài khổ (cỡ > 100% hoặc dịch xuống quá) thì cắt bỏ
  const cx = Math.max(0, -left);
  const cy = Math.max(0, -top);
  const cw = Math.min(w - cx, size.w - Math.max(0, left));
  const ch = Math.min(h - cy, size.h - Math.max(0, top));
  if (cw <= 0 || ch <= 0) throw new Error("Design nằm ngoài khổ in (kiểm tra cách đặt design của phôi).");
  if (cx || cy || cw < w || ch < h) {
    img = sharp(await img.png().toBuffer(), { limitInputPixels: false }).extract({ left: cx, top: cy, width: cw, height: ch });
    left = Math.max(0, left);
    top = Math.max(0, top);
  }
  const layer = await img.png().toBuffer();

  await mkdir(path.dirname(abs), { recursive: true });
  await sharp({ create: { width: size.w, height: size.h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: layer, left, top }])
    .png({ compressionLevel: 6 })
    .withMetadata({ density: 300 })
    .toFile(abs);
  void prune();
  return rel;
}
