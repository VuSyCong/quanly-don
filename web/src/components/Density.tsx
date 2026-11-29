"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type Mode = "compact" | "roomy" | "cards";

/** Chế độ xem trang đơn: Gọn / Thoáng / Thẻ (nhớ trên trình duyệt này). */
export function DensityToggle({ cards }: { cards: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(cards ? "cards" : "compact");
  useEffect(() => {
    if (!cards) setMode(document.documentElement.classList.contains("roomy") ? "roomy" : "compact");
  }, [cards]);
  const set = (m: Mode) => {
    setMode(m);
    document.documentElement.classList.toggle("roomy", m === "roomy");
    try {
      localStorage.setItem("qld-density", m === "roomy" ? "roomy" : "compact");
    } catch {}
    // Chế độ Thẻ vẽ lại phía server: lưu vào cookie rồi tải lại dữ liệu trang
    const wantCards = m === "cards";
    if (wantCards !== cards) {
      document.cookie = `qld-view=${wantCards ? "cards" : "table"}; path=/; max-age=31536000; samesite=lax`;
      router.refresh();
    }
  };
  const btn = (m: Mode, label: string) => (
    <button type="button" className={mode === m ? "on" : ""} aria-pressed={mode === m} onClick={() => set(m)}>
      {label}
    </button>
  );
  return (
    <div className="seg density" role="group" aria-label="Chế độ xem">
      {btn("compact", "Gọn")}
      {btn("roomy", "Thoáng")}
      {btn("cards", "Thẻ")}
    </div>
  );
}
