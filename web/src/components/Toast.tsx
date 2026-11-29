"use client";

import { useEffect, useState } from "react";

type T = { id: number; text: string; tone: "good" | "bad" | "info" };

/** Hiện thông báo góc màn hình từ bất kỳ đâu: toast("Đã lưu"). */
export function toast(text: string, tone: T["tone"] = "good") {
  window.dispatchEvent(new CustomEvent("qld-toast", { detail: { text, tone } }));
}

/** Hiện thông báo khi kết quả của form (useActionState) thay đổi: { ok } hoặc { error }. */
export function useActionToast(state: { ok?: string; error?: string } | undefined | null) {
  useEffect(() => {
    if (state?.error) toast(state.error, "bad");
    else if (state?.ok) toast(state.ok, "good");
  }, [state]);
}

export function Toaster() {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    let n = 0;
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ text: string; tone: T["tone"] }>).detail;
      const id = ++n;
      setItems((xs) => [...xs.slice(-3), { id, ...d }]);
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), d.tone === "bad" ? 9000 : 4500);
    };
    window.addEventListener("qld-toast", on);
    return () => window.removeEventListener("qld-toast", on);
  }, []);
  return (
    <div className="toasts" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`} role={t.tone === "bad" ? "alert" : "status"}>
          <span className="toastic" aria-hidden="true">
            {t.tone === "bad" ? "!" : t.tone === "info" ? "i" : (
              <svg width="11" height="11" viewBox="0 0 24 24">
                <path d="M5 12l5 5L20 7" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </span>
          <span>{t.text}</span>
          <button type="button" aria-label="Đóng" onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))}>
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
