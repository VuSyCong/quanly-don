"use client";

import { useActionState } from "react";
import { useActionToast } from "@/components/Toast";
import { adminDisable2fa, changeRole, createUser, deleteUser, resetPassword } from "./actions";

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

const ROLE_OPTS: [string, string][] = [
  ["ADMIN", "Admin"],
  ["SUBADMIN", "Admin phụ"],
  ["SELLER", "Seller"],
  ["FULFILL", "Fulfill"],
  ["DESIGNER", "Designer"],
];

/** Ô đổi vai trò: chọn vai trò mới rồi bấm Đổi (có hỏi xác nhận). */
export function RoleForm({ userId, name, role, allowAdminRoles }: { userId: string; name: string; role: string; allowAdminRoles: boolean }) {
  const [state, action, pending] = useActionState(changeRole, undefined);
  useActionToast(state);
  const opts = ROLE_OPTS.filter(([v]) => allowAdminRoles || !["ADMIN", "SUBADMIN"].includes(v) || v === role);
  return (
    <form
      action={action}
      className="row"
      style={{ gap: 6, flexWrap: "nowrap" }}
      onSubmit={(e) => {
        const sel = (e.currentTarget.elements.namedItem("role") as HTMLSelectElement).value;
        if (sel === role) return e.preventDefault();
        const label = ROLE_OPTS.find(([v]) => v === sel)?.[1];
        if (!window.confirm(`Đổi vai trò của ${name} sang ${label}? Quyền mới có hiệu lực ngay.`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="userId" value={userId} />
      <select name="role" defaultValue={role} style={{ height: 32, width: "auto" }} aria-label={`Vai trò của ${name}`}>
        {opts.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
      <button className="btn small secondary" disabled={pending}>
        Đổi
      </button>
      {state?.error && <span className="badge bad" style={{ whiteSpace: "normal" }}>{state.error}</span>}
    </form>
  );
}

export function DeleteUserButton({ id, name }: { id: string; name: string }) {
  const [state, action, pending] = useActionState(deleteUser, undefined);
  useActionToast(state);
  return (
    <form
      action={action}
      style={{ marginTop: 6 }}
      onSubmit={(e) => {
        if (!window.confirm(`Xoá hẳn tài khoản ${name}? Không khôi phục được. Lịch sử việc họ đã làm vẫn giữ.`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button className="btn small danger" disabled={pending}>
        {pending ? "Đang xoá…" : "Xoá"}
      </button>
      {state?.error && <div className="badge bad" style={{ whiteSpace: "normal", marginTop: 4 }}>{state.error}</div>}
    </form>
  );
}

export function Disable2faButton({ id, name }: { id: string; name: string }) {
  const [state, action, pending] = useActionState(adminDisable2fa, undefined);
  useActionToast(state);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm(`Tắt xác minh 2 bước của ${name}? Dùng khi họ mất điện thoại. Họ sẽ đăng nhập lại bằng mật khẩu rồi tự bật lại.`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button className="linkbtn" disabled={pending} style={{ fontSize: 12 }}>
        Tắt 2FA
      </button>
    </form>
  );
}
