import Link from "next/link";
import { and, asc, desc, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowedAccountIds, requireUser } from "@/lib/auth";
import { timeAgo } from "@/lib/format";
import { SUPPLIER_NAME } from "@/lib/fulfill";
import { ISSUE_ROLES, ISSUE_TYPES, isFulfillSide, issueScope, waitingCond, waitingOf } from "@/lib/issues";
import { DueBadge, StatusBadge, WaitBadge } from "./badges";

const { issues } = schema;
type SP = { tab?: string; acc?: string; type?: string; days?: string };

export default async function IssuesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser(ISSUE_ROLES);
  const sp = await searchParams;
  const scope = await issueScope(user);
  const fulfill = isFulfillSide(user.role);
  const mineSide = fulfill ? "FULFILL" : "SELLER";

  const tabs: { key: string; label: string; cond: SQL; alert?: boolean }[] = [
    { key: "mine", label: fulfill ? "Chờ Fulfill" : "Chờ tôi", cond: waitingCond(mineSide), alert: true },
    { key: "open", label: "Đang mở", cond: ne(issues.status, "DONE") },
    { key: "other", label: fulfill ? "Chờ Seller" : "Chờ Fulfill", cond: waitingCond(fulfill ? "SELLER" : "FULFILL") },
    { key: "done", label: "Xong", cond: eq(issues.status, "DONE") },
  ];
  const tab = sp.tab === "stats" ? null : tabs.find((t) => t.key === sp.tab) ?? tabs[0];
  const allowed = await allowedAccountIds(user);
  const accs = await db
    .select({ id: schema.ebayAccounts.id, name: schema.ebayAccounts.name })
    .from(schema.ebayAccounts)
    .where(allowed ? inArray(schema.ebayAccounts.id, allowed.length ? allowed : ["-"]) : undefined)
    .orderBy(asc(schema.ebayAccounts.name));
  const filt: SQL[] = [...scope];
  if (sp.acc) filt.push(eq(issues.accountId, sp.acc));
  if (sp.type && sp.type in ISSUE_TYPES) filt.push(eq(issues.type, sp.type));

  const counts = await db
    .select(Object.fromEntries(tabs.map((t) => [t.key, sql<number>`count(*) filter (where ${t.cond})`.mapWith(Number)])) as Record<string, SQL<number>>)
    .from(issues)
    .where(and(...filt));
  const n = (counts[0] ?? {}) as Record<string, number>;

  const qs = (over: Partial<SP>) => {
    const p = new URLSearchParams();
    const m = { ...sp, ...over };
    for (const [k, v] of Object.entries(m)) if (v) p.set(k, v);
    const s = p.toString();
    return `/issues${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <header>
        <h1>Hỗ trợ khách</h1>
        <p className="muted">Khách không nhận được hàng, muốn trả hàng… Báo từ trang đơn bằng nút “⚠ Báo vấn đề”.</p>
      </header>
      <nav className="tabs">
        {tabs.map((t) => (
          <Link key={t.key} href={qs({ tab: t.key })} className={`${tab?.key === t.key ? "on" : ""} ${t.alert && n[t.key] ? "alert" : ""}`}>
            {t.label} <b>{n[t.key] ?? 0}</b>
          </Link>
        ))}
        <Link href={qs({ tab: "stats" })} className={tab ? "" : "on"}>
          Thống kê
        </Link>
      </nav>
      <form className="row wrap filters ifilters" method="get">
        <input type="hidden" name="tab" value={sp.tab ?? ""} />
        <select name="acc" defaultValue={sp.acc ?? ""}>
          <option value="">Tất cả acc</option>
          {accs.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select name="type" defaultValue={sp.type ?? ""}>
          <option value="">Mọi loại</option>
          {Object.entries(ISSUE_TYPES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {!tab && (
          <select name="days" defaultValue={sp.days ?? "30"}>
            <option value="7">7 ngày</option>
            <option value="30">30 ngày</option>
            <option value="90">90 ngày</option>
            <option value="365">1 năm</option>
          </select>
        )}
        <button className="btn small secondary">Lọc</button>
      </form>
      {tab ? <IssueList where={and(...filt, tab.cond)!} done={tab.key === "done"} /> : <Stats filt={filt} days={Math.min(365, Math.max(1, Number(sp.days) || 30))} />}
    </>
  );
}

async function IssueList({ where, done }: { where: SQL; done: boolean }) {
  const list = await db.query.issues.findMany({
    where,
    orderBy: done ? desc(issues.closedAt) : [sql`${issues.dueAt} asc nulls last`, asc(issues.createdAt)],
    limit: 200,
    with: {
      account: { columns: { name: true } },
      reship: { columns: { trackingNumber: true } },
      order: { columns: { ebayOrderId: true, buyerName: true }, with: { items: { columns: { imageUrl: true }, limit: 1 } } },
    },
  });
  if (!list.length) return <p className="empty card">Không có phiếu nào.</p>;
  return (
    <div className="ilist">
      {list.map((i) => {
        const w = waitingOf(i);
        const img = i.order.items[0]?.imageUrl;
        return (
          <Link key={i.id} href={`/issues/${i.id}`} className="card irow">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {img ? <img src={img} alt="" /> : <span className="noimg" />}
            <div className="imain">
              <div className="row wrap">
                <strong>{ISSUE_TYPES[i.type as keyof typeof ISSUE_TYPES] ?? i.type}</strong>
                <StatusBadge status={i.status} outcome={i.outcome} />
                <WaitBadge w={w} />
                {i.status !== "DONE" && <DueBadge channel={i.channel} dueAt={i.dueAt} createdAt={i.createdAt} />}
              </div>
              <div className="muted small">
                {i.account.name} · {i.order.ebayOrderId} · {i.order.buyerName ?? "—"} · {timeAgo(i.updatedAt)}
              </div>
              {i.summary && <div className="small isum">{i.summary}</div>}
            </div>
          </Link>
        );
      })}
    </div>
  );
}

/** Thống kê: số phiếu, tiền mất (hoàn tiền + chi phí đi lại) theo acc / supplier / loại. */
async function Stats({ filt, days }: { filt: SQL[]; days: number }) {
  const since = sql`now() - make_interval(days => ${days})`;
  const where = and(...filt, sql`${issues.createdAt} >= ${since}`);
  const rows = await db.execute<{ acc: string; supplier: string | null; type: string; outcome: string | null; n: number; refund: number; reship: number }>(sql`
    select a.name as acc, f0.supplier, issues.type, issues.outcome, count(*)::int as n,
           coalesce(sum(issues.refund_amount), 0)::float8 / 100 as refund,
           coalesce(sum(coalesce(r.cost_production,0) + coalesce(r.cost_shipping,0) + coalesce(r.cost_tax,0)), 0)::float8 / 100 as reship
    from ${issues}
    join ebay_accounts a on a.id = issues.account_id
    left join fulfillments r on r.id = issues.reship_id
    left join lateral (select supplier from fulfillments f where f.order_id = issues.order_id and f.kind = 'ORIGINAL' order by f.active desc, f.created_at desc limit 1) f0 on true
    where ${where}
    group by 1, 2, 3, 4`);
  const usd = (v: number) => `$${v.toFixed(2)}`;
  type G = { n: number; reshipped: number; refunded: number; lost: number };
  const group = (key: (r: (typeof rows)[number]) => string) => {
    const m = new Map<string, G>();
    for (const r of rows) {
      const g = m.get(key(r)) ?? { n: 0, reshipped: 0, refunded: 0, lost: 0 };
      g.n += Number(r.n);
      if (r.outcome === "RESHIPPED") g.reshipped += Number(r.n);
      if (r.outcome === "REFUNDED") g.refunded += Number(r.n);
      g.lost += Number(r.refund) + Number(r.reship);
      m.set(key(r), g);
    }
    return [...m.entries()].sort((a, b) => b[1].lost - a[1].lost || b[1].n - a[1].n);
  };
  const tot = group(() => "all")[0]?.[1] ?? { n: 0, reshipped: 0, refunded: 0, lost: 0 };
  const table = (title: string, data: [string, G][]) => (
    <section className="card">
      <h2>{title}</h2>
      {data.length ? (
        <table>
          <thead>
            <tr>
              <th></th>
              <th className="num">Phiếu</th>
              <th className="num">Gửi lại</th>
              <th className="num">Hoàn tiền</th>
              <th className="num">Tiền mất</th>
            </tr>
          </thead>
          <tbody>
            {data.map(([k, g]) => (
              <tr key={k}>
                <td>{k}</td>
                <td className="num">{g.n}</td>
                <td className="num">{g.reshipped || "—"}</td>
                <td className="num">{g.refunded || "—"}</td>
                <td className="num">
                  <b>{g.lost ? usd(g.lost) : "—"}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">Chưa có phiếu.</p>
      )}
    </section>
  );
  return (
    <div className="stack">
      <div className="kpis">
        <div className="kpi">
          <div className="lbl">Phiếu ({days} ngày)</div>
          <div className="val">{tot.n}</div>
        </div>
        <div className="kpi">
          <div className="lbl">Gửi lại</div>
          <div className="val">{tot.reshipped}</div>
        </div>
        <div className="kpi">
          <div className="lbl">Hoàn tiền</div>
          <div className="val">{tot.refunded}</div>
        </div>
        <div className="kpi">
          <div className="lbl">Tiền mất</div>
          <div className="val">{usd(tot.lost)}</div>
          <div className="sub">Hoàn tiền + chi phí đi lại</div>
        </div>
      </div>
      {table("Theo acc", group((r) => r.acc))}
      {table("Theo nhà in", group((r) => (r.supplier ? SUPPLIER_NAME[r.supplier] ?? r.supplier : "—")))}
      {table("Theo loại", group((r) => ISSUE_TYPES[r.type as keyof typeof ISSUE_TYPES] ?? r.type))}
    </div>
  );
}
