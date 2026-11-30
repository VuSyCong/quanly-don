import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireUser, isAdminLike } from "@/lib/auth";
import { designCostRows, nonUsdCount, orderCountRows, presetRange, reshipCostRows, revenueRows, type Filter } from "@/lib/revenue";
import { DailyChart } from "./DailyChart";
import { OrdersChart } from "./OrdersChart";

const usd = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");

const PRESETS = [
  ["today", "Hôm nay"],
  ["yesterday", "Hôm qua"],
  ["7d", "7 ngày"],
  ["30d", "30 ngày"],
  ["month", "Tháng này"],
  ["lastmonth", "Tháng trước"],
] as const;

type Agg = { orders: number; cancelled: number; items: number; gross: number; earnings: number; supplier: number; design: number; reship: number; noCost: number };
const zero = (): Agg => ({ orders: 0, cancelled: 0, items: 0, gross: 0, earnings: 0, supplier: 0, design: 0, reship: 0, noCost: 0 });
const profit = (a: Agg) => a.earnings - a.supplier - a.design - a.reship;

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string; seller?: string; acc?: string }>;
}) {
  const user = await requireUser(["ADMIN", "SUBADMIN", "SELLER"]);
  const admin = isAdminLike(user.role);
  const sp = await searchParams;
  const r = presetRange(sp.range, sp.from, sp.to);

  const accounts = await db
    .select({ id: schema.ebayAccounts.id, name: schema.ebayAccounts.name, sellerId: schema.ebayAccounts.sellerId })
    .from(schema.ebayAccounts)
    .where(admin ? undefined : eq(schema.ebayAccounts.sellerId, user.id))
    .orderBy(asc(schema.ebayAccounts.name));
  const sellers = admin
    ? await db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(eq(schema.users.role, "SELLER")).orderBy(asc(schema.users.name))
    : [];
  const sellerName = new Map(sellers.map((s) => [s.id, s.name]));
  const accName = new Map(accounts.map((a) => [a.id, a.name]));

  let accountIds: string[] | null = admin ? null : accounts.map((a) => a.id);
  if (admin && sp.seller) accountIds = accounts.filter((a) => a.sellerId === sp.seller).map((a) => a.id);
  if (sp.acc && accounts.some((a) => a.id === sp.acc)) accountIds = [sp.acc];
  const f: Filter = { from: r.from, to: r.to, accountIds };
  const qsBase = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ seller: sp.seller, acc: sp.acc, ...extra })) if (v) p.set(k, v);
    return `/dashboard?${p}`;
  };

  // Số đơn theo ngày × acc (mọi loại tiền) — biểu đồ số đơn, và toàn bộ trang "Thống kê đơn" của seller
  const counts = await orderCountRows(f);
  const dayList: string[] = [];
  for (let t = Date.parse(r.from + "T00:00:00Z"); t <= Date.parse(r.to + "T00:00:00Z"); t += 86400_000) dayList.push(new Date(t).toISOString().slice(0, 10));
  const dayIdx = new Map(dayList.map((d, i) => [d, i]));
  const totalLine = dayList.map(() => 0);
  const accLines = new Map<string, number[]>();
  const accCount = new Map<string, { orders: number; cancelled: number; items: number }>();
  const cnt = { orders: 0, cancelled: 0, items: 0 };
  for (const c of counts) {
    const i = dayIdx.get(c.day);
    if (i !== undefined) {
      totalLine[i] += c.orders;
      (accLines.get(c.accountId) ?? accLines.set(c.accountId, dayList.map(() => 0)).get(c.accountId)!)[i] += c.orders;
    }
    const a = accCount.get(c.accountId) ?? accCount.set(c.accountId, { orders: 0, cancelled: 0, items: 0 }).get(c.accountId)!;
    for (const x of [a, cnt]) {
      x.orders += c.orders;
      x.cancelled += c.cancelled;
      x.items += c.items;
    }
  }
  const chartAccounts = [...accLines.entries()]
    .map(([id, values]) => ({ id, name: accName.get(id) ?? id, values, sum: values.reduce((a, b) => a + b, 0) }))
    .sort((a, b) => b.sum - a.sum)
    .map(({ id, name, values }) => ({ id, name, values }));
  const ordersChart = (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>Số đơn theo ngày</h2>
      <OrdersChart days={dayList} total={totalLine} accounts={chartAccounts} />
    </section>
  );
  const filterForm = (
      <form className="row" method="get">
        <input type="hidden" name="range" value="custom" />
        <input type="date" name="from" defaultValue={r.from} />
        <span className="muted">→</span>
        <input type="date" name="to" defaultValue={r.to} />
        {admin && (
          <select name="seller" defaultValue={sp.seller ?? ""}>
            <option value="">Tất cả seller</option>
            {sellers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
        <select name="acc" defaultValue={sp.acc ?? ""}>
          <option value="">Tất cả acc</option>
          {accounts
            .filter((a) => !sp.seller || a.sellerId === sp.seller)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
        </select>
        <button className="btn secondary">Xem</button>
      </form>
  );
  const presetTabs = (
      <nav className="tabs">
        {PRESETS.map(([k, t]) => (
          <Link key={k} href={qsBase({ range: k })} className={r.preset === k ? "on" : ""}>
            {t}
          </Link>
        ))}
      </nav>
  );
  const rangeText = `Từ ${r.from.split("-").reverse().join("/")} đến ${r.to.split("-").reverse().join("/")} theo ngày bán (giờ Việt Nam).`;

  // Seller: chỉ xem số đơn, không xem tiền tổng hợp
  if (!admin)
    return (
      <>
        <header>
          <h1>Thống kê đơn</h1>
          <p className="muted">{rangeText}</p>
        </header>
        {presetTabs}
        {filterForm}
        <div className="kpis">
          <div className="kpi">
            <div className="lbl">Tổng đơn</div>
            <div className="val">{cnt.orders}</div>
            <div className="sub">
              {cnt.items} sản phẩm{cnt.cancelled ? ` · ${cnt.cancelled} đơn huỷ` : ""}
            </div>
          </div>
        </div>
        {ordersChart}
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Theo acc</h2>
          {accCount.size ? (
            <table className="table">
              <thead>
                <tr>
                  <th>Acc eBay</th>
                  <th className="num">Đơn</th>
                  <th className="num">Huỷ</th>
                  <th className="num">Sản phẩm</th>
                </tr>
              </thead>
              <tbody>
                {[...accCount.entries()]
                  .sort((a, b) => b[1].orders - a[1].orders)
                  .map(([k, a]) => (
                    <tr key={k}>
                      <td>{accName.get(k) ?? k}</td>
                      <td className="num">{a.orders}</td>
                      <td className="num">{a.cancelled || "—"}</td>
                      <td className="num">{a.items}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">Chưa có đơn trong khoảng này.</p>
          )}
        </section>
      </>
    );

  const [rows, dcost, nonUsd, rcost] = await Promise.all([revenueRows(f), designCostRows(f), nonUsdCount(f), reshipCostRows(f)]);

  const total = zero();
  const byAcc = new Map<string, Agg>();
  const byDay = new Map<string, Agg>();
  const get = (m: Map<string, Agg>, k: string) => m.get(k) ?? m.set(k, zero()).get(k)!;
  for (const x of rows) {
    for (const a of [total, get(byAcc, x.accountId), get(byDay, x.day)]) {
      a.orders += x.orders;
      a.cancelled += x.cancelled;
      a.items += x.items;
      a.gross += x.gross;
      a.earnings += x.earnings;
      a.supplier += x.supplierCost;
      a.noCost += x.noCost;
    }
  }
  let reshipN = 0;
  for (const r of rcost) {
    reshipN += r.n;
    for (const a of [total, get(byAcc, r.accountId), get(byDay, r.day)]) a.reship += r.amount;
  }
  let designN = 0;
  for (const d of dcost) {
    designN += d.n;
    for (const a of [total, get(byAcc, d.accountId ?? "—"), get(byDay, d.day)]) a.design += d.amount;
  }
  // Đủ các ngày trong khoảng để biểu đồ không bị nhảy cóc
  const days: { day: string; earnings: number; profit: number; orders: number }[] = [];
  for (let t = Date.parse(r.from + "T00:00:00Z"); t <= Date.parse(r.to + "T00:00:00Z"); t += 86400_000) {
    const k = new Date(t).toISOString().slice(0, 10);
    const a = byDay.get(k) ?? zero();
    days.push({ day: k, earnings: Math.round(a.earnings * 100) / 100, profit: Math.round(profit(a) * 100) / 100, orders: a.orders - a.cancelled });
  }
  const bySeller = new Map<string, Agg>();
  if (admin)
    for (const [acc, a] of byAcc) {
      const sid = accounts.find((x) => x.id === acc)?.sellerId ?? "—";
      const s = get(bySeller, sid);
      for (const k of Object.keys(a) as (keyof Agg)[]) s[k] += a[k];
    }

  const tableRows = (m: Map<string, Agg>, label: (k: string) => string) =>
    [...m.entries()]
      .sort((a, b) => b[1].earnings - a[1].earnings)
      .map(([k, a]) => (
        <tr key={k}>
          <td>{label(k)}</td>
          <td className="num">{a.orders - a.cancelled}</td>
          <td className="num">{a.earnings ? usd(a.earnings) : "—"}</td>
          <td className="num">{a.supplier ? usd(a.supplier) : "—"}</td>
          <td className="num">{a.design ? usd(a.design) : "—"}</td>
          <td className="num">{a.reship ? usd(a.reship) : "—"}</td>
          <td className="num muted">—</td>
          <td className={`num ${profit(a) < 0 ? "neg" : ""}`}>
            <b>{usd(profit(a))}</b>
          </td>
          <td className="num">{pct(profit(a), a.earnings)}</td>
        </tr>
      ));
  const head = (first: string) => (
    <thead>
      <tr>
        <th>{first}</th>
        <th className="num">Đơn</th>
        <th className="num">Doanh thu</th>
        <th className="num">Giá vốn supplier</th>
        <th className="num">Phí design</th>
        <th className="num">Đi lại</th>
        <th className="num">Phí ads</th>
        <th className="num">Lợi nhuận</th>
        <th className="num">Biên LN</th>
      </tr>
    </thead>
  );
  const p = profit(total);

  return (
    <>
      <header>
        <h1>Doanh thu</h1>
        <p className="muted">
          Từ {r.from.split("-").reverse().join("/")} đến {r.to.split("-").reverse().join("/")} theo ngày bán (giờ Việt Nam), chỉ tính đơn USD.
        </p>
      </header>

      {presetTabs}
      {filterForm}

      <div className="kpis">
        <div className="kpi">
          <div className="lbl">Đơn</div>
          <div className="val">{total.orders - total.cancelled}</div>
          <div className="sub">
            {total.items} sản phẩm{total.cancelled ? ` · ${total.cancelled} đơn huỷ` : ""}
          </div>
        </div>
        <div className="kpi">
          <div className="lbl">Doanh thu (earnings)</div>
          <div className="val">{usd(total.earnings)}</div>
          <div className="sub">Tổng khách trả {usd(total.gross)}</div>
        </div>
        <div className="kpi">
          <div className="lbl">Giá vốn supplier</div>
          <div className="val">{usd(total.supplier)}</div>
          <div className="sub">{total.noCost ? `${total.noCost} đơn chưa có giá vốn` : "Đủ giá vốn"}</div>
        </div>
        <div className="kpi">
          <div className="lbl">Phí design</div>
          <div className="val">{usd(total.design)}</div>
          <div className="sub">{designN} yêu cầu PinkDesign</div>
        </div>
        <div className="kpi">
          <div className="lbl">Chi phí đi lại / đi thêm</div>
          <div className="val">{usd(total.reship)}</div>
          <div className="sub">{reshipN} lần đi</div>
        </div>
        <div className="kpi empty">
          <div className="lbl">Phí quảng cáo</div>
          <div className="val">—</div>
          <div className="sub">Chưa có dữ liệu, thêm sau</div>
        </div>
        <div className="kpi">
          <div className="lbl">Lợi nhuận tạm tính</div>
          <div className={`val ${p < 0 ? "neg" : ""}`}>{usd(p)}</div>
          <div className="sub">Biên {pct(p, total.earnings)}</div>
        </div>
      </div>

      {total.noCost > 0 && (
        <div className="notice">
          {total.noCost} đơn chưa đi đơn / chưa có giá vốn từ supplier nên lợi nhuận đang tính cao hơn thực tế. Giá vốn cập nhật khi đồng bộ supplier.
        </div>
      )}
      {nonUsd > 0 && <div className="notice">{nonUsd} đơn không phải USD không được tính.</div>}

      {ordersChart}

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Doanh thu theo ngày</h2>
        <DailyChart days={days} />
      </section>

      {admin && bySeller.size > 0 && (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Theo seller</h2>
          <table className="table">
            {head("Seller")}
            <tbody>{tableRows(bySeller, (k) => sellerName.get(k) ?? "Design thư viện (chưa gắn seller)")}</tbody>
          </table>
        </section>
      )}

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Theo acc</h2>
        {byAcc.size ? (
          <table className="table">
            {head("Acc eBay")}
            <tbody>{tableRows(byAcc, (k) => accName.get(k) ?? "Design thư viện (chưa gắn acc)")}</tbody>
          </table>
        ) : (
          <p className="muted">Chưa có đơn trong khoảng này.</p>
        )}
      </section>
      <p className="muted">
        Doanh thu = Order earnings eBay (đã trừ phí eBay). Giá vốn = sản xuất + ship + thuế supplier báo. Phí design tính theo ngày gửi yêu cầu. Chi phí đi lại tính theo ngày tạo đơn đi lại. Phí quảng cáo
        sẽ thêm khi có dữ liệu.
      </p>
    </>
  );
}
