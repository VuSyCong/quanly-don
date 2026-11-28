"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** Chọn file Excel/CSV → tải lên → sang bước xem trước. */
export function ImportUpload() {
  const router = useRouter();
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const f = new FormData(e.currentTarget);
    const file = f.get("file");
    if (!(file instanceof File) || !file.size) return setError("Chọn file trước.");
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/designs/import");
    xhr.upload.onprogress = (ev) => ev.lengthComputable && setProgress(Math.round((ev.loaded / ev.total) * 100));
    xhr.onload = () => {
      let data: { ok?: boolean; id?: string; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status === 200 && data.ok) {
        setProgress(null);
        formEl.reset();
        router.push(`/designs/import?job=${data.id}`);
      }
      else {
        setProgress(null);
        setError(data.error ?? `Tải lên thất bại (mã ${xhr.status}).`);
      }
    };
    xhr.onerror = () => {
      setProgress(null);
      setError("Mất kết nối khi tải lên.");
    };
    setError("");
    setProgress(0);
    xhr.send(f);
  }

  return (
    <form onSubmit={submit} className="form">
      <input type="file" name="file" accept=".xlsx,.csv" />
      {progress !== null && <div className="muted">{progress < 100 ? `Đang tải lên… ${progress}%` : "Đang đọc và kiểm tra file…"}</div>}
      {error && <div className="notice bad">{error}</div>}
      <button className="btn" disabled={progress !== null}>
        Tải lên và xem trước
      </button>
    </form>
  );
}

/** Tự làm mới trang mỗi vài giây khi đang nhập. */
export function AutoRefresh({ ms = 3000 }: { ms?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), ms);
    return () => clearInterval(t);
  }, [router, ms]);
  return null;
}
