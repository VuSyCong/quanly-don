"use client";

import { useActionState } from "react";
import { createUser, resetPassword } from "./actions";

export function CreateUserForm({ allowAdminRoles }: { allowAdminRoles: boolean }) {
  const [state, action, pending] = useActionState(createUser, undefined);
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
        Vai trò
        <select name="role" defaultValue="SELLER">
          <option value="SELLER">Seller</option>
          <option value="FULFILL">Fulfill</option>
          <option value="DESIGNER">Designer (chỉ làm design, không thấy địa chỉ/tiền)</option>
          {allowAdminRoles && <option value="SUBADMIN">Admin phụ</option>}
          {allowAdminRoles && <option value="ADMIN">Admin</option>}
        </select>
      </label>
      <label>
        Mật khẩu tạm (ít nhất 10 ký tự)
        <input name="password" minLength={10} required />
      </label>
      {state?.error && <div className="notice bad">{state.error}</div>}
      {state?.ok && <div className="notice good">{state.ok}</div>}
      <button className="btn" disabled={pending}>
        Tạo người dùng
      </button>
    </form>
  );
}

export function ResetPasswordForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(resetPassword, undefined);
  return (
    <form action={action} className="row">
      <input type="hidden" name="id" value={id} />
      <input name="password" placeholder="Mật khẩu mới" minLength={10} style={{ width: 160 }} />
      <button className="btn small secondary" disabled={pending}>
        Đặt lại
      </button>
      {state?.error && <span className="badge bad">{state.error}</span>}
      {state?.ok && <span className="badge good">{state.ok}</span>}
    </form>
  );
}
