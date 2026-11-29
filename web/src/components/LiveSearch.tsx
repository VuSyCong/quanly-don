"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

/** Ô tìm: gõ tới đâu lọc tới đó (đợi người dùng ngừng gõ một chút rồi mới tìm). */
export function LiveSearch({ name = "q", placeholder, width = 260 }: { name?: string; placeholder?: string; width?: number }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [value, setValue] = useState(params.get(name) ?? "");
  const [pending, start] = useTransition();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => {
      const p = new URLSearchParams(params.toString());
      if (value.trim()) p.set(name, value.trim());
      else p.delete(name);
      p.delete("page");
      p.delete("new");
      start(() => router.replace(`${path}?${p}`, { scroll: false }));
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <span className="livesearch" style={{ width }}>
      <input
        name={name}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder ?? "Tìm"}
        autoComplete="off"
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
      />
      {pending && <span className="livespin" aria-label="Đang tìm" />}
    </span>
  );
}
