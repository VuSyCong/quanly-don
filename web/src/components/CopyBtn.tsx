"use client";

import { useState } from "react";

/** Icon copy kiểu "hai tờ giấy chồng nhau"; sau khi copy đổi thành dấu ✓ xanh khoảng 1 giây. */
export function CopyIcon({ text, title = "Copy" }: { text: string; title?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={`copyicon ${done ? "done" : ""}`}
      title={done ? "Đã copy" : title}
      aria-label={title}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1100);
        } catch {}
      }}
    >
      {done ? (
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <rect x="5" y="5" width="9" height="9" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M11 3.5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      )}
    </button>
  );
}

/** Chữ + icon copy bên cạnh. */
export function CopyBtn({ text, label }: { text: string; label?: string }) {
  return (
    <span className="copywrap">
      <span>{label ?? text}</span>
      <CopyIcon text={text} />
    </span>
  );
}
