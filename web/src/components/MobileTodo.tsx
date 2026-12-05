import Link from "next/link";
import type { Role } from "@/db/schema";
import { loadAlerts } from "@/lib/alerts";

/** "Cần xử lý" trên Tổng quan (chỉ hiện trên điện thoại). */
export async function MobileTodo({ user, limit = 5 }: { user: { id: string; role: Role }; limit?: number }) {
  const all = await loadAlerts(user);
  const alerts = all.slice(0, limit);
  if (!alerts.length) return null;
  return (
    <section className="mobonly mtodowrap" aria-label="Cần xử lý">
      <div className="mtodohead">Cần xử lý</div>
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
        {all.length > limit && (
          <Link href="/alerts" className="mtodoitem more">
            <span>Xem thêm {all.length - limit} việc</span>
          </Link>
        )}
      </div>
    </section>
  );
}
