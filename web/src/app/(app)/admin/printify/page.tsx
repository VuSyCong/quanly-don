import { requireUser } from "@/lib/auth";
import { getPrintifySettings } from "@/lib/settings";
import { shops, type PShop } from "@/lib/printify";
import { saveShop } from "./actions";
import { SyncNowButton, SyncTimesForm, TokenForm } from "./forms";
import { ConnError, ConnTabs } from "@/components/ConnTabs";

export default async function PrintifyPage() {
  await requireUser(["ADMIN"]);
  const s = await getPrintifySettings();
  let list: PShop[] = [];
  let err = "";
  if (s.token) {
    try {
      list = await shops();
    } catch (e) {
      err = (e as Error).message;
    }
  }
  return (
    <>
      <ConnTabs active="printify" />
      <header>
        <h1>Kết nối Printify</h1>
        <p className="muted">
          Tạo API key trong Printify: My account → Connections → API → Generate (chọn quyền orders, catalog, uploads, shops). Key được
          mã hoá trước khi lưu, không ai xem lại được.
        </p>
      </header>
      <ConnError active="printify" />
      <div className="notice warn">
        Để đơn đứng ở <strong>On hold</strong> sau khi đi, shop Printify phải để duyệt đơn <strong>Manual</strong> (Printify → Store
        settings → Order approval). Nếu để tự động, Printify sẽ tự gửi sản xuất sau 24 giờ.
      </div>
      <div className="grid2">
        <section className="card">
          <h2>API key</h2>
          <TokenForm last4={s.tokenLast4} />
        </section>
        <section className="card">
          <h2>Shop</h2>
          {!s.token ? (
            <p className="muted">Nhập API key trước.</p>
          ) : err ? (
            <div className="notice bad">{err}</div>
          ) : (
            <form action={saveShop} className="form">
              <label>
                Shop dùng để đi đơn
                <select name="shop" defaultValue={s.shopId ? `${s.shopId}|${s.shopTitle ?? ""}` : ""}>
                  <option value="" disabled>
                    Chọn shop
                  </option>
                  {list.map((x) => (
                    <option key={x.id} value={`${x.id}|${x.title}`}>
                      {x.title} ({x.sales_channel})
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn secondary">Lưu shop</button>
              {s.shopId && <p className="muted">Đang dùng: {s.shopTitle} (#{s.shopId})</p>}
            </form>
          )}
        </section>
        <section className="card">
          <h2>Đồng bộ trạng thái và tracking</h2>
          <div className="form">
            <SyncTimesForm times={s.syncTimes ?? []} />
            <SyncNowButton />
            {s.lastSyncAt && (
              <p className="muted">
                Lần gần nhất: {new Date(s.lastSyncAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} · {s.lastSyncResult}
              </p>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
