"use client";

import { useState } from "react";

type Day = { day: string; earnings: number; profit: number; orders: number };
const KINDS = [
  { k: "earnings", label: "Doanh thu", color: "#257de0", money: true },
  { k: "profit", label: "Lợi nhuận", color: "#f47230", money: true },
  { k: "orders", label: "Số đơn", color: "#7a5af8", money: false },
] as const;
const fmt = (n: number, money: boolean) =>
  money ? (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 }) : n.toLocaleString("en-US");

/** Biểu đồ gọn cho điện thoại: 1 khung, nút chuyển Doanh thu / Lợi nhuận / Số đơn, chạm cột xem số. */
export function MobileChart({ days }: { days: Day[] }) {
  const [kind, setKind] = useState<(typeof KINDS)[number]["k"]>("earnings");
  const [sel, setSel] = useState<number | null>(null);
  const K = KINDS.find((x) => x.k === kind)!;
  const vals = days.map((d) => d[kind]);
  const W = 340;
  const H = 170;
  const padL = 40;
  const padB = 22;
  const padT = 8;
  const rawMax = Math.max(1, ...vals);
  const rawMin = Math.min(0, ...vals);
  const rough = (rawMax - rawMin) / 3;
  const mag = 10 ** Math.floor(Math.log10(rough || 1));
  const step = [1, 2, 5, 10].map((x) => x * mag).find((v) => v >= rough) ?? mag;
  const max = Math.ceil(rawMax / step) * step;
  const min = Math.floor(rawMin / step) * step;
  const y = (v: number) => padT + ((max - v) / (max - min || 1)) * (H - padT - padB);
  const slot = (W - padL) / Math.max(1, days.length);
  const bw = Math.max(2, Math.min(16, slot - 3));
  const ticks: number[] = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(v);
  const every = Math.ceil(days.length / 4);
  const s = sel !== null ? days[sel] : null;
  return (
    <div className="mchart">
      <div className="mseg" role="tablist">
        {KINDS.map((x) => (
          <button key={x.k} type="button" role="tab" aria-selected={kind === x.k} className={kind === x.k ? "on" : ""} onClick={() => setKind(x.k)}>
            {x.label}
          </button>
        ))}
      </div>
      <div className="mchartsel">
        {s ? (
          <>
            <b>{fmt(s[kind], K.money)}</b> ngày {s.day.slice(8)}/{s.day.slice(5, 7)}
          </>
        ) : (
          <span className="muted">Chạm vào cột để xem số của ngày</span>
        )}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${K.label} theo ngày`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W} y1={y(t)} y2={y(t)} style={{ stroke: "var(--line)" }} />
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" fontSize={11} style={{ fill: "var(--muted)" }}>
              {fmt(t, K.money)}
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const v = d[kind];
          const top = Math.min(y(v), y(0));
          const h = Math.max(v ? 1.5 : 0, Math.abs(y(v) - y(0)));
          const cx = padL + slot * i + slot / 2;
          return (
            <g key={d.day} onClick={() => setSel(sel === i ? null : i)}>
              <rect x={padL + slot * i} y={0} width={slot} height={H} fill="transparent" />
              <rect x={cx - bw / 2} y={top} width={bw} height={h} rx={Math.min(3, bw / 2)} fill={K.color} opacity={sel === null || sel === i ? 1 : 0.35} />
              {i % every === 0 && (
                <text x={cx} y={H - 6} textAnchor="middle" fontSize={11} style={{ fill: "var(--muted)" }}>
                  {d.day.slice(8)}/{d.day.slice(5, 7)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
