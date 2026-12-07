"use client";

import { Fragment, useEffect, useMemo, useState } from "react";

export type Camp = {
  key: string;
  acc: string;
  name: string;
  type: "PRIORITY" | "OFFSITE" | "GENERAL";
  budget: number | null;
  listings: number | null;
  impressions: number;
  clicks: number;
  sold: number;
  sales: number;
  fees: number;
  limited: boolean;
};

const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd0 = (n: number) => "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const int = (n: number) => n.toLocaleString("en-US");
const div = (a: number, b: number) => (b > 0 ? a / b : null);

/** Ngưỡng màu ROAS (tạm): ≥ 3 tốt, 1.5–3 tạm, dưới 1.5 cần xem lại. */
const ROAS_GOOD = 3;
const ROAS_OK = 1.5;
const roasTone = (r: number | null) => (r === null ? "" : r >= ROAS_GOOD ? "rgood" : r >= ROAS_OK ? "rmid" : "rbad");

type Col = { k: string; label: string; v: (c: Camp) => number | null; fmt: (x: number) => string; extra?: boolean };
const COLS: Col[] = [
  { k: "budget", label: "Budget/ngày", v: (c) => c.budget, fmt: usd0 },
  { k: "fees", label: "Phí ads", v: (c) => c.fees, fmt: usd },
  { k: "sales", label: "Sales", v: (c) => c.sales, fmt: usd },
  { k: "roas", label: "ROAS", v: (c) => div(c.sales, c.fees), fmt: (x) => x.toFixed(2) },
  { k: "sold", label: "Sold", v: (c) => c.sold, fmt: int },
  { k: "clicks", label: "Clicks", v: (c) => c.clicks, fmt: int },
  { k: "impressions", label: "Impressions", v: (c) => c.impressions, fmt: int, extra: true },
  { k: "ctr", label: "CTR", v: (c) => div(c.clicks, c.impressions), fmt: (x) => (x * 100).toFixed(2) + "%", extra: true },
  { k: "cpc", label: "CPC", v: (c) => div(c.fees, c.clicks), fmt: usd, extra: true },
  { k: "acos", label: "ACOS", v: (c) => div(c.fees, c.sales), fmt: (x) => (x * 100).toFixed(1) + "%", extra: true },
  { k: "cps", label: "Phí / sp bán", v: (c) => div(c.fees, c.sold), fmt: usd, extra: true },
  { k: "conv", label: "Tỉ lệ chốt", v: (c) => div(c.sold, c.clicks), fmt: (x) => (x * 100).toFixed(1) + "%", extra: true },
  { k: "listings", label: "Listings", v: (c) => c.listings, fmt: int, extra: true },
];

/** "Priority 2 - 12/01/2026, 00:37" → tên "Priority 2", ngày tạo "01/12/2026". */
function splitName(name: string) {
  const m = name.match(/^(.*?)\s*-\s*(\d{2})\/(\d{2})\/(\d{4}),?\s*\d{1,2}:\d{2}\s*$/);
  return m ? { title: m[1] || name, created: `${m[3]}/${m[2]}/${m[4]}` } : { title: name, created: null };
}

function sum(list: Camp[], acc: string, key: string): Camp {
  const s = (f: (r: Camp) => number) => list.reduce((a, r) => a + f(r), 0);
  const budgets = list.filter((r) => r.budget !== null);
  return {
    key,
    acc,
    name: "",
    type: "PRIORITY",
    budget: budgets.length ? budgets.reduce((a, r) => a + r.budget!, 0) : null,
    listings: null,
    impressions: s((r) => r.impressions),
    clicks: s((r) => r.clicks),
    sold: s((r) => r.sold),
    sales: s((r) => r.sales),
    fees: s((r) => r.fees),
    limited: list.some((r) => r.limited),
  };
}

const LS_EXTRA = "qld-ads-extra";

/** Bảng chiến dịch: nhóm theo acc (bấm để mở), cột gọn, ROAS tô màu, General tách riêng. */
export function CampaignTable({ rows, idle = [] }: { rows: Camp[]; idle?: string[] }) {
  const [sort, setSort] = useState<{ k: string; desc: boolean }>({ k: "fees", desc: true });
  const [extra, setExtra] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [genOpen, setGenOpen] = useState(false);
  const [idleOpen, setIdleOpen] = useState(false);
  useEffect(() => {
    try {
      setExtra(localStorage.getItem(LS_EXTRA) === "1");
    } catch {}
  }, []);
  const cols = COLS.filter((c) => extra || !c.extra);

  const paid = useMemo(() => rows.filter((r) => r.type !== "GENERAL"), [rows]);
  const general = useMemo(() => rows.filter((r) => r.type === "GENERAL"), [rows]);
  const cmp = useMemo(() => {
    const col = COLS.find((c) => c.k === sort.k) ?? COLS[1];
    return (a: Camp, b: Camp) => {
      const va = col.v(a);
      const vb = col.v(b);
      if (va === null) return 1;
      if (vb === null) return -1;
      return sort.desc ? vb - va : va - vb;
    };
  }, [sort]);
  const groups = useMemo(() => {
    const by = new Map<string, Camp[]>();
    for (const r of paid) by.set(r.acc, [...(by.get(r.acc) ?? []), r]);
    return [...by.entries()].map(([acc, list]) => ({ acc, list: [...list].sort(cmp), tot: sum(list, acc, `acc:${acc}`) })).sort((a, b) => cmp(a.tot, b.tot));
  }, [paid, cmp]);
  // Mặc định mở acc tốn phí ads nhiều nhất
  const topAcc = useMemo(() => [...groups].sort((a, b) => b.tot.fees - a.tot.fees)[0]?.acc, [groups]);
  const isOpen = (acc: string) => open[acc] ?? acc === topAcc;
  const total = useMemo(() => sum(paid, "", "total"), [paid]);
  const genTot = useMemo(() => sum(general, "", "general"), [general]);

  if (!rows.length)
    return (
      <p className="muted">
        Chưa có số chiến dịch trong khoảng này.{idle.length ? ` ${idle.length} acc không có phí ads: ${idle.join(", ")}.` : ""}
      </p>
    );

  const cells = (c: Camp) =>
    cols.map((col) => {
      const v = col.v(c);
      return (
        <td key={col.k} className={`num${col.k === "roas" ? ` ${roasTone(v)}` : ""}`}>
          {v === null ? "—" : col.fmt(v)}
        </td>
      );
    });
  const campCell = (r: Camp) => {
    const legacy = /\(tổng\)$/.test(r.name);
    const { title, created } = splitName(r.name);
    return (
      <td className="cname">
        <span className="cn">
          <span className={`ctype ${r.type.toLowerCase()}`}>{r.type === "PRIORITY" ? "Priority" : r.type === "OFFSITE" ? "Offsite" : "General"}</span>
          {legacy ? "Dữ liệu cũ (tổng)" : title}
          {r.limited && <span className="badge bad">hết budget</span>}
        </span>
        {legacy ? (
          <span className="cdate">Gửi lại ngày này bằng tiện ích mới để xem từng chiến dịch</span>
        ) : (
          created && <span className="cdate">tạo {created}</span>
        )}
      </td>
    );
  };
  const nLimited = (list: Camp[]) => list.filter((r) => r.limited).length;

  return (
    <div className="campwrap">
      <div className="camptools">
        <button
          type="button"
          className={`btn secondary small${extra ? " on" : ""}`}
          aria-pressed={extra}
          onClick={() => {
            setExtra(!extra);
            try {
              localStorage.setItem(LS_EXTRA, extra ? "0" : "1");
            } catch {}
          }}
        >
          {extra ? "Ẩn bớt cột" : "Thêm cột"}
        </button>
        <span className="muted small">Bấm tên acc để mở / đóng · bấm tiêu đề cột để sắp xếp</span>
      </div>

      {/* Máy tính: bảng nhóm theo acc */}
      <div className="tablewrap deskonly">
        <table className="table camptable">
          <thead>
            <tr>
              <th>Chiến dịch</th>
              {cols.map((c) => (
                <th key={c.k} className="num">
                  <button type="button" className="sortbtn" onClick={() => setSort({ k: c.k, desc: sort.k === c.k ? !sort.desc : true })}>
                    {c.label}
                    {sort.k === c.k ? (sort.desc ? " ▾" : " ▴") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g.acc}>
                <tr className="accrow" onClick={() => setOpen({ ...open, [g.acc]: !isOpen(g.acc) })}>
                  <td>
                    <button type="button" className="acctoggle" aria-expanded={isOpen(g.acc)}>
                      <span className="chev">{isOpen(g.acc) ? "▾" : "▸"}</span>
                      {g.acc}
                      <span className="muted small"> · {g.list.length} chiến dịch</span>
                      {nLimited(g.list) > 0 && <span className="badge bad">{nLimited(g.list)} hết budget</span>}
                    </button>
                  </td>
                  {cells(g.tot)}
                </tr>
                {isOpen(g.acc) &&
                  g.list.map((r) => (
                    <tr key={`${g.acc}|${r.key}`} className="camprow">
                      {campCell(r)}
                      {cells(r)}
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr className="totalrow">
              <td>Tổng Priority + Offsite</td>
              {cells(total)}
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Điện thoại: mỗi acc một thẻ */}
      <div className="mobonly mcamps">
        {groups.map((g) => (
          <details key={g.acc} className="mcamp" open={g.acc === topAcc}>
            <summary>
              <span className="mcacc">
                {g.acc}
                {nLimited(g.list) > 0 && <span className="badge bad">{nLimited(g.list)} hết budget</span>}
              </span>
              <span className="mcnums">
                <b>{usd(g.tot.fees)}</b>
                <span className={roasTone(div(g.tot.sales, g.tot.fees))}>ROAS {div(g.tot.sales, g.tot.fees)?.toFixed(2) ?? "—"}</span>
              </span>
            </summary>
            {g.list.map((r) => {
              const { title } = splitName(r.name);
              const roas = div(r.sales, r.fees);
              return (
                <div key={r.key} className="mcrow">
                  <div className="mcname">
                    <span className={`ctype ${r.type.toLowerCase()}`}>{r.type === "PRIORITY" ? "Priority" : "Offsite"}</span>
                    {/\(tổng\)$/.test(r.name) ? "Dữ liệu cũ (tổng)" : title}
                    {r.limited && <span className="badge bad">hết budget</span>}
                  </div>
                  <div className="mcgrid">
                    <span>
                      Phí <b>{usd(r.fees)}</b>
                    </span>
                    <span>
                      Sales <b>{usd(r.sales)}</b>
                    </span>
                    <span className={roasTone(roas)}>
                      ROAS <b>{roas?.toFixed(2) ?? "—"}</b>
                    </span>
                    <span>
                      Sold <b>{int(r.sold)}</b> · Clicks <b>{int(r.clicks)}</b>
                    </span>
                  </div>
                </div>
              );
            })}
          </details>
        ))}
        <div className="mcamp mctotal">
          <span>Tổng Priority + Offsite</span>
          <span className="mcnums">
            <b>{usd(total.fees)}</b>
            <span className={roasTone(div(total.sales, total.fees))}>ROAS {div(total.sales, total.fees)?.toFixed(2) ?? "—"}</span>
          </span>
        </div>
      </div>

      {general.length > 0 && (
        <div className="genbox">
          <button type="button" className="gentoggle" aria-expanded={genOpen} onClick={() => setGenOpen(!genOpen)}>
            <span className="chev">{genOpen ? "▾" : "▸"}</span>
            General (chỉ xem, eBay đã trừ trong earnings) · {general.length} chiến dịch · phí {usd(genTot.fees)} · ROAS{" "}
            {div(genTot.sales, genTot.fees)?.toFixed(2) ?? "—"}
          </button>
          {genOpen && (
            <div className="tablewrap">
              <table className="table camptable gentable">
                <thead>
                  <tr>
                    <th>Acc · chiến dịch</th>
                    {cols.map((c) => (
                      <th key={c.k} className="num">
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[...general].sort(cmp).map((r) => (
                    <tr key={`${r.acc}|${r.key}`}>
                      <td>
                        {r.acc} · {splitName(r.name).title}
                      </td>
                      {cells(r)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {idle.length > 0 && (
        <div className="genbox">
          <button type="button" className="gentoggle" aria-expanded={idleOpen} onClick={() => setIdleOpen(!idleOpen)}>
            <span className="chev">{idleOpen ? "▾" : "▸"}</span>
            {idle.length} acc không có phí ads trong khoảng này
          </button>
          {idleOpen && <div className="muted" style={{ marginTop: 6 }}>{idle.join(" · ")}</div>}
        </div>
      )}
      <div className="roaslegend muted small">
        <span className="rgood">■</span> ROAS ≥ {ROAS_GOOD} tốt · <span className="rmid">■</span> {ROAS_OK} – {ROAS_GOOD} tạm · <span className="rbad">■</span> dưới {ROAS_OK} cần xem lại
      </div>
    </div>
  );
}
