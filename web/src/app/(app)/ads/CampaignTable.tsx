"use client";

import { useMemo, useState } from "react";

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

const TYPE: Record<Camp["type"], string> = { PRIORITY: "Priority", OFFSITE: "Offsite", GENERAL: "General" };
const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const div = (a: number, b: number) => (b > 0 ? a / b : null);

type Col = { k: string; label: string; v: (c: Camp) => number | string | null; fmt?: (x: number) => string; num?: boolean };
const COLS: Col[] = [
  { k: "acc", label: "Acc", v: (c) => c.acc },
  { k: "name", label: "Chiến dịch", v: (c) => c.name },
  { k: "type", label: "Loại", v: (c) => TYPE[c.type] },
  { k: "budget", label: "Budget / ngày", v: (c) => c.budget, fmt: usd, num: true },
  { k: "listings", label: "Listings", v: (c) => c.listings, num: true },
  { k: "impressions", label: "Impressions", v: (c) => c.impressions, fmt: (x) => x.toLocaleString("en-US"), num: true },
  { k: "clicks", label: "Clicks", v: (c) => c.clicks, fmt: (x) => x.toLocaleString("en-US"), num: true },
  { k: "ctr", label: "CTR", v: (c) => div(c.clicks, c.impressions), fmt: (x) => (x * 100).toFixed(2) + "%", num: true },
  { k: "sold", label: "Sold", v: (c) => c.sold, num: true },
  { k: "cpc", label: "Avg CPC", v: (c) => div(c.fees, c.clicks), fmt: usd, num: true },
  { k: "sales", label: "Total sales", v: (c) => c.sales, fmt: usd, num: true },
  { k: "fees", label: "Ad fees", v: (c) => c.fees, fmt: usd, num: true },
  { k: "roas", label: "ROAS", v: (c) => div(c.sales, c.fees), fmt: (x) => x.toFixed(2), num: true },
  { k: "acos", label: "ACOS", v: (c) => div(c.fees, c.sales), fmt: (x) => (x * 100).toFixed(1) + "%", num: true },
  { k: "cps", label: "Chi phí / sp bán", v: (c) => div(c.fees, c.sold), fmt: usd, num: true },
  { k: "conv", label: "Tỉ lệ chốt", v: (c) => div(c.sold, c.clicks), fmt: (x) => (x * 100).toFixed(1) + "%", num: true },
];

/** Bảng Campaign overview như eBay: bấm tiêu đề cột để sắp xếp. */
export function CampaignTable({ rows }: { rows: Camp[] }) {
  const [sort, setSort] = useState<{ k: string; desc: boolean }>({ k: "fees", desc: true });
  const sorted = useMemo(() => {
    const col = COLS.find((c) => c.k === sort.k)!;
    return [...rows].sort((a, b) => {
      const va = col.v(a);
      const vb = col.v(b);
      if (va === null) return 1;
      if (vb === null) return -1;
      const r = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
      return sort.desc ? -r : r;
    });
  }, [rows, sort]);
  // Dòng Tổng: chỉ Priority + Offsite (General đã trừ trong earnings của eBay nên chỉ để xem)
  const total = useMemo(() => {
    const paid = rows.filter((r) => r.type !== "GENERAL");
    const sum = (f: (r: Camp) => number) => paid.reduce((a, r) => a + f(r), 0);
    const budgets = paid.filter((r) => r.budget !== null);
    return {
      key: "total",
      acc: "",
      name: "",
      type: "PRIORITY",
      budget: budgets.length ? budgets.reduce((a, r) => a + r.budget!, 0) : null,
      listings: null,
      impressions: sum((r) => r.impressions),
      clicks: sum((r) => r.clicks),
      sold: sum((r) => r.sold),
      sales: sum((r) => r.sales),
      fees: sum((r) => r.fees),
      limited: false,
    } satisfies Camp as Camp;
  }, [rows]);
  if (!rows.length) return <p className="muted">Chưa có số chiến dịch trong khoảng này.</p>;
  return (
    <div className="tablewrap">
      <table className="table camptable">
        <thead>
          <tr>
            {COLS.map((c) => (
              <th key={c.k} className={c.num ? "num" : ""}>
                <button type="button" className="sortbtn" onClick={() => setSort({ k: c.k, desc: sort.k === c.k ? !sort.desc : !!c.num })}>
                  {c.label}
                  {sort.k === c.k ? (sort.desc ? " ▾" : " ▴") : ""}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={`${r.acc}|${r.key}`} className={r.type === "GENERAL" ? "muted" : ""}>
              {COLS.map((c) => {
                const v = c.v(r);
                return (
                  <td key={c.k} className={c.num ? "num" : ""}>
                    {v === null ? "—" : typeof v === "number" && c.fmt ? c.fmt(v) : String(v)}
                    {c.k === "name" && r.limited && <span className="badge bad" style={{ marginLeft: 6 }}>hết budget</span>}
                    {c.k === "type" && r.type === "GENERAL" && <span className="badge" style={{ marginLeft: 6 }}>chỉ xem</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="totalrow">
            {COLS.map((c, i) => {
              const v = c.k === "listings" ? null : c.v(total);
              return (
                <td key={c.k} className={c.num ? "num" : ""}>
                  {i === 0 ? "Tổng" : i === 1 ? <span className="muted">Priority + Offsite</span> : i === 2 ? "" : v === null ? "—" : typeof v === "number" && c.fmt ? c.fmt(v) : String(v)}
                </td>
              );
            })}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
