"use client";

import { useActionState } from "react";
import { createFirstAdmin } from "./actions";

export default function SetupForm() {
  const [state, action, pending] = useActionState(createFirstAdmin, undefined);
  return (
    <form action={action} className="form">
      <label>
        Họ tên
        <input name="name" required />
      </label>
      <label>
        Email
        <input name="email" type="email" required />
      </label>
      <label>
        Mật khẩu (ít nhất 10 ký tự)
        <input name="password" type="password" minLength={10} required />
      </label>
      {state?.error && <div className="notice bad">{state.error}</div>}
      <button className="btn" disabled={pending}>
        Tạo admin
      </button>
    </form>
  );
}
