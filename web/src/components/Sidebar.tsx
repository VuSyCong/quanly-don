"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LogoMark } from "./Logo";

export type NavItem = { href: string; match: string | string[]; label: string; icon: keyof typeof ICONS; count?: number; alert?: boolean; groupStart?: boolean };

const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const ICONS = {
  truck: (
    <>
      <path {...P} d="M3 6h11v9H3zM14 9h4l3 3v3h-7" />
      <circle {...P} cx="7" cy="17" r="1.8" />
      <circle {...P} cx="17" cy="17" r="1.8" />
    </>
  ),
  image: (
    <>
      <rect {...P} x="3" y="4" width="18" height="16" rx="2" />
      <circle {...P} cx="9" cy="10" r="1.8" />
      <path {...P} d="M21 16l-5-5-8 8" />
    </>
  ),
  bolt: <path {...P} d="M13 3L5 13h6l-1 8 8-10h-6z" />,
  chart: <path {...P} d="M4 20V10M10 20V4M16 20v-7M21 20H3" />,
  users: (
    <>
      <circle {...P} cx="9" cy="8" r="3.2" />
      <path {...P} d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 5.3a3 3 0 0 1 0 5.6M18 14.8c1.8.7 3 2.5 3 5.2" />
    </>
  ),
  store: (
    <>
      <path {...P} d="M4 9l1.5-5h13L20 9M4 9h16v1.5a2.7 2.7 0 0 1-5.3 0 2.7 2.7 0 0 1-5.4 0 2.7 2.7 0 0 1-5.3 0zM5 12v8h14v-8" />
      <path {...P} d="M10 20v-4h4v4" />
    </>
  ),
  shirt: <path {...P} d="M8 3l-5 3 2 4 2-1v12h10V9l2 1 2-4-5-3a4 4 0 0 1-8 0z" />,
  plug: <path {...P} d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" />,
  box: <path {...P} d="M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8" />,
  brush: <path {...P} d="M14 4l6 6-8 8H6v-6zM4 20h4" />,
  clock: <path {...P} d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2" />,
  pulse: <path {...P} d="M3 12h4l3-8 4 16 3-8h4" />,
  wallet: <path {...P} d="M4 7a2 2 0 0 1 2-2h11v4M4 7v10a2 2 0 0 0 2 2h14V9H6a2 2 0 0 1-2-2zM16 14h1" />,
  check: <path {...P} d="M9 11l3 3 8-8M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h11" />,
  lifebuoy: <path {...P} d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5.6 5.6l3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6" />,
  megaphone: <path {...P} d="M3 10v4h3l7 5V5L6 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" />,
  database: <path {...P} d="M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />,
  logout: <path {...P} d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l4-4-4-4M14 12H4" />,
  pin: <path {...P} d="M15 5l-7 7 7 7" />,
  unpin: <path {...P} d="M9 5l7 7-7 7" />,
};

export function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

/** Menu trái: bình thường chỉ hiện icon, rê chuột thì mở đủ; nút « » để ghim mở luôn (nhớ trên trình duyệt). */
export function Sidebar({
  items,
  who,
  admin,
  logoutAction,
}: {
  items: NavItem[];
  who: string;
  admin: boolean;
  logoutAction: () => Promise<void>;
}) {
  const path = usePathname();
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    try {
      setPinned(localStorage.getItem("qld-nav-pinned") === "1");
    } catch {}
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("nav-pinned", pinned);
  }, [pinned]);
  // Điện thoại: đổi trang hoặc bấm ra ngoài thì đóng menu
  useEffect(() => {
    document.documentElement.classList.remove("nav-open");
  }, [path]);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if ((e.target as HTMLElement).classList?.contains("navscrim")) document.documentElement.classList.remove("nav-open");
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);
  const toggle = () => {
    const v = !pinned;
    setPinned(v);
    try {
      localStorage.setItem("qld-nav-pinned", v ? "1" : "0");
    } catch {}
  };

  return (
    <nav className={`nav ${admin ? "admin" : ""} ${pinned ? "pinned" : ""}`} aria-label="Menu chính">
      <div className="navtop">
        <span className="brand">
          <span className="logo"><LogoMark size={34} badge={false} /></span>
          <span className="lbl">EcomOps</span>
        </span>
        <button type="button" className="pinbtn" onClick={toggle} title={pinned ? "Bỏ ghim (menu tự thu gọn)" : "Ghim menu mở"}>
          <Icon name={pinned ? "pin" : "unpin"} />
        </button>
      </div>
      {items.map((it) => (
        <div key={it.href}>
          {it.groupStart && <span className="sep" />}
          <Link
            href={it.href}
            className={(Array.isArray(it.match) ? it.match : [it.match]).some((m) => path.startsWith(m)) ? "on" : ""}
            title={it.alert ? `${it.label} (có kết nối đang lỗi)` : it.label}
          >
            <span className="ico">
              <Icon name={it.icon} />
              {!!it.count && <span className="dot">{it.count}</span>}
              {!it.count && it.alert && <span className="dot alertdot" />}
            </span>
            <span className="lbl">{it.label}</span>
            {!!it.count && <span className="navcount lbl">{it.count}</span>}
            {!it.count && it.alert && <span className="navalert lbl" />}
          </Link>
        </div>
      ))}
      <form action={logoutAction} className="navout">
        <button type="submit" title={`Đăng xuất (${who})`}>
          <span className="ico">
            <Icon name="logout" />
          </span>
          <span className="lbl">Đăng xuất</span>
        </button>
      </form>
    </nav>
  );
}
