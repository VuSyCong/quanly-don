import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireUser, isAdminLike } from "@/lib/auth";
import { designCostRows, nonUsdCount, orderCountRows, presetRange, previousRange, refundRows, reshipCostRows, revenueRows, type Filter } from "@/lib/revenue";
import { DailyChart } from "./DailyChart";
import { MobileTodo } from "@/components/MobileTodo";
import { SellerTodoBox, TodoSummary } from "@/components/TodoSummary";
import { MobileChart } from "./MobileChart";
import { RangePill } from "./RangePill";
import { OrdersChart } from "./OrdersChart";
import { DashFilters } from "./DashFilters";
import { adsRows, sumAds } from "@/lib/ads";

const usd = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");

type Agg = { orders: number; cancelled: number; items: number; gross: number; earnings: number; supplier: number; design: number; reship: number; refund: number; noCost: number; ads: number; adSales: number };
const zero = (): Agg => ({ orders: 0, cancelled: 0, items: 0, gross: 0, earnings: 0, supplier: 0, design: 0, reship: 0, refund: 0, noCost: 0, ads: 0, adSales: 0 });
// Ads = Priority + Offsite (General đã trừ trong earnings)
const profit = (a: Agg) => a.earnings - a.supplier - a.design - a.reship - a.refund - a.ads;
const roasOf = (a: { ads: number; adSales: number }) => (a.ads > 0 ? (a.adSales / a.ads).toFixed(2) : "—");
const get = <T,>(m: Map<string, T>, k: string, make: () => T) => m.get(k) ?? m.set(k, make()).get(k)!;

/** Gom số liệu tiền theo tổng / acc / ngày cho một khoảng ngày. */
async function moneyAgg(f: Filter) {
  const [rows, dcost, nonUsd, rcost, ads, refunds] = await Promise.all([revenueRows(f), designCostRows(f), nonUsdCount(f), reshipCostRows(f), adsRows(f), refundRows(f)]);
  const total = zero();
  const byAcc = new Map<string, Agg>();
  const byDay = new Map<string, Agg>();
  for (const x of rows)
    for (const a of [total, get(byAcc, x.accountId, zero), get(byDay, x.day, zero)]) {
      a.orders += x.orders;
      a.cancelled += x.cancelled;
      a.items += x.items;
      a.gross += x.gross;
      a.earnings += x.earnings;
      a.supplier += x.supplierCost;
      a.noCost += x.noCost;
    }
  let reshipN = 0;
  for (const r of rcost) {
    reshipN += r.n;
    for (const a of [total, get(byAcc, r.accountId, zero), get(byDay, r.day, zero)]) a.reship += r.amount;
  }
  let refundN = 0;
  for (const r of refunds) {
    refundN += r.n;
    for (const a of [total, get(byAcc, r.accountId, zero), get(byDay, r.day, zero)]) a.refund += r.amount;
  }
  let designN = 0;
  for (const d of dcost) {
    designN += d.n;
    for (const a of [total, get(byAcc, d.accountId ?? "—", zero), get(byDay, d.day, zero)]) a.design += d.amount;
  }
  for (const x of ads)
    for (const a of [total, get(byAcc, x.accountId, zero), get(byDay, x.day, zero)]) {
      a.ads += x.priorityFee + x.offsiteFee;
      a.adSales += x.adSales;
    }
  const adsSum = sumAds(ads);
  return { total, byAcc, byDay, reshipN, refundN, designN, nonUsd, adsSum };
}

/** Số đơn (mọi loại tiền) theo tổng / acc / ngày. */
async function countAgg(f: Filter) {
  const counts = await orderCountRows(f);
  const byDay = new Map<string, number>();
  const byAcc = new Map<string, { orders: number; cancelled: number; items: number }>();
  const total = { orders: 0, cancelled: 0, items: 0 };
  for (const c of counts) {
    byDay.set(c.day, (byDay.get(c.day) ?? 0) + c.orders);
    for (const x of [total, get(byAcc, c.accountId, () => ({ orders: 0, cancelled: 0, items: 0 }))]) {
      x.orders += c.orders;
      x.cancelled += c.cancelled;
      x.items += c.items;
    }
  }
  return { total, byAcc, byDay };
}

/** Dòng tăng trưởng nhỏ dưới mỗi ô: ▲/▼ % so với kỳ trước. costUp = chỉ số chi phí (tăng là xấu). */
/** Nhãn tăng giảm ngắn cho điện thoại: "Mới", "▲ 12%", "▼ 5%". */
function DeltaPill({ cur, prev, costUp = false }: { cur: number; prev: number; costUp?: boolean }) {
  if (!prev && !cur) return null;
  if (!prev) return null; // kỳ trước chưa có số liệu: không so sánh
  const d = ((cur - prev) / Math.abs(prev)) * 100;
  if (Math.abs(d) < 0.5) return <span className="dpill flat">= kỳ trước</span>;
  const better = costUp ? d < 0 : d > 0;
  return (
    <span className={`dpill ${better ? "up" : "down"}`}>
      {d > 0 ? "▲" : "▼"} {Math.abs(d) >= 100 ? Math.round(Math.abs(d)) : Math.abs(d).toFixed(0)}%
    </span>
  );
}

function Delta({ cur, prev, label, costUp = false }: { cur: number; prev: number; label: string; costUp?: boolean }) {
  if (!prev && !cur) return <div className="delta flat">— so với {label}</div>;
  if (!prev) return null; // kỳ trước chưa có số liệu: không so sánh
  const d = ((cur - prev) / Math.abs(prev)) * 100;
  if (Math.abs(d) < 0.05) return <div className="delta flat">= {label}</div>;
  const better = costUp ? d < 0 : d > 0;
  return (
    <div className={`delta ${better ? "up" : "down"}`}>
      {d > 0 ? "▲" : "▼"} {Math.abs(d) >= 1000 ? Math.round(Math.abs(d)).toLocaleString("en-US") : Math.abs(d).toFixed(1)}% so với {label}
    </div>
  );
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string; seller?: string; acc?: string }>;
}) {
  const user = await requireUser(["ADMIN", "SUBADMIN", "SELLER"]);
  const admin = isAdminLike(user.role);
  const sp = await searchParams;
  const r = presetRange(sp.range, sp.from, sp.to);
  const prev = previousRange(r);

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
  // Ô "Tiền eBay đang hold" (admin) — theo acc đang lọc
  const funds = await (async () => {
    if (!admin) return { has: 0, hold: 0, avail: 0 };
    const { fundsRows } = await import("@/lib/funds");
    const fr = (await fundsRows(accountIds ?? null)).filter((r) => r.updatedAt);
    return { has: fr.length, hold: fr.reduce((s, r) => s + (r.onHold ?? 0), 0), avail: fr.reduce((s, r) => s + (r.available ?? 0), 0) };
  })();
  if (sp.acc && accounts.some((a) => a.id === sp.acc)) accountIds = [sp.acc];
  const f: Filter = { from: r.from, to: r.to, accountIds };
  const fPrev: Filter = { from: prev.from, to: prev.to, accountIds };

  const [cnt, cntPrev] = await Promise.all([countAgg(f), countAgg(fPrev)]);
  const dayList: string[] = [];
  for (let t = Date.parse(r.from + "T00:00:00Z"); t <= Date.parse(r.to + "T00:00:00Z"); t += 86400_000) dayList.push(new Date(t).toISOString().slice(0, 10));

  const ordersChart = (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>Số đơn theo ngày</h2>
      <OrdersChart days={dayList} total={dayList.map((d) => cnt.byDay.get(d) ?? 0)} />
    </section>
  );
  const filters = (
    <DashFilters values={sp} from={r.from} to={r.to} sellers={admin ? sellers : undefined} accounts={accounts} />
  );
  const rangeText = `Từ ${r.from.split("-").reverse().join("/")} đến ${r.to.split("-").reverse().join("/")} theo ngày bán (giờ Việt Nam)`;

  // Seller: chỉ xem số đơn, không xem tiền tổng hợp (riêng ads của acc mình thì được xem)
  if (!admin) {
    const [adCur, adPrev] = await Promise.all([adsRows(f), adsRows(fPrev)]);
    const ac = sumAds(adCur);
    const ap = sumAds(adPrev);
    const adByAcc = new Map<string, { ads: number; adSales: number }>();
    for (const x of adCur) {
      const a = get(adByAcc, x.accountId, () => ({ ads: 0, adSales: 0 }));
      a.ads += x.priorityFee + x.offsiteFee;
      a.adSales += x.adSales;
    }
    return (
      <>
        <header>
          <h1>Thống kê đơn</h1>
          <p className="muted">{rangeText}.</p>
        </header>
        <TodoSummary accountIds={accounts.map((a) => a.id)} />
        {filters}
        <div className="kpis">
          <div className="kpi">
            <div className="lbl">Tổng đơn</div>
            <div className="val">{cnt.total.orders}</div>
            <div className="sub">
              {cnt.total.items} sản phẩm{cnt.total.cancelled ? ` · ${cnt.total.cancelled} đơn huỷ` : ""}
            </div>
            <Delta cur={cnt.total.orders} prev={cntPrev.total.orders} label={prev.label} />
          </div>
          <div className={`kpi${ac.fee || ap.fee ? "" : " empty"}`}>
            <div className="lbl">Phí quảng cáo</div>
            <div className="val">{ac.fee ? usd(ac.fee) : "—"}</div>
            <div className="sub">{ac.fee ? `Priority ${usd(ac.priority)} · Offsite ${usd(ac.offsite)}` : "Chưa có số ads"}</div>
            <Delta cur={ac.fee} prev={ap.fee} label={prev.label} costUp />
          </div>
          <div className={`kpi${ac.roas !== null ? "" : " empty"}`}>
            <div className="lbl">ROAS</div>
            <div className="val">{ac.roas !== null ? ac.roas.toFixed(2) : "—"}</div>
            <div className="sub">Doanh số từ ads {usd(ac.sales)}</div>
            <Delta cur={ac.roas ?? 0} prev={ap.roas ?? 0} label={prev.label} />
          </div>
        </div>
        {ordersChart}
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Theo acc</h2>
          {cnt.byAcc.size ? (
            <table className="table">
              <thead>
                <tr>
                  <th>Acc eBay</th>
                  <th className="num">Đơn</th>
                  <th className="num">Huỷ</th>
                  <th className="num">Sản phẩm</th>
                  <th className="num">Phí ads</th>
                  <th className="num">ROAS</th>
                </tr>
              </thead>
              <tbody>
                {[...cnt.byAcc.entries()]
                  .sort((a, b) => b[1].orders - a[1].orders)
                  .map(([k, a]) => (
                    <tr key={k}>
                      <td>{accName.get(k) ?? k}</td>
                      <td className="num">{a.orders}</td>
                      <td className="num">{a.cancelled || "—"}</td>
                      <td className="num">{a.items}</td>
                      <td className="num">{adByAcc.get(k)?.ads ? usd(adByAcc.get(k)!.ads) : "—"}</td>
                      <td className="num">{adByAcc.get(k) ? roasOf(adByAcc.get(k)!) : "—"}</td>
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
  }

  const [cur, old] = await Promise.all([moneyAgg(f), moneyAgg(fPrev)]);
  const { total, byAcc, byDay, reshipN, refundN, designN, nonUsd } = cur;
  const days = dayList.map((k) => {
    const a = byDay.get(k) ?? zero();
    return { day: k, earnings: Math.round(a.earnings * 100) / 100, profit: Math.round(profit(a) * 100) / 100, orders: a.orders - a.cancelled };
  });
  const bySeller = new Map<string, Agg>();
  for (const [acc, a] of byAcc) {
    const sid = accounts.find((x) => x.id === acc)?.sellerId ?? "—";
    const s = get(bySeller, sid, zero);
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
          <td className="num">{a.reship + a.refund ? usd(a.reship + a.refund) : "—"}</td>
          <td className="num">{a.ads ? usd(a.ads) : "—"}</td>
          <td className={`num ${profit(a) < 0 ? "neg" : ""}`}>
            <b>{usd(profit(a))}</b>
          </td>
          <td className="num">{pct(profit(a), a.earnings)}</td>
        </tr>
      ));
  // Điện thoại: danh sách gọn thay bảng; chạm dòng xem chi tiết; 5 dòng đầu, còn lại trong "Xem tất cả"
  const mobileList = (title: string, m: Map<string, Agg>, label: (k: string) => string) => {
    const list = [...m.entries()].sort((a, b) => b[1].earnings - a[1].earnings);
    const row = ([k, a]: [string, Agg]) => (
      <details key={k} className="mrow">
        <summary>
          <span>
            {label(k)} <span className="muted">· {a.orders - a.cancelled} đơn</span>
          </span>
          <b>{a.earnings ? usd(a.earnings) : "—"}</b>
        </summary>
        <div className="mmore">
          Lợi nhuận <b className={profit(a) < 0 ? "neg" : ""}>{usd(profit(a))}</b> ({pct(profit(a), a.earnings)}) · Giá vốn {usd(a.supplier)} · Design {usd(a.design)}
          {a.reship ? ` · Đi lại ${usd(a.reship)}` : ""}
          {a.refund ? ` · Hoàn tiền ${usd(a.refund)}` : ""}
          {a.ads ? ` · Ads ${usd(a.ads)}` : ""}
        </div>
      </details>
    );
    return (
      <section className="mobonly mbox">
        <div className="mboxhead">{title}</div>
        {list.slice(0, 5).map(row)}
        {list.length > 5 && (
          <details className="mall">
            <summary>Xem tất cả {list.length}</summary>
            {list.slice(5).map(row)}
          </details>
        )}
      </section>
    );
  };
  const head = (first: string) => (
    <thead>
      <tr>
        <th>{first}</th>
        <th className="num">Đơn</th>
        <th className="num">Doanh thu</th>
        <th className="num">Giá vốn supplier</th>
        <th className="num">Phí design</th>
        <th className="num" title="Đi lại / đi thêm + hoàn tiền khách">Đi lại · hoàn</th>
        <th className="num">Phí ads</th>
        <th className="num">Lợi nhuận</th>
        <th className="num">Biên LN</th>
      </tr>
    </thead>
  );
  const p = profit(total);
  const o = old.total;

  return (
    <>
      <header className="dashhead">
        <h1>Doanh thu</h1>
        <RangePill text={`${r.from.slice(8)}/${r.from.slice(5, 7)} – ${r.to.slice(8)}/${r.to.slice(5, 7)} · ${dayList.length} ngày`} />
        <p className="muted deskonly">{rangeText}, chỉ tính đơn USD.</p>
      </header>
      <div className="dashfilt">{filters}</div>

      {/* Điện thoại: thẻ lợi nhuận + danh sách chi phí */}
      <section className="mobonly mrev">
        <div className={`mhero${p < 0 ? " neg" : ""}`}>
          <div className="mhlbl">Lợi nhuận tạm tính</div>
          <div className="mhval">{usd(p)}</div>
          <div className="mhsub">
            Biên {pct(p, total.earnings)} <DeltaPill cur={p} prev={profit(o)} />
          </div>
          <div className="mhgrid">
            <div>
              <span>Doanh thu</span>
              <b>{usd(total.earnings)}</b>
              <DeltaPill cur={total.earnings} prev={o.earnings} />
            </div>
            <div>
              <span>Số đơn</span>
              <b>{total.orders - total.cancelled}</b>
              <DeltaPill cur={total.orders - total.cancelled} prev={o.orders - o.cancelled} />
            </div>
          </div>
        </div>
        <div className="mbox">
          <div className="mboxhead">Chi phí</div>
          <div className="mrow">
            <span>Giá vốn supplier</span>
            <b>{usd(total.supplier)}</b>
          </div>
          <details className="mrow">
            <summary>
              <span>Phí quảng cáo</span>
              <b>{total.ads ? usd(total.ads) : "—"}</b>
            </summary>
            <div className="mmore">
              {cur.adsSum.fee ? `Priority ${usd(cur.adsSum.priority)} · Offsite ${usd(cur.adsSum.offsite)} · ROAS ${roasOf(total)}` : "Chưa có số ads trong khoảng này"}
            </div>
          </details>
          <div className="mrow">
            <span>Đi lại / đi thêm</span>
            <b>{usd(total.reship)}</b>
          </div>
          {total.refund > 0 && (
            <div className="mrow">
              <span>Hoàn tiền khách</span>
              <b>{usd(total.refund)}</b>
            </div>
          )}
          <div className="mrow">
            <span>Phí design</span>
            <b>{usd(total.design)}</b>
          </div>
          <div className="mrow total">
            <span>Tổng chi phí</span>
            <b>{usd(total.supplier + total.ads + total.reship + total.refund + total.design)}</b>
          </div>
        </div>
        {total.noCost > 0 && <div className="mnote">{total.noCost} đơn chưa có giá vốn nên lợi nhuận đang tạm cao hơn thực tế.</div>}
      </section>
      <MobileTodo user={user} limit={3} />
      {/* Lọc 1 seller: việc của seller đó lên đầu; xem tổng: để dưới cùng */}
      {sp.seller && <SellerTodoBox sellerId={sp.seller} />}

      <div className="kpis deskonly">
        <div className="kpi">
          <div className="lbl">Đơn</div>
          <div className="val">{total.orders - total.cancelled}</div>
          <div className="sub">
            {total.items} sản phẩm{total.cancelled ? ` · ${total.cancelled} đơn huỷ` : ""}
          </div>
          <Delta cur={total.orders - total.cancelled} prev={o.orders - o.cancelled} label={prev.label} />
        </div>
        <div className="kpi">
          <div className="lbl">Doanh thu (earnings)</div>
          <div className="val">{usd(total.earnings)}</div>
          <div className="sub">Tổng khách trả {usd(total.gross)}</div>
          <Delta cur={total.earnings} prev={o.earnings} label={prev.label} />
        </div>
        <div className="kpi">
          <div className="lbl">Giá vốn supplier</div>
          <div className="val">{usd(total.supplier)}</div>
          <div className="sub">{total.noCost ? `${total.noCost} đơn chưa có giá vốn` : "Đủ giá vốn"}</div>
          <Delta cur={total.supplier} prev={o.supplier} label={prev.label} costUp />
        </div>
        <div className="kpi">
          <div className="lbl">Phí design</div>
          <div className="val">{usd(total.design)}</div>
          <div className="sub">{designN} yêu cầu PinkDesign</div>
          <Delta cur={total.design} prev={o.design} label={prev.label} costUp />
        </div>
        <div className="kpi">
          <div className="lbl">{total.refund ? "Đi lại & hoàn tiền" : "Chi phí đi lại / đi thêm"}</div>
          <div className="val">{usd(total.reship + total.refund)}</div>
          <div className="sub">
            {reshipN} lần đi{total.refund ? ` · Hoàn ${usd(total.refund)} (${refundN} đơn)` : ""}
          </div>
          <Delta cur={total.reship + total.refund} prev={o.reship + o.refund} label={prev.label} costUp />
        </div>
        <div className={`kpi${total.ads || o.ads ? "" : " empty"}`}>
          <div className="lbl">Phí quảng cáo</div>
          <div className="val">{total.ads ? usd(total.ads) : "—"}</div>
          <div className="sub">
            {cur.adsSum.fee
              ? `Priority ${usd(cur.adsSum.priority)} · Offsite ${usd(cur.adsSum.offsite)} · ROAS ${roasOf(total)}`
              : "Chưa có số ads trong khoảng này"}
          </div>
          <Delta cur={total.ads} prev={o.ads} label={prev.label} costUp />
        </div>
        <div className="kpi">
          <div className="lbl">Lợi nhuận tạm tính</div>
          <div className={`val ${p < 0 ? "neg" : ""}`}>{usd(p)}</div>
          <div className="sub">Biên {pct(p, total.earnings)}</div>
          <Delta cur={p} prev={profit(o)} label={prev.label} />
        </div>
        <Link href="/funds" className="kpi kpilink">
          <div className="lbl">Tiền eBay đang hold</div>
          <div className="val hwarn">{funds.has ? usd(funds.hold) : "—"}</div>
          <div className="sub">{funds.has ? `Có thể rút ${usd(funds.avail)} · ${funds.has} acc` : "Chưa có số · mở Payments → Summary"}</div>
        </Link>
      </div>

      {total.noCost > 0 && (
        <div className="notice deskonly">
          {total.noCost} đơn chưa đi đơn / chưa có giá vốn từ supplier nên lợi nhuận đang tính cao hơn thực tế. Giá vốn cập nhật khi đồng bộ supplier.
        </div>
      )}
      {nonUsd > 0 && <div className="notice">{nonUsd} đơn không phải USD không được tính.</div>}

      <div className="deskonly">{ordersChart}</div>

      <section className="card deskonly">
        <h2 style={{ marginTop: 0 }}>Doanh thu theo ngày</h2>
        <DailyChart days={days} />
      </section>
      <section className="mobonly mbox">
        <MobileChart days={days} />
      </section>

      {bySeller.size > 0 && mobileList("Theo seller", bySeller, (k) => sellerName.get(k) ?? "Design thư viện")}
      {byAcc.size > 0 && mobileList("Theo acc", byAcc, (k) => accName.get(k) ?? "Design thư viện")}

      {bySeller.size > 0 && (
        <section className="card deskonly">
          <h2 style={{ marginTop: 0 }}>Theo seller</h2>
          <table className="table">
            {head("Seller")}
            <tbody>{tableRows(bySeller, (k) => sellerName.get(k) ?? "Design thư viện (chưa gắn seller)")}</tbody>
          </table>
        </section>
      )}

      <section className="card deskonly">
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
      <p className="muted deskonly">
        Doanh thu = Order earnings eBay (đã trừ phí eBay và phí ads General). Phí ads = Priority + Offsite tiện ích gửi từ trang Advertising. Giá vốn = sản xuất + ship + thuế supplier báo. Phí design = phí cố định mỗi yêu cầu PinkDesign (đặt ở trang Kết nối
        PinkDesign), tính theo ngày gửi yêu cầu. Chi phí đi lại tính theo ngày tạo đơn đi lại. Hoàn tiền = số seller nhập ở Hỗ trợ khách, tính theo ngày hoàn. Phí quảng cáo sẽ thêm khi có dữ liệu. Ô tăng trưởng so với {prev.label} (
        {prev.from.split("-").reverse().join("/")} – {prev.to.split("-").reverse().join("/")}).
      </p>
      {!sp.seller && <SellerTodoBox />}
    </>
  );
}
