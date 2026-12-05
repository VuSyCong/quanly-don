"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/** Kéo xuống ở đầu trang để làm mới (chỉ trên màn hình cảm ứng). */
export function PullRefresh() {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const start = useRef<number | null>(null);
  const cur = useRef(0);
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    const down = (e: TouchEvent) => {
      // Không bắt khi đang mở khung so sánh / popup hay đang cuộn giữa trang
      if (window.scrollY > 0 || document.querySelector(".cmpbox, .popscrim, .msheet")) return (start.current = null);
      start.current = e.touches[0].clientY;
    };
    const move = (e: TouchEvent) => {
      if (start.current === null) return;
      const d = e.touches[0].clientY - start.current;
      if (d <= 0 || window.scrollY > 0) {
        cur.current = 0;
        setPull(0);
        return;
      }
      cur.current = Math.min(110, d * 0.5);
      setPull(cur.current);
    };
    const up = () => {
      if (start.current !== null && cur.current >= 70) {
        setBusy(true);
        if ("vibrate" in navigator) navigator.vibrate?.(10);
        router.refresh();
        setTimeout(() => setBusy(false), 900);
      }
      start.current = null;
      cur.current = 0;
      setPull(0);
    };
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", up);
    return () => {
      window.removeEventListener("touchstart", down);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", up);
    };
  }, [router]);
  if (!pull && !busy) return null;
  const ready = pull >= 70;
  return (
    <div className="ptr" style={{ transform: `translate(-50%, ${busy ? 56 : pull - 10}px)` }} aria-live="polite">
      <svg className={busy ? "spin" : ""} width="20" height="20" viewBox="0 0 24 24" style={{ transform: busy ? undefined : `rotate(${pull * 3}deg)` }} aria-hidden="true">
        <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="sr-only">{busy ? "Đang làm mới" : ready ? "Thả để làm mới" : "Kéo để làm mới"}</span>
    </div>
  );
}
