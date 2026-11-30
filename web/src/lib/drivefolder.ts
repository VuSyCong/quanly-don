// Đọc file trong thư mục Google Drive công khai (bên thiết kế hay gửi link thư mục thay vì link từng file).
// Cách 1: Google Drive API với API key (nếu admin đã nhập). Cách 2: trang xem thư mục dạng nhúng của Drive (không cần key).
import { decrypt, getSetting } from "./settings";
import { LinkError } from "./remote";

export type DriveEntry = { id: string; name: string; folder: boolean };

/** Mã thư mục Drive trong link, null nếu không phải link thư mục. */
export function driveFolderId(raw: string) {
  try {
    const u = new URL(raw.trim());
    if (!/(^|\.)google\.com$/.test(u.hostname)) return null;
    return u.pathname.match(/\/folders\/([\w-]{10,})/)?.[1] ?? null;
  } catch {
    return null;
  }
}

export type DriveSettings = { apiKey?: string; apiKeyLast4?: string };
async function apiKey() {
  const s = (await getSetting<DriveSettings>("gdrive")) ?? {};
  return s.apiKey ? decrypt(s.apiKey) : null;
}

const UA = { "User-Agent": "Mozilla/5.0 quanly-don" };

async function listByApi(folderId: string, key: string): Promise<DriveEntry[]> {
  const out: DriveEntry[] = [];
  let pageToken = "";
  do {
    const q = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      key,
      fields: "nextPageToken, files(id,name,mimeType)",
      pageSize: "200",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
      ...(pageToken ? { pageToken } : {}),
    });
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${q}`, { headers: UA });
    const data = (await res.json().catch(() => ({}))) as { files?: { id: string; name: string; mimeType: string }[]; nextPageToken?: string; error?: { message?: string } };
    if (!res.ok) throw new LinkError(`Google Drive API báo lỗi: ${data.error?.message ?? res.status}`);
    for (const f of data.files ?? []) out.push({ id: f.id, name: f.name, folder: f.mimeType === "application/vnd.google-apps.folder" });
    pageToken = data.nextPageToken ?? "";
  } while (pageToken);
  return out;
}

const unescapeHtml = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)));

/** Trang nhúng của Drive: mỗi file là một khối "flip-entry" có link /file/d/<id> hoặc /folders/<id>. */
async function listByEmbed(folderId: string): Promise<DriveEntry[]> {
  const res = await fetch(`https://drive.google.com/embeddedfolderview?id=${folderId}`, { headers: UA, redirect: "follow" });
  if (!res.ok) throw new LinkError(res.status === 404 ? "Không mở được thư mục Drive (sai link hoặc chưa chia sẻ)." : `Không mở được thư mục Drive (mã ${res.status}).`);
  const html = await res.text();
  if (/accounts\.google\.com|ServiceLogin/i.test(html) && !/flip-entry/.test(html))
    throw new LinkError("Thư mục Drive chưa mở quyền xem. Hãy để “Bất kỳ ai có đường liên kết”.");
  const out: DriveEntry[] = [];
  const blocks = html.split(/<div class="flip-entry"/).slice(1);
  for (const b of blocks) {
    const href = b.match(/href="([^"]+)"/)?.[1] ?? "";
    const title = b.match(/class="flip-entry-title"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? "";
    const fileId = href.match(/\/file\/d\/([\w-]{10,})/)?.[1];
    const subId = href.match(/\/folders\/([\w-]{10,})/)?.[1];
    const idAttr = b.match(/id="entry-([\w-]{10,})"/)?.[1];
    const id = fileId ?? subId ?? idAttr;
    if (!id) continue;
    out.push({ id, name: unescapeHtml(title.replace(/<[^>]+>/g, "").trim()), folder: !!subId });
  }
  return out;
}

const IMAGE = /\.(png|jpe?g|webp)$/i;
const SKIP = /mock-?up|preview|demo|thumb|review|\bmau\b|mẫu/i;

/** Danh sách file ảnh design trong thư mục (đọc cả thư mục con, tối đa 2 tầng). */
export async function listDesignFiles(folderId: string): Promise<DriveEntry[]> {
  const key = await apiKey().catch(() => null);
  const list = async (id: string) => {
    if (key) {
      try {
        return await listByApi(id, key);
      } catch (e) {
        // API key lỗi (hết hạn, sai giới hạn IP…) → thử cách không cần key
        console.error("Drive API:", (e as Error).message);
      }
    }
    return listByEmbed(id);
  };
  const files: DriveEntry[] = [];
  const walk = async (id: string, depth: number) => {
    for (const e of await list(id)) {
      if (e.folder) {
        if (depth < 2 && !SKIP.test(e.name)) await walk(e.id, depth + 1);
      } else if (IMAGE.test(e.name) && !SKIP.test(e.name)) files.push(e);
    }
  };
  await walk(folderId, 0);
  if (!files.length) throw new LinkError("Thư mục Drive không có file PNG/JPG design (hoặc chưa mở quyền chia sẻ).");
  return files.slice(0, 8);
}

/** Đoán vị trí in theo tên file. */
export function positionFromName(name: string): string | null {
  const n = name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d");
  if (/\b(back|sau|mat ?sau|mat-sau|lung)\b/.test(n.replace(/[_.-]/g, " "))) return "BACK";
  if (/\b(front|truoc|mat ?truoc|nguc)\b/.test(n.replace(/[_.-]/g, " "))) return "FRONT";
  if (/\b(left|trai)\b/.test(n.replace(/[_.-]/g, " "))) return "SLEEVE_L";
  if (/\b(right|phai)\b/.test(n.replace(/[_.-]/g, " "))) return "SLEEVE_R";
  if (/sleeve|tay/.test(n)) return "SLEEVE_L";
  return null;
}
