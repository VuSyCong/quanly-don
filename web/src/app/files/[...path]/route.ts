import { readFile, stat } from "node:fs/promises";
import { getCurrentUser } from "@/lib/auth";
import { resolveUpload } from "@/lib/storage";

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

/** Xem/tải file design (cần đăng nhập). ?download=tên để tải về với tên file gốc. */
export async function GET(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Cần đăng nhập", { status: 401 });
  const { path } = await params;
  const abs = resolveUpload(path.join("/"));
  if (!abs) return new Response("Không hợp lệ", { status: 400 });
  try {
    const st = await stat(abs);
    const ext = abs.split(".").pop()?.toLowerCase() ?? "";
    const headers: Record<string, string> = {
      "Content-Type": TYPES[ext] ?? "application/octet-stream",
      "Content-Length": String(st.size),
      "Cache-Control": "private, max-age=86400",
    };
    const dl = new URL(req.url).searchParams.get("download");
    if (dl) headers["Content-Disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(dl)}`;
    return new Response(new Uint8Array(await readFile(abs)), { headers });
  } catch {
    return new Response("Không tìm thấy file", { status: 404 });
  }
}
