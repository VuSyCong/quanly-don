import Link from "next/link";
import { and, asc, count, desc, eq, exists, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { OrderStatus } from "@/db/schema";
import { allowedAccountIds, requireUser } from "@/lib/auth";
import { STATUS_LABEL, money, timeAgo } from "@/lib/format";

const PAGE_SIZE = 50;

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; acc?: string; status?: string; page?: string }>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const { orders, orderItems, ebayAccounts } = schema;
  const allowed = await allowedAccountIds(user);

  const conds: SQL[] = [];
  if (allowed) conds.push(allowed.length ? inArray(orders.accountId, allowed) : sql`false`);
  if (sp.acc) conds.push(eq(orders.accountId, sp.acc));
  if (sp.status && sp.status in STATUS_LABEL) conds.push(eq(orders.status, sp.status as OrderStatus));
  if (sp.q?.trim()) {
    const q = sp.q.trim();
    const like = `%${q}%`;
    conds.push(
      or(
        ilike(orders.ebayOrderId, like),
        ilike(orders.buyerName, like),
        ilike(orders.buyerUsername, like),
        exists(
          db
            .select({ one: sql`1` })
            .from(orderItems)
            .where(and(eq(orderItems.orderId, orders.id), or(eq(orderItems.itemId, q), ilike(orderItems.title, like)))),
        ),
      )!,
    );
  }
  const where = conds.length ? and(...conds) : undefined;

  const scope = allowed ? (allowed.length ? inArray(orders.accountId, allowed) : sql`false`) : undefined;
  const [rows, [{ total }], accounts, statusCounts] = await Promise.all([
    db.query.orders.findMany({
      where,
      orderBy: [desc(orders.createdAt)],
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
      with: { account: { columns: { name: true } }, items: true },
    }),
    db.select({ total: count() }).from(orders).where(where),
    db
      .select({ id: ebayAccounts.id, name: ebayAccounts.name })
      .from(ebayAccounts)
      .where(allowed ? (allowed.length ? inArray(ebayAccounts.id, allowed) : sql`false`) : undefined)
      .orderBy(asc(ebayAccounts.name)),
    db.select({ status: orders.status, n: count() }).from(orders).where(scope).groupBy(orders.status),
  ]);
  const countOf = new Map(statusCounts.map((c) => [c.status, c.n]));
  const chips: [string, string][] = [
    ["NEW", "Chờ xác nhận design"],
    ["NO_DESIGN", "Chưa có design"],
    ["DESIGNING", "Đang làm design"],
    ["READY", "Đủ điều kiện đi đơn"],
  ];
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const link = (p: number) => `/orders?${new URLSearchParams({ ...sp, page: String(p) } as Record<string, string>)}`;

  return (
    <>
      <header>
        <h1>Đơn hàng</h1>
        <p className="muted">{total} đơn{user.role === "SELLER" ? " từ các acc của bạn" : ""}</p>
      </header>

      <div className="chips">
        <Link className={`chip ${!sp.status ? "on" : ""}`} href="/orders">
          Tất cả
        </Link>
        {chips.map(([k, t]) => (
          <Link key={k} className={`chip ${sp.status === k ? "on" : ""}`} href={`/orders?status=${k}`}>
            {t} <b>{countOf.get(k as OrderStatus) ?? 0}</b>
          </Link>
        ))}
      </div>

      <form className="row" method="get">
        <input name="q" defaultValue={sp.q} placeholder="Mã đơn, tên khách, Item ID, tiêu đề…" style={{ width: 280 }} />
        <select name="acc" defaultValue={sp.acc ?? ""}>
          <option value="">Tất cả acc</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select name="status" defaultValue={sp.status ?? ""}>
          <option value="">Tất cả trạng thái</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v.text}
            </option>
          ))}
        </select>
        <button className="btn secondary">Lọc</button>
      </form>

      <section className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Sản phẩm</th>
              <th>Đơn · Acc</th>
              <th>Trạng thái</th>
              <th>Hạn ship</th>
              <th>Doanh thu</th>
              <th>Get lúc</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="muted">
                  Chưa có đơn. Đơn sẽ xuất hiện khi seller bấm Get ở trang chi tiết đơn trên eBay.
                </td>
              </tr>
            )}
            {rows.map((o) => {
              const first = o.items[0];
              const st = STATUS_LABEL[o.status];
              return (
                <tr key={o.id}>
                  <td>
                    <div className="row" style={{ flexWrap: "nowrap" }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {first?.imageUrl ? <img className="thumb" src={first.imageUrl} alt="" /> : <span className="thumb" />}
                      <div>
                        <Link href={`/orders/${o.id}`}>
                          <strong>{first?.title ?? "(không có sản phẩm)"}</strong>
                        </Link>
                        <div className="muted">
                          {first?.variation ?? ""}
                          {o.items.length > 1 ? ` · +${o.items.length - 1} sản phẩm` : ""}
                        </div>
                        {o.personalized && <span className="badge blue">Cá nhân hoá</span>}
                      </div>
                    </div>
                  </td>
                  <td>
                    {o.ebayOrderId}
                    <div className="muted">{o.account.name}</div>
                  </td>
                  <td>
                    <span className={`badge ${st.tone}`}>{st.text}</span>
                  </td>
                  <td>{o.shipBy ?? "—"}</td>
                  <td>{money(o.earnings, o.currency)}</td>
                  <td className="muted">{timeAgo(o.createdAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {pages > 1 && (
        <div className="row">
          {page > 1 && (
            <Link className="btn small secondary" href={link(page - 1)}>
              Trước
            </Link>
          )}
          <span className="muted">
            Trang {page}/{pages}
          </span>
          {page < pages && (
            <Link className="btn small secondary" href={link(page + 1)}>
              Sau
            </Link>
          )}
        </div>
      )}
    </>
  );
}
