import Link from "next/link";
import { and, asc, count, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { moveAccount, toggleAccount } from "./actions";
import { CreateAccountForm, RegenerateKeyForm } from "./forms";
import { timeAgo } from "@/lib/format";

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ locked?: string }> }) {
  const showLocked = (await searchParams).locked === "1";
  await requireUser(["ADMIN", "SUBADMIN"]);
  const { ebayAccounts, users, orders } = schema;
  const [accountRows, sellers, orderCounts] = await Promise.all([
    db.query.ebayAccounts.findMany({
      orderBy: [asc(ebayAccounts.name)],
      with: { seller: { columns: { id: true, name: true } } },
    }),
    db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.role, "SELLER"), eq(users.active, true)))
      .orderBy(asc(users.name)),
    db.select({ accountId: orders.accountId, n: count() }).from(orders).groupBy(orders.accountId),
  ]);
  const countBy = new Map(orderCounts.map((c) => [c.accountId, c.n]));
  const lockedCount = accountRows.filter((a) => !a.active).length;
  const accounts = accountRows
    .filter((a) => showLocked || a.active)
    .map((a) => ({ ...a, orderCount: countBy.get(a.id) ?? 0 }))
    .sort((a, b) => a.seller.name.localeCompare(b.seller.name) || a.name.localeCompare(b.name));

  return (
    <>
      <header>
        <h1>Seller và acc eBay</h1>
        <p className="muted">Mỗi acc có một key riêng, dán vào tiện ích trên trình duyệt của acc đó. Username eBay được tiện ích tự nhận lần đầu dùng; tạo key mới sẽ cho nhận lại.</p>
      </header>

      {lockedCount > 0 && (
        <div className="row">
          <Link className="btn small secondary" href={showLocked ? "/admin/accounts" : "/admin/accounts?locked=1"}>
            {showLocked ? "Ẩn acc đã khoá" : `Xem cả acc đã khoá (${lockedCount})`}
          </Link>
        </div>
      )}
      <div className="grid2">
        <section className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Acc</th>
                <th>Seller</th>
                <th>Tiện ích</th>
                <th>Đơn</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {accounts.length === 0 && (
                <tr>
                  <td colSpan={5} className="muted">
                    Chưa có acc nào.
                  </td>
                </tr>
              )}
              {accounts.map((a) => (
                <tr key={a.id}>
                  <td>
                    <strong>{a.name}</strong>
                    <div className="muted">
                      {a.ebayUsername ? `eBay: ${a.ebayUsername}` : "eBay: tự nhận khi Get lần đầu"}
                    </div>
                    <div className="muted">
                      Khoá ••••{a.keyLast4}
                      {a.note ? ` · ${a.note}` : ""}
                    </div>
                    {!a.active && <span className="badge bad">Đã khoá</span>}
                  </td>
                  <td>
                    <form action={moveAccount} className="row">
                      <input type="hidden" name="id" value={a.id} />
                      <select name="sellerId" defaultValue={a.seller.id} style={{ width: 150 }}>
                        {sellers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      <button className="btn small secondary">Chuyển</button>
                    </form>
                  </td>
                  <td className={a.lastSeenAt ? "" : "muted"}>
                    {a.lastSeenAt ? `Quét ${timeAgo(a.lastSeenAt)}` : "Chưa gắn tiện ích"}
                  </td>
                  <td>{a.orderCount}</td>
                  <td>
                    <div className="form">
                      <RegenerateKeyForm id={a.id} />
                      <form action={toggleAccount}>
                        <input type="hidden" name="id" value={a.id} />
                        <button className={`btn small ${a.active ? "danger" : "secondary"}`}>
                          {a.active ? "Khoá acc" : "Mở khoá acc"}
                        </button>
                      </form>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2>Thêm acc eBay</h2>
          {sellers.length === 0 ? (
            <p className="muted">Tạo ít nhất một seller ở mục Người dùng trước.</p>
          ) : (
            <CreateAccountForm sellers={sellers} />
          )}
        </section>
      </div>
    </>
  );
}
