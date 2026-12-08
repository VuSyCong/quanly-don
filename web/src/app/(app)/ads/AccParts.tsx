"use client";

import { useEffect, useMemo, useState } from "react";
import { setAdsOff } from "./actions";

export type AccRow = { id: string; name: string; fee: number; sales: number; clicks: number; limited: boolean };

const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const LIMIT = 10;

type Col = { k: string; label: string; v: (r: AccRow) => number | string | null; fmt?: (x: number) => string; num?: boolean };
const COLS: Col[] = [
  { k: "name", label: "Acc eBay", v: (r) => r.name },
  { k: "fee", label: "Phí ads", v: (r) => r.fee, fmt: usd, num: true },
  { k: "clicks", label: "Clicks", v: (r) => r.clicks || null, fmt: (x) => x.toLocaleString("en-US"), num: true },
  { k: "cpc", label: "CPC", v: (r) => (r.clicks ? r.fee / r.clicks : null), fmt: usd, num: true },
  { k: "roas", label: "ROAS", v: (r) => (r.fee > 0 ? r.sales / r.fee : null), fmt: (x) => x.toFixed(2), num: true },
];

/** Bảng theo acc: chỉ acc có phí ads, mặc định 10 dòng phí cao nhất; acc không có phí gộp 1 dòng cuối. */
export function AccTable({ rows }: { rows: AccRow[] }) {
  const [sort, setSort] = useState<{ k: string; desc: boolean }>({ k: "fee", desc: true });
  const [all, setAll] = useState(false);
  const [showZero, setShowZero] = useState(false);
  const withAds = rows.filter((r) => r.fee > 0);
  const zero = rows.filter((r) => r.fee <= 0);
  const sorted = useMemo(() => {
    const col = COLS.find((c) => c.k === sort.k)!;
    return [...withAds].sort((a, b) => {
      const va = col.v(a);
      const vb = col.v(b);
      if (va === null) return 1;
      if (vb === null) return -1;
      const r = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
      return sort.desc ? -r : r;
    });
  }, [withAds, sort]);
  const list = all ? sorted : sorted.slice(0, LIMIT);

  return (
    <>
      <table className="table">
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
            <th></th>
          </tr>
        </thead>
        <tbody>
          {!withAds.length && (
            <tr>
              <td colSpan={6} className="muted">
                Chưa acc nào có phí ads trong khoảng này.
              </td>
            </tr>
          )}
          {list.map((r) => (
            <tr key={r.id}>
              {COLS.map((c) => {
                const v = c.v(r);
                return (
                  <td key={c.k} className={c.num ? "num" : ""}>
                    {c.k === "fee" ? <b>{usd(r.fee)}</b> : v === null ? "—" : typeof v === "number" && c.fmt ? c.fmt(v) : String(v)}
                  </td>
                );
              })}
              <td>{r.limited && <span className="badge bad">hết budget</span>}</td>
            </tr>
          ))}
          {zero.length > 0 && (
            <tr className="muted">
              <td colSpan={6}>
                <button type="button" className="linkbtn" onClick={() => setShowZero(!showZero)}>
                  {showZero ? "▾" : "▸"} {zero.length} acc không có phí ads
                </button>
                {showZero && <div style={{ marginTop: 6 }}>{zero.map((z) => z.name).join(" · ")}</div>}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {sorted.length > LIMIT && (
        <button type="button" className="linkbtn" style={{ marginTop: 8 }} onClick={() => setAll(!all)}>
          {all ? "Thu gọn" : `Xem tất cả ${sorted.length} acc`}
        </button>
      )}
    </>
  );
}

/** Ô "Acc thiếu ads": chỉ hiện số, bấm để xem acc nào thiếu ngày nào. */
export function MissingTile({ items }: { items: { id: string; name: string; days: string[] }[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  return (
    <>
      <button
        type="button"
        className={`kpi kpibtn${items.length ? "" : " empty"}`}
        onClick={() => items.length && setOpen(true)}
        disabled={!items.length}
        title={items.length ? "Bấm để xem chi tiết" : undefined}
      >
        <div className="lbl">Acc thiếu ads</div>
        <div className="val" style={items.length ? { color: "var(--warn)" } : undefined}>
          {items.length}
        </div>
        <div className="sub">{items.length ? "Bấm để xem chi tiết" : "Đã gửi đủ tới hôm qua"}</div>
      </button>
      {open && (
        <div className="popscrim" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="popbox card" role="dialog" aria-label="Acc thiếu ads">
            <div className="row" style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
              <h2 style={{ margin: 0, flex: 1 }}>Acc thiếu ads ({items.length})</h2>
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                Đóng
              </button>
            </div>
            <p className="muted" style={{ marginTop: 0 }}>
              Seller mở trang Advertising của acc, chọn từng ngày dưới đây rồi bấm gửi bằng tiện ích. Acc nào không chạy quảng cáo thì bấm “Không chạy ads” để thôi nhắc.
            </p>
            <table className="table">
              <thead>
                <tr>
                  <th>Acc eBay</th>
                  <th className="num">Số ngày</th>
                  <th>Ngày thiếu</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.name}>
                    <td>{it.name}</td>
                    <td className="num">{it.days.length}</td>
                    <td>{it.days.map(dm).join(", ")}</td>
                    <td>
                      <form action={setAdsOff}>
                        <input type="hidden" name="accountId" value={it.id} />
                        <input type="hidden" name="off" value="1" />
                        <button className="btn small secondary" title="Acc này không chạy quảng cáo: thôi nhắc gửi ads">
                          Không chạy ads
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
