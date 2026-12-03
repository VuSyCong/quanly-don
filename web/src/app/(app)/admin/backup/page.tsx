import { requireUser } from "@/lib/auth";
import { BACKUP_DEFAULT_TIME, backupConfigured, backupRunning, getBackupSettings } from "@/lib/backup";
import { BackupForm, BackupNowButton } from "./forms";

const size = (n?: number) =>
  n === undefined ? "—" : n < 1024 ** 2 ? `${(n / 1024).toFixed(0)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`;
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" }) : "—");

export default async function BackupPage() {
  await requireUser(["ADMIN"]);
  const s = await getBackupSettings();
  const ok = backupConfigured(s);
  // Tiến độ đọc từ cài đặt (trang và tiến trình sao lưu có thể chạy ở 2 phần khác nhau của server). Khởi động lại thì cờ này được xoá.
  const run = s.running ?? (backupRunning() ? { since: new Date().toISOString(), step: "Đang sao lưu" } : null);
  const last = s.last;
  return (
    <>
      <header>
        <h1>Sao lưu</h1>
        <p className="muted">
          Mỗi ngày web tự xuất <strong>toàn bộ database</strong> và chép <strong>file design mới hoặc đã đổi</strong> lên Amazon S3. Key chỉ cần quyền
          đọc / ghi vào bucket sao lưu, được mã hoá trước khi lưu. Ngoài ra Lightsail chụp nguyên ổ đĩa mỗi ngày (snapshot).
        </p>
      </header>

      {run && <div className="notice">⏳ {run.step}… (bắt đầu {when(run.since)}). Tải lại trang để xem tiến độ mới.</div>}
      {last && !last.ok && !run && <div className="notice bad">Lần sao lưu gần nhất ({when(last.at)}) bị lỗi: {last.error}</div>}

      <div className="grid2">
        <section className="card">
          <h2>Kết nối S3</h2>
          <BackupForm bucket={s.bucket} region={s.region} accessKeyId={s.accessKeyId} last4={s.secretLast4} time={s.time ?? BACKUP_DEFAULT_TIME} />
        </section>
        <section className="card">
          <h2>Tình trạng</h2>
          {!ok ? (
            <p className="muted">Chưa kết nối S3, chưa sao lưu tự động.</p>
          ) : (
            <table className="table">
              <tbody>
                <tr>
                  <td>Tự động</td>
                  <td>Mỗi ngày lúc {s.time ?? BACKUP_DEFAULT_TIME}</td>
                </tr>
                <tr>
                  <td>Bản thành công gần nhất</td>
                  <td>{when(s.lastOkAt)}</td>
                </tr>
                <tr>
                  <td>Lần chạy gần nhất</td>
                  <td>
                    {last ? (
                      <>
                        {when(last.at)} · {last.source} · {last.ok ? <span className="badge good">Thành công</span> : <span className="badge bad">Lỗi</span>} ·{" "}
                        {last.durationSec}s
                      </>
                    ) : (
                      "Chưa chạy lần nào"
                    )}
                  </td>
                </tr>
                {last?.dbKey && (
                  <tr>
                    <td>Database</td>
                    <td>
                      <code>{last.dbKey}</code> · {size(last.dbBytes)}
                    </td>
                  </tr>
                )}
                {last?.filesTotal !== undefined && (
                  <tr>
                    <td>File design</td>
                    <td>
                      Chép thêm {last.filesUploaded ?? 0} file ({size(last.filesBytes)}) · tổng {last.filesTotal} file trên server
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          <div style={{ marginTop: 12 }}>
            <BackupNowButton disabled={!ok || !!run} />
          </div>
          <p className="muted small">Lần đầu sẽ chép toàn bộ file design nên có thể lâu, các lần sau chỉ chép file mới.</p>
        </section>
      </div>

      <section className="card">
        <h2>Khôi phục khi cần</h2>
        <ol className="steps">
          <li>
            <strong>Cả server hỏng:</strong> Lightsail → Snapshots → chọn bản gần nhất → <em>Create new instance</em>. Trỏ IP tĩnh sang máy mới là xong.
          </li>
          <li>
            <strong>Chỉ cần lấy lại database:</strong> vào S3 → bucket {s.bucket ?? "sao lưu"} → thư mục <code>db/</code>, tải file <code>.sql.gz</code>{" "}
            của ngày cần về, chép lên server vào <code>~/quanly-don/backups/</code>, rồi chạy{" "}
            <code>./scripts/restore-db.sh backups/tên-file.sql.gz</code>. Script sẽ sao lưu database hiện tại trước khi ghi đè.
          </li>
          <li>
            <strong>Lấy lại file design:</strong> file nằm trong thư mục <code>files/</code> của bucket, đúng đường dẫn như trên server. Tải từng file
            từ S3, hoặc nhờ hỗ trợ chép lại cả thư mục.
          </li>
        </ol>
      </section>
    </>
  );
}
