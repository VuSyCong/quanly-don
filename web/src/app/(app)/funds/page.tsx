import { requireUser } from "@/lib/auth";
import { FUNDS_STALE_DAYS, fundsRows, isDaily, payoutRemindMin } from "@/lib/funds";
import FundsTable from "./FundsTable";
import { saveRemindMin } from "./actions";

export const metadata = { title: "Tiền eBay" };

const usd = (n: number | null) => (n == null ? "—" : `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const sum = (xs: (number | null)[]) => xs.reduce<number>((s, x) => s + (x ?? 0), 0);

export default async function FundsPage() {
  const me = await requireUser(["ADMIN", "SUBADMIN"]);
  const [rows, min] = await Promise.all([fundsRows(null), payoutRemindMin()]);
  const has = rows.filter((r) => r.updatedAt);
  const remind = rows.filter((r) => r.remind);
  const avail = sum(has.map((r) => r.available));

  return (
    <>
      <header>
        <h1>Tiền eBay</h1>
        <p className="muted">
          Số từ trang Payments → Summary của eBay. Mở trang đó trên trình duyệt của từng acc (ebay.com hoặc ebay.com.au), tiện ích 0.6.1 sẽ tự gửi số về.
        </p>
      </header>

      <div className="kpis">
        <div className="kpi">
          <div className="lbl">Tổng tiền</div>
          <div className="val">{usd(sum(has.map((r) => r.total)))}</div>
          <div className="sub">
            {has.length}/{rows.length} acc có số
          </div>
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
          <div className={`val ${avail < 0 ? "neg" : "pos"}`}>{usd(avail)}</div>
        </div>
      </div>

      {remind.length > 0 && (
        <div className="notice warn">
          <b>
            {remind.length} acc có trên ${min} có thể rút nhưng payout chưa để Daily:
          </b>{" "}
          {remind.slice(0, 6).map((r) => r.name).join(", ")}
          {remind.length > 6 ? ` và ${remind.length - 6} acc khác` : ""}. Bấm lọc “Cần nhắc payout” để xem hết. Seller của các acc này đã được nhắc trong Việc cần làm.
        </div>
      )}

      <FundsTable
        rows={rows.map((r) => ({
          id: r.id,
          name: r.name,
          seller: r.sellerName ?? "Chưa gán seller",
          total: r.total,
          available: r.available,
          processing: r.processing,
          onHold: r.onHold,
          schedule: r.schedule,
          updatedAt: r.updatedAt ? r.updatedAt.toISOString() : null,
          stale: r.stale,
          remind: r.remind,
          daily: isDaily(r.schedule),
        }))}
      />
      <p className="muted small">
        Số cũ hơn {FUNDS_STALE_DAYS} ngày ghi “Cũ”: nhờ seller mở lại trang Payments → Summary. “Tiền sắp về” = acc để payout Daily và có tiền có thể rút, eBay sẽ tự chuyển về ngân hàng.
      </p>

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
