"use client";

import { useActionState } from "react";
import { retryPinkFiles, saveDesignFee, saveDriveKey, savePinkToken } from "./actions";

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

export function DriveKeyForm({ last4 }: { last4?: string }) {
  const [s, action, pending] = useActionState(saveDriveKey, undefined);
  return (
    <form action={action} className="form">
      <label>
        Google Drive API key
        <input name="driveKey" type="password" autoComplete="off" placeholder={last4 ? `Đã lưu …${last4}, dán key mới để thay (để trống + Lưu = xoá)` : "AIza…"} />
      </label>
      {s?.error && <div className="notice bad">{s.error}</div>}
      {s?.ok && <div className="notice good">{s.ok}</div>}
      <button className="btn secondary" disabled={pending}>
        {pending ? "Đang lưu…" : "Lưu key"}
      </button>
    </form>
  );
}

export function RetryPinkButton() {
  const [s, action, pending] = useActionState(retryPinkFiles, undefined);
  return (
    <form action={action} className="form" style={{ gap: 8 }}>
      <button className="btn small secondary" disabled={pending}>
        {pending ? "Đang tải lại…" : "Tải lại file các design Pink đang thiếu"}
      </button>
      {s?.error && <div className="notice bad">{s.error}</div>}
      {s?.ok && <div className="notice good">{s.ok}</div>}
    </form>
  );
}

export function DesignFeeForm({ usd }: { usd: number }) {
  const [s, action, pending] = useActionState(saveDesignFee, undefined);
  return (
    <form action={action} className="form">
      <label>
        Phí design mỗi yêu cầu (USD)
        <input name="fee" type="number" step="0.01" min="0" defaultValue={usd} style={{ maxWidth: 160 }} />
      </label>
      {s?.error && <div className="notice bad">{s.error}</div>}
      {s?.ok && <div className="notice good">{s.ok}</div>}
      <button className="btn secondary" disabled={pending}>
        {pending ? "Đang lưu…" : "Lưu phí"}
      </button>
    </form>
  );
}
