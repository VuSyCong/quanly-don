import { requireUser } from "@/lib/auth";
import { FUNDS_STALE_DAYS, fundsRows, isDaily, payoutRemindMin } from "@/lib/funds";
import { timeAgo } from "@/lib/format";
import { saveRemindMin } from "./actions";

export const metadata = { title: "Tiền eBay" };

const usd = (n: number | null) => (n == null ? "—" : `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const sum = (xs: (number | null)[]) => xs.reduce<number>((s, x) => s + (x ?? 0), 0);

export default async function FundsPage() {
  const me = await requireUser(["ADMIN", "SUBADMIN"]);
  const [rows, min] = await Promise.all([fundsRows(null), payoutRemindMin()]);
  const has = rows.filter((r) => r.updatedAt);
  const remind = rows.filter((r) => r.remind);
  // Acc nhiều tiền có thể rút lên đầu, acc chưa có số xuống cuối
  const sorted = [...rows].sort((a, b) => Number(!!b.updatedAt) - Number(!!a.updatedAt) || (b.available ?? 0) - (a.available ?? 0));

  return (
    <>
      <header>
        <h1>Tiền eBay</h1>
        <p className="muted">
          Số từ trang Payments → Summary của eBay. Mở trang đó trên trình duyệt của từng acc (ebay.com hoặc ebay.com.au), tiện ích 0.6.1 sẽ tự gửi số về.
          {has.length < rows.length && ` ${rows.length - has.length}/${rows.length} acc chưa có số.`}
        </p>
      </header>

      <div className="kpis">
        <div className="kpi">
          <div className="lbl">Tổng tiền</div>
          <div className="val">{usd(sum(has.map((r) => r.total)))}</div>
          <div className="sub">{has.length} acc có số</div>
        </div>
        <div className="kpi">
          <div className="lbl">Đang hold</div>
          <div className="val hwarn">{usd(sum(has.map((r) => r.onHold)))}</div>
        </div>
        <div className="kpi">
          <div className="lbl">Đang xử lý</div>
          <div className="val">{usd(sum(has.map((r) => r.processing)))}</div>
        </div>
        <div className="kpi">
          <div className="lbl">Có thể rút</div>
          <div className="val pos">{usd(sum(has.map((r) => r.available)))}</div>
        </div>
      </div>

      {remind.length > 0 && (
        <div className="notice warn">
          <b>
            {remind.length} acc có trên ${min} có thể rút nhưng payout chưa để Daily:
          </b>{" "}
          {remind.map((r) => `${r.name} (${r.schedule || "chưa rõ lịch"})`).join(", ")}. Seller của các acc này đã được nhắc trong Việc cần làm.
        </div>
      )}

      <section className="card">
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Acc</th>
                <th className="num">Tổng</th>
                <th className="num">Hold</th>
                <th className="num">Xử lý</th>
                <th className="num">Có thể rút</th>
                <th>Payout</th>
                <th>Cập nhật</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name}</strong>
                    {r.sellerName && <div className="muted small">{r.sellerName}</div>}
                  </td>
                  <td className="num">{usd(r.total)}</td>
                  <td className="num">{usd(r.onHold)}</td>
                  <td className="num">{usd(r.processing)}</td>
                  <td className={`num ${r.available != null && r.available < 0 ? "neg" : r.remind ? "pos" : ""}`}>
                    <b>{usd(r.available)}</b>
                  </td>
                  <td>{r.schedule ? <span className={`badge ${isDaily(r.schedule) ? "good" : r.remind ? "warn" : ""}`}>{r.schedule}</span> : <span className="muted">—</span>}</td>
                  <td className="muted">
                    {r.updatedAt ? (
                      <>
                        {timeAgo(r.updatedAt)} {r.stale && <span className="badge warn">Cũ</span>}
                      </>
                    ) : (
                      <span className="badge">Chưa có số</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted small">
          Số cũ hơn {FUNDS_STALE_DAYS} ngày ghi “Cũ”: nhờ seller mở lại trang Payments → Summary. Có thể rút âm thường do hoàn tiền đơn huỷ.
        </p>
      </section>

      {me.role === "ADMIN" && (
        <section className="card">
          <h2>Nhắc chuyển payout sang Daily</h2>
          <form action={saveRemindMin} className="row">
            <label className="row" style={{ gap: 8 }}>
              Nhắc khi có thể rút trên $
              <input name="min" type="number" min={0} step={10} defaultValue={min} style={{ width: 110 }} />
              mà payout chưa để Daily
            </label>
            <button className="btn small secondary">Lưu</button>
          </form>
          <p className="muted small">Seller chỉ thấy dòng nhắc trong Việc cần làm (tên acc và lịch payout), không thấy số tiền.</p>
        </section>
      )}
    </>
  );
}
