// Lưu file design trên ổ đĩa server (thư mục UPLOAD_DIR, trong Docker là volume riêng).
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR ?? path.join(process.cwd(), "uploads"));
export const MAX_FILE_BYTES = 80 * 1024 * 1024;
const ALLOWED: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export const POSITIONS: Record<string, string> = {
  FRONT: "Mặt trước",
  BACK: "Mặt sau",
  SLEEVE_L: "Tay trái",
  SLEEVE_R: "Tay phải",
  OTHER: "Khác",
};

const SHORT: Record<string, string> = { FRONT: "Trước", BACK: "Sau", SLEEVE_L: "Tay trái", SLEEVE_R: "Tay phải", OTHER: "Khác" };
const ORDER = ["FRONT", "BACK", "SLEEVE_L", "SLEEVE_R", "OTHER"];
/** Nhãn ngắn các mặt in của một design: "Trước + Sau". */
export function positionsLabel(files: { position: string }[]) {
  const ps = [...new Set(files.map((f) => f.position))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  return ps.map((p) => SHORT[p] ?? p).join(" + ");
}

/** Đường dẫn tuyệt đối an toàn bên trong UPLOAD_DIR (chặn ../). */
export function resolveUpload(rel: string) {
  const abs = path.resolve(UPLOAD_DIR, rel);
  if (abs !== UPLOAD_DIR && !abs.startsWith(UPLOAD_DIR + path.sep)) return null;
  return abs;
}

export function checkFile(file: File): string | null {
  if (!ALLOWED[file.type]) return `File "${file.name}" không phải PNG/JPG/WEBP.`;
  if (file.size > MAX_FILE_BYTES) return `File "${file.name}" lớn hơn 80MB.`;
  if (file.size === 0) return `File "${file.name}" rỗng.`;
  return null;
}

/** Ghi file gốc + ảnh xem trước nhỏ (webp 600px). Trả về thông tin để lưu vào bảng design_files. */
export async function saveDesignFile(designId: string, file: File, position: string) {
  const ext = ALLOWED[file.type];
  const fileId = crypto.randomUUID();
  const dir = path.join("designs", designId);
  await mkdir(path.join(UPLOAD_DIR, dir), { recursive: true });
  const storagePath = path.join(dir, `${fileId}.${ext}`);
  const previewPath = path.join(dir, `${fileId}.preview.webp`);
  const buf = Buffer.from(await file.arrayBuffer());
  await writeFile(path.join(UPLOAD_DIR, storagePath), buf);

  let width: number | null = null;
  let height: number | null = null;
  let hasPreview = false;
  let checks: DesignChecks | null = null;
  try {
    const img = sharp(buf, { limitInputPixels: false });
    const meta = await img.metadata();
    width = meta.width ?? null;
    height = meta.height ?? null;
    checks = await autoCheck(buf, meta.hasAlpha ?? false, width, height).catch(() => null);
    await img
      .resize(600, 600, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(path.join(UPLOAD_DIR, previewPath));
    hasPreview = true;
  } catch {
    // ảnh lỗi vẫn giữ file gốc, chỉ không có ảnh xem trước
  }
  return {
    id: fileId,
    designId,
    position: POSITIONS[position] ? position : "FRONT",
    fileName: file.name.slice(0, 200),
    storagePath,
    previewPath: hasPreview ? previewPath : null,
    mime: file.type,
    sizeBytes: file.size,
    width,
    height,
    checks,
  };
}

export type DesignChecks = {
  transparent: boolean;
  margins: { top: number; right: number; bottom: number; left: number } | null;
  warnings: string[];
};

/** Tự kiểm tra file in: kích thước, nền trong suốt, design có chạm mép ảnh không. */
async function autoCheck(buf: Buffer, hasAlpha: boolean, width: number | null, height: number | null): Promise<DesignChecks> {
  const warnings: string[] = [];
  if (width && height && (width < 4000 || height < 4000)) {
    warnings.push(`Ảnh nhỏ (${width}×${height}px), in có thể bị vỡ. Nên từ 4500×5400px.`);
  }
  let transparent = false;
  let margins: DesignChecks["margins"] = null;
  if (!hasAlpha) {
    warnings.push("Ảnh không có nền trong suốt (sẽ in cả khung nền).");
  } else {
    const { data, info } = await sharp(buf, { limitInputPixels: false })
      .resize(400, 400, { fit: "inside" })
      .ensureAlpha()
      .extractChannel(3)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const W = info.width;
    const H = info.height;
    const a = (x: number, y: number) => data[y * W + x];
    transparent = [a(0, 0), a(W - 1, 0), a(0, H - 1), a(W - 1, H - 1)].every((v) => v < 10);
    if (!transparent) warnings.push("Góc ảnh không trong suốt, có thể còn nền.");
    let minX = W, minY = H, maxX = -1, maxY = -1;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (a(x, y) > 20) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
    if (maxX < 0) warnings.push("Ảnh trống (toàn bộ trong suốt).");
    else {
      const pct = (n: number, d: number) => Math.round((n / d) * 1000) / 10;
      margins = { top: pct(minY, H), right: pct(W - 1 - maxX, W), bottom: pct(H - 1 - maxY, H), left: pct(minX, W) };
      if (margins.left < 0.5 || margins.right < 0.5 || margins.top < 0.5)
        warnings.push("Design chạm sát mép ảnh, có thể bị cắt khi in.");
    }
  }
  return { transparent, margins, warnings };
}

export async function removeUpload(rel: string | null | undefined) {
  if (!rel) return;
  const abs = resolveUpload(rel);
  if (abs) await rm(abs, { force: true });
}

export const fileUrl = (rel: string) => `/files/${rel.split(path.sep).join("/")}`;
