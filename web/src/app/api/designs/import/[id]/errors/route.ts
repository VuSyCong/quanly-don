import { and, asc, eq, inArray, isNotNull, or } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { canEditDesigns } from "@/lib/designs";
import { db, schema } from "@/lib/db";

const csv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

/** Tải file các dòng lỗi / cảnh báo của phiên nhập (CSV mở bằng Excel). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !canEditDesigns(user.role)) return new Response("Không có quyền", { status: 403 });
  const { id } = await params;
  const job = await db.query.importJobs.findFirst({ where: eq(schema.importJobs.id, id) });
  if (!job) return new Response("Không tìm thấy", { status: 404 });
  const { importRows: r } = schema;
  const rows = await db
    .select()
    .from(r)
    .where(and(eq(r.jobId, id), or(inArray(r.status, ["FAILED", "SKIPPED"]), isNotNull(r.warning))))
    .orderBy(asc(r.idx));
  const lines = [["Dòng", "Title", "Kết quả", "Lỗi / ghi chú", "Link"].map(csv).join(",")];
  for (const e of job.parseErrors) lines.push([e.row, e.title, "Lỗi đọc file", e.error, ""].map(csv).join(","));
  const ST: Record<string, string> = { FAILED: "Lỗi", SKIPPED: "Bỏ qua", OK: "Đã thêm (có cảnh báo)", PENDING: "Chưa chạy" };
  for (const x of rows)
    lines.push([x.rowNums.join(" "), x.title, ST[x.status] ?? x.status, x.error ?? x.warning ?? "", x.files.map((f) => f.url).join(" ")].map(csv).join(","));
  return new Response("﻿" + lines.join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="loi-nhap-design-${id.slice(0, 8)}.csv"` },
  });
}
