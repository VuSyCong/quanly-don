"use client";

import { useActionState } from "react";
import { rejectDesign } from "../actions";

export function RejectForm({ id }: { id: string }) {
  const [s, action, pending] = useActionState(rejectDesign, undefined);
  return (
    <form action={action} className="form" style={{ gap: 8 }}>
      <input type="hidden" name="id" value={id} />
      <textarea name="reason" rows={2} placeholder="Lý do không đạt, ví dụ: sai chính tả tên, nền chưa xoá, chữ quá sát mép…" />
      <button className="btn danger" disabled={pending}>
        Không đạt, trả lại
      </button>
      {s?.error && <div className="notice bad">{s.error}</div>}
    </form>
  );
}
