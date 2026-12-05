"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

type Acc = { id: string; name: string };
export type FilterValues = { q?: string; acc?: string; ship?: string; t?: string; from?: string; to?: string };

const TIME_OPTS: [string, string][] = [
  ["", "Tất cả"],
  ["today", "Hôm nay"],
  ["week", "Tuần này"],
  ["month", "Tháng này"],
  ["lastweek", "Tuần trước"],
  ["lastmonth", "Tháng trước"],
  ["custom", "Tuỳ chọn…"],
];

function Clear({ show, onClick, label }: { show: boolean; onClick: () => void; label: string }) {
  if (!show) return null;
  return (
    <button type="button" className="fclear" aria-label={`Xoá ${label}`} title="Xoá" onClick={onClick}>
      ×
    </button>
  );
}

/**
 * Hàng lọc kiểu Mango: Tìm kiếm · Acc · Hạn ship · Thời gian.
 * Đổi là lọc ngay (ô tìm: rời ô hoặc Enter; Shift+Enter xuống dòng).
 */
export function OrderFilters({ base, values, accounts, total }: { base: Record<string, string | undefined>; values: FilterValues; accounts: Acc[]; total: number }) {
  const router = useRouter();
  const [q, setQ] = useState(values.q ?? "");
  const [t, setT] = useState(values.t ?? "");
  const [from, setFrom] = useState(values.from ?? "");
  const [to, setTo] = useState(values.to ?? "");
  const lastQ = useRef(values.q ?? "");
  // Điện thoại: chỉ hiện ô tìm kiếm, các bộ lọc khác gói sau nút "Bộ lọc"
  const nActive = [values.acc, values.ship, values.t].filter(Boolean).length;
  const [open, setOpen] = useState(false);

  const go = (patch: FilterValues) => {
    const v: Record<string, string | undefined> = { ...base, ...values, ...patch };
    if (v.t !== "custom") {
      v.from = undefined;
      v.to = undefined;
    }
    const p = new URLSearchParams();
    for (const [k, val] of Object.entries(v)) if (val && k !== "page") p.set(k, val.trim());
    router.push(`/orders?${p}`);
  };
  const submitQ = (val: string) => {
    if (val.trim() === lastQ.current.trim()) return;
    lastQ.current = val;
    go({ q: val.trim() || undefined });
  };
  const active = !!(values.q || values.acc || values.ship || values.t);
  const clearHref = (() => {
    const p = new URLSearchParams();
    for (const [k, val] of Object.entries(base)) if (val) p.set(k, val);
    return `/orders?${p}`;
  })();

  return (
    <div className={`ofilters orderfilt${open ? " open" : ""}`}>
      <button type="button" className="btn secondary mfilterbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 6h16M7 12h10M10 18h4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        Bộ lọc{nActive ? ` (${nActive})` : ""}
      </button>
      <div className="ofrow">
        <label className="ofield search">
          <span>Tìm kiếm</span>
          <div className="fwrap">
            <textarea
              rows={1}
              value={q}
              placeholder="Mã đơn, tracking, Item ID…"
              onChange={(e) => setQ(e.target.value)}
              onBlur={() => submitQ(q)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submitQ(q);
                }
              }}
            />
            <Clear
              show={!!q}
              label="ô tìm"
              onClick={() => {
                setQ("");
                lastQ.current = "";
                if (values.q) go({ q: undefined });
              }}
            />
          </div>
        </label>
        <label className="ofield">
          <span>Acc</span>
          <div className="fwrap">
            <select value={values.acc ?? ""} onChange={(e) => go({ acc: e.target.value || undefined })}>
              <option value="">Tất cả</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <Clear show={!!values.acc} label="acc" onClick={() => go({ acc: undefined })} />
          </div>
        </label>
        <label className="ofield">
          <span>Hạn ship</span>
          <div className="fwrap">
            <select value={values.ship ?? ""} onChange={(e) => go({ ship: e.target.value || undefined })}>
              <option value="">Tất cả</option>
              <option value="overdue">Quá hạn</option>
              <option value="soon">Còn dưới 24 giờ</option>
            </select>
            <Clear show={!!values.ship} label="hạn ship" onClick={() => go({ ship: undefined })} />
          </div>
        </label>
        <label className="ofield">
          <span>Thời gian</span>
          <div className="fwrap">
            <select
              value={t}
              onChange={(e) => {
                const v = e.target.value;
                setT(v);
                if (v !== "custom") go({ t: v || undefined });
              }}
            >
              {TIME_OPTS.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <Clear
              show={!!t}
              label="thời gian"
              onClick={() => {
                setT("");
                setFrom("");
                setTo("");
                if (values.t) go({ t: undefined });
              }}
            />
          </div>
        </label>
        {t === "custom" && (
          <>
            <label className="ofield date">
              <span>Từ ngày</span>
              <input
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  if (e.target.value && to) go({ t: "custom", from: e.target.value, to });
                }}
              />
            </label>
            <label className="ofield date">
              <span>Đến ngày</span>
              <input
                type="date"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  if (from && e.target.value) go({ t: "custom", from, to: e.target.value });
                }}
              />
            </label>
          </>
        )}
        {active && (
          <a className="btn small ghost oclear" href={clearHref}>
            Xoá lọc
          </a>
        )}
      </div>
      <div className="muted small">{total} đơn</div>
    </div>
  );
}

/** Chọn số đơn mỗi trang (đặt cạnh nút Trước / Sau). */
export function PageSize({ size, params }: { size: number; params: Record<string, string | undefined> }) {
  const router = useRouter();
  return (
    <select
      aria-label="Số đơn mỗi trang"
      value={String(size)}
      onChange={(e) => {
        const p = new URLSearchParams();
        for (const [k, v] of Object.entries({ ...params, size: e.target.value === "50" ? undefined : e.target.value, page: undefined })) if (v) p.set(k, v);
        router.push(`/orders?${p}`);
      }}
    >
      <option value="50">50 / trang</option>
      <option value="100">100 / trang</option>
      <option value="200">200 / trang</option>
    </select>
  );
}
