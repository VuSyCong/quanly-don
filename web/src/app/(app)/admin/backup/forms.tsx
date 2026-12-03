"use client";

import { useActionState } from "react";
import { backupNow, saveBackup } from "./actions";

export function BackupForm(p: { bucket?: string; region?: string; accessKeyId?: string; last4?: string; time: string }) {
  const [s, action, pending] = useActionState(saveBackup, undefined);
  return (
    <form action={action} className="form">
      <label>
        Tên bucket
        <input name="bucket" defaultValue={p.bucket ?? ""} placeholder="ecomops-backup" autoComplete="off" />
      </label>
      <label>
        Vùng (region)
        <input name="region" defaultValue={p.region ?? "ap-southeast-1"} autoComplete="off" />
      </label>
      <label>
        Access key ID
        <input
          name="accessKeyId"
          autoComplete="off"
          placeholder={p.accessKeyId ? `Đã lưu ${p.accessKeyId.slice(0, 4)}…${p.accessKeyId.slice(-4)}, để trống nếu không đổi` : "AKIA…"}
        />
      </label>
      <label>
        Secret access key
        <input
          name="secret"
          type="password"
          autoComplete="new-password"
          placeholder={p.last4 ? `Đã lưu …${p.last4}, để trống nếu không đổi` : "Dán Secret access key trong file .csv"}
        />
      </label>
      <label>
        Giờ sao lưu mỗi ngày (giờ VN)
        <input name="time" type="time" defaultValue={p.time} style={{ maxWidth: 140 }} />
      </label>
      {s?.error && <div className="notice bad">{s.error}</div>}
      {s?.ok && <div className="notice good">{s.ok}</div>}
      <button className="btn" disabled={pending}>
        {pending ? "Đang kiểm tra…" : "Lưu và kiểm tra kết nối"}
      </button>
    </form>
  );
}

export function BackupNowButton({ disabled }: { disabled?: boolean }) {
  const [s, action, pending] = useActionState(backupNow, undefined);
  return (
    <form action={action} className="form" style={{ gap: 8 }}>
      <button className="btn secondary" disabled={pending || disabled}>
        {pending ? "Đang bắt đầu…" : "Sao lưu ngay"}
      </button>
      {s?.error && <div className="notice bad">{s.error}</div>}
      {s?.ok && <div className="notice good">{s.ok}</div>}
    </form>
  );
}
