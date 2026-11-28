"use client";

import { useActionState } from "react";
import { saveSyncTimes, saveToken, syncNow } from "./actions";

function Msg({ s }: { s?: { error?: string; ok?: string } }) {
  if (s?.error) return <div className="notice bad">{s.error}</div>;
  if (s?.ok) return <div className="notice good">{s.ok}</div>;
  return null;
}

export function TokenForm({ last4 }: { last4?: string }) {
  const [s, action, pending] = useActionState(saveToken, undefined);
  return (
    <form action={action} className="form">
      <label>
        API key (Personal access token)
        <input name="token" type="password" autoComplete="off" placeholder={last4 ? `Đã lưu …${last4} — dán key mới để thay` : "Dán API key Printify"} />
      </label>
      <Msg s={s} />
      <button className="btn" disabled={pending}>
        {pending ? "Đang kiểm tra…" : "Lưu và kiểm tra"}
      </button>
    </form>
  );
}

export function SyncTimesForm({ times }: { times: string[] }) {
  const [s, action, pending] = useActionState(saveSyncTimes, undefined);
  return (
    <form action={action} className="form">
      <label>
        Giờ tự đồng bộ mỗi ngày (giờ Việt Nam, cách nhau dấu phẩy)
        <input name="times" defaultValue={times.join(", ")} placeholder="08:00, 14:00, 20:00" />
      </label>
      <Msg s={s} />
      <button className="btn secondary" disabled={pending}>
        Lưu giờ
      </button>
    </form>
  );
}

export function SyncNowButton() {
  const [s, action, pending] = useActionState(syncNow, undefined);
  return (
    <form action={action} className="row">
      <button className="btn small secondary" disabled={pending}>
        {pending ? "Đang đồng bộ…" : "Đồng bộ ngay (Printify + PinkDesign)"}
      </button>
      {s?.error && <span className="badge bad">{s.error}</span>}
      {s?.ok && <span className="badge good">{s.ok}</span>}
    </form>
  );
}
