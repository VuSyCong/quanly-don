"use client";

import { useActionState } from "react";
import { createAccount, regenerateKey, type KeyState } from "./actions";

function ShowKey({ state }: { state: KeyState }) {
  if (!state?.key) return null;
  return (
    <div className="notice good">
      Khoá tiện ích của <strong>{state.account}</strong>. Copy ngay và gửi cho seller, khoá chỉ hiện một lần:
      <code className="key">{state.key}</code>
    </div>
  );
}

export function CreateAccountForm({ sellers }: { sellers: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(createAccount, undefined);
  return (
    <form action={action} className="form">
      <label>
        Tên user eBay (đúng như trên Seller Hub)
        <input name="name" placeholder="ví dụ saja-3029" required />
      </label>
      <label>
        Thuộc seller
        <select name="sellerId" required defaultValue="">
          <option value="" disabled>
            Chọn seller
          </option>
          {sellers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Ghi chú
        <input name="note" placeholder="ví dụ acc thị trường AU" />
      </label>
      {state?.error && <div className="notice bad">{state.error}</div>}
      <ShowKey state={state} />
      <button className="btn" disabled={pending}>
        Tạo acc và cấp khoá
      </button>
    </form>
  );
}

export function RegenerateKeyForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(regenerateKey, undefined);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <button
        className="btn small secondary"
        disabled={pending}
        onClick={(e) => {
          if (!confirm("Tạo khoá mới? Khoá cũ sẽ hết hiệu lực ngay.")) e.preventDefault();
        }}
      >
        Tạo lại khoá
      </button>
      <ShowKey state={state} />
    </form>
  );
}
