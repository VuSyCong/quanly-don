import Link from "next/link";
import { allowedAccountIds, requireUser } from "@/lib/auth";
import { loadTodo, type TodoItem } from "@/lib/todo";
import { timeAgo } from "@/lib/format";

export default async function TodoPage() {
  const user = await requireUser(["SELLER", "ADMIN", "SUBADMIN"]);
  const t = await loadTodo(await allowedAccountIds(user));
  const total = t.daily.length;
  return (
    <>
      <header>
        <h1>Việc cần làm</h1>
        <p className="muted">
          Hôm nay: <b>{t.doneN}/{total}</b> việc đã xong{t.urgent.length ? ` · ${t.urgent.reduce((s, u) => s + u.n, 0)} việc gấp` : ""}
        </p>
      </header>
      <div className="todogrid">
        <section className="card">
          <h2>Việc hằng ngày</h2>
          <div className="tdprog" aria-hidden="true">
            <span style={{ width: `${total ? (t.doneN / total) * 100 : 0}%` }} />
          </div>
          <ul className="tdlist">
            {t.daily.map((d) => (
              <li key={d.key} className={d.done ? "done" : ""}>
                <span className="tdcheck" aria-label={d.done ? "Đã xong" : "Chưa xong"}>
                  {d.done ? "✓" : ""}
                </span>
                <div className="tdbody">
                  <Link href={d.href}>
                    <b>{d.label}</b>
                  </Link>
                  <div className="muted small">{d.detail}</div>
                  {d.accs && d.accs.length > 1 && !d.done && (
                    <div className="tdaccs">
                      {d.accs.map((a) => (
                        <span key={a.name} className={`tdacc ${a.ok ? "ok" : ""}`} title={a.at ? `Lần cuối ${timeAgo(a.at)}` : "Chưa lấy lần nào"}>
                          {a.ok ? "✓ " : ""}
                          {a.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
        <div className="stack">
          <Group title="Gấp" items={t.urgent} empty="Không có việc gấp 🎉" />
          <Group title="Nên xem" items={t.watch} empty="Ads và đơn đều ổn." />
        </div>
      </div>
    </>
  );
}

function Group({ title, items, empty }: { title: string; items: TodoItem[]; empty: string }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {items.length ? (
        <div className="mtodo">
          {items.map((a) => (
            <Link key={a.key} href={a.href} className="mtodoitem">
              <b className={`tbn ${a.tone}`}>{a.n}</b>
              <span>{a.text}</span>
              <svg className="mchev" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
          ))}
        </div>
      ) : (
        <p className="muted">{empty}</p>
      )}
    </section>
  );
}
