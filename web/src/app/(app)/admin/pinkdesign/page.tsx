import Link from "next/link";
import { desc } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getPinkSettings, getSetting } from "@/lib/settings";
import type { DriveSettings } from "@/lib/drivefolder";
import { PINK_STATUS_LABEL, boardList, productTypeList, type PinkBoard, type PinkProductType } from "@/lib/pink";
import { timeAgo } from "@/lib/format";
import { CopyBtn } from "@/components/CopyBtn";
import { SyncNowButton } from "../printify/forms";
import { newWebhookKey, savePinkDefaults } from "./actions";
import { DesignFeeForm, DriveKeyForm, PinkTokenForm, RetryPinkButton } from "./forms";
import { designFeeUsd } from "@/lib/revenue";
import { ConnError, ConnTabs } from "@/components/ConnTabs";

export default async function PinkPage() {
  await requireUser(["ADMIN"]);
  const s = await getPinkSettings();
  let boards: PinkBoard[] = [];
  let types: PinkProductType[] = [];
  let err = "";
  if (s.token) {
    try {
      boards = await boardList();
      types = await productTypeList();
    } catch (e) {
      err = (e as Error).message;
    }
  }
  const drive = (await getSetting<DriveSettings>("gdrive")) ?? {};
  const fee = await designFeeUsd();
  const hook = `${(process.env.APP_URL ?? "").replace(/\/+$/, "")}/api/pink/webhook`;
  const recent = await db.query.designRequests.findMany({ orderBy: [desc(schema.designRequests.createdAt)], limit: 30 });

  return (
    <>
      <ConnTabs active="pinkdesign" />
      <header>
        <h1>Kết nối PinkDesign</h1>
        <p className="muted">
          Lấy key trong PinkDesign: menu API Integration → API/Webhook settings. Key được mã hoá trước khi lưu. Fulfill bấm “Gửi PinkDesign” ở
          đơn chưa có design; design làm xong tự về tab “Chờ kiểm tra”.
        </p>
      </header>
      <ConnError active="pinkdesign" />
      <div className="grid2">
        <section className="card">
          <h2>API key</h2>
          <PinkTokenForm last4={s.tokenLast4} />
        </section>

        <section className="card">
          <h2>Phí design</h2>
          <p className="muted small">Trang Doanh thu tính phí design bằng số này nhân với số yêu cầu PinkDesign (yêu cầu đã huỷ không tính).</p>
          <DesignFeeForm usd={fee} />
        </section>

        <section className="card">
          <h2>Đọc thư mục Google Drive</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Bên thiết kế gửi link thư mục Drive thì web tự lấy các file PNG/JPG bên trong (bỏ mockup), đoán Mặt trước/sau theo tên file. Thư mục cần để
            “Bất kỳ ai có đường liên kết”. Không có key web vẫn thử đọc được; có key thì chắc chắn hơn.
          </p>
          <DriveKeyForm last4={drive.apiKeyLast4} />
          <div style={{ marginTop: 12 }}>
            <RetryPinkButton />
          </div>
        </section>

        <section className="card">
          <h2>Mặc định khi gửi task</h2>
          {!s.token ? (
            <p className="muted">Nhập API key trước.</p>
          ) : err ? (
            <div className="notice bad">{err}</div>
          ) : (
            <form action={savePinkDefaults} className="form">
              <label>
                Board
                <select name="board" defaultValue={s.boardId ? `${s.boardId}|${s.boardTitle ?? ""}` : ""}>
                  <option value="" disabled>
                    Chọn board
                  </option>
                  {boards.map((b) => (
                    <option key={b.id} value={`${b.id}|${b.title}`}>
                      {b.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Loại sản phẩm
                <select name="productType" defaultValue={s.productType ? `${s.productType}|${s.productTypeTitle ?? ""}` : ""}>
                  <option value="">Theo cài đặt của board</option>
                  {types.map((t) => (
                    <option key={t.key} value={`${t.key}|${t.title}`}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </label>
              <p className="muted" style={{ margin: 0 }}>
                Kiểu design: đơn thường gửi <strong>CLONE</strong> (làm giống ảnh mẫu eBay), đơn cá nhân hoá gửi <strong>RE_DESIGN</strong>.
              </p>
              <button className="btn secondary">Lưu</button>
            </form>
          )}
        </section>

        <section className="card">
          <h2>Webhook (để design về ngay khi làm xong)</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Trong PinkDesign → Webhooks, điền như dưới, Push Status chọn <strong>Inreview</strong> và <strong>Done</strong>.
          </p>
          <dl className="kv">
            <dt>Endpoint</dt>
            <dd>
              <CopyBtn text={hook} />
            </dd>
            <dt>API Key</dt>
            <dd>{s.webhookKey ? <CopyBtn text={s.webhookKey} /> : <span className="muted">Chưa tạo</span>}</dd>
          </dl>
          <form action={newWebhookKey} style={{ marginTop: 10 }}>
            <button className="btn small secondary">{s.webhookKey ? "Tạo key webhook mới" : "Tạo key webhook"}</button>
          </form>
          <div style={{ marginTop: 12 }}>
            <SyncNowButton />
            {s.lastSyncAt && (
              <p className="muted">
                Lần gần nhất: {new Date(s.lastSyncAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} · {s.lastSyncResult}
              </p>
            )}
          </div>
        </section>
      </div>

      <section className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Task</th>
              <th>Sản phẩm</th>
              <th>Trạng thái</th>
              <th>Phí</th>
              <th>Design</th>
              <th>Gửi lúc</th>
            </tr>
          </thead>
          <tbody>
            {recent.length === 0 && (
              <tr>
                <td colSpan={6} className="muted">
                  Chưa gửi task nào.
                </td>
              </tr>
            )}
            {recent.map((r) => (
              <tr key={r.id}>
                <td>
                  <CopyBtn text={r.refId ?? "—"} />
                  <div className="muted small">{r.designType}</div>
                </td>
                <td style={{ maxWidth: 360 }}>
                  {r.title}
                  <div className="muted small">{r.personalized ? "Cá nhân hoá" : `Item ${r.itemId}`}</div>
                </td>
                <td>
                  {PINK_STATUS_LABEL[r.status ?? ""] ?? r.status}
                  {r.error && <div className="badge bad">{r.error}</div>}
                </td>
                <td>{r.amount ? `$${r.amount}` : "—"}</td>
                <td>{r.designId ? <Link href={`/designs/${r.designId}`}>Xem</Link> : "—"}</td>
                <td className="muted">{timeAgo(r.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
