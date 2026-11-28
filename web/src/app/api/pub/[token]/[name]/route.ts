import { readFile, stat } from "node:fs/promises";
import { verifyPublicToken } from "@/lib/pubfile";
import { resolveUpload } from "@/lib/storage";

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

/** File design cho nhà cung cấp tải về (link có chữ ký, hết hạn sau vài ngày). */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const rel = verifyPublicToken(token);
  const abs = rel ? resolveUpload(rel) : null;
  if (!abs) return new Response("Link không hợp lệ hoặc đã hết hạn", { status: 403 });
  try {
    const st = await stat(abs);
    const ext = abs.split(".").pop() ?? "";
    return new Response(new Uint8Array(await readFile(abs)), {
      headers: { "Content-Type": TYPES[ext] ?? "application/octet-stream", "Content-Length": String(st.size) },
    });
  } catch {
    return new Response("Không tìm thấy file", { status: 404 });
  }
}
