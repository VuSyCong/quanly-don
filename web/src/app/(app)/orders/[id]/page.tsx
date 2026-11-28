import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowedAccountIds, requireUser } from "@/lib/auth";
import { STATUS_LABEL, money } from "@/lib/format";
import { MATCH_LABEL, canEditDesigns } from "@/lib/designs";
import { POSITIONS, fileUrl } from "@/lib/storage";
import { DesignUpload } from "@/components/DesignUpload";
import { confirmMatch, rejectMatch, setDesigning, unlinkDesign } from "./actions";
import { LinkDesignForm } from "./forms";

export default async function OrderDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const order = await db.query.orders.findFirst({
    where: eq(schema.orders.id, id),
    with: {
      account: { with: { seller: { columns: { name: true } } } },
      items: { with: { design: { with: { files: true } } } },
    },
  });
  const allowed = await allowedAccountIds(user);
  if (!order || (allowed && !allowed.includes(order.accountId))) notFound();
  const st = STATUS_LABEL[order.status];
  const editor = canEditDesigns(user.role);

  return (
    <>
      <Link href="/orders">← Đơn hàng</Link>
      <header>
        <div className="row">
          <h1>Đơn {order.ebayOrderId}</h1>
          <span className={`badge ${st.tone}`}>{st.text}</span>
          {order.personalized && <span className="badge blue">Cá nhân hoá</span>}
        </div>
        <p className="muted">
          {order.account.name} · {order.account.seller.name} · Bán {order.soldDate ?? "—"} · Hạn ship {order.shipBy ?? "—"}
        </p>
      </header>

      {order.buyerNote && (
        <div className="notice warn">
          <strong>Ghi chú người mua:</strong> {order.buyerNote}
          {order.personalizationText && (
            <div style={{ marginTop: 6 }}>
              Nội dung in: <strong>{order.personalizationText}</strong>
            </div>
          )}
        </div>
      )}

      <div className="grid2">
        <section className="card" style={{ gridColumn: "1 / -1" }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 style={{ margin: 0 }}>Sản phẩm và design ({order.items.length})</h2>
            {editor && (order.status === "NO_DESIGN" || order.status === "DESIGNING") && (
              <form action={setDesigning}>
                <input type="hidden" name="orderId" value={order.id} />
                <input type="hidden" name="on" value={order.status === "DESIGNING" ? "0" : "1"} />
                <button className="btn small secondary">
                  {order.status === "DESIGNING" ? "Bỏ đánh dấu đang làm design" : "Đánh dấu đã gửi làm design"}
                </button>
              </form>
            )}
          </div>
          <div className="form" style={{ marginTop: 12 }}>
            {order.items.map((it) => {
              const m = MATCH_LABEL[it.matchType];
              const front = it.design?.files.find((f) => f.position === "FRONT") ?? it.design?.files[0];
              const templateOnly = order.personalized && it.matchType === "EXACT";
              return (
                <div key={it.id} className="itembox">
                  <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {it.imageUrl ? <img className="thumb" src={it.imageUrl} alt="" /> : <span className="thumb" />}
                    <div style={{ flex: 1 }}>
                      <strong>{it.title}</strong>
                      <div className="muted">
                        {it.variation ? `${it.variation} · ` : ""}SL {it.quantity} · Item {it.itemId}
                        {it.price ? ` · ${money(it.price, order.currency)}` : ""}
                      </div>
                    </div>
                    <span className={`badge ${templateOnly ? "warn" : m.tone}`}>
                      {templateOnly ? "Có mẫu gốc, cần design riêng" : m.text}
                      {it.matchType === "POSSIBLE" && it.matchScore ? ` · giống ${it.matchScore}%` : ""}
                    </span>
                  </div>

                  {it.design && (
                    <div className="designrow">
                      <div className="dprev small">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {front?.previewPath ? <img src={fileUrl(front.previewPath)} alt="" /> : null}
                      </div>
                      <div className="form" style={{ gap: 6 }}>
                        <div>
                          {editor ? (
                            <Link href={`/designs/${it.design.id}`}>
                              <strong>
                                #{it.design.code} {it.design.title}
                              </strong>
                            </Link>
                          ) : (
                            <strong>
                              #{it.design.code} {it.design.title}
                            </strong>
                          )}
                          <div className="muted">
                            {it.design.files.map((f) => POSITIONS[f.position] ?? f.position).join(" · ") || "Chưa có file"}
                          </div>
                        </div>
                        {editor && (
                          <div className="row">
                            {it.matchType === "POSSIBLE" && (
                              <>
                                <form action={confirmMatch}>
                                  <input type="hidden" name="orderItemId" value={it.id} />
                                  <button className="btn small">Đúng design này</button>
                                </form>
                                <form action={rejectMatch}>
                                  <input type="hidden" name="orderItemId" value={it.id} />
                                  <button className="btn small secondary">Không phải</button>
                                </form>
                              </>
                            )}
                            {templateOnly && (
                              <form action={confirmMatch}>
                                <input type="hidden" name="orderItemId" value={it.id} />
                                <button className="btn small secondary">Dùng luôn mẫu gốc cho đơn này</button>
                              </form>
                            )}
                            {it.matchType !== "POSSIBLE" && (
                              <form action={unlinkDesign}>
                                <input type="hidden" name="orderItemId" value={it.id} />
                                <button className="btn small danger">Bỏ ghép</button>
                              </form>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {editor && (it.matchType === "NONE" || it.matchType === "POSSIBLE" || templateOnly) && (
                    <details>
                      <summary>{order.personalized ? "Tải design riêng cho đơn này" : "Tải design mới / chọn design có sẵn"}</summary>
                      <div className="form" style={{ marginTop: 10 }}>
                        {!order.personalized && <LinkDesignForm orderItemId={it.id} />}
                        <DesignUpload
                          mode="new"
                          orderItemId={it.id}
                          defaultTitle={order.personalized ? `${it.title} – ${order.ebayOrderId}` : it.title}
                          personalized={order.personalized}
                        />
                      </div>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section className="card">
          <h2>Giao hàng</h2>
          <dl className="kv">
            <dt>Người nhận</dt>
            <dd>{order.shipName ?? order.buyerName ?? "—"}</dd>
            <dt>Địa chỉ</dt>
            <dd>
              {[order.address1, order.address2].filter(Boolean).join(", ")}
              <br />
              {[order.city, order.state, order.postalCode].filter(Boolean).join(", ")}
              <br />
              {order.country}
            </dd>
            <dt>Điện thoại</dt>
            <dd>{order.phone ?? "—"}</dd>
            <dt>Dịch vụ ship</dt>
            <dd>{order.shippingService ?? "—"}</dd>
            <dt>Người mua</dt>
            <dd>
              {order.buyerName ?? "—"} {order.buyerUsername ? `(${order.buyerUsername})` : ""}
            </dd>
          </dl>
        </section>

        <section className="card">
          <h2>Tiền</h2>
          <dl className="kv">
            <dt>Order total</dt>
            <dd>{money(order.orderTotal, order.currency)}</dd>
            <dt>Doanh thu</dt>
            <dd>
              <strong>{money(order.earnings, order.currency)}</strong>{" "}
              <span className="muted">(Order earnings)</span>
            </dd>
            <dt>Sales record</dt>
            <dd>{order.salesRecord ?? "—"}</dd>
          </dl>
        </section>
      </div>
    </>
  );
}
