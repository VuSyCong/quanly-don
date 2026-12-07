"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

export type MobileTab = { href: string; match: string[]; label: string; icon: "home" | "truck" | "image" | "bell" | "check"; count?: number };

const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const ICON: Record<MobileTab["icon"], React.ReactNode> = {
  home: <path {...P} d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z" />,
  truck: <path {...P} d="M3 6h11v10H3zM14 9h4l3 3v4h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" />,
  image: <path {...P} d="M4 5h16v14H4zM4 15l4-4 5 5M14 14l2-2 4 4M15.5 9.5h.01" />,
  check: <path {...P} d="M9 11l3 3 8-8M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h11" />,
  bell: <path {...P} d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 21h4" />,
};

/** Thanh menu dưới cùng trên điện thoại (máy tính ẩn bằng CSS). */
export function MobileTabs({ tabs }: { tabs: MobileTab[] }) {
  const path = usePathname();
  const sp = useSearchParams();
  const here = path + (sp.toString() ? `?${sp}` : "");
  return (
    <nav className="mtabs" aria-label="Menu chính">
      {tabs.map((t) => {
        const on = t.match.some((m) => here.startsWith(m));
        return (
          <Link key={t.label} href={t.href} className={on ? "on" : ""} aria-current={on ? "page" : undefined}>
            <span className="mtico">
              <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true">
                {ICON[t.icon]}
              </svg>
              {!!t.count && <span className="mtdot">{t.count > 99 ? "99+" : t.count}</span>}
            </span>
            <span>{t.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
