import Link from "next/link";
import { originalUrl } from "@/lib/filecache";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getPinkSettings, pinkSize } from "@/lib/settings";
import { requireUser } from "@/lib/auth";
import { DESIGN_STATUS_LABEL, DESIGN_UPLOADERS, canEditDesigns } from "@/lib/designs";
import { POSITIONS, fileUrl, type DesignChecks } from "@/lib/storage";
import { STATUS_LABEL, timeAgo } from "@/lib/format";
import { colorHex } from "@/lib/colors";
import { DesignUpload } from "@/components/DesignUpload";
import { DesignZoom } from "@/components/DesignZoom";
import { approveDesign, deleteDesign, changeFilePosition, deleteDesignFile, resubmitDesign, setDesignStatus, updateDesign } from "../actions";
import { PositionSelect } from "@/components/PositionSelect";
import { ReloadPinkButton } from "@/components/ReloadPinkButton";
import { RetryPinkButton } from "../../admin/pinkdesign/forms";
import { RejectForm } from "./ReviewForms";

export default async function DesignDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser(DESIGN_UPLOADERS);
  const { id } = await params;
  const d = await db.query.designs.findFirst({
    where: eq(schema.designs.id, id),
    with: { files: true, items: true, creator: { columns: { name: true } }, forOrder: { columns: { id: true, ebayOrderId: true } } },
  });
  if (!d) notFound();
  const editor = canEditDesigns(user.role);
  const own = d.createdBy === user.id && (d.status === "CHECKING" || d.status === "REJECTED");
  const canChangeFiles = editor || own;
  // Design đến từ PinkDesign: kiểm tra đúng khổ đã yêu cầu
  const fromPink = await db.query.designRequests.findFirst({ where: eq(schema.designRequests.designId, d.id), columns: { id: true, refId: true } });
  const want = fromPink ? pinkSize(await getPinkSettings()) : null;

  // Đơn đang dùng design: lấy màu áo + nội dung cá nhân hoá để kiểm tra
  const used = await db
    .select({
      id: schema.orders.id,
      ebayOrderId: schema.orders.ebayOrderId,
      status: schema.orders.status,
      personalizationText: schema.orders.personalizationText,
      color: schema.orderItems.color,
      size: schema.orderItems.size,
      createdAt: schema.orders.createdAt,
    })
    .from(schema.orderItems)
    .innerJoin(schema.orders, eq(schema.orders.id, schema.orderItems.orderId))
    .where(eq(schema.orderItems.designId, d.id))
    .limit(50);
  const colors = [...new Set(used.map((u) => u.color).filter(Boolean))] as string[];
  const mainColor = colors[0] ?? null;
  const st = DESIGN_STATUS_LABEL[d.status];
  const mb = (n: number | null) => (n ? `${(n / 1024 / 1024).toFixed(1)} MB` : "");

  return (
    <>
      <Link href={`/designs?tab=${d.status}`}>← Thư viện design</Link>
      <header>
        <div className="row">
          <h1>
            #{d.code} {d.title}
          </h1>
          <span className={`badge ${st.tone}`}>{st.text}</span>
        </div>
        <p className="muted">
          Tạo bởi {d.creator?.name ?? "—"} · {timeAgo(d.createdAt)}
          {d.forOrder && (
            <>
              {" "}
              · Design riêng cho đơn <Link href={`/orders/${d.forOrder.id}`}>{d.forOrder.ebayOrderId}</Link>
            </>
          )}
          {fromPink?.refId && <> · PinkDesign {fromPink.refId}</>}
        </p>
        {fromPink?.refId && editor && (
          <div className="row" style={{ marginTop: 6 }}>
            <ReloadPinkButton designId={d.id} />
          </div>
        )}
      </header>

      {d.status === "REJECTED" && d.rejectReason && (
        <div className="notice bad">
          <strong>Không đạt:</strong> {d.rejectReason}
          {own && <div style={{ marginTop: 6 }}>Sửa file (xoá file cũ, thêm file mới) rồi bấm “Gửi kiểm tra lại”.</div>}
        </div>
      )}

      {d.status === "CHECKING" && d.rejectReason?.startsWith("PinkDesign gửi lại") && <div className="notice warn">{d.rejectReason}</div>}

      {d.status === "CHECKING" && editor && (
        <section className="card">
          <h2>Kiểm tra design</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Bấm vào ảnh để xem lớn{mainColor ? `, nền đang để màu áo ${mainColor}` : ""}. Đọc kỹ chữ so với nội dung khách yêu cầu bên dưới.
          </p>
          {used.some((u) => u.personalizationText) && (
            <div className="notice warn" style={{ marginBottom: 12 }}>
              {used
                .filter((u) => u.personalizationText)
                .map((u) => (
                  <div key={u.id}>
                    Đơn {u.ebayOrderId} yêu cầu in: <strong>{u.personalizationText}</strong>
                  </div>
                ))}
            </div>
          )}
          <div className="grid2">
            <form action={approveDesign}>
              <input type="hidden" name="id" value={d.id} />
              <button className="btn" style={{ width: "100%" }}>
                Đạt — đưa vào dùng
              </button>
            </form>
            <RejectForm id={d.id} />
          </div>
        </section>
      )}

      {own && (
        <div className="row">
          {d.status === "REJECTED" && (
            <form action={resubmitDesign}>
              <input type="hidden" name="id" value={d.id} />
              <button className="btn">Gửi kiểm tra lại</button>
            </form>
          )}
          {d.status === "CHECKING" && <span className="muted">Đang chờ fulfill kiểm tra.</span>}
        </div>
      )}

      {d.files.length === 0 && (
        <div className="notice bad">
          Design này chưa có file nên chưa duyệt được.
          {d.note?.startsWith("PinkDesign") && (
            <>
              {" "}
              Có thể bên thiết kế gửi link thư mục Drive chưa mở quyền chia sẻ hoặc không có file PNG/JPG.
              <div style={{ marginTop: 8 }}>
                <RetryPinkButton />
              </div>
            </>
          )}
        </div>
      )}
      <div className="designfiles">
        {d.files.map((f) => {
          const c = f.checks as DesignChecks | null;
          return (
            <div key={f.id} className="card">
              {f.previewPath ? (
                <DesignZoom
                  className="dprev big"
                  preview={fileUrl(f.previewPath)}
                  full={originalUrl(f)}
                  title={`#${d.code} ${d.title} — ${POSITIONS[f.position] ?? f.position}`}
                  shirtColor={mainColor}
                  shirtHex={colorHex(mainColor)}
                />
              ) : (
                <div className="dprev big">
                  <span className="muted">Không có ảnh xem trước</span>
                </div>
              )}
              <div style={{ marginTop: 10 }}>
                {canChangeFiles ? (
                  <PositionSelect key={`${f.id}-${f.position}`} fileId={f.id} value={f.position} options={Object.entries(POSITIONS)} action={changeFilePosition} />
                ) : (
                  <strong>{POSITIONS[f.position] ?? f.position}</strong>
                )}
                <div className="muted">
                  {f.fileName} · {f.width && f.height ? `${f.width}×${f.height}px · ` : ""}
                  {mb(f.sizeBytes)}
                </div>
                {f.sourceUrl && (
                  <div className="muted">
                    <a href={f.sourceUrl} target="_blank" rel="noreferrer">
                      Link gốc
                    </a>
                    {f.storagePath ? " · đã có bản trên server" : " · file gốc tải từ link khi cần"}
                  </div>
                )}
                {want && f.width && f.height && (f.width !== want.w || f.height !== want.h) && (
                  <ul className="checks">
                    <li>
                      Sai khổ: {f.width}×{f.height} (yêu cầu PinkDesign {want.w}×{want.h}). Web vẫn tự co vào khổ in của từng nhà in.
                    </li>
                  </ul>
                )}
                {c &&
                  (c.warnings.length ? (
                    <ul className="checks">
                      {c.warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  ) : (
                    <ul className="checks ok">
                      <li>✓ Kích thước, nền trong suốt, khoảng cách mép: ổn</li>
                    </ul>
                  ))}
                <div className="row" style={{ marginTop: 8 }}>
                  <a className="btn small secondary" href={`${originalUrl(f)}?download=${encodeURIComponent(f.fileName)}`}>
                    Tải file gốc
                  </a>
                  {canChangeFiles && (
                    <form action={deleteDesignFile}>
                      <input type="hidden" name="fileId" value={f.id} />
                      <button className="btn small danger">Xoá file</button>
                    </form>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid2">
        {editor && (
          <section className="card">
            <h2>Thông tin</h2>
            <form action={updateDesign} className="form">
              <input type="hidden" name="id" value={d.id} />
              <label>
                Tên design
                <input name="title" defaultValue={d.title} required />
              </label>
              {!d.forOrderId && (
                <label>
                  Item ID eBay dùng design này ({d.items.length})
                  <textarea name="itemIds" rows={4} defaultValue={d.items.map((i) => i.itemId).join("\n")} />
                </label>
              )}
              <label>
                Ghi chú
                <input name="note" defaultValue={d.note ?? ""} />
              </label>
              <button className="btn">Lưu</button>
            </form>
            <div className="row" style={{ marginTop: 12 }}>
              {(d.status === "ACTIVE" || d.status === "ARCHIVED") && (
                <form action={setDesignStatus}>
                  <input type="hidden" name="id" value={d.id} />
                  <input type="hidden" name="status" value={d.status === "ARCHIVED" ? "ACTIVE" : "ARCHIVED"} />
                  <button className="btn small secondary">{d.status === "ARCHIVED" ? "Dùng lại" : "Ngừng dùng"}</button>
                </form>
              )}
              {user.role === "ADMIN" && (
                <form action={deleteDesign}>
                  <input type="hidden" name="id" value={d.id} />
                  <button className="btn small danger">Xoá design</button>
                </form>
              )}
            </div>
          </section>
        )}

        {canChangeFiles && (
          <section className="card">
            <h2>Thêm file</h2>
            <DesignUpload mode="add" designId={d.id} />
          </section>
        )}

        <section className="card">
          <h2>Đơn dùng design này ({used.length})</h2>
          {used.length === 0 ? (
            <p className="muted">Chưa có đơn nào.</p>
          ) : (
            <table>
              <tbody>
                {used.map((o) => (
                  <tr key={o.id + (o.color ?? "") + (o.size ?? "")}>
                    <td>
                      <Link href={`/orders/${o.id}`}>{o.ebayOrderId}</Link>
                      <div className="muted">
                        {o.color ?? "—"} · {o.size ?? "—"}
                      </div>
                    </td>
                    <td>
                      <span className={`badge ${STATUS_LABEL[o.status].tone}`}>{STATUS_LABEL[o.status].text}</span>
                    </td>
                    <td className="muted">{timeAgo(o.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </>
  );
}
