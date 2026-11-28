import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { DESIGN_EDITORS, DESIGN_STATUS_LABEL, ordersUsingDesign } from "@/lib/designs";
import { POSITIONS, fileUrl } from "@/lib/storage";
import { STATUS_LABEL, timeAgo } from "@/lib/format";
import { DesignUpload } from "@/components/DesignUpload";
import { deleteDesign, deleteDesignFile, setDesignStatus, updateDesign } from "../actions";

export default async function DesignDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser(DESIGN_EDITORS);
  const { id } = await params;
  const d = await db.query.designs.findFirst({
    where: eq(schema.designs.id, id),
    with: { files: true, items: true, creator: { columns: { name: true } }, forOrder: { columns: { id: true, ebayOrderId: true } } },
  });
  if (!d) notFound();
  const used = await ordersUsingDesign(d.id);
  const st = DESIGN_STATUS_LABEL[d.status];
  const mb = (n: number | null) => (n ? `${(n / 1024 / 1024).toFixed(1)} MB` : "");

  return (
    <>
      <Link href="/designs">← Thư viện design</Link>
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
        </p>
      </header>

      <div className="designfiles">
        {d.files.map((f) => (
          <div key={f.id} className="card">
            <div className="dprev big">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {f.previewPath ? <img src={fileUrl(f.previewPath)} alt="" /> : <span className="muted">Không có ảnh xem trước</span>}
            </div>
            <div style={{ marginTop: 10 }}>
              <strong>{POSITIONS[f.position] ?? f.position}</strong>
              <div className="muted">
                {f.fileName} · {f.width && f.height ? `${f.width}×${f.height}px · ` : ""}
                {mb(f.sizeBytes)}
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <a className="btn small secondary" href={`${fileUrl(f.storagePath)}?download=${encodeURIComponent(f.fileName)}`}>
                  Tải file gốc
                </a>
                <form action={deleteDesignFile}>
                  <input type="hidden" name="fileId" value={f.id} />
                  <button className="btn small danger">Xoá file</button>
                </form>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid2">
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
            <form action={setDesignStatus}>
              <input type="hidden" name="id" value={d.id} />
              <input type="hidden" name="status" value={d.status === "ARCHIVED" ? "ACTIVE" : "ARCHIVED"} />
              <button className="btn small secondary">{d.status === "ARCHIVED" ? "Dùng lại" : "Ngừng dùng"}</button>
            </form>
            {user.role === "ADMIN" && (
              <form action={deleteDesign}>
                <input type="hidden" name="id" value={d.id} />
                <button className="btn small danger">Xoá design</button>
              </form>
            )}
          </div>
        </section>

        <section className="card">
          <h2>Thêm file</h2>
          <DesignUpload mode="add" designId={d.id} />
        </section>

        <section className="card">
          <h2>Đơn dùng design này ({used.length})</h2>
          {used.length === 0 ? (
            <p className="muted">Chưa có đơn nào.</p>
          ) : (
            <table>
              <tbody>
                {used.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <Link href={`/orders/${o.id}`}>{o.ebayOrderId}</Link>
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
