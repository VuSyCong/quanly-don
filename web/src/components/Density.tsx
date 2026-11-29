"use client";

import { useEffect, useState } from "react";

/** Nút Gọn / Thoáng cho bảng đơn (nhớ trên trình duyệt). */
export function DensityToggle() {
  const [roomy, setRoomy] = useState(false);
  useEffect(() => setRoomy(document.documentElement.classList.contains("roomy")), []);
  const set = (v: boolean) => {
    setRoomy(v);
    document.documentElement.classList.toggle("roomy", v);
    try {
      localStorage.setItem("qld-density", v ? "roomy" : "compact");
    } catch {}
  };
  return (
    <div className="seg density" role="group" aria-label="Mật độ bảng">
      <button type="button" className={roomy ? "" : "on"} onClick={() => set(false)}>
        Gọn
      </button>
      <button type="button" className={roomy ? "on" : ""} onClick={() => set(true)}>
        Thoáng
      </button>
    </div>
  );
}
