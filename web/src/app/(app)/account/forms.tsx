"use client";

import { useActionState, useState } from "react";
import { cancel2faSetup, changeMyPassword, confirm2fa, disable2fa, regenBackupCodes, signOutOthers, start2fa } from "./actions";

export function PasswordForm() {
  const [state, action, pending] = useActionState(changeMyPassword, undefined);
  return (
    <form action={action} className="form" key={state?.ok ? "done" : "f"}>
      <label>
        Mật khẩu hiện tại
        <input name="current" type="password" autoComplete="current-password" required />
      </label>
      <label>
        Mật khẩu mới (ít nhất 10 ký tự)
        <input name="next" type="password" autoComplete="new-password" minLength={10} required />
      </label>
      <label>
        Nhập lại mật khẩu mới
        <input name="confirm" type="password" autoComplete="new-password" minLength={10} required />
      </label>
      {state?.error && <div className="notice bad">{state.error}</div>}
      {state?.ok && <div className="notice good">{state.ok}</div>}
      <button className="btn" disabled={pending}>
        {pending ? "Đang lưu…" : "Đổi mật khẩu"}
      </button>
    </form>
  );
}

function Codes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  return (
    <div className="notice warn">
      <b>10 mã dự phòng: lưu lại ngay, chỉ hiện 1 lần</b>
      <p style={{ margin: "6px 0 10px" }}>
        Dùng khi mất hoặc đổi điện thoại. Mỗi mã dùng được 1 lần. Cất ở nơi an toàn (giấy, trình quản lý mật khẩu), đừng gửi qua chat.
      </p>
      <div className="codes">
        {codes.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <button
          type="button"
          className="btn small secondary"
          onClick={() => navigator.clipboard?.writeText(text).then(() => setCopied(true))}
        >
          {copied ? "Đã chép" : "Chép các mã"}
        </button>
        <a className="btn small secondary" download="ecomops-ma-du-phong.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent("Mã dự phòng EcomOps (mỗi mã dùng 1 lần)\n\n" + text + "\n")}`}>
          Tải file .txt
        </a>
      </div>
    </div>
  );
}

export function TwoFaCard({
  enabled,
  qrSvg,
  secret,
  backupLeft,
  required,
}: {
  enabled: boolean;
  qrSvg: string | null;
  secret: string | null;
  backupLeft: number;
  required: boolean;
}) {
  const [cState, confirmAction, cPending] = useActionState(confirm2fa, undefined);
  const [rState, regenAction, rPending] = useActionState(regenBackupCodes, undefined);
  const [dState, disableAction, dPending] = useActionState(disable2fa, undefined);
  const [showDisable, setShowDisable] = useState(false);
  const [showRegen, setShowRegen] = useState(false);
  const codes = rState?.codes ?? cState?.codes;

  if (enabled)
    return (
      <>
        <div className="row">
          <span className="badge good">Đang bật</span>
          <span className="muted">Còn {backupLeft} mã dự phòng chưa dùng</span>
        </div>
        {cState?.ok && <div className="notice good">{cState.ok} Các máy khác đã bị đăng xuất, lần sau đăng nhập sẽ hỏi mã.</div>}
        {codes && <Codes codes={codes} />}
        {backupLeft <= 3 && !codes && <div className="notice warn">Sắp hết mã dự phòng, nên tạo mã mới.</div>}

        <div className="row">
          <button type="button" className="btn small secondary" onClick={() => setShowRegen(!showRegen)}>
            Tạo mã dự phòng mới
          </button>
          {!required && (
            <button type="button" className="btn small secondary" onClick={() => setShowDisable(!showDisable)}>
              Tắt xác minh 2 bước
            </button>
          )}
        </div>
        {required && <p className="muted">Admin đang bắt buộc vai trò của bạn bật xác minh 2 bước nên không tắt được.</p>}

        {showRegen && (
          <form action={regenAction} className="form">
            <label>
              Mã 6 số trên điện thoại
              <input name="code" className="otpin" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required />
            </label>
            {rState?.error && <div className="notice bad">{rState.error}</div>}
            {rState?.ok && <div className="notice good">{rState.ok}</div>}
            <button className="btn small" disabled={rPending}>
              Tạo 10 mã mới
            </button>
          </form>
        )}
        {showDisable && !required && (
          <form action={disableAction} className="form">
            <label>
              Mật khẩu
              <input name="password" type="password" autoComplete="current-password" required />
            </label>
            <label>
              Mã 6 số trên điện thoại (hoặc mã dự phòng)
              <input name="code" autoComplete="one-time-code" maxLength={12} required />
            </label>
            {dState?.error && <div className="notice bad">{dState.error}</div>}
            <button className="btn small danger" disabled={dPending}>
              Tắt xác minh 2 bước
            </button>
          </form>
        )}
      </>
    );

  if (qrSvg && secret)
    return (
      <>
        <ol className="steps">
          <li>
            Cài ứng dụng <b>Google Authenticator</b> (hoặc Microsoft Authenticator, Authy) trên điện thoại.
          </li>
          <li>Trong ứng dụng bấm dấu <b>+</b> → <b>Quét mã QR</b> và quét mã dưới đây.</li>
          <li>Nhập mã 6 số ứng dụng hiện ra để hoàn tất.</li>
        </ol>
        <div className="qrbox">
          <div className="qr" dangerouslySetInnerHTML={{ __html: qrSvg }} />
          <div style={{ flex: 1, minWidth: 200 }} className="form">
            <div className="muted">Không quét được? Chọn “Nhập khoá thiết lập” trong ứng dụng và gõ khoá:</div>
            <div className="secret">{secret.replace(/(.{4})/g, "$1 ").trim()}</div>
            <form action={confirmAction} className="form">
              <label>
                Mã 6 số
                <input name="code" className="otpin" inputMode="numeric" autoComplete="one-time-code" maxLength={7} autoFocus required />
              </label>
              {cState?.error && <div className="notice bad">{cState.error}</div>}
              <button className="btn" disabled={cPending}>
                {cPending ? "Đang kiểm tra…" : "Xác nhận và bật"}
              </button>
            </form>
            <form action={cancel2faSetup}>
              <button className="linkbtn">Huỷ</button>
            </form>
          </div>
        </div>
      </>
    );

  return (
    <>
      {dState?.ok && <div className="notice good">{dState.ok}</div>}
      <div className="row">
        <span className="badge">Chưa bật</span>
      </div>
      <p className="muted">
        Khi bật, mỗi lần đăng nhập ở máy mới ngoài mật khẩu còn phải nhập mã 6 số trên điện thoại. Lộ mật khẩu người khác vẫn không vào được.
      </p>
      <form action={start2fa}>
        <button className="btn">Bật xác minh 2 bước</button>
      </form>
    </>
  );
}

export function SignOutOthers() {
  return (
    <form action={signOutOthers}>
      <button className="btn small secondary">Đăng xuất mọi máy khác & quên máy đã nhớ</button>
    </form>
  );
}
