"use client";

import { useActionState } from "react";
import { savePinkToken } from "./actions";

export function PinkTokenForm({ last4 }: { last4?: string }) {
  const [s, action, pending] = useActionState(savePinkToken, undefined);
  return (
    <form action={action} className="form">
      <label>
        Application API Key
        <input name="token" type="password" autoComplete="off" placeholder={last4 ? `Đã lưu …${last4} — dán key mới để thay` : "Dán API key PinkDesign"} />
      </label>
      {s?.error && <div className="notice bad">{s.error}</div>}
      {s?.ok && <div className="notice good">{s.ok}</div>}
      <button className="btn" disabled={pending}>
        {pending ? "Đang kiểm tra…" : "Lưu và kiểm tra"}
      </button>
    </form>
  );
}
