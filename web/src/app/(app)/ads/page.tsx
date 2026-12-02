import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { isAdminLike, requireUser } from "@/lib/auth";
import { presetRange, previousRange, type Filter } from "@/lib/revenue";
import { adsRows, adsStart, adsYesterday, campaignRows, daysBetween, missingDays, sumAds } from "@/lib/ads";
import { DashFilters } from "../dashboard/DashFilters";
import { AdsLineChart, type AdsDay } from "./AdsLineChart";
import { CampaignTable, type Camp } from "./CampaignTable";

const usd = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (d: string) => d.split("-").reverse().join("/");
const dm = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;

/** Dòng so sánh kỳ trước; kỳ trước chưa có số thì không hiện. */
function Delta({ cur, prev, label, costUp = false }: { cur: number; prev: number; label: string; costUp?: boolean }) {
  if (!prev) return null;
  const d = ((cur - prev) / Math.abs(prev)) * 100;
  if (Math.abs(d) < 0.05) return <div className="delta flat">= {label}</div>;
  const better = costUp ? d < 0 : d > 0;
  return (
    <div className={`delta ${better ? "up" : "down"}`}>
      {d > 0 ? "▲" : "▼"} {Math.abs(d).toFixed(1)}% so với {label}
    </div>
  );
}

type CampRow = Awaited<ReturnType<typeof campaignRows>>[number];

export default async function AdsPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string; seller?: string; acc?: string }> }) {
  const user = await requireUser(["ADMIN", "SUBADMIN", "SELLER"]);
  const admin = isAdminLike(user.role);
  const sp = await searchParams;
  const r = presetRange(sp.range ?? "31d", sp.from, sp.to);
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
  const fPrev: Filter = { ...f, from: prev.from, to: prev.to };

  const [cur, old, camps, campsOld] = await Promise.all([adsRows(f), adsRows(fPrev), campaignRows(f), campaignRows(fPrev)]);

  // Ngày nào chỉ có số tổng (tiện ích bản cũ) thì dựng dòng chiến dịch tạm từ số tổng
  const withFallback = (rows: CampRow[], totals: typeof cur): CampRow[] => {
    const has = new Set(rows.map((x) => `${x.accountId}|${x.day}`));
    const extra: CampRow[] = [];
    for (const t of totals) {
      if (has.has(`${t.accountId}|${t.day}`)) continue;
      const base = { id: "", createdAt: new Date(), accountId: t.accountId, day: t.day, budget: null, listings: null, impressions: 0, clicks: 0, sold: 0, limited: false, spreadDays: t.spreadDays };
      if (t.priorityFee || t.adSales) extra.push({ ...base, campaignKey: "PRIORITY:*", name: "Priority (tổng)", type: "PRIORITY", fees: t.priorityFee, sales: t.adSales });
      if (t.offsiteFee) extra.push({ ...base, campaignKey: "OFFSITE:*", name: "Offsite (tổng)", type: "OFFSITE", fees: t.offsiteFee, sales: 0 });
    }
    return [...rows, ...extra];
  };
  const all = withFallback(camps, cur);
  const allOld = withFallback(campsOld, old);
  const po = all.filter((x) => x.type !== "GENERAL");
  const poOld = allOld.filter((x) => x.type !== "GENERAL");

  const c = sumAds(cur);
  const o = sumAds(old);
  const sold = po.reduce((a, x) => a + x.sold, 0);
  const soldOld = poOld.reduce((a, x) => a + x.sold, 0);

  // Ngày còn thiếu (tới hôm qua theo eBay) của từng acc đang xem
  const activeShown = shown.filter((a) => a.active);
  const missingNow = new Map(await Promise.all(activeShown.map(async (a) => [a.id, await missingDays(a.id)] as const)));
  const missingAccs = activeShown.filter((a) => missingNow.get(a.id)!.length);
  const span = (m: string[]) => (m.length === 1 ? dm(m[0]) : m.length === 2 ? `${dm(m[0])}, ${dm(m[1])}` : `${dm(m[0])} → ${dm(m[m.length - 1])}`);

  // Trục ngày của biểu đồ: từ ngày đầu tiên có ads (hoặc ngày bắt đầu theo dõi) đến hôm qua (theo eBay)
  const start = await adsStart();
  const y = adsYesterday();
  const firstData = cur.map((x) => x.day).sort()[0];
  const lo = [r.from, firstData ?? start].sort().at(-1)!;
  const hi = [r.to, y].sort()[0];
  const axis = lo <= hi ? daysBetween(lo, hi) : [];
  const haveDay = new Set(cur.map((x) => x.day));
  const series = (type: "PRIORITY" | "OFFSITE"): AdsDay[] =>
    axis.map((d) => {
      const rows = po.filter((x) => x.day === d && x.type === type);
      const sum = (k: "fees" | "sales" | "clicks" | "impressions" | "sold") => rows.reduce((a, x) => a + x[k], 0);
      const state: AdsDay["state"] = !haveDay.has(d) ? (d < start ? "none" : "missing") : rows.some((x) => x.spreadDays > 1) ? "spread" : "ok";
      return { day: d, fees: sum("fees"), sales: sum("sales"), clicks: sum("clicks"), impressions: sum("impressions"), sold: sum("sold"), state };
    });
  const roasOf = (type: string) => {
    const rows = po.filter((x) => x.type === type);
    const fee = rows.reduce((a, x) => a + x.fees, 0);
    return fee > 0 ? (rows.reduce((a, x) => a + x.sales, 0) / fee).toFixed(2) : "—";
  };

  // Theo acc
  const latestDay = new Map<string, string>();
  for (const x of all) if ((latestDay.get(x.accountId) ?? "") < x.day) latestDay.set(x.accountId, x.day);
  const accRows = shown.map((a) => {
    const rows = po.filter((x) => x.accountId === a.id);
    const fee = rows.reduce((p, x) => p + x.fees, 0);
    const sales = rows.reduce((p, x) => p + x.sales, 0);
    const clicks = rows.reduce((p, x) => p + x.clicks, 0);
    const limited = rows.some((x) => x.limited && x.day === latestDay.get(a.id));
    return { a, fee, sales, clicks, limited, missing: missingNow.get(a.id) ?? [] };
  });

  // Campaign overview: cộng dồn theo chiến dịch; budget / listings / hết budget lấy theo ngày mới nhất
  const campMap = new Map<string, Camp & { _day: string }>();
  for (const x of all) {
    const k = `${x.accountId}|${x.campaignKey}`;
    const m = campMap.get(k);
    if (!m) {
      campMap.set(k, {
        key: x.campaignKey,
        acc: accName.get(x.accountId) ?? "",
        name: x.name,
        type: x.type as Camp["type"],
        budget: x.budget,
        listings: x.listings,
        impressions: x.impressions,
        clicks: x.clicks,
        sold: x.sold,
        sales: x.sales,
        fees: x.fees,
        limited: x.limited,
        _day: x.day,
      });
    } else {
      for (const kk of ["impressions", "clicks", "sold", "sales", "fees"] as const) m[kk] += x[kk];
      if (x.day >= m._day) Object.assign(m, { _day: x.day, name: x.name, budget: x.budget, listings: x.listings, limited: x.limited });
    }
  }
  const campList: Camp[] = [...campMap.values()].map(({ _day, ...rest }) => (void _day, rest));

  return (
    <>
      <header>
        <h1>Quảng cáo</h1>
        <p className="muted">
          Priority + Offsite theo ngày của eBay, seller gửi bằng tiện ích từ trang Advertising. Từ {dmy(r.from)} đến {dmy(r.to)}.
        </p>
      </header>
      <DashFilters basePath="/ads" defaultRange="31d" values={sp} from={r.from} to={r.to} sellers={admin ? sellers : undefined} accounts={accounts} />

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
          <div className="lbl">Chi phí / sp bán</div>
          <div className="val">{sold ? usd(c.fee / sold) : "—"}</div>
          <div className="sub">{sold} sản phẩm bán nhờ ads</div>
          <Delta cur={sold ? c.fee / sold : 0} prev={soldOld ? o.fee / soldOld : 0} label={prev.label} costUp />
        </div>
        <div className={`kpi${missingAccs.length ? "" : " empty"}`}>
          <div className="lbl">Acc thiếu ads</div>
          <div className="val" style={missingAccs.length ? { color: "var(--warn)" } : undefined}>
            {missingAccs.length}
          </div>
          <div className="sub">
            {missingAccs.length ? missingAccs.map((a) => `${a.name}: ${span(missingNow.get(a.id)!)}`).join(" · ") : "Đã gửi đủ tới hôm qua"}
          </div>
        </div>
      </div>

      <div className="grid2 adsgrid">
        <AdsLineChart title="Priority" days={series("PRIORITY")} roas={roasOf("PRIORITY")} />
        <AdsLineChart title="Offsite" days={series("OFFSITE")} roas={roasOf("OFFSITE")} />
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Theo acc</h2>
        <table className="table">
          <thead>
            <tr>
              <th>Acc eBay</th>
              <th className="num">Phí ads</th>
              <th className="num">Clicks</th>
              <th className="num">CPC</th>
              <th className="num">ROAS</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {accRows.map(({ a, fee, sales, clicks, limited, missing }) => (
              <tr key={a.id}>
                <td>{a.name}</td>
                <td className="num">
                  <b>{fee ? usd(fee) : "—"}</b>
                </td>
                <td className="num">{clicks || "—"}</td>
                <td className="num">{clicks ? usd(fee / clicks) : "—"}</td>
                <td className="num">{fee > 0 ? (sales / fee).toFixed(2) : "—"}</td>
                <td>
                  {limited && <span className="badge bad">hết budget</span>} {missing.length > 0 && <span className="badge warn">thiếu {span(missing)}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Campaign overview</h2>
        <CampaignTable rows={campList} />
      </section>
      <p className="muted">
        ROAS = Total sales ÷ Ad fees. Xem nhiều ngày: cộng dồn Impressions, Clicks, Sold, Sales, Ad fees rồi tính lại CTR, CPC, ROAS, ACOS; Budget và Listings
        theo ngày mới nhất. General chỉ để xem (eBay đã trừ trong earnings). Ngày của ads theo eBay (giờ Mỹ).
      </p>
    </>
  );
}
