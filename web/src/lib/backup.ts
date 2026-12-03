// Sao lưu ra Amazon S3: mỗi đêm xuất database (db/…sql.gz) và chép file design mới / đã đổi (files/…).
// Key S3 chỉ cần quyền ListBucket, GetObject, PutObject (không xoá được gì). Bucket nên bật Object Lock.
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createGzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { UPLOAD_DIR } from "./storage";
import { decrypt, getSetting, setSetting } from "./settings";

export type BackupLast = {
  at: string; // ISO, lúc bắt đầu
  ok: boolean;
  source: string;
  durationSec: number;
  dbKey?: string;
  dbBytes?: number;
  filesUploaded?: number;
  filesBytes?: number;
  filesTotal?: number;
  error?: string;
};

export type BackupSettings = {
  bucket?: string;
  region?: string;
  accessKeyId?: string;
  secret?: string; // đã mã hoá
  secretLast4?: string;
  time?: string; // "HH:MM" giờ VN, chạy mỗi ngày
  last?: BackupLast;
  lastOkAt?: string;
  running?: { since: string; step: string } | null;
};

export const BACKUP_DEFAULT_TIME = "02:00";
/** Thư mục trong UPLOAD_DIR không sao lưu: file in dựng lại được, ảnh chụp lỗi tạm thời, dữ liệu nội bộ. */
const SKIP_DIRS = new Set(["print", "review", "tmp", "t"]);

export const getBackupSettings = async () => (await getSetting<BackupSettings>("backup")) ?? {};
export async function saveBackupSettings(patch: Partial<BackupSettings>) {
  await setSetting("backup", { ...(await getBackupSettings()), ...patch });
}

export const backupConfigured = (s: BackupSettings) => !!(s.bucket && s.region && s.accessKeyId && s.secret);

export function s3For(cfg: { region: string; accessKeyId: string; secretAccessKey: string }) {
  return new S3Client({
    region: cfg.region,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    // Cho phép thử với S3 giả lập khi phát triển
    ...(process.env.BACKUP_S3_ENDPOINT ? { endpoint: process.env.BACKUP_S3_ENDPOINT, forcePathStyle: true } : {}),
  });
}

function clientOf(s: BackupSettings) {
  const secret = s.secret ? decrypt(s.secret) : null;
  if (!backupConfigured(s) || !secret) throw new Error("Chưa nhập đủ thông tin S3 (Admin → Sao lưu).");
  return s3For({ region: s.region!, accessKeyId: s.accessKeyId!, secretAccessKey: secret });
}

/** Lỗi S3 dễ hiểu cho người dùng. */
export function s3Message(e: unknown) {
  const err = e as { name?: string; message?: string; $metadata?: { httpStatusCode?: number } };
  const name = err?.name ?? "";
  if (name === "InvalidAccessKeyId") return "Access key ID không đúng.";
  if (name === "SignatureDoesNotMatch") return "Secret access key không đúng.";
  if (name === "NoSuchBucket") return "Không có bucket này (kiểm tra tên bucket).";
  if (name === "PermanentRedirect" || name === "AuthorizationHeaderMalformed") return "Sai vùng (region) của bucket.";
  if (name === "AccessDenied" || err?.$metadata?.httpStatusCode === 403) return "Key không có quyền vào bucket này (kiểm tra policy của user).";
  return err?.message || String(e);
}

/** Kiểm tra key: xem được bucket và ghi được 1 file nhỏ vào test/. */
export async function testBackupTarget(cfg: { bucket: string; region: string; accessKeyId: string; secretAccessKey: string }) {
  const s3 = s3For(cfg);
  await s3.send(new ListObjectsV2Command({ Bucket: cfg.bucket, MaxKeys: 1 }));
  await s3.send(
    new PutObjectCommand({
      Bucket: cfg.bucket,
      Key: "test/ket-noi.txt",
      Body: `EcomOps kiểm tra kết nối ${new Date().toISOString()}\n`,
      ContentType: "text/plain; charset=utf-8",
      ChecksumAlgorithm: "CRC32",
    }),
  );
}

async function put(s3: S3Client, bucket: string, key: string, file: string, type: string) {
  const up = new Upload({
    client: s3,
    params: { Bucket: bucket, Key: key, Body: createReadStream(file), ContentType: type, ChecksumAlgorithm: "CRC32" },
    queueSize: 2,
    partSize: 16 * 1024 * 1024,
  });
  await up.done();
}

// ── Database ──
async function dumpDatabase(): Promise<string> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Server thiếu DATABASE_URL.");
  const out = path.join(os.tmpdir(), `qld-backup-${Date.now()}.sql.gz`);
  const child = spawn(process.env.PG_DUMP ?? "pg_dump", ["--clean", "--if-exists", "--no-owner", "--no-privileges", "--dbname", url], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let errText = "";
  child.stderr.on("data", (d) => (errText = (errText + d).slice(-2000)));
  const exited = new Promise<number>((resolve, reject) => {
    child.on("error", (e) => reject(new Error(`Không chạy được pg_dump (${(e as Error).message}).`)));
    child.on("close", (code) => resolve(code ?? 1));
  });
  await pipeline(child.stdout, createGzip({ level: 6 }), createWriteStream(out));
  const code = await exited;
  if (code !== 0) {
    await rm(out, { force: true });
    throw new Error(`pg_dump lỗi: ${errText.trim() || `mã ${code}`}`);
  }
  return out;
}

// ── File design: chỉ chép file mới / đã đổi (theo cỡ + thời gian sửa) ──
type Manifest = Record<string, string>;
const MANIFEST = () => path.join(UPLOAD_DIR, ".backup", "manifest.json");
async function loadManifest(): Promise<Manifest> {
  try {
    return JSON.parse(await readFile(MANIFEST(), "utf8")) as Manifest;
  } catch {
    return {};
  }
}
async function saveManifest(m: Manifest) {
  await mkdir(path.dirname(MANIFEST()), { recursive: true });
  await writeFile(MANIFEST(), JSON.stringify(m));
}

async function* walk(dir: string, rel = ""): AsyncGenerator<{ rel: string; abs: string }> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (!rel && SKIP_DIRS.has(e.name)) continue;
    if (e.isDirectory()) yield* walk(path.join(dir, e.name), r);
    else if (e.isFile()) yield { rel: r, abs: path.join(dir, e.name) };
  }
}

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", pdf: "application/pdf", svg: "image/svg+xml" };

async function syncFiles(s3: S3Client, bucket: string, onStep: (t: string) => Promise<void>) {
  const manifest = await loadManifest();
  const todo: { rel: string; abs: string; sig: string; size: number }[] = [];
  let total = 0;
  for await (const f of walk(UPLOAD_DIR)) {
    const st = await stat(f.abs).catch(() => null);
    if (!st) continue;
    total++;
    const sig = `${st.size}:${Math.floor(st.mtimeMs)}`;
    if (manifest[f.rel] !== sig) todo.push({ ...f, sig, size: st.size });
  }
  let done = 0;
  let bytes = 0;
  let failed = 0;
  let lastErr = "";
  let sinceSave = 0;
  const queue = [...todo];
  const worker = async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      try {
        await put(s3, bucket, `files/${f.rel}`, f.abs, TYPES[f.rel.split(".").pop()!.toLowerCase()] ?? "application/octet-stream");
        manifest[f.rel] = f.sig;
        done++;
        bytes += f.size;
        if (++sinceSave >= 50) {
          sinceSave = 0;
          await saveManifest(manifest);
          await onStep(`Đang chép file design ${done}/${todo.length}`);
        }
      } catch (e) {
        // File bị xoá / tạo lại trong lúc sao lưu (vd ảnh xem trước khi sửa design): bỏ qua, không tính là lỗi
        if ((e as NodeJS.ErrnoException)?.code === "ENOENT" || /ENOENT/.test(String((e as Error)?.message ?? ""))) {
          delete manifest[f.rel];
          continue;
        }
        failed++;
        lastErr = s3Message(e);
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  await saveManifest(manifest);
  return { uploaded: done, bytes, total, failed, lastErr };
}

let running = false;

/** Sao lưu một lần (database + file design). Không chạy chồng 2 lần cùng lúc. */
export async function runBackup(source: string): Promise<BackupLast> {
  if (running) throw new Error("Đang sao lưu, đợi lần này xong đã.");
  running = true;
  const started = new Date();
  const last: BackupLast = { at: started.toISOString(), ok: false, source, durationSec: 0 };
  const step = (t: string) => saveBackupSettings({ running: { since: started.toISOString(), step: t } });
  let dumpFile: string | null = null;
  try {
    const s = await getBackupSettings();
    const s3 = clientOf(s);
    await step("Đang xuất database");
    dumpFile = await dumpDatabase();
    const stamp = started.toLocaleString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).replace(" ", "_").replace(/:/g, "").slice(0, 17);
    last.dbKey = `db/qld-${stamp}.sql.gz`;
    last.dbBytes = (await stat(dumpFile)).size;
    await step("Đang tải database lên S3");
    await put(s3, s.bucket!, last.dbKey, dumpFile, "application/gzip");
    await step("Đang chép file design");
    const f = await syncFiles(s3, s.bucket!, step);
    last.filesUploaded = f.uploaded;
    last.filesBytes = f.bytes;
    last.filesTotal = f.total;
    if (f.failed) throw new Error(`Database đã sao lưu, nhưng ${f.failed} file design chép lỗi: ${f.lastErr}`);
    last.ok = true;
  } catch (e) {
    last.error = s3Message(e);
  } finally {
    if (dumpFile) await rm(dumpFile, { force: true });
    last.durationSec = Math.round((Date.now() - started.getTime()) / 1000);
    await saveBackupSettings({ last, running: null, ...(last.ok ? { lastOkAt: last.at } : {}) });
    running = false;
  }
  return last;
}

/** Bắt đầu sao lưu ở nền (nút "Sao lưu ngay"). */
export async function kickBackup(source: string) {
  if (running) return false;
  // Đang có lần chạy khác (ghi trong cài đặt; khởi động lại server thì cờ này được xoá) thì không chạy chồng
  const cur = (await getBackupSettings()).running;
  if (cur && Date.now() - new Date(cur.since).getTime() < 12 * 3600_000) return false;
  void runBackup(source).catch((e) => console.error("Sao lưu lỗi:", e));
  return true;
}

export const backupRunning = () => running;

/** Cảnh báo cho admin: đã cấu hình mà lần gần nhất lỗi, hoặc quá 36 giờ chưa có bản thành công. */
export async function backupAlert(): Promise<string | null> {
  const s = await getBackupSettings();
  if (!backupConfigured(s)) return null;
  if (s.running) return null;
  if (s.last && !s.last.ok && !running) return `Sao lưu gần nhất bị lỗi: ${s.last.error ?? "không rõ"}. Vào Admin → Sao lưu để xem.`;
  const okAt = s.lastOkAt ? new Date(s.lastOkAt).getTime() : 0;
  const since = okAt ? Date.now() - okAt : Infinity;
  if (since > 36 * 3600_000 && !running && s.last) return "Đã hơn 36 giờ chưa có bản sao lưu thành công. Vào Admin → Sao lưu để kiểm tra.";
  return null;
}
