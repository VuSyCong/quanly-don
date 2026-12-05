"use client";

import { useState } from "react";

/** Điện thoại: khoảng thời gian thành 1 nút nhỏ, chạm để mở / đóng bộ lọc. */
export function RangePill({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      className={`rangepill${open ? " on" : ""}`}
      aria-expanded={open}
      onClick={() => {
        setOpen(!open);
        document.documentElement.classList.toggle("dash-filters-open", !open);
      }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 6h16v14H4zM4 10h16M8 3v5M16 3v5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </svg>
      {text}
    </button>
  );
}
