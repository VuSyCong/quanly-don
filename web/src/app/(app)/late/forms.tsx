"use client";

import { useActionState, useState } from "react";
import { useActionToast } from "@/components/Toast";
import { pingFulfill, replyPing } from "./actions";

/** Nút "Báo Fulfill" + ô ghi chú ngắn. */
export function PingForm({ orderId }: { orderId: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(pingFulfill, undefined);
  useActionToast(state);
  if (state?.ok) return <span className="badge blue">Đã báo Fulfill</span>;
  if (!open)
    return (
      <button type="button" className="btn small secondary" onClick={() => setOpen(true)}>
        Báo Fulfill
      </button>
    );
  return (
    <form action={action} className="pingform">
      <input type="hidden" name="orderId" value={orderId} />
      <input name="note" placeholder="Ghi chú (vd: khách hỏi hàng, check giúp)" autoFocus maxLength={500} />
      <button className="btn small" disabled={pending}>
        Gửi
      </button>
      <button type="button" className="btn small secondary" onClick={() => setOpen(false)}>
        Huỷ
      </button>
      {state?.error && <span className="error small">{state.error}</span>}
    </form>
  );
}

/** Fulfill: trả lời seller + đánh dấu đã xử lý. */
export function ReplyForm({ pingId }: { pingId: string }) {
  const [state, action, pending] = useActionState(replyPing, undefined);
  useActionToast(state);
  if (state?.ok) return <span className="badge good">Đã trả lời</span>;
  return (
    <form action={action} className="pingform">
      <input type="hidden" name="pingId" value={pingId} />
      <input name="reply" placeholder="Kết quả (vd: nhà in báo mai có tracking)" maxLength={500} required />
      <button className="btn small" disabled={pending}>
        Đã xử lý
      </button>
      {state?.error && <span className="error small">{state.error}</span>}
    </form>
  );
}
