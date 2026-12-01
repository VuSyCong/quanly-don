import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { isAdminLike, requireUser } from "@/lib/auth";
import { presetRange, previousRange, revenueRows, type Filter } from "@/lib/revenue";
import { adsRows, adsStart, adsYesterday, daysBetween, missingDays, overBudget, sumAds } from "@/lib/ads";
import { timeAgo } from "@/lib/format";
import { DashFilters } from "../dashboard/DashFilters";
import { AdsChart } from "./AdsChart";

const usd = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : "—");
const roas = (sales: number, fee: number) => (fee > 0 ? (sales / fee).toFixed(2) : "—");
const dmy = (d: string) => d.split("-").reverse().join("/");

function Delta({ cur, prev, label, costUp = false, digits = 1 }: { cur: number; prev: number; label: string; costUp?: boolean; digits?: number }) {
  if (!prev && !cur) return <div className="delta flat">— so với {label}</div>;
  if (!prev) return <div className={`delta ${costUp ? "down" : "up"}`}>▲ Mới so với {label}</div>;
  const d = ((cur - prev) / Math.abs(prev)) * 100;
  if (Math.abs(d) < 0.05) return <div className="delta flat">= {label}</div>;
  const better = costUp ? d < 0 : d > 0;
  return (
    <div className={`delta ${better ? "up" : "down"}`}>
      {d > 0 ? "▲" : "▼"} {Math.abs(d).toFixed(digits)}% so với {label}
    </div>
  );
}

export default async function AdsPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string; seller?: string; acc?: string }> }) {
  const user = await requireUser(["ADMIN", "SUBADMIN", "SELLER"]);
  const admin = isAdminLike(user.role);
  const sp = await searchParams;
  const r = presetRange(sp.range, sp.from, sp.to);
  const prev = previousRange(r);

  const accounts = await db
    .select({ id: schema.ebayAccounts.id, name: schema.ebayAccounts.name, sellerId: schema.ebayAccounts.sellerId, active: schema.ebayAccounts.active })
    .from(schema.ebayAccounts)
    .where(admin ? undefined : eq(schema.ebayAccounts.sellerId, user.id))
    .orderBy(asc(schema.ebayAccounts.name));
  const sellers = admin
    ? await db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(eq(schema.users.role, "SELLER")).orderBy(asc(schema.users.name))
    : [];
  let accountIds: string[] = accounts.map((a) => a.id);
  if (admin && sp.seller) accountIds = accounts.filter((a) => a.sellerId === sp.seller).map((a) => a.id);
  if (sp.acc && accounts.some((a) => a.id === sp.acc)) accountIds = [sp.acc];
  const shown = accounts.filter((a) => accountIds.includes(a.id));
  const accName = new Map(accounts.map((a) => [a.id, a.name]));
  const f: Filter = { from: r.from, to: r.to, accountIds };

  const [cur, old, rev, revOld] = await Promise.all([
    adsRows(f),
    adsRows({ ...f, from: prev.from, to: prev.to }),
    revenueRows(f),
    revenueRows({ ...f, from: prev.from, to: prev.to }),
  ]);
  const grossOld = revOld.reduce((a, x) => a + x.gross, 0);
  const c = sumAds(cur);
  const o = sumAds(old);
  const gross = rev.reduce((a, x) => a + x.gross, 0);
  const grossByAcc = new Map<string, number>();
  for (const x of rev) grossByAcc.set(x.accountId, (grossByAcc.get(x.accountId) ?? 0) + x.gross);

  // Ngày còn thiếu: trong khoảng đang xem (chỉ tính từ ngày bắt đầu theo dõi đến hôm qua theo eBay)
  const start = await adsStart();
  const y = adsYesterday();
  const lo = [r.from, start].sort().at(-1)!;
  const hi = [r.to, y].sort()[0];
  const expected = lo <= hi ? daysBetween(lo, hi) : [];
  const have = new Set(cur.map((x) => `${x.accountId}|${x.day}`));
  const activeShown = shown.filter((a) => a.active);
  const missingByAcc = new Map(activeShown.map((a) => [a.id, expected.filter((d) => !have.has(`${a.id}|${d}`))]));
  const missingTotal = [...missingByAcc.values()].reduce((a, x) => a + x.length, 0);
  // Ngày thiếu tính tới hôm qua (để nhắc gửi bù), không phụ thuộc bộ lọc
  const missingNow = new Map(await Promise.all(activeShown.map(async (a) => [a.id, await missingDays(a.id)] as const)));

  const byDay = daysBetween(r.from, r.to).map((d) => {
    const rows = cur.filter((x) => x.day === d);
    return {
      day: d,
      priority: rows.reduce((a, x) => a + x.priorityFee, 0),
      offsite: rows.reduce((a, x) => a + x.offsiteFee, 0),
      sales: rows.reduce((a, x) => a + x.adSales, 0),
      missing: expected.includes(d) ? activeShown.filter((a) => !have.has(`${a.id}|${d}`)).length : 0,
    };
  });

  const accRows = shown.map((a) => {
    const rows = cur.filter((x) => x.accountId === a.id);
    const s = sumAds(rows);
    const budgets = rows.filter((x) => x.budget !== null).map((x) => x.budget!);
    const last = rows.reduce<Date | null>((m, x) => (!m || x.updatedAt > m ? x.updatedAt : m), null);
    return {
      a,
      s,
      budget: budgets.length ? budgets.reduce((p, q) => p + q, 0) / budgets.length : null,
      over: rows.filter(overBudget).length,
      gross: grossByAcc.get(a.id) ?? 0,
      last,
      missing: missingByAcc.get(a.id) ?? [],
    };
  });
  const dayRows = [...cur].sort((p, q) => (p.day === q.day ? (accName.get(p.accountId) ?? "").localeCompare(accName.get(q.accountId) ?? "") : p.day < q.day ? 1 : -1));

  return (
    <>
      <header>
        <h1>Quảng cáo</h1>
        <p className="muted">
          Phí Priority + Offsite theo ngày của eBay, seller gửi bằng tiện ích từ trang Advertising (General đã trừ trong earnings nên không tính ở đây).
          Từ {dmy(r.from)} đến {dmy(r.to)}.
        </p>
      </header>
      <DashFilters basePath="/ads" values={sp} from={r.from} to={r.to} sellers={admin ? sellers : undefined} accounts={accounts} />

      {[...missingNow.values()].some((m) => m.length) && (
        <div className="notice warn">
          Còn thiếu ads:{" "}
          {activeShown
            .filter((a) => missingNow.get(a.id)!.length)
            .map((a) => {
              const m = missingNow.get(a.id)!;
              return `${a.name} (${m.length === 1 ? dmy(m[0]).slice(0, 5) : `${dmy(m[0]).slice(0, 5)} → ${dmy(m[m.length - 1]).slice(0, 5)}, ${m.length} ngày`})`;
            })
            .join(" · ")}
          . Seller mở Advertising trên eBay, chọn ngày còn thiếu rồi bấm “Gửi ads về web”.
        </div>
      )}

      <div className="kpis">
        <div className="kpi">
          <div className="lbl">Phí ads</div>
          <div className="val">{usd(c.fee)}</div>
          <div className="sub">
            Priority {usd(c.priority)} · Offsite {usd(c.offsite)}
          </div>
          <Delta cur={c.fee} prev={o.fee} label={prev.label} costUp />
        </div>
        <div className="kpi">
          <div className="lbl">ROAS</div>
          <div className="val">{c.roas !== null ? c.roas.toFixed(2) : "—"}</div>
          <div className="sub">Doanh số từ ads {usd(c.sales)}</div>
          <Delta cur={c.roas ?? 0} prev={o.roas ?? 0} label={prev.label} />
        </div>
        <div className="kpi">
          <div className="lbl">TACoS</div>
          <div className="val">{pct(c.fee, gross)}</div>
          <div className="sub">Phí ads ÷ tổng doanh số {usd(gross)}</div>
          <Delta cur={gross ? c.fee / gross : 0} prev={grossOld ? o.fee / grossOld : 0} label={prev.label} costUp />
        </div>
        <div className={`kpi${missingTotal ? "" : " empty"}`}>
          <div className="lbl">Ngày chưa gửi</div>
          <div className="val" style={missingTotal ? { color: "var(--warn)" } : undefined}>
            {missingTotal}
          </div>
          <div className="sub">trong khoảng đang xem (acc × ngày)</div>
        </div>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Phí ads theo ngày</h2>
        <AdsChart days={byDay} />
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Theo acc</h2>
        <table className="table">
          <thead>
            <tr>
              <th>Acc eBay</th>
              <th className="num">Priority</th>
              <th className="num">Offsite</th>
              <th className="num">Phí ads</th>
              <th className="num">Budget TB/ngày</th>
              <th className="num">ROAS</th>
              <th className="num">TACoS</th>
              <th>Tình trạng</th>
            </tr>
          </thead>
          <tbody>
            {accRows.map(({ a, s, budget, over, gross: g, last, missing }) => (
              <tr key={a.id}>
                <td>{a.name}</td>
                <td className="num">{s.priority ? usd(s.priority) : "—"}</td>
                <td className="num">{s.offsite ? usd(s.offsite) : "—"}</td>
                <td className="num">
                  <b>{s.fee ? usd(s.fee) : "—"}</b>
                </td>
                <td className="num">{budget !== null ? usd(budget) : "—"}</td>
                <td className="num">{roas(s.sales, s.fee)}</td>
                <td className="num">{pct(s.fee, g)}</td>
                <td>
                  {missing.length > 0 && <span className="badge warn">thiếu {missing.length} ngày</span>}{" "}
                  {over > 0 && <span className="badge bad">vượt budget {over} ngày</span>}{" "}
                  {!missing.length && !over && <span className="muted small">{last ? `gửi ${timeAgo(last)}` : a.active ? "chưa có số" : "acc đã khoá"}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Từng ngày</h2>
        {dayRows.length ? (
          <table className="table">
            <thead>
              <tr>
                <th>Ngày</th>
                <th>Acc eBay</th>
                <th className="num">Priority</th>
                <th className="num">Offsite</th>
                <th className="num">Doanh số từ ads</th>
                <th className="num">ROAS</th>
                <th className="num">Budget</th>
                <th>Gửi lúc</th>
              </tr>
            </thead>
            <tbody>
              {dayRows.map((x) => (
                <tr key={`${x.accountId}|${x.day}`}>
                  <td>{dmy(x.day)}</td>
                  <td>{accName.get(x.accountId)}</td>
                  <td className="num">{usd(x.priorityFee)}</td>
                  <td className="num">{usd(x.offsiteFee)}</td>
                  <td className="num">{usd(x.adSales)}</td>
                  <td className="num">{roas(x.adSales, x.priorityFee + x.offsiteFee)}</td>
                  <td className="num">
                    {x.budget !== null ? usd(x.budget) : "—"} {overBudget(x) && <span className="badge bad">vượt</span>}
                  </td>
                  <td className="muted small">
                    {timeAgo(x.updatedAt)}
                    {x.spreadDays > 1 ? ` · chia đều ${x.spreadDays} ngày` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">Chưa có số ads trong khoảng này.</p>
        )}
      </section>
      <p className="muted">
        ROAS = doanh số từ ads ÷ phí ads (Priority + Offsite). TACoS = phí ads ÷ tổng doanh số của acc (khách trả, đơn USD). Ngày của ads theo eBay (giờ Mỹ),
        doanh thu theo giờ Việt Nam nên xem từng ngày có thể lệch nhẹ.
      </p>
    </>
  );
}
