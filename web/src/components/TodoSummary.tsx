import Link from "next/link";
import { loadTodo, sellerTodos } from "@/lib/todo";

/** Seller: hộp "Việc hôm nay: 3/5 đã xong" trên Tổng quan → bấm mở Việc cần làm. */
export async function TodoSummary({ accountIds }: { accountIds: string[] | null }) {
  const t = await loadTodo(accountIds);
  const urgent = t.urgent.reduce((s, u) => s + u.n, 0);
  const left = t.daily.filter((d) => !d.done);
  return (
    <Link href="/todo" className={`card todosum ${t.doneN === t.daily.length && !urgent ? "alldone" : ""}`}>
      <div>
        <b>
          Việc hôm nay: {t.doneN}/{t.daily.length} đã xong
        </b>
        <div className="muted small">
          {left.length ? `Còn: ${left.map((d) => d.label.charAt(0).toLowerCase() + d.label.slice(1)).join(" · ")}` : "Đã xong việc hằng ngày"}
          {urgent ? ` · ${urgent} việc gấp` : ""}
        </div>
      </div>
      {urgent > 0 && <span className="tbn bad">{urgent}</span>}
      <span className="muted">Xem →</span>
    </Link>
  );
}

/** Admin: việc còn tồn của từng seller. */
export async function SellerTodoBox({ sellerId }: { sellerId?: string } = {}) {
  const list = await sellerTodos(sellerId);
  if (!list.length) return null;
  return (
    <section className="card sellertodo">
      <h2>Việc của seller</h2>
      <table>
        <thead>
          <tr>
            <th>Seller</th>
            <th className="num">Việc hằng ngày</th>
            <th>Còn lại</th>
            <th className="num">Gấp</th>
          </tr>
        </thead>
        <tbody>
          {list.map((s) => {
            const urgent = s.urgent.reduce((a, u) => a + u.n, 0);
            const left = s.daily.filter((d) => !d.done);
            return (
              <tr key={s.id}>
                <td>
                  <Link href={`/dashboard?seller=${s.id}`}>{s.name}</Link>
                </td>
                <td className="num">
                  <b className={s.doneN === s.daily.length ? "pos" : ""}>
                    {s.doneN}/{s.daily.length}
                  </b>
                </td>
                <td className="small">{left.length ? left.map((d) => `${d.label} (${d.detail})`).join(" · ") : <span className="muted">Xong</span>}</td>
                <td className="num" title={s.urgent.map((u) => `${u.n} ${u.text}`).join("\n")}>
                  {urgent ? <span className="tbn bad">{urgent}</span> : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
