import Link from "next/link";
import { desc, ilike, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getPinkSettings, getSetting, pinkSize } from "@/lib/settings";
import type { DriveSettings } from "@/lib/drivefolder";
import { PINK_STATUS_LABEL, boardList, productTypeList, type PinkBoard, type PinkProductType } from "@/lib/pink";
import { timeAgo } from "@/lib/format";
import { CopyBtn, CopyIcon } from "@/components/CopyBtn";
import { SyncNowButton } from "../printify/forms";
import { newWebhookKey, refreshPinkTask, savePinkDefaults } from "./actions";
import { DesignFeeForm, DriveKeyForm, PinkTokenForm, RetryPinkButton } from "./forms";
import { designFeeUsd } from "@/lib/revenue";
import { ConnError, ConnTabs } from "@/components/ConnTabs";

export default async function PinkPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireUser(["ADMIN"]);
  const q = ((await searchParams).q ?? "").trim();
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
  // Tìm theo Ref ID, Task ID (mã hiện bên Pink) hoặc tên sản phẩm
  const like = `%${q.replace(/[%_]/g, "")}%`;
  const recent = await db.query.designRequests.findMany({
    where: q
      ? or(ilike(schema.designRequests.refId, like), ilike(schema.designRequests.taskId, like), ilike(schema.designRequests.title, like))
      : undefined,
    orderBy: [desc(schema.designRequests.createdAt)],
    limit: q ? 100 : 30,
    with: { design: { columns: { status: true } } },
  });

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
              <label>
                Khổ design yêu cầu (px)
                <span className="row" style={{ gap: 6 }}>
                  <input name="designW" type="number" min={500} max={20000} defaultValue={pinkSize(s).w} style={{ width: 100 }} />×
                  <input name="designH" type="number" min={500} max={20000} defaultValue={pinkSize(s).h} style={{ width: 100 }} />
                </span>
              </label>
              <p className="muted" style={{ margin: 0 }}>
                Mọi task gửi kiểu <strong>CLONE</strong> (làm theo ảnh mẫu eBay), mô tả ghi kèm khổ design này. Design Pink trả về sai khổ sẽ có cảnh
                báo ở phần kiểm tra file.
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
            <dd>
              {s.webhookKey ? (
                <span className="copywrap">
                  <span>whk_…{s.webhookKey.slice(-4)}</span>
                  <CopyIcon text={s.webhookKey} title="Copy key webhook (dán vào PinkDesign → Webhooks)" />
                </span>
              ) : (
                <span className="muted">Chưa tạo</span>
              )}
            </dd>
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

      <form method="get" className="row" style={{ margin: "16px 0 8px" }}>
        <input name="q" defaultValue={q} placeholder="Tìm theo Ref ID, Task ID (mã bên Pink) hoặc tên sản phẩm" style={{ flex: 1, maxWidth: 460 }} />
        <button className="btn small secondary">Tìm</button>
        {q && (
          <Link href="/admin/pinkdesign" className="small">
            Bỏ tìm
          </Link>
        )}
      </form>
      <section className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Task</th>
              <th>Sản phẩm</th>
              <th>Trạng thái</th>
              <th>Phí (theo Pink)</th>
              <th>Design</th>
              <th>Gửi lúc</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {recent.length === 0 && (
              <tr>
                <td colSpan={7} className="muted">
                  {q ? "Không tìm thấy task nào." : "Chưa gửi task nào."}
                </td>
              </tr>
            )}
            {recent.map((r) => (
              <tr key={r.id}>
                <td>
                  <CopyBtn text={r.refId ?? "—"} />
                  {r.taskId && (
                    <div className="muted small">
                      Task ID {r.taskId} <CopyIcon text={r.taskId} title="Copy Task ID" />
                    </div>
                  )}
                  <div className="muted small">{r.designType}</div>
                </td>
                <td style={{ maxWidth: 360 }}>
                  {r.title}
                  <div className="muted small">{r.personalized ? "Cá nhân hoá" : `Item ${r.itemId}`}</div>
                </td>
                <td>
                  {PINK_STATUS_LABEL[r.status ?? ""] ?? r.status}
                  {r.error && <div className="badge bad">{r.error}</div>}
                  {whyText(r) && <div className="muted small">{whyText(r)}</div>}
                </td>
                <td>{fee2(r.amount)}</td>
                <td>
                  {r.designId ? <Link href={`/designs/${r.designId}`}>Xem</Link> : "—"}
                  {r.design && <div className="muted small">{DESIGN_STATE[r.design.status] ?? r.design.status}</div>}
                </td>
                <td className="muted">
                  {timeAgo(r.createdAt)}
                  {r.lastSyncAt && <div className="small">hỏi Pink {timeAgo(r.lastSyncAt)}</div>}
                </td>
                <td>
                  {r.refId && !["done", "archived", "cancelled"].includes(r.status ?? "") && (
                    <form action={refreshPinkTask}>
                      <input type="hidden" name="refId" value={r.refId} />
                      <button className="btn small secondary" title="Hỏi lại Pink trạng thái task này ngay">
                        Hỏi lại Pink
                      </button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

const DESIGN_STATE: Record<string, string> = { CHECKING: "Chờ kiểm tra", ACTIVE: "Đã duyệt", REJECTED: "Không đạt", ARCHIVED: "Ngừng dùng" };

/** Phí Pink trả về: số lớn (≥ 1000) là tiền VND, số nhỏ là USD. Trang Doanh thu không dùng số này (dùng phí cố định ở trên). */
function fee2(a: string | null) {
  if (!a) return "—";
  const n = Number(a);
  if (!Number.isFinite(n)) return a;
  return n >= 1000 ? `${Math.round(n).toLocaleString("vi-VN")} đ` : `$${n.toFixed(2)}`;
}

/** Vì sao task chưa / không cập nhật lên web. */
function whyText(r: { status: string | null; error: string | null; designId: string | null; design?: { status: string } | null; raw: unknown }) {
  const st = r.status ?? "";
  const last = (r.raw as { last?: { design_files?: string[]; designs?: string } } | null)?.last;
  const hasFiles = !!(last?.design_files?.length || /https?:\/\//.test(last?.designs ?? ""));
  if (st === "needfix") return r.design?.status === "REJECTED" ? "Chờ thợ Pink nộp bản sửa" : "";
  if (["inreview", "done"].includes(st) && !hasFiles) return "Pink chưa đính kèm file design";
  if (["inreview", "done"].includes(st) && r.design?.status === "REJECTED") return "Pink đã nộp, web chưa nhận bản sửa — bấm Hỏi lại Pink";
  if (!r.designId && ["draft", "new", "todo", "doing", "pink_check", ""].includes(st)) return "Pink đang làm";
  return "";
}
