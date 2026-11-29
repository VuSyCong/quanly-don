/** Logo EcomOps: kiện hàng + dấu tích (E-Commerce Operations Support). */
export function LogoMark({ size = 34, badge = true }: { size?: number; badge?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" role="img" aria-label="EcomOps">
      <rect width="72" height="72" rx="17" fill="#2457d6" />
      {badge ? (
        <>
          <path d="M36 14l20 10v24L36 58 16 48V24z" fill="none" stroke="#fff" strokeWidth="4" strokeLinejoin="round" />
          <path d="M16 24l20 10 20-10M36 34v24" fill="none" stroke="#fff" strokeWidth="4" strokeLinejoin="round" />
          <circle cx="54" cy="52" r="11" fill="#12b76a" stroke="#2457d6" strokeWidth="3" />
          <path d="M49 52l4 4 6-7" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <path d="M36 12l20 10v26L36 60 16 48V22z" fill="none" stroke="#fff" strokeWidth="5" strokeLinejoin="round" />
          <path d="M28 36l6 6 11-12" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

/** Khung 2 cột cho trang đăng nhập / cài đặt lần đầu. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="auth">
      <aside className="authside">
        <div className="authdeco1" aria-hidden="true" />
        <div className="authdeco2" aria-hidden="true" />
        <div className="authbrand">
          <LogoMark size={48} />
          <div>
            <div className="authname">EcomOps</div>
            <div className="authsub">E-Commerce Operations Support</div>
          </div>
        </div>
        <div className="authslogan">
          <h2>Move fast. Ship right. Every effort counts.</h2>
          <p>Every order you move forward brings the whole team closer to the goal. Work fast, work smart — the effort always pays off.</p>
        </div>
        <div className="authfoot">Chỉ dành cho thành viên nội bộ.</div>
      </aside>
      <main className="authmain">
        <div className="authbox">
          <div className="authmobilebrand">
            <LogoMark size={40} />
            <b>EcomOps</b>
          </div>
          <h1>{title}</h1>
          <p className="muted">{subtitle}</p>
          {children}
        </div>
      </main>
    </div>
  );
}
