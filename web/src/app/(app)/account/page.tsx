import QRCode from "qrcode";
import { requireUser } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/format";
import { decrypt } from "@/lib/settings";
import { otpauthUrl } from "@/lib/totp";
import { twofaRequired } from "@/lib/twofa";
import { PasswordForm, SignOutOthers, TwoFaCard } from "./forms";

export const metadata = { title: "Tài khoản của tôi" };

export default async function AccountPage() {
  const me = await requireUser();
  const required = await twofaRequired(me.role);
  const secret = !me.totpEnabled && me.totpSecret ? decrypt(me.totpSecret) : null;
  const qrSvg = secret ? await QRCode.toString(otpauthUrl(secret, me.email), { type: "svg", margin: 0, errorCorrectionLevel: "M" }) : null;

  return (
    <>
      <header>
        <h1>Tài khoản của tôi</h1>
        <p className="muted">
          {me.name} · {me.email} · {ROLE_LABEL[me.role]}
        </p>
      </header>

      {required && !me.totpEnabled && (
        <div className="notice warn">
          <b>Cần bật xác minh 2 bước.</b> Admin yêu cầu tài khoản {ROLE_LABEL[me.role].toLowerCase()} phải bật xác minh 2 bước. Bật xong mới dùng được các trang khác.
        </div>
      )}

      <div className="acctgrid">
        <section className="card">
          <h2>Xác minh 2 bước</h2>
          <TwoFaCard
            enabled={me.totpEnabled}
            qrSvg={qrSvg}
            secret={secret}
            backupLeft={me.totpBackup?.length ?? 0}
            required={required}
          />
        </section>

        <section className="card">
          <h2>Đổi mật khẩu</h2>
          <PasswordForm />
        </section>

        <section className="card">
          <h2>Máy đang đăng nhập</h2>
          <p className="muted">
            Nghi bị lộ mật khẩu hoặc làm mất máy đã “nhớ 30 ngày”? Bấm nút dưới: mọi máy khác bị đăng xuất, máy đã nhớ phải nhập lại mã.
          </p>
          <SignOutOthers />
        </section>
      </div>
    </>
  );
}
