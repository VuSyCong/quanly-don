// File design nhập từ link (Drive, Dropbox…): server chỉ giữ link + ảnh xem trước nhỏ.
// File gốc tải về khi cần (đi đơn, phóng to, tải xuống) vào bộ nhớ đệm có trần dung lượng;
// đầy thì xoá file lâu không dùng nhất (trừ file của đơn đang làm), lần sau cần lại tải lại từ link.
import { mkdir, rm, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { and, asc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { POSITIONS, UPLOAD_DIR, fileUrl, resolveUpload } from "./storage";
import { LinkError, fetchDesignFromLink } from "./remote";

const { designFiles, orderItems, orders } = schema;

/** Trần bộ nhớ đệm file gốc (mặc định 10GB, đổi bằng biến môi trường DESIGN_CACHE_GB). */
export const CACHE_BYTES = Number(process.env.DESIGN_CACHE_GB || 10) * 1024 ** 3;

type FileRow = typeof designFiles.$inferSelect;

/** Link xem file gốc: có sẵn trên server thì đưa thẳng, chưa có thì qua đường tải-khi-cần. */
export function originalUrl(f: Pick<FileRow, "id" | "storagePath">) {
  return f.storagePath ? fileUrl(f.storagePath) : `/api/dfile/${f.id}`;
}

const sameDiskFile = async (rel: string) => {
  const abs = resolveUpload(rel);
  if (!abs) return false;
  try {
    const { stat } = await import("node:fs/promises");
    return (await stat(abs)).isFile();
  } catch {
    return false;
  }
};

const inflight = new Map<string, Promise<FileRow>>();

/**
 * Đảm bảo file gốc có trên server (tải từ link nếu cần). Cập nhật luôn vào object f
 * (storagePath, kích thước) để hàm gọi dùng tiếp. Lỗi link → ném LinkError.
 */
export async function ensureLocal<T extends FileRow>(f: T): Promise<T> {
  if (f.storagePath && (await sameDiskFile(f.storagePath))) {
    if (f.sourceUrl) await db.update(designFiles).set({ lastUsedAt: new Date() }).where(eq(designFiles.id, f.id));
    return f;
  }
  if (!f.sourceUrl) throw new LinkError("File gốc không còn trên server.");
  let p = inflight.get(f.id);
  if (!p) {
    p = download(f).finally(() => inflight.delete(f.id));
    inflight.set(f.id, p);
  }
  const got = await p;
  Object.assign(f, { storagePath: got.storagePath, width: got.width, height: got.height, sizeBytes: got.sizeBytes, mime: got.mime });
  return f;
}

async function download(f: FileRow): Promise<FileRow> {
  const file = await fetchDesignFromLink(f.sourceUrl!);
  const buf = Buffer.from(await file.arrayBuffer());
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const dir = path.join("cache", f.designId);
  await mkdir(path.join(UPLOAD_DIR, dir), { recursive: true });
  const storagePath = path.join(dir, `${f.id}.${ext}`);
  await writeFile(path.join(UPLOAD_DIR, storagePath), buf);
  let width = f.width;
  let height = f.height;
  try {
    const meta = await sharp(buf, { limitInputPixels: false }).metadata();
    width = meta.width ?? width;
    height = meta.height ?? height;
  } catch {}
  const set = { storagePath, width, height, sizeBytes: buf.length, mime: file.type, lastUsedAt: new Date() };
  await db.update(designFiles).set(set).where(eq(designFiles.id, f.id));
  void evictCache().catch((e) => console.error("Dọn bộ nhớ đệm design lỗi:", e));
  return { ...f, ...set };
}

let evicting = false;

/** Giữ bộ nhớ đệm dưới trần: xoá file lâu không dùng nhất, chừa file của đơn đang làm và file vừa dùng 2 ngày. */
export async function evictCache() {
  if (evicting) return 0;
  evicting = true;
  try {
    const cached = and(isNotNull(designFiles.sourceUrl), ne(designFiles.storagePath, ""));
    const [{ used }] = await db.select({ used: sql<number>`coalesce(sum(${designFiles.sizeBytes}), 0)::bigint` }).from(designFiles).where(cached);
    let over = Number(used) - CACHE_BYTES;
    if (over <= 0) return 0;
    // Chừa file của đơn chưa xong và file vừa dùng trong 2 ngày
    const busy = sql`exists (select 1 from ${orderItems} oi join ${orders} o on o.id = oi.order_id
      where oi.design_id = ${designFiles.designId} and o.status not in ('DONE','CANCELLED'))`;
    const recent = new Date(Date.now() - 2 * 86400_000).toISOString();
    const victims = await db
      .select({ id: designFiles.id, storagePath: designFiles.storagePath, sizeBytes: designFiles.sizeBytes })
      .from(designFiles)
      .where(and(cached, sql`not ${busy}`, sql`coalesce(${designFiles.lastUsedAt}, 'epoch'::timestamptz) < ${recent}::timestamptz`))
      .orderBy(asc(sql`coalesce(${designFiles.lastUsedAt}, 'epoch'::timestamptz)`))
      .limit(5000);
    const done: string[] = [];
    for (const v of victims) {
      if (over <= 0) break;
      const abs = resolveUpload(v.storagePath);
      if (abs) await rm(abs, { force: true });
      done.push(v.id);
      over -= v.sizeBytes ?? 0;
    }
    for (let i = 0; i < done.length; i += 500)
      await db.update(designFiles).set({ storagePath: "" }).where(inArray(designFiles.id, done.slice(i, i + 500)));
    return done.length;
  } finally {
    evicting = false;
  }
}

/** Mã file Google Drive trong link (nếu là link Drive). */
export function driveId(raw: string) {
  try {
    const u = new URL(raw.trim());
    if (!/(^|\.)google\.com$/.test(u.hostname)) return null;
    return u.pathname.match(/\/d\/([\w-]{10,})/)?.[1] ?? u.searchParams.get("id");
  } catch {
    return null;
  }
}

const PREVIEW_PX = 400;

async function fetchImage(url: string, timeoutMs = 30_000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { redirect: "follow", signal: ctrl.signal, headers: { "User-Agent": "Mozilla/5.0 quanly-don" } });
    if (res.status === 429) throw new Error("RATE");
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const meta = await sharp(buf).metadata().catch(() => null);
    return meta?.format ? buf : null;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Tạo ảnh xem trước nhỏ cho file nhập từ link. Link Drive: lấy ảnh thu nhỏ của Drive (không tải file gốc).
 * Không được thì tải file gốc (giữ luôn vào bộ nhớ đệm). Trả về đường dẫn ảnh xem trước + file gốc nếu đã tải.
 */
export async function makeLinkPreview(designId: string, fileId: string, url: string) {
  const dir = path.join("designs", designId);
  await mkdir(path.join(UPLOAD_DIR, dir), { recursive: true });
  const previewPath = path.join(dir, `${fileId}.preview.webp`);
  const save = (buf: Buffer) =>
    sharp(buf, { limitInputPixels: false })
      .resize(PREVIEW_PX, PREVIEW_PX, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 72 })
      .toFile(path.join(UPLOAD_DIR, previewPath));

  const id = driveId(url);
  if (id) {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const buf = await fetchImage(`https://drive.google.com/thumbnail?id=${id}&sz=w${PREVIEW_PX}`);
        if (buf) {
          await save(buf);
          return { previewPath, original: null };
        }
        break;
      } catch (e) {
        // Drive giới hạn tốc độ: chờ rồi thử lại
        if ((e as Error).message === "RATE" || (e as Error).name === "AbortError") await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
        else break;
      }
    }
  }
  // Tải file gốc (kiểm tra luôn link có mở quyền không)
  const file = await fetchDesignFromLink(url);
  const buf = Buffer.from(await file.arrayBuffer());
  await save(buf);
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const cdir = path.join("cache", designId);
  await mkdir(path.join(UPLOAD_DIR, cdir), { recursive: true });
  const storagePath = path.join(cdir, `${fileId}.${ext}`);
  await writeFile(path.join(UPLOAD_DIR, storagePath), buf);
  const meta = await sharp(buf, { limitInputPixels: false }).metadata().catch(() => null);
  return {
    previewPath,
    original: { storagePath, sizeBytes: buf.length, mime: file.type, width: meta?.width ?? null, height: meta?.height ?? null, fileName: file.name },
  };
}

/** Dung lượng ổ chứa file design. */
export async function diskUsage() {
  try {
    const s = await statfs(UPLOAD_DIR);
    const total = s.blocks * s.bsize;
    const free = s.bavail * s.bsize;
    return { total, used: total - free, pct: Math.round(((total - free) / total) * 100) };
  } catch {
    return null;
  }
}

/** Dung lượng bộ nhớ đệm file gốc hiện tại. */
export async function cacheUsage() {
  const [{ used, n }] = await db
    .select({ used: sql<number>`coalesce(sum(${designFiles.sizeBytes}), 0)::bigint`, n: sql<number>`count(*)::int` })
    .from(designFiles)
    .where(and(isNotNull(designFiles.sourceUrl), ne(designFiles.storagePath, "")));
  return { used: Number(used), files: Number(n) };
}

export const fmtBytes = (b: number) =>
  b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)}GB` : b >= 1024 ** 2 ? `${Math.round(b / 1024 ** 2)}MB` : `${Math.round(b / 1024)}KB`;


const SIDE_ORDER = ["FRONT", "BACK", "SLEEVE_L", "SLEEVE_R", "OTHER"];
/** Các mặt của design cho khung so sánh: trước, sau, tay áo… (đúng thứ tự, có nhãn). */
export function designSides(files: FileRow[] | undefined | null) {
  if (!files?.length) return undefined;
  return [...files]
    .sort((a, b) => SIDE_ORDER.indexOf(a.position) - SIDE_ORDER.indexOf(b.position))
    .map((f) => ({ label: POSITIONS[f.position] ?? f.position, preview: f.previewPath ? fileUrl(f.previewPath) : null, full: originalUrl(f) }));
}
