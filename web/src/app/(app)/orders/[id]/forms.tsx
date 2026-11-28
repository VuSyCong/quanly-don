"use client";

import { useActionState, useState } from "react";
import { cancelPrintifyAction, linkDesign, saveItemOptions, sendPinkOne, submitOne } from "./actions";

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

export function ItemOptionsForm({
  orderItemId,
  types,
  productTypeId,
  color,
  size,
}: {
  orderItemId: string;
  types: { id: string; name: string; colors: string[] }[];
  productTypeId: string | null;
  color: string | null;
  size: string | null;
}) {
  const [state, action, pending] = useActionState(saveItemOptions, undefined);
  const listId = `colors-${orderItemId}`;
  const [typeId, setTypeId] = useState(productTypeId ?? types[0]?.id ?? "");
  const colors = types.find((t) => t.id === typeId)?.colors ?? [];
  return (
    <form action={action} className="row" style={{ alignItems: "flex-end" }}>
      <input type="hidden" name="orderItemId" value={orderItemId} />
      <label>
        Phôi
        <select name="productTypeId" value={typeId} onChange={(e) => setTypeId(e.target.value)} style={{ width: "auto", minWidth: 200, maxWidth: "100%" }}>
          <option value="">— chưa chọn —</option>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Màu
        <input name="color" defaultValue={color ?? ""} list={listId} style={{ width: 150 }} />
        <datalist id={listId}>
          {colors.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
      <label>
        Size
        <input name="size" defaultValue={size ?? ""} style={{ width: 80 }} />
      </label>
      <button className="btn small secondary" disabled={pending}>
        Lưu
      </button>
      {state?.error && <span className="badge warn">{state.error}</span>}
      {state?.ok && <span className="badge good">{state.ok}</span>}
    </form>
  );
}

export function SubmitOrderButton({ orderId, retry }: { orderId: string; retry?: boolean }) {
  const [state, action, pending] = useActionState(submitOne, undefined);
  return (
    <form action={action} className="form" style={{ gap: 8 }}>
      <input type="hidden" name="orderId" value={orderId} />
      <button className="btn" disabled={pending}>
        {pending ? "Đang đi đơn…" : retry ? "Đi đơn lại" : "Đi đơn"}
      </button>
      {state?.error && <div className="notice bad">{state.error}</div>}
      {state?.ok && <div className="notice good">{state.ok}</div>}
    </form>
  );
}

export function CancelPrintifyButton({ fulfillmentId }: { fulfillmentId: string }) {
  const [state, action, pending] = useActionState(cancelPrintifyAction, undefined);
  return (
    <form action={action} className="row">
      <input type="hidden" name="fulfillmentId" value={fulfillmentId} />
      <button className="btn small danger" disabled={pending}>
        {pending ? "Đang huỷ…" : "Huỷ đơn bên supplier"}
      </button>
      {state?.error && <span className="badge bad">{state.error}</span>}
      {state?.ok && <span className="badge good">{state.ok}</span>}
    </form>
  );
}

export function SendPinkButton({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState(sendPinkOne, undefined);
  return (
    <form action={action} className="row">
      <input type="hidden" name="orderId" value={orderId} />
      <button className="btn small" disabled={pending}>
        {pending ? "Đang gửi…" : "Gửi PinkDesign"}
      </button>
      {state?.error && <span className="badge bad">{state.error}</span>}
      {state?.ok && <span className="badge good">{state.ok}</span>}
    </form>
  );
}
