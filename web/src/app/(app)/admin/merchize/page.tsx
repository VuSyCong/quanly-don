import { requireUser } from "@/lib/auth";
import { getMerchizeSettings } from "@/lib/settings";
import { SyncNowButton } from "../printify/forms";
import { MerchizeForm } from "./forms";
import { ConnError, ConnTabs } from "@/components/ConnTabs";

export default async function MerchizePage() {
  await requireUser(["ADMIN"]);
  const s = await getMerchizeSettings();
  return (
    <>
      <ConnTabs active="merchize" />
      <header>
        <h1>Kết nối Merchize</h1>
        <p className="muted">
          Dùng cho <strong>đơn AU</strong>. Vào Merchize → Integrations → API, copy <strong>Base URL</strong> và <strong>API key</strong> (tab “API key”, không
          dùng Access token vì token hết hạn sau 30 ngày). Key được mã hoá trước khi lưu. Sau đó vào <strong>Loại phôi → Thêm phôi Merchize</strong>.
        </p>
      </header>
      <ConnError active="merchize" />
      <div className="notice">
        Store Merchize đang bật <strong>Auto fulfillment</strong>: đi đơn là Merchize đưa vào sản xuất ngay, gần như không kịp sửa / huỷ. Giá vốn, trạng
        thái và tracking web tự lấy về khi đồng bộ (hoặc bấm Làm mới).
      </div>
      <div className="grid2">
        <section className="card">
          <h2>Thông tin kết nối</h2>
          <MerchizeForm baseUrl={s.baseUrl} last4={s.apiKeyLast4} />
        </section>
        <section className="card">
          <h2>Đồng bộ</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Đơn Merchize được làm mới cùng lúc với Printify theo các giờ đặt ở trang Kết nối Printify.
          </p>
          <SyncNowButton />
        </section>
      </div>
    </>
  );
}
