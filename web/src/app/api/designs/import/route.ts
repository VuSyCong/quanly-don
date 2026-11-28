import { getCurrentUser, logActivity } from "@/lib/auth";
import { canEditDesigns } from "@/lib/designs";
import { createImportJob, parseImportFile } from "@/lib/importer";

export const maxDuration = 300;

/** Tải file Excel/CSV lên → đọc, kiểm tra, tạo phiên nhập ở bước xem trước. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canEditDesigns(user.role)) return Response.json({ error: "Không có quyền." }, { status: 403 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || !file.size) return Response.json({ error: "Chọn file Excel (.xlsx) hoặc .csv." }, { status: 400 });
  if (!/\.(xlsx|csv|txt)$/i.test(file.name)) return Response.json({ error: "Chỉ nhận file .xlsx hoặc .csv (file .xls cũ hãy Lưu thành .xlsx)." }, { status: 400 });
  if (file.size > 100 * 1024 * 1024) return Response.json({ error: "File lớn hơn 100MB, hãy chia nhỏ." }, { status: 400 });
  try {
    const parsed = await parseImportFile(Buffer.from(await file.arrayBuffer()), file.name);
    if (!parsed.groups.length && !parsed.errors.length) return Response.json({ error: "File không có dòng dữ liệu nào." }, { status: 400 });
    const id = await createImportJob(user.id, file.name, parsed);
    await logActivity(user.id, "design.import.upload", id, { file: file.name, rows: parsed.totalRows, designs: parsed.groups.length });
    return Response.json({ ok: true, id });
  } catch (e) {
    console.error("Đọc file nhập design lỗi:", e);
    return Response.json({ error: `Không đọc được file: ${(e as Error).message}` }, { status: 400 });
  }
}
