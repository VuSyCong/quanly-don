"use client";

import { useActionState } from "react";
import { linkDesign } from "./actions";

export function LinkDesignForm({ orderItemId }: { orderItemId: string }) {
  const [state, action, pending] = useActionState(linkDesign, undefined);
  return (
    <form action={action} className="row">
      <input type="hidden" name="orderItemId" value={orderItemId} />
      <input name="code" placeholder="Mã design, ví dụ 12" style={{ width: 170 }} />
      <button className="btn small secondary" disabled={pending}>
        Gắn design
      </button>
      {state?.error && <span className="badge bad">{state.error}</span>}
      {state?.ok && <span className="badge good">{state.ok}</span>}
    </form>
  );
}
