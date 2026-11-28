// Tải file design từ link (Google Drive, Dropbox, link ảnh trực tiếp) về server.
import { MAX_FILE_BYTES } from "./storage";

export class LinkError extends Error {}

/** Đổi link chia sẻ thành link tải trực tiếp. */
export function directLink(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new LinkError(`Link không hợp lệ: ${raw.slice(0, 80)}`);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new LinkError("Link phải bắt đầu bằng https://");
  const host = u.hostname.toLowerCase();
  if (host.endsWith("drive.google.com") || host.endsWith("docs.google.com") || host === "drive.usercontent.google.com") {
    if (/\/folders\//.test(u.pathname)) throw new LinkError("Đây là link thư mục Drive. Hãy dán link từng file.");
    const id = u.pathname.match(/\/d\/([\w-]{10,})/)?.[1] ?? u.searchParams.get("id");
    if (!id) throw new LinkError("Không đọc được mã file trong link Google Drive.");
    return `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;
  }
  if (host.endsWith("dropbox.com")) {
    u.searchParams.delete("dl");
    u.searchParams.set("dl", "1");
    return u.toString();
  }
  return u.toString();
}

function sniff(buf: Uint8Array): { type: string; ext: string } | null {
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { type: "image/png", ext: "png" };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { type: "image/jpeg", ext: "jpg" };
  if (String.fromCharCode(...buf.slice(0, 4)) === "RIFF" && String.fromCharCode(...buf.slice(8, 12)) === "WEBP")
    return { type: "image/webp", ext: "webp" };
  return null;
}

function nameFrom(res: Response, url: string, ext: string) {
  const cd = res.headers.get("content-disposition") ?? "";
  const m = cd.match(/filename\*=UTF-8''([^;]+)/i) ?? cd.match(/filename="?([^";]+)"?/i);
  let name = m ? decodeURIComponent(m[1]) : decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
  if (!name || name === "download" || !/\.\w{2,4}$/.test(name)) name = `design.${ext}`;
  return name.slice(0, 200);
}

/** Tải ảnh từ link, trả về File để xử lý như file tải lên. */
export async function fetchDesignFromLink(raw: string): Promise<File> {
  const url = directLink(raw);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 120_000);
  try {
    const res = await fetch(url, { redirect: "follow", signal: ctrl.signal, headers: { "User-Agent": "Mozilla/5.0 quanly-don" } });
    if (!res.ok) {
      throw new LinkError(
        res.status === 403 || res.status === 401
          ? "Link chưa mở quyền xem. Trên Drive hãy chọn Chia sẻ → “Bất kỳ ai có đường liên kết”."
          : `Không tải được link (mã ${res.status}).`,
      );
    }
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_FILE_BYTES) throw new LinkError("File lớn hơn 80MB.");
    const reader = res.body?.getReader();
    if (!reader) throw new LinkError("Link không trả về dữ liệu.");
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_FILE_BYTES) {
        ctrl.abort();
        throw new LinkError("File lớn hơn 80MB.");
      }
      chunks.push(value);
    }
    const buf = Buffer.concat(chunks);
    const kind = sniff(buf);
    if (!kind) {
      const head = buf.subarray(0, 300).toString("utf8").toLowerCase();
      if (head.includes("<html") || head.includes("<!doctype"))
        throw new LinkError("Link trả về trang web chứ không phải ảnh. File Drive cần để chế độ “Bất kỳ ai có đường liên kết”.");
      throw new LinkError("File từ link không phải PNG/JPG/WEBP.");
    }
    return new File([buf], nameFrom(res, url, kind.ext), { type: kind.type });
  } catch (e) {
    if (e instanceof LinkError) throw e;
    if ((e as Error).name === "AbortError") throw new LinkError("Tải link quá lâu (quá 2 phút).");
    throw new LinkError(`Không tải được link: ${(e as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
}

/** Gom file tải lên + file lấy từ link trong form (fields: files/positions, links/linkPositions). */
export async function collectFiles(form: FormData) {
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const positions = form.getAll("positions").map(String);
  const links = form.getAll("links").map(String).map((s) => s.trim());
  const linkPositions = form.getAll("linkPositions").map(String);
  for (let i = 0; i < links.length; i++) {
    if (!links[i]) continue;
    files.push(await fetchDesignFromLink(links[i]));
    positions.push(linkPositions[i] ?? "FRONT");
  }
  return { files, positions };
}
