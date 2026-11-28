import { eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { ensureLocal } from "@/lib/filecache";
import { fileUrl } from "@/lib/storage";

/** File gốc của design nhập từ link: tải về server nếu chưa có rồi chuyển sang link file. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Cần đăng nhập", { status: 401 });
  const { id } = await params;
  const f = await db.query.designFiles.findFirst({ where: eq(schema.designFiles.id, id) });
  if (!f) return new Response("Không tìm thấy file", { status: 404 });
  try {
    await ensureLocal(f);
  } catch (e) {
    return new Response(`Không tải được file từ link: ${(e as Error).message}`, { status: 502, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  const q = new URL(req.url).search;
  return new Response(null, { status: 302, headers: { Location: fileUrl(f.storagePath) + q, "Cache-Control": "no-store" } });
}
