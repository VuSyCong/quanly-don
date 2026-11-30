"use client";

import { useActionState } from "react";
import { saveMerchize } from "./actions";

export function MerchizeForm({ baseUrl, last4 }: { baseUrl?: string; last4?: string }) {
  const [s, action, pending] = useActionState(saveMerchize, undefined);
  return (
    <form action={action} className="form">
      <label>
        Base URL
        <input name="baseUrl" defaultValue={baseUrl ?? ""} placeholder="https://…merchize.com/…/bo-api" autoComplete="off" />
      </label>
      <label>
        API key
        <input name="apiKey" type="password" autoComplete="off" placeholder={last4 ? `Đã lưu …${last4} — để trống nếu không đổi` : "Dán API key (tab API key, không dùng Access token)"} />
      </label>
      {s?.error && <div className="notice bad">{s.error}</div>}
      {s?.ok && <div className="notice good">{s.ok}</div>}
      <button className="btn" disabled={pending}>
        {pending ? "Đang kiểm tra…" : "Lưu và kiểm tra kết nối"}
      </button>
    </form>
  );
}
