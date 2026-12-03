"use client";

import { useActionState } from "react";
import { rejectDesign } from "../actions";
import { ShotStrip, useShots } from "@/components/ShotPaste";

export function RejectForm({ id }: { id: string }) {
  const shots = useShots();
  const [s, action, pending] = useActionState(async (prev: Awaited<ReturnType<typeof rejectDesign>> | undefined, fd: FormData) => {
    shots.attach(fd);
    const r = await rejectDesign(prev, fd);
    if (r?.ok) shots.clear();
    return r;
  }, undefined);
  return (
    <form action={action} className="form" style={{ gap: 8 }} {...shots.handlers}>
      <input type="hidden" name="id" value={id} />
      <textarea name="reason" rows={2} placeholder="Lý do không đạt, ví dụ: sai chính tả tên, nền chưa xoá, chữ quá sát mép… (Ctrl+V để dán ảnh chụp chỗ lỗi)" />
      <ShotStrip s={shots} />
      <button className="btn danger" disabled={pending}>
        Không đạt, trả lại
      </button>
      {s?.error && <div className="notice bad">{s.error}</div>}
      {s?.ok && <div className="notice good">{s.ok}</div>}
    </form>
  );
}
