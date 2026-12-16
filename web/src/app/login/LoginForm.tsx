"use client";

import { useActionState, useState } from "react";
import { cancel2fa, login, verifyCode } from "./actions";

export default function LoginForm({ pendingEmail }: { pendingEmail?: string }) {
  const [state, action, pending] = useActionState(login, undefined);
  if (pendingEmail || state?.step === "code") return <CodeForm email={state?.email ?? pendingEmail ?? ""} />;
  return (
    <form action={action} className="form">
      <label>
        Email
        <input name="email" type="email" autoComplete="username" required />
      </label>
      <label>
        Mật khẩu
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {state?.error && <div className="notice bad">{state.error}</div>}
      <button className="btn" disabled={pending}>
        {pending ? "Đang đăng nhập…" : "Đăng nhập"}
      </button>
    </form>
  );
}

function CodeForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState(verifyCode, undefined);
  const [backup, setBackup] = useState(false);
  return (
    <div className="form">
      <div className="notice info">
        <b>Xác minh 2 bước</b>
        <div className="muted">
          {backup
            ? "Nhập một mã dự phòng (dạng xxxx-xxxx). Mỗi mã chỉ dùng được 1 lần."
            : "Mở ứng dụng xác thực trên điện thoại (Google Authenticator…) và nhập mã 6 số của EcomOps."}
          {email && <> Tài khoản: {email}</>}
        </div>
      </div>
      <form action={action} className="form" key={backup ? "b" : "t"}>
        <input type="hidden" name="mode" value={backup ? "backup" : "totp"} />
        <label>
          {backup ? "Mã dự phòng" : "Mã xác minh"}
          <input
            name="code"
            className="otpin"
            autoFocus
            required
            autoComplete="one-time-code"
            inputMode={backup ? "text" : "numeric"}
            pattern={backup ? undefined : "[0-9 ]{6,7}"}
            maxLength={backup ? 12 : 7}
            placeholder={backup ? "xxxx-xxxx" : "123456"}
          />
        </label>
        <label className="check">
          <input type="checkbox" name="remember" /> Nhớ máy này 30 ngày (không hỏi mã nữa)
        </label>
        {state?.error && <div className="notice bad">{state.error}</div>}
        <button className="btn" disabled={pending}>
          {pending ? "Đang kiểm tra…" : "Xác minh"}
        </button>
      </form>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <button type="button" className="linkbtn" onClick={() => setBackup(!backup)}>
          {backup ? "Dùng mã trên điện thoại" : "Dùng mã dự phòng"}
        </button>
        <form action={cancel2fa}>
          <button className="linkbtn">Đăng nhập tài khoản khác</button>
        </form>
      </div>
    </div>
  );
}
