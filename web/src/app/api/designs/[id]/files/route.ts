import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getCurrentUser, logActivity } from "@/lib/auth";
import { canEditDesigns, canUploadDesigns } from "@/lib/designs";
import { checkFile, saveDesignFile } from "@/lib/storage";
import { LinkError, collectFiles } from "@/lib/remote";

/** Thêm file vào design có sẵn (ví dụ thêm mặt sau). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !canUploadDesigns(user.role)) return Response.json({ error: "Không có quyền." }, { status: 403 });
  const { id } = await params;
  const design = await db.query.designs.findFirst({ where: eq(schema.designs.id, id) });
  if (!design) return Response.json({ error: "Không tìm thấy design." }, { status: 404 });
  // Designer chỉ sửa design của mình khi đang chờ kiểm tra hoặc bị trả lại
  if (!canEditDesigns(user.role) && (design.createdBy !== user.id || !["CHECKING", "REJECTED"].includes(design.status)))
    return Response.json({ error: "Bạn chỉ sửa được design của mình đang chờ kiểm tra hoặc bị trả lại." }, { status: 403 });
  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "Dữ liệu tải lên không hợp lệ." }, { status: 400 });
  let files: File[];
  let positions: string[];
  try {
    ({ files, positions } = await collectFiles(form!));
  } catch (e) {
    return Response.json({ error: e instanceof LinkError ? e.message : "Không đọc được file." }, { status: 400 });
  }
  if (!files.length) return Response.json({ error: "Chọn ít nhất 1 file design hoặc dán link." }, { status: 400 });
  for (const f of files) {
    const err = checkFile(f);
    if (err) return Response.json({ error: err }, { status: 400 });
  }
  for (let i = 0; i < files.length; i++) {
    await db.insert(schema.designFiles).values(await saveDesignFile(id, files[i], positions[i] ?? "FRONT"));
  }
  await logActivity(user.id, "design_add_files", id, { files: files.length });
  return Response.json({ ok: true });
}
