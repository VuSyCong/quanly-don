"use client";

import { useActionState, useState } from "react";
import { useActionToast } from "@/components/Toast";
import { ShotStrip, useShots } from "@/components/ShotPaste";
import { splitItem } from "./split";

/** Tách dòng sản phẩm (khách mua N cái, muốn mẫu / màu / size khác nhau). */
export function SplitForm({ orderItemId, quantity }: { orderItemId: string; quantity: number }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(splitItem, undefined);
  useActionToast(state);
  const s = useShots();
  const [parts, setParts] = useState(Array(quantity).fill(1).join("+"));
  const nums = parts.split(/[+,\s]+/).filter(Boolean).map(Number);
  const sum = nums.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
  if (!open)
    return (
      <button type="button" className="btn small secondary" onClick={() => setOpen(true)} title="Khách mua nhiều cái nhưng muốn mẫu / màu / size khác nhau">
        ✂ Tách sản phẩm
      </button>
    );
  return (
    <form
      action={(fd) => {
        s.attach(fd);
        action(fd);
      }}
      className="card splitform"
      {...s.handlers}
    >
      <input type="hidden" name="orderItemId" value={orderItemId} />
      <b>Tách {quantity} cái thành nhiều dòng</b>
      <label>
        Cách chia
        <input name="parts" value={parts} onChange={(e) => setParts(e.target.value)} placeholder="1+1+1+1" />
      </label>
      <div className="muted small">
        {nums.length} dòng · tổng {sum}/{quantity} cái{sum !== quantity ? " — tổng phải bằng số khách mua" : ""}. Sau khi tách, mỗi dòng gắn design, sửa màu, size riêng.
      </div>
      <textarea name="note" rows={2} placeholder="Khách yêu cầu gì? (vd: 4 mẫu khác nhau theo tin nhắn) — dán ảnh tin nhắn bằng Ctrl+V" />
      <ShotStrip s={s} />
      {state?.error && <p className="error">{state.error}</p>}
      <div className="row">
        <button className="btn small" disabled={pending || sum !== quantity || nums.length < 2}>
          {pending ? "Đang tách…" : "Tách"}
        </button>
        <button type="button" className="btn small secondary" onClick={() => setOpen(false)}>
          Huỷ
        </button>
      </div>
    </form>
  );
}
