import Link from "next/link";
import { and, desc, eq, isNotNull, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { DESIGN_EDITORS } from "@/lib/designs";
import { CACHE_BYTES, cacheUsage, diskUsage, fmtBytes } from "@/lib/filecache";
import { POSITIONS } from "@/lib/storage";
import { kickImportWorker } from "@/lib/importer";
import { AutoRefresh, ImportUpload } from "./ImportUpload";
import { cancelImport, startImport } from "./actions";

const { importJobs, importRows } = schema;
const ST: Record<string, [string, string]> = {
  PREVIEW: ["Chờ xác nhận", "warn"],
  RUNNING: ["Đang nhập", "blue"],
  DONE: ["Xong", "good"],
  CANCELLED: ["Đã huỷ", "muted"],
};
const fmtTime = (d: Date | null) =>
  d ? new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" }).format(d) : "";

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  await requireUser(DESIGN_EDITORS);
  const sp = await searchParams;
  const jobs = await db.select().from(importJobs).orderBy(desc(importJobs.createdAt)).limit(10);
  if (jobs.some((j) => j.status === "RUNNING")) kickImportWorker(); // phòng khi luồng nền chưa chạy
  const job = sp.job ? await db.query.importJobs.findFirst({ where: eq(importJobs.id, sp.job) }) : null;
  const [disk, cache] = await Promise.all([diskUsage(), cacheUsage()]);

  let samples: (typeof importRows.$inferSelect)[] = [];
  let dups: (typeof importRows.$inferSelect)[] = [];
  let problems: (typeof importRows.$inferSelect)[] = [];
  if (job) {
    samples = job.status === "PREVIEW" ? await db.select().from(importRows).where(eq(importRows.jobId, job.id)).orderBy(importRows.idx).limit(8) : [];
    dups =
      job.status === "PREVIEW" && job.dupCount
        ? await db.select().from(importRows).where(and(eq(importRows.jobId, job.id), eq(importRows.dup, true))).orderBy(importRows.idx).limit(10)
        : [];
    problems =
      job.status !== "PREVIEW"
        ? await db
            .select()
            .from(importRows)
            .where(and(eq(importRows.jobId, job.id), or(eq(importRows.status, "FAILED"), and(eq(importRows.status, "OK"), isNotNull(importRows.warning)))))
            .orderBy(importRows.idx)
            .limit(30)
        : [];
  }
  const pct = job && job.total ? Math.round((job.processed / job.total) * 100) : 0;

  return (
    <>
      <header>
        <h1>Nhập design từ Excel</h1>
        <p className="muted">
          <Link href="/designs">← Thư viện design</Link>
        </p>
      </header>


      {job && job.status === "RUNNING" && <AutoRefresh />}

      {job && (
        <section className="card">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 style={{ margin: 0 }}>
              {job.fileName} <span className={`badge ${ST[job.status]?.[1]}`}>{ST[job.status]?.[0] ?? job.status}</span>
            </h2>
            <span className="muted">{fmtTime(job.createdAt)}</span>
          </div>

          {job.status === "PREVIEW" && (
            <form action={startImport} className="form">
              <input type="hidden" name="id" value={job.id} />
              <p style={{ margin: 0 }}>
                <b>{job.totalRows}</b> dòng → <b>{job.total}</b> design (các dòng cùng Title gộp thành 1 design nhiều mặt in).
                {job.parseErrors.length > 0 && (
                  <>
                    {" "}
                    <b className="bad-text">{job.parseErrors.length}</b> dòng lỗi sẽ bị bỏ qua.
                  </>
                )}
              </p>
              {samples.length > 0 && (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Dòng</th>
                      <th>Title</th>
                      <th>Mặt in</th>
                      <th>Item ID</th>
                    </tr>
                  </thead>
                  <tbody>
                    {samples.map((r) => (
                      <tr key={r.idx}>
                        <td>{r.rowNums.join(", ")}</td>
                        <td>
                          {r.title} {r.dup && <span className="badge warn">Trùng tên</span>}
                        </td>
                        <td>{r.files.map((f) => POSITIONS[f.position]).join(" + ")}</td>
                        <td>{r.itemIds.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {job.parseErrors.length > 0 && (
                <details>
                  <summary>Xem dòng lỗi ({job.parseErrors.length})</summary>
                  <table className="table">
                    <tbody>
                      {job.parseErrors.slice(0, 50).map((e, i) => (
                        <tr key={i}>
                          <td>Dòng {e.row}</td>
                          <td>{e.title}</td>
                          <td>{e.error}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <a className="btn small secondary" href={`/api/designs/import/${job.id}/errors`}>
                    Tải file dòng lỗi
                  </a>
                </details>
              )}
              {job.dupCount > 0 && (
                <fieldset className="form" style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 12 }}>
                  <legend>
                    {job.dupCount} design trùng tên với design đã có trong thư viện
                  </legend>
                  <div className="muted">Ví dụ: {dups.map((d) => d.title).join(" · ")}</div>
                  <div className="row">
                    <input type="radio" id="dup-skip" name="dupMode" value="skip" defaultChecked style={{ width: "auto" }} />
                    <label htmlFor="dup-skip">Bỏ qua các design trùng tên</label>
                  </div>
                  <div className="row">
                    <input type="radio" id="dup-add" name="dupMode" value="add" style={{ width: "auto" }} />
                    <label htmlFor="dup-add">Vẫn thêm (thành design mới)</label>
                  </div>
                </fieldset>
              )}
              <div className="row">
                <button className="btn">Bắt đầu nhập</button>
                <button className="btn secondary" formAction={cancelImport}>
                  Huỷ
                </button>
              </div>
              <p className="muted" style={{ margin: 0 }}>
                Web chỉ lưu link + ảnh nhỏ để xem. File gốc tải từ link khi đi đơn hoặc phóng to. Link Drive cần mở “Bất kỳ ai có đường liên kết”.
              </p>
            </form>
          )}

          {job.status !== "PREVIEW" && (
            <div className="form">
              <div className="progress">
                <div style={{ width: `${pct}%` }} />
              </div>
              <p style={{ margin: 0 }}>
                Đã xử lý <b>{job.processed}</b>/{job.total} ({pct}%) · Thêm <b className="good-text">{job.okCount}</b> · Lỗi{" "}
                <b className="bad-text">{job.failCount}</b> · Bỏ qua {job.skipCount}
                {job.parseErrors.length > 0 && <> · {job.parseErrors.length} dòng lỗi lúc đọc file</>}
              </p>
              {job.status === "RUNNING" && (
                <form action={cancelImport} className="row">
                  <input type="hidden" name="id" value={job.id} />
                  <span className="muted">Có thể đóng trang, web vẫn nhập tiếp (kể cả khi khởi động lại).</span>
                  <button className="btn small secondary">Dừng nhập</button>
                </form>
              )}
              {job.status === "DONE" && <div className="notice good">Đã nhập xong. Web đã ghép lại design cho các đơn đang chờ.</div>}
              {problems.length > 0 && (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Dòng</th>
                      <th>Title</th>
                      <th>Lỗi / ghi chú</th>
                    </tr>
                  </thead>
                  <tbody>
                    {problems.map((r) => (
                      <tr key={r.idx}>
                        <td>{r.rowNums.join(", ")}</td>
                        <td>{r.designId ? <Link href={`/designs/${r.designId}`}>{r.title}</Link> : r.title}</td>
                        <td className={r.status === "FAILED" ? "bad-text" : "muted"}>{r.error ?? r.warning}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {(job.failCount > 0 || job.skipCount > 0 || job.parseErrors.length > 0 || problems.length > 0) && (
                <div className="row">
                  <a className="btn small secondary" href={`/api/designs/import/${job.id}/errors`}>
                    Tải file lỗi / bỏ qua (mở bằng Excel)
                  </a>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <div className="lib">
        <section className="card">
          <h2>Tải file mới</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            File .xlsx hoặc .csv, dòng đầu là tên cột: <b>Title</b>, <b>Design</b> (link Drive từng file), <b>Vị trí</b> (Mặt trước / Mặt sau / Tay
            trái / Tay phải, trống = mặt trước), <b>Item ID</b> (không bắt buộc). Cùng Title ở nhiều dòng = 1 design nhiều mặt in.
          </p>
          <p style={{ marginTop: 0 }}>
            <a href="/mau-nhap-design.xlsx" download>
              Tải file mẫu
            </a>
          </p>
          <ImportUpload />
        </section>
        <section className="card" style={{ alignSelf: "start" }}>
          <h2>Dung lượng</h2>
          <p className="muted" style={{ margin: 0 }}>
            {disk ? `Ổ server: đã dùng ${disk.pct}% (${fmtBytes(disk.used)}/${fmtBytes(disk.total)}).` : ""} File gốc tải tạm từ link:{" "}
            {fmtBytes(cache.used)}/{fmtBytes(CACHE_BYTES)} ({cache.files} file). Đầy thì tự xoá file lâu không dùng, cần lại sẽ tải lại.
          </p>
          {jobs.length > 0 && (
            <>
              <h2 style={{ marginTop: 16 }}>Các lần nhập</h2>
              <ul className="plain">
                {jobs.map((j) => (
                  <li key={j.id}>
                    <Link href={`/designs/import?job=${j.id}`}>{j.fileName}</Link> · {fmtTime(j.createdAt)} ·{" "}
                    <span className={`badge ${ST[j.status]?.[1]}`}>{ST[j.status]?.[0]}</span> {j.status !== "PREVIEW" && `${j.okCount}/${j.total}`}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </>
  );
}
