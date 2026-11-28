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
  try {
    const img = sharp(buf, { limitInputPixels: false });
    const meta = await img.metadata();
    width = meta.width ?? null;
    height = meta.height ?? null;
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
  };
}

export async function removeUpload(rel: string | null | undefined) {
  if (!rel) return;
  const abs = resolveUpload(rel);
  if (abs) await rm(abs, { force: true });
}

export const fileUrl = (rel: string) => `/files/${rel.split(path.sep).join("/")}`;
