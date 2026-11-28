"use client";

import { useActionState } from "react";
import { registerMangoWebhook, saveMangoToken } from "./actions";

export function MangoTokenForm({ last4 }: { last4?: string }) {
  const [s, action, pending] = useActionState(saveMangoToken, undefined);
  return (
    <form action={action} className="form">
      <label>
        API key
        <input name="token" type="password" autoComplete="off" placeholder={last4 ? `Đã lưu …${last4} — dán key mới để thay` : "Dán API key Mango"} />
      </label>
      {s?.error && <div className="notice bad">{s.error}</div>}
      {s?.ok && <div className="notice good">{s.ok}</div>}
      <button className="btn" disabled={pending}>
        {pending ? "Đang kiểm tra…" : "Lưu và kiểm tra"}
      </button>
    </form>
  );
}

export function MangoWebhookButton({ registered }: { registered: boolean }) {
  const [s, action, pending] = useActionState(registerMangoWebhook, undefined);
  return (
    <form action={action} className="form" style={{ gap: 8 }}>
      <button className="btn secondary" disabled={pending}>
        {pending ? "Đang đăng ký…" : registered ? "Đăng ký lại webhook" : "Đăng ký webhook"}
      </button>
      {s?.error && <div className="notice bad">{s.error}</div>}
      {s?.ok && <div className="notice good">{s.ok}</div>}
    </form>
  );
}
