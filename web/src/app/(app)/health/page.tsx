import Link from "next/link";
import { and, asc, count, eq, inArray, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowedAccountIds, requireUser } from "@/lib/auth";
import { timeAgo } from "@/lib/format";
import { HEALTH_STALE_DAYS, HEALTH_URL, assess, isStale, latestHealth, type Reason } from "@/lib/health";
import type { HealthData, HealthRatio } from "@/db/schema";

type SP = { f?: string; seller?: string };
type Row = {
  id: string;
  name: string;
  seller: string | null;
  h?: { data: HealthData; updatedAt: Date };
  reasons: Reason[];
  state: "bad" | "warn" | "old" | "none" | "ok";
  inr: number;
};
const ORDER = { bad: 0, warn: 1, old: 2, none: 3, ok: 4 } as const;
const pct = (n: number) => `${n.toFixed(1)}%`;
const r = (x: HealthRatio) => `${pct(x.rate)} (${x.num}/${x.den})`;
const dm = (s?: string) => (s ? s.slice(8, 10) + "/" + s.slice(5, 7) : "—");

export default async function HealthPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser(["ADMIN", "SUBADMIN", "SELLER"]);
  const sp = await searchParams;
  const allowed = await allowedAccountIds(user);
  const admin = user.role !== "SELLER";
  const accs = await db
    .select({ id: schema.ebayAccounts.id, name: schema.ebayAccounts.name, sellerId: schema.ebayAccounts.sellerId, seller: schema.users.name })
    .from(schema.ebayAccounts)
    .leftJoin(schema.users, eq(schema.users.id, schema.ebayAccounts.sellerId))
    .where(and(eq(schema.ebayAccounts.active, true), allowed ? (allowed.length ? inArray(schema.ebayAccounts.id, allowed) : sql`false`) : undefined))
    .orderBy(asc(schema.ebayAccounts.name));
  const sellers = [...new Map(accs.filter((a) => a.sellerId).map((a) => [a.sellerId!, a.seller ?? "—"])).entries()];
  const shown = admin && sp.seller ? accs.filter((a) => a.sellerId === sp.seller) : accs;
  const ids = shown.map((a) => a.id);
  const latest = await latestHealth(ids);
  // Phiếu "Không nhận được hàng" đang mở của từng acc
  const inrOpen = ids.length
    ? await db
        .select({ acc: schema.issues.accountId, n: count() })
        .from(schema.issues)
        .where(and(inArray(schema.issues.accountId, ids), eq(schema.issues.type, "INR"), ne(schema.issues.status, "DONE")))
        .groupBy(schema.issues.accountId)
    : [];
  const inrMap = new Map(inrOpen.map((x) => [x.acc, x.n]));

  const rows: Row[] = shown.map((a) => {
    const h = latest.get(a.id);
    const { reasons, risk } = h ? assess(h.data) : { reasons: [], risk: "OK" as const };
    const state: Row["state"] = !h ? "none" : risk === "BAD" ? "bad" : risk === "WARN" ? "warn" : isStale(h.updatedAt) ? "old" : "ok";
    return { id: a.id, name: a.name, seller: a.seller, h, reasons, state, inr: inrMap.get(a.id) ?? 0 };
  });
  rows.sort((x, y) => ORDER[x.state] - ORDER[y.state] || x.name.localeCompare(y.name));
  const n = (s: Row["state"][]) => rows.filter((x) => s.includes(x.state)).length;
  const f = sp.f ?? "all";
  const list = f === "bad" ? rows.filter((x) => x.state === "bad" || x.state === "warn") : f === "old" ? rows.filter((x) => x.state === "old" || x.state === "none") : rows;
  const okRows = f === "all" ? list.filter((x) => x.state === "ok") : [];
  const top = f === "all" ? list.filter((x) => x.state !== "ok") : list;
  const nextEval = rows
    .flatMap((x) => [x.h?.data.bbe?.next, x.h?.data.ship?.next])
    .filter((d): d is string => !!d && d >= new Date().toISOString().slice(0, 10))
    .sort()[0];
  const qs = (o: Partial<SP>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...o })) if (v && v !== "all") p.set(k, v);
    const s = p.toString();
    return `/health${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <header>
        <h1>Sức khoẻ acc</h1>
        <p className="muted">
          Số từ trang Performance Dashboard của eBay. Mở{" "}
          <a href={HEALTH_URL} target="_blank" rel="noreferrer">
            trang này
          </a>{" "}
          trên trình duyệt của từng acc, tiện ích sẽ tự gửi số về (tiện ích 0.5.0 trở lên).
        </p>
      </header>
      <div className="hsum">
        <div className="kpi">
          <div className="lbl">Acc có vấn đề</div>
          <div className="val">
            <span className={n(["bad"]) ? "neg" : ""}>{n(["bad"])}</span>
            {n(["warn"]) ? <span className="hwarn"> +{n(["warn"])} cần chú ý</span> : null}
            <small> / {rows.length}</small>
          </div>
        </div>
        <div className="kpi">
          <div className="lbl">Đánh giá gần nhất</div>
          <div className="val">{nextEval ? dm(nextEval) : "—"}</div>
        </div>
      </div>
      <div className="row wrap hfilters">
        <nav className="chips">
          <Link href={qs({ f: "all" })} className={`chip ${f === "all" ? "on" : ""}`}>
            Tất cả {rows.length}
          </Link>
          <Link href={qs({ f: "bad" })} className={`chip ${f === "bad" ? "on" : ""}`}>
            Có vấn đề {n(["bad", "warn"])}
          </Link>
          <Link href={qs({ f: "old" })} className={`chip ${f === "old" ? "on" : ""}`}>
            Chưa cập nhật {n(["old", "none"])}
          </Link>
        </nav>
        {admin && sellers.length > 1 && (
          <form method="get" className="row">
            <input type="hidden" name="f" value={sp.f ?? ""} />
            <select name="seller" defaultValue={sp.seller ?? ""}>
              <option value="">Mọi seller</option>
              {sellers.map(([id, nm]) => (
                <option key={id} value={id}>
                  {nm}
                </option>
              ))}
            </select>
            <button className="btn small secondary">Lọc</button>
          </form>
        )}
      </div>

      <div className="hlist">
        {top.map((x) => (
          <AccRow key={x.id} x={x} admin={admin} open={x === top[0] && (x.state === "bad" || x.state === "warn")} />
        ))}
        {okRows.length > 0 && (
          <details className="hgroup" open={top.length === 0}>
            <summary>
              <span className="hbar ok" />
              <span>
                <b>{okRows.length} acc đều ổn</b>
                <span className="muted small"> · bấm để xem</span>
              </span>
            </summary>
            {okRows.map((x) => (
              <AccRow key={x.id} x={x} admin={admin} />
            ))}
          </details>
        )}
        {!list.length && <p className="empty">Không có acc nào.</p>}
      </div>
      <p className="muted small" style={{ marginTop: 10 }}>
        Thanh màu bên trái là mức tệ nhất của acc. Đỏ: vượt trung bình thị trường, không còn Compliant, cấp tụt Below Standard, hoặc Service metrics Very high. Vàng: từ 75% trung bình thị
        trường, cấp dự báo tụt, hoặc Service metrics High. Quá {HEALTH_STALE_DAYS} ngày chưa gửi lại thì nhắc cập nhật.
      </p>
    </>
  );
}

function Tag({ ok, label, warn }: { ok: boolean | null; label: string; warn?: boolean }) {
  return <span className={`htag ${ok === null ? "" : ok ? (warn ? "warn" : "good") : "bad"}`}>{label}</span>;
}

function AccRow({ x, admin, open }: { x: Row; admin: boolean; open?: boolean }) {
  const d = x.h?.data;
  const bbeBad = x.reasons.some((r) => r.tone === "bad" && /BBE|INR|SNAD|Unfulfilled/.test(r.text) && !/Service/.test(r.text));
  const bbeWarn = x.reasons.some((r) => r.tone === "warn" && /INR|SNAD|Unfulfilled/.test(r.text) && !/Service/.test(r.text));
  const shipBad = x.reasons.some((r) => /Shipping/.test(r.text));
  const g = d?.level?.current[0];
  const sub = !d
    ? "Chưa có số — mở trang Performance Dashboard của acc này"
    : x.reasons.length
      ? x.reasons.map((r) => r.text).join(" · ")
      : [
          d.bbe?.rows.find((r) => r.key === "INR") && `INR ${pct(d.bbe!.rows.find((r) => r.key === "INR")!.ratio.rate)}`,
          d.ship?.rows.find((r) => /evaluated/i.test(r.label)) && `A-Scan đúng hạn ${pct(d.ship!.rows.find((r) => /evaluated/i.test(r.label))!.ontime.rate)}`,
        ]
          .filter(Boolean)
          .join(" · ");
  return (
    <details className="hrow" open={open}>
      <summary>
        <span className={`hbar ${x.state}`} />
        <span className="hmain">
          <span>
            <b>{x.name}</b>
            {admin && x.seller && <span className="muted small"> · {x.seller}</span>}
          </span>
          <span className="hsub">
            {x.state === "old" ? `Cập nhật ${timeAgo(x.h!.updatedAt)} · ` : ""}
            {sub}
            {x.inr > 0 ? ` · ${x.inr} phiếu INR đang mở` : ""}
          </span>
        </span>
        <span className="htags">
          {d ? (
            <>
              {d.bbe && <Tag ok={!bbeBad} warn={bbeWarn} label="BBE" />}
              {d.ship && <Tag ok={!shipBad} label="Ship" />}
              {g && <Tag ok={/top/i.test(g) ? true : /below/i.test(g) ? false : null} label={/top/i.test(g) ? "Top" : /below/i.test(g) ? "Below" : "Above"} />}
            </>
          ) : (
            <Tag ok={null} label="Chưa có" />
          )}
        </span>
      </summary>
      {d ? (
        <div className="hdet">
          {d.bbe && (
            <section>
              <h3>
                Trải nghiệm khách (BBE) · <span className={/compliant/i.test(d.bbe.status) ? "pos" : "neg"}>{d.bbe.status || "—"}</span>
              </h3>
              <table>
                <thead>
                  <tr>
                    <th></th>
                    <th className="num">Acc</th>
                    <th className="num">TB thị trường</th>
                  </tr>
                </thead>
                <tbody>
                  {d.bbe.rows.map((b) => (
                    <tr key={b.key}>
                      <td>{b.label}</td>
                      <td className={`num ${b.market != null && b.ratio.num && b.ratio.rate > b.market ? "neg" : ""}`}>{r(b.ratio)}</td>
                      <td className="num">{b.market != null ? pct(b.market) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted small">
                Khoảng đánh giá {d.bbe.rows[0]?.window ?? "—"} · đánh giá tiếp {dm(d.bbe.next)}
              </p>
            </section>
          )}
          {d.ship && (
            <section>
              <h3>
                Shipping Service Standard · <span className={/compliant/i.test(d.ship.status) ? "pos" : "neg"}>{d.ship.status || "—"}</span>
              </h3>
              <table>
                <thead>
                  <tr>
                    <th></th>
                    <th className="num">A-Scan</th>
                    <th className="num">A-Scan đúng hạn</th>
                  </tr>
                </thead>
                <tbody>
                  {d.ship.rows
                    .filter((s) => s.ascan.den > 0 || /total|evaluated/i.test(s.label))
                    .map((s) => (
                      <tr key={s.label} className={/evaluated/i.test(s.label) ? "hl" : ""}>
                        <td>{s.label.replace(/^Ship to /, "→ ")}</td>
                        <td className="num">{r(s.ascan)}</td>
                        <td className="num">{r(s.ontime)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
              <p className="muted small">
                Dòng tô màu là dòng eBay tính điểm · khoảng {d.ship.window ?? "—"} · đánh giá tiếp {dm(d.ship.next)}
              </p>
            </section>
          )}
          {d.level && (
            <section>
              <h3>Cấp người bán</h3>
              <table>
                <thead>
                  <tr>
                    <th></th>
                    {d.level.sites.map((s) => (
                      <th key={s}>{s}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Hiện tại</td>
                    {d.level.current.map((c, i) => (
                      <td key={i} className={/below/i.test(c) ? "neg" : /top/i.test(c) ? "pos" : ""}>
                        {c}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Dự báo</td>
                    {d.level.forecast.map((c, i) => (
                      <td key={i} className={/below/i.test(c) ? "neg" : /top/i.test(c) ? "pos" : ""}>
                        {c}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </section>
          )}
          {d.metrics && (d.metrics.inr || d.metrics.inad) && (
            <section>
              <h3>Service metrics (so với người bán tương tự)</h3>
              <table>
                <thead>
                  <tr>
                    <th></th>
                    <th className="num">Very high</th>
                    <th className="num">High</th>
                    <th className="num">Average</th>
                    <th className="num">Low</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ["INR", d.metrics.inr],
                      ["Trả hàng (INAD)", d.metrics.inad],
                    ] as const
                  ).map(([lbl, m]) =>
                    m ? (
                      <tr key={lbl}>
                        <td>{lbl}</td>
                        {m.current.slice(0, 4).map((v, i) => (
                          <td key={i} className={`num ${v && i === 0 ? "neg" : v && i === 1 ? "hwarn" : ""}`}>
                            {v}
                            {m.forecast[i] !== v ? <span className="muted small"> → {m.forecast[i]}</span> : null}
                          </td>
                        ))}
                      </tr>
                    ) : null,
                  )}
                </tbody>
              </table>
            </section>
          )}
          <p className="muted small">
            Cập nhật {timeAgo(x.h!.updatedAt)} ·{" "}
            <a href={HEALTH_URL} target="_blank" rel="noreferrer">
              Mở trang eBay
            </a>
            {x.inr > 0 && (
              <>
                {" "}
                · <Link href={`/issues?tab=open&acc=${x.id}&type=INR`}>{x.inr} phiếu INR đang mở</Link>
              </>
            )}
          </p>
        </div>
      ) : (
        <div className="hdet muted">
          Mở{" "}
          <a href={HEALTH_URL} target="_blank" rel="noreferrer">
            trang Performance Dashboard
          </a>{" "}
          trên trình duyệt của acc này (đã cài tiện ích 0.5.0) để gửi số về.
        </div>
      )}
    </details>
  );
}
