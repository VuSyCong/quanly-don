"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Alert } from "@/lib/alerts";

const I = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

/** Thanh trên cùng: menu (điện thoại), tìm nhanh, chuông, sáng/tối, người dùng. */
export function Topbar({
  name,
  role,
  alerts,
  logoutAction,
  twofa,
}: {
  name: string;
  role: string;
  alerts: Alert[];
  logoutAction: () => Promise<void>;
  twofa?: boolean;
}) {
  const [open, setOpen] = useState<"bell" | "user" | null>(null);
  const [dark, setDark] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);
  const toggleDark = () => {
    const v = !dark;
    setDark(v);
    document.documentElement.classList.toggle("dark", v);
    try {
      localStorage.setItem("qld-theme", v ? "dark" : "light");
    } catch {}
  };
  const urgent = alerts.filter((a) => a.tone !== "blue").reduce((s, a) => s + a.n, 0);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(-2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

  return (
    <header className="topbar" ref={box}>
      <button
        type="button"
        className="tbicon menubtn"
        aria-label="Mở menu"
        onClick={(e) => {
          e.stopPropagation();
          document.documentElement.classList.toggle("nav-open");
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path {...I} d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>
      <div className="tbgrow" />
      <button type="button" className="tbicon" aria-label={dark ? "Chuyển sang nền sáng" : "Chuyển sang nền tối"} title={dark ? "Nền sáng" : "Nền tối"} onClick={toggleDark}>
        {dark ? (
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <circle {...I} cx="12" cy="12" r="4" />
            <path {...I} d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path {...I} d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />
          </svg>
        )}
      </button>
      <div className="tbmenu">
        <button
          type="button"
          className="tbicon"
          aria-label={`Thông báo${urgent ? `: ${urgent} việc cần chú ý` : ""}`}
          aria-expanded={open === "bell"}
          onClick={() => setOpen(open === "bell" ? null : "bell")}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path {...I} d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 21h4" />
          </svg>
          {urgent > 0 && <span className="tbdot">{urgent > 99 ? "99+" : urgent}</span>}
        </button>
        {open === "bell" && (
          <div className="tbpop">
            <div className="tbpophead">Việc cần chú ý</div>
            {alerts.length === 0 && <div className="tbempty">Không có việc gì gấp.</div>}
            {alerts.map((a) => (
              <Link key={a.key} href={a.href} className="tbalert" onClick={() => setOpen(null)}>
                <b className={`tbn ${a.tone}`}>{a.n}</b>
                <span>{a.text}</span>
              </Link>
            ))}
          </div>
        )}
      </div>
      <div className="tbmenu">
        <button type="button" className="tbuser" aria-expanded={open === "user"} onClick={() => setOpen(open === "user" ? null : "user")}>
          <span className="tbavatar">{initials || "?"}</span>
          <span className="tbwho">
            <b>{name}</b>
            <span>{role}</span>
          </span>
        </button>
        {open === "user" && (
          <div className="tbpop narrow">
            <Link href="/account" className="tbitem" onClick={() => setOpen(null)}>
              Tài khoản của tôi
              <span className="tbsub">{twofa ? "Xác minh 2 bước: đang bật" : "Đổi mật khẩu · bật xác minh 2 bước"}</span>
            </Link>
            <form action={logoutAction}>
              <button type="submit" className="tbitem">
                Đăng xuất
              </button>
            </form>
          </div>
        )}
      </div>
    </header>
  );
}
