"use client";

import { useMemo, useState } from "react";

export type FRow = {
  id: string;
  name: string;
  seller: string;
  total: number | null;
  available: number | null;
  processing: number | null;
  onHold: number | null;
  schedule: string | null;
  updatedAt: string | null; // ISO
  stale: boolean;
  remind: boolean;
  daily: boolean;
};

type SortKey = "name" | "total" | "onHold" | "processing" | "available" | "age";
const usd = (n: number | null) => (n == null ? "—" : `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const sum = (xs: FRow[], k: "total" | "available" | "processing" | "onHold") => xs.reduce((s, r) => s + (r[k] ?? 0), 0);
const coming = (r: FRow) => !!r.updatedAt && r.daily && (r.available ?? 0) > 0;

function ago(iso: string) {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400_000);
  if (d <= 0) {
    const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3600_000);
    return h <= 0 ? "vừa xong" : `${h} giờ trước`;
  }
  return `${d} ngày trước`;
}

const FILTERS: { key: string; label: string; fn: (r: FRow) => boolean }[] = [
  { key: "all", label: "Tất cả", fn: () => true },
  { key: "remind", label: "Cần nhắc payout", fn: (r) => r.remind },
  { key: "coming", label: "Tiền sắp về", fn: coming },
  { key: "old", label: "Số cũ", fn: (r) => r.stale },
  { key: "none", label: "Chưa có số", fn: (r) => !r.updatedAt },
];

export default function FundsTable({ rows }: { rows: FRow[] }) {
  const [f, setF] = useState("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("available");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [all, setAll] = useState(false);

  const filter = FILTERS.find((x) => x.key === f)!;
  const ql = q.trim().toLowerCase();
  const shown = useMemo(
    () =>
      rows.filter(
        (r) => filter.fn(r) && (f === "none" || !!r.updatedAt) && (!ql || r.name.toLowerCase().includes(ql) || r.seller.toLowerCase().includes(ql)),
      ),
    [rows, filter, f, ql],
  );
  const groups = useMemo(() => {
    const m = new Map<string, FRow[]>();
    for (const r of shown) m.set(r.seller, [...(m.get(r.seller) ?? []), r]);
    const cmp = (a: FRow, b: FRow) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : sort === "age"
          ? (a.updatedAt ?? "").localeCompare(b.updatedAt ?? "")
          : (b[sort] ?? -Infinity) - (a[sort] ?? -Infinity);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "vi")).map(([s, list]) => [s, list.sort(cmp)] as const);
  }, [shown, sort]);
  const none = rows.filter((r) => !r.updatedAt);
  const expandAll = all || !!ql || f !== "all";

  const th = (k: SortKey, label: string, cls = "num") => (
    <th className={`${cls} sortable`} onClick={() => setSort(k)}>
      {label}
      {sort === k ? " ↓" : ""}
    </th>
  );
  const toggle = (s: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(s)) n.delete(s);
      else n.add(s);
      return n;
    });

  return (
    <section className="card">
      <div className="row wrap" style={{ gap: 6 }}>
        <nav className="chips">
          {FILTERS.map((x) => {
            const list = rows.filter(x.fn);
            return (
              <button key={x.key} type="button" className={`chip ${f === x.key ? "on" : ""}`} onClick={() => setF(x.key)}>
                {x.label} {list.length}
                {x.key === "coming" && list.length > 0 && ` · ${usd(sum(list, "available"))}`}
              </button>
            );
          })}
        </nav>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm acc hoặc seller" style={{ flex: 1, minWidth: 180 }} />
        {f === "all" && !ql && (
          <button
            type="button"
            className="btn small secondary"
            onClick={() => {
              setAll(!all);
              if (all) setOpen(new Set());
            }}
          >
            {all ? "Thu hết" : "Mở hết"}
          </button>
        )}
      </div>

      <div className="tablewrap">
        <table className="ftable">
          <thead>
            <tr>
              {th("name", "Acc", "")}
              {th("total", "Tổng")}
              {th("onHold", "Hold")}
              {th("processing", "Xử lý")}
              {th("available", "Có thể rút")}
              <th>Payout</th>
              {th("age", "Cập nhật", "")}
            </tr>
          </thead>
          <tbody>
            {groups.map(([seller, list]) => {
              const isOpen = expandAll || open.has(seller);
              const has = list.filter((r) => r.updatedAt);
              const rem = list.filter((r) => r.remind).length;
              const av = sum(has, "available");
              return [
                <tr key={`g-${seller}`} className="fgroup" onClick={() => toggle(seller)}>
                  <td>
                    {isOpen ? "▾" : "▸"} {seller}{" "}
                    <span className="muted">
                      · {list.length} acc{rem > 0 && <span className="hwarn"> · {rem} cần nhắc</span>}
                    </span>
                  </td>
                  <td className="num">{has.length ? usd(sum(has, "total")) : "—"}</td>
                  <td className="num">{has.length ? usd(sum(has, "onHold")) : "—"}</td>
                  <td className="num">{has.length ? usd(sum(has, "processing")) : "—"}</td>
                  <td className={`num ${av < 0 ? "neg" : ""}`}>{has.length ? usd(av) : "—"}</td>
                  <td />
                  <td />
                </tr>,
                ...(isOpen
                  ? list.map((r) =>
                      r.updatedAt ? (
                        <tr key={r.id}>
                          <td className="facc">{r.name}</td>
                          <td className="num">{usd(r.total)}</td>
                          <td className="num">{usd(r.onHold)}</td>
                          <td className="num">{usd(r.processing)}</td>
                          <td className={`num ${(r.available ?? 0) < 0 ? "neg" : r.remind || coming(r) ? "pos" : ""}`}>
                            <b>{usd(r.available)}</b>
                          </td>
                          <td>{r.schedule ? <span className={`badge ${r.daily ? "good" : r.remind ? "warn" : ""}`}>{r.schedule}</span> : <span className="muted">—</span>}</td>
                          <td className="muted">
                            {ago(r.updatedAt)} {r.stale && <span className="badge warn">Cũ</span>}
                          </td>
                        </tr>
                      ) : (
                        <tr key={r.id}>
                          <td className="facc">{r.name}</td>
                          <td colSpan={6} className="muted">
                            Chưa có số · nhờ seller mở Payments → Summary
                          </td>
                        </tr>
                      ),
                    )
                  : []),
              ];
            })}
            {!groups.length && (
              <tr>
                <td colSpan={7} className="muted">
                  Không có acc nào.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {f === "all" && !ql && none.length > 0 && (
        <p className="muted small">
          {none.length} acc chưa có số: {none.slice(0, 10).map((r) => r.name).join(", ")}
          {none.length > 10 ? "…" : ""} ·{" "}
          <button type="button" className="linkbtn" onClick={() => setF("none")}>
            xem hết
          </button>
        </p>
      )}
    </section>
  );
}
