import { requireUser } from "@/lib/auth";
import { getMangoSettings } from "@/lib/settings";
import { productionLines, type MangoLine } from "@/lib/mango";
import { SyncNowButton } from "../printify/forms";
import { MangoTokenForm, MangoWebhookButton } from "./forms";
import { ConnError, ConnTabs } from "@/components/ConnTabs";

export default async function MangoPage() {
  await requireUser(["ADMIN"]);
  const s = await getMangoSettings();
  let lines: MangoLine[] = [];
  let err = "";
  if (s.token) {
    try {
      lines = await productionLines();
    } catch (e) {
      err = (e as Error).message;
    }
  }
  return (
    <>
      <ConnTabs active="mango" />
      <header>
        <h1>Kết nối Mango</h1>
        <p className="muted">
          Lấy API key tại mangoteeprints.com/api-keys. Key được mã hoá trước khi lưu. Sau khi kết nối, vào <strong>Loại phôi → Thêm phôi Mango</strong> để
          chọn sản phẩm và dây chuyền sản xuất.
        </p>
      </header>
      <ConnError active="mango" />
      <div className="notice warn">
        Mango đi đơn theo SKU và <strong>in file đúng như file bạn gửi</strong> (không chỉnh vị trí như Printify), nên file design cần đúng khổ in của
        Mango. Đơn mới tạo ở trạng thái <strong>new_order</strong> (chờ thanh toán) — hãy kiểm tra bên Mango đơn có tự trừ tiền / tự sản xuất không.
      </div>
      <div className="grid2">
        <section className="card">
          <h2>API key</h2>
          <MangoTokenForm last4={s.tokenLast4} />
        </section>
        <section className="card">
          <h2>Webhook (tracking về ngay)</h2>
          {s.token ? (
            <>
              <p className="muted" style={{ marginTop: 0 }}>
                Bấm để web tự đăng ký với Mango, không cần điền gì bên Mango. {s.webhookSecret ? "Đã đăng ký." : "Chưa đăng ký."}
              </p>
              <MangoWebhookButton registered={!!s.webhookSecret} />
            </>
          ) : (
            <p className="muted">Nhập API key trước.</p>
          )}
          <div style={{ marginTop: 12 }}>
            <SyncNowButton />
          </div>
        </section>
        <section className="card">
          <h2>Dây chuyền sản xuất</h2>
          {!s.token ? (
            <p className="muted">Nhập API key trước.</p>
          ) : err ? (
            <div className="notice bad">{err}</div>
          ) : (
            <table>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <strong>{l.name}</strong>
                      <div className="muted small">{l.description}</div>
                    </td>
                    <td className="muted small">
                      Kho: {l.supported_facilities.join(", ")}
                      <br />
                      Ship: {l.supported_shipping_methods.join(", ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </>
  );
}
