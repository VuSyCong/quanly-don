// Ảnh chụp chỗ lỗi kèm lý do "Không đạt": lưu trên server, gửi link cho PinkDesign. Tự xoá sau 30 ngày.
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { UPLOAD_DIR, resolveUpload } from "./storage";

const DIR = "review";
const KEEP_DAYS = 30;
const MAX = 5;
const MAX_BYTES = 12 * 1024 * 1024;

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

/** Lưu ảnh từ FormData ("shots"), trả về đường dẫn tương đối trong UPLOAD_DIR. Ảnh hỏng thì bỏ qua. */
export async function saveReviewShots(designId: string, formData: FormData): Promise<string[]> {
  const files = formData.getAll("shots").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
  const out: string[] = [];
  for (const f of files.slice(0, MAX)) {
    if (!f.size || f.size > MAX_BYTES || (f.type && !f.type.startsWith("image/"))) continue;
    try {
      const buf = await sharp(Buffer.from(await f.arrayBuffer()))
        .rotate()
        .resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 85 })
        .toBuffer();
      const rel = path.join(DIR, `${designId.slice(0, 12)}-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}.jpg`);
      const abs = resolveUpload(rel)!;
      await mkdir(path.dirname(abs), { recursive: true });
      await sharp(buf).toFile(abs);
      out.push(rel);
    } catch {}
  }
  void prune();
  return out;
}
