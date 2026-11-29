"use client";

import { useState } from "react";

type Day = { day: string; earnings: number; profit: number; orders: number };
const C_REV = "#257de0";
const C_PROFIT = "#f47230";
const usd = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 });

/** Cột đôi theo ngày: doanh thu (earnings) và lợi nhuận tạm tính, cùng trục $. */
export function DailyChart({ days }: { days: Day[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000;
  const H = 240;
  const padL = 56;
  const padB = 24;
  const padT = 10;
  const rawMax = Math.max(1, ...days.map((d) => Math.max(d.earnings, d.profit)));
  const rawMin = Math.min(0, ...days.map((d) => d.profit));
  // Bước chia trục tròn số (1, 2, 5 × 10^n)
  const rough = (rawMax - rawMin) / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((v) => v >= rough)!;
  const max = Math.ceil(rawMax / step) * step;
  const min = Math.floor(rawMin / step) * step;
  const span = max - min;
  const y = (v: number) => padT + ((max - v) / span) * (H - padT - padB);
  const slot = (W - padL) / Math.max(1, days.length);
  const bw = Math.max(2, Math.min(18, (slot - 6) / 2));
  const ticks: number[] = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(v);
  const labelEvery = Math.ceil(days.length / 10);
  const h = hover !== null ? days[hover] : null;

  return (
    <div className="chartwrap">
      <div className="legend">
        <span>
          <i style={{ background: C_REV }} /> Doanh thu (earnings)
        </span>
        <span>
          <i style={{ background: C_PROFIT }} /> Lợi nhuận tạm tính
        </span>
      </div>
      <div style={{ position: "relative" }}>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Doanh thu và lợi nhuận theo ngày" onPointerLeave={() => setHover(null)}>
          {ticks.map((t, i) => (
            <g key={i}>
              <line x1={padL} x2={W} y1={y(t)} y2={y(t)} style={{ stroke: "var(--line)" }} strokeWidth={1} />
              <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize={11} style={{ fill: "var(--muted)" }}>
                {usd(t)}
              </text>
            </g>
          ))}
          <line x1={padL} x2={W} y1={y(0)} y2={y(0)} style={{ stroke: "var(--input-line)" }} strokeWidth={1} />
          {days.map((d, i) => {
            const cx = padL + slot * i + slot / 2;
            const bar = (v: number, x: number, color: string) => {
              const top = Math.min(y(v), y(0));
              const hh = Math.max(v === 0 ? 0 : 1, Math.abs(y(v) - y(0)));
              return <rect x={x} y={top} width={bw} height={hh} rx={Math.min(4, bw / 2)} fill={color} opacity={hover === null || hover === i ? 1 : 0.45} />;
            };
            return (
              <g key={d.day}>
                {bar(d.earnings, cx - bw - 1, C_REV)}
                {bar(d.profit, cx + 1, C_PROFIT)}
                {i % labelEvery === 0 && (
                  <text x={cx} y={H - 6} textAnchor="middle" fontSize={11} style={{ fill: "var(--muted)" }}>
                    {d.day.slice(8)}/{d.day.slice(5, 7)}
                  </text>
                )}
                <rect x={padL + slot * i} y={0} width={slot} height={H} fill="transparent" onPointerMove={() => setHover(i)} />
              </g>
            );
          })}
        </svg>
        {h && (
          <div className="charttip" style={{ left: `${((padL + slot * (hover! + 0.5)) / W) * 100}%` }}>
            <b>
              {h.day.slice(8)}/{h.day.slice(5, 7)}/{h.day.slice(0, 4)}
            </b>
            <div>{h.orders} đơn</div>
            <div>
              <i style={{ background: C_REV }} /> Doanh thu {usd(h.earnings)}
            </div>
            <div>
              <i style={{ background: C_PROFIT }} /> Lợi nhuận {usd(h.profit)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
