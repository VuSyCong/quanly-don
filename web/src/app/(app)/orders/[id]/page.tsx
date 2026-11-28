import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowedAccountIds, requireUser } from "@/lib/auth";
import { STATUS_LABEL, money } from "@/lib/format";

export default async function OrderDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const order = await db.query.orders.findFirst({
    where: eq(schema.orders.id, id),
    with: { account: { with: { seller: { columns: { name: true } } } }, items: true },
  });
  const allowed = await allowedAccountIds(user);
  if (!order || (allowed && !allowed.includes(order.accountId))) notFound();
  const st = STATUS_LABEL[order.status];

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
        <section className="card">
          <h2>Sản phẩm ({order.items.length})</h2>
          <div className="form">
            {order.items.map((it) => (
              <div key={it.id} className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {it.imageUrl ? <img className="thumb" src={it.imageUrl} alt="" /> : <span className="thumb" />}
                <div>
                  <strong>{it.title}</strong>
                  <div className="muted">
                    {it.variation ? `${it.variation} · ` : ""}SL {it.quantity} · Item {it.itemId}
                    {it.price ? ` · ${money(it.price, order.currency)}` : ""}
                  </div>
                </div>
              </div>
            ))}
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
