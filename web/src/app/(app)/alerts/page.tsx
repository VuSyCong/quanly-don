import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { loadAlerts } from "@/lib/alerts";

export const metadata = { title: "Việc cần chú ý" };

/** Danh sách việc cần xử lý (mục "Báo" trên điện thoại; giống chuông trên máy tính). */
export default async function AlertsPage() {
  const user = await requireUser();
  const alerts = await loadAlerts(user);
  return (
    <>
      <header>
        <h1>Việc cần chú ý</h1>
      </header>
      {alerts.length === 0 ? (
        <div className="mempty">Không có việc gì gấp.</div>
      ) : (
        <div className="mtodo">
          {alerts.map((a) => (
            <Link key={a.key} href={a.href} className="mtodoitem">
              <b className={`tbn ${a.tone}`}>{a.n}</b>
              <span>{a.text}</span>
              <svg className="mchev" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
