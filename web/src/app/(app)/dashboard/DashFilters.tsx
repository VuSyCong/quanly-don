"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Opt = { id: string; name: string };
type Acc = Opt & { sellerId: string };
export type DashValues = { range?: string; from?: string; to?: string; seller?: string; acc?: string };

const TIME_OPTS: [string, string][] = [
  ["today", "Hôm nay"],
  ["yesterday", "Hôm qua"],
  ["7d", "7 ngày"],
  ["30d", "30 ngày"],
  ["31d", "31 ngày"],
  ["month", "Tháng này"],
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

/** Bộ lọc trang Doanh thu / Thống kê đơn: Thời gian · Seller · Acc — đổi là lọc ngay. */
export function DashFilters({ values, from, to, sellers, accounts, basePath = "/dashboard", defaultRange = "30d" }: { values: DashValues; from: string; to: string; sellers?: Opt[]; accounts: Acc[]; basePath?: string; defaultRange?: string }) {
  const router = useRouter();
  const range = values.range || defaultRange;
  const [t, setT] = useState(range);
  const [f, setF] = useState(range === "custom" ? from : "");
  const [tt, setTt] = useState(range === "custom" ? to : "");

  const go = (patch: DashValues) => {
    const v: DashValues = { ...values, ...patch };
    if (v.range !== "custom") {
      v.from = undefined;
      v.to = undefined;
    }
    if (v.range === defaultRange) v.range = undefined;
    const p = new URLSearchParams();
    for (const [k, val] of Object.entries(v)) if (val) p.set(k, val);
    router.push(`${basePath}?${p}`);
  };
  const accs = accounts.filter((a) => !values.seller || a.sellerId === values.seller);
  const active = range !== defaultRange || !!values.seller || !!values.acc;

  return (
    <div className="ofilters">
      <div className="ofrow">
        <label className="ofield">
          <span>Thời gian</span>
          <div className="fwrap">
            <select
              value={t}
              onChange={(e) => {
                const v = e.target.value;
                setT(v);
                if (v !== "custom") go({ range: v });
              }}
            >
              {TIME_OPTS.filter(([k]) => k !== "31d" || basePath === "/ads").map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <Clear
              show={t !== defaultRange}
              label="thời gian"
              onClick={() => {
                setT(defaultRange);
                go({ range: defaultRange });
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
                value={f}
                onChange={(e) => {
                  setF(e.target.value);
                  if (e.target.value && tt) go({ range: "custom", from: e.target.value, to: tt });
                }}
              />
            </label>
            <label className="ofield date">
              <span>Đến ngày</span>
              <input
                type="date"
                value={tt}
                onChange={(e) => {
                  setTt(e.target.value);
                  if (f && e.target.value) go({ range: "custom", from: f, to: e.target.value });
                }}
              />
            </label>
          </>
        )}
        {sellers && (
          <label className="ofield">
            <span>Seller</span>
            <div className="fwrap">
              <select value={values.seller ?? ""} onChange={(e) => go({ seller: e.target.value || undefined, acc: undefined })}>
                <option value="">Tất cả</option>
                {sellers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <Clear show={!!values.seller} label="seller" onClick={() => go({ seller: undefined, acc: undefined })} />
            </div>
          </label>
        )}
        <label className="ofield">
          <span>Acc</span>
          <div className="fwrap">
            <select value={values.acc ?? ""} onChange={(e) => go({ acc: e.target.value || undefined })}>
              <option value="">Tất cả</option>
              {accs.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <Clear show={!!values.acc} label="acc" onClick={() => go({ acc: undefined })} />
          </div>
        </label>
        {active && (
          <a className="btn small ghost oclear" href={basePath}>
            Xoá lọc
          </a>
        )}
      </div>
    </div>
  );
}
