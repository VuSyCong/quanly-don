"use client";

import { useActionState } from "react";
import { saveA2k } from "./actions";

export function A2kForm({ baseUrl, last4, holdMinutes }: { baseUrl: string; last4?: string; holdMinutes: number }) {
  const [s, action, pending] = useActionState(saveA2k, undefined);
  return (
    <form action={action} className="form">
      <label>
        Địa chỉ API
        <input name="baseUrl" defaultValue={baseUrl} autoComplete="off" />
      </label>
      <label>
        Token
        <input name="token" type="password" autoComplete="off" placeholder={last4 ? `Đã lưu …${last4} — để trống nếu không đổi` : "Dán token A2K"} />
      </label>
      <label>
        Chờ bao lâu rồi tự place (phút)
        <input name="holdMinutes" type="number" min={0} max={1440} defaultValue={holdMinutes} style={{ maxWidth: 140 }} />
      </label>
      {s?.error && <div className="notice bad">{s.error}</div>}
      {s?.ok && <div className="notice good">{s.ok}</div>}
      <button className="btn" disabled={pending}>
        {pending ? "Đang kiểm tra…" : "Lưu và kiểm tra kết nối"}
      </button>
    </form>
  );
}
