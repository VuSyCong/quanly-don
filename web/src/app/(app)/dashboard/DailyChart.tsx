"use client";

import { useEffect, useState } from "react";

type Day = { day: string; earnings: number; profit: number; orders: number };
const C_REV = "#257de0";
const C_PROFIT = "#f47230";
const usd = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 });

/** Cột đôi theo ngày: doanh thu (earnings) và lợi nhuận tạm tính, cùng trục $. */
export function DailyChart({ days }: { days: Day[] }) {
  const [hover, setHover] = useState<number | null>(null);
  // Bật / tắt từng đường bằng cách bấm chú thích; luôn giữ ít nhất 1 đường. Nhớ lựa chọn trên máy này.
  const [show, setShow] = useState({ rev: true, profit: true });
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem("qld-dailychart") ?? "null") as { rev?: boolean; profit?: boolean } | null;
      if (v && (v.rev || v.profit)) setShow({ rev: !!v.rev, profit: !!v.profit });
    } catch {}
  }, []);
  const toggle = (k: "rev" | "profit") =>
    setShow((cur) => {
      const other = k === "rev" ? "profit" : "rev";
      const next = { ...cur, [k]: !cur[k] };
      if (!next.rev && !next.profit) next[other] = true;
      try {
        localStorage.setItem("qld-dailychart", JSON.stringify(next));
      } catch {}
      return next;
    });
  const W = 1000;
  const H = 240;
  const padL = 56;
  const padB = 24;
  const padT = 10;
  const vals = (d: Day) => [...(show.rev ? [d.earnings] : []), ...(show.profit ? [d.profit] : [])];
  const rawMax = Math.max(1, ...days.flatMap(vals));
  const rawMin = Math.min(0, ...days.flatMap(vals));
  // Bước chia trục tròn số (1, 2, 5 × 10^n)
  const rough = (rawMax - rawMin) / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((v) => v >= rough)!;
  const max = Math.ceil(rawMax / step) * step;
  const min = Math.floor(rawMin / step) * step;
  const span = max - min;
  const y = (v: number) => padT + ((max - v) / span) * (H - padT - padB);
  const slot = (W - padL) / Math.max(1, days.length);
  const both = show.rev && show.profit;
  const bw = Math.max(2, Math.min(both ? 18 : 28, both ? (slot - 6) / 2 : slot - 6));
  const ticks: number[] = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(v);
  const labelEvery = Math.ceil(days.length / 10);
  const h = hover !== null ? days[hover] : null;

  return (
    <div className="chartwrap">
      <div className="legend">
        <button type="button" className={`legbtn${show.rev ? "" : " off"}`} aria-pressed={show.rev} onClick={() => toggle("rev")} title="Bấm để ẩn / hiện">
          <i style={{ background: C_REV }} /> Doanh thu (earnings)
        </button>
        <button type="button" className={`legbtn${show.profit ? "" : " off"}`} aria-pressed={show.profit} onClick={() => toggle("profit")} title="Bấm để ẩn / hiện">
          <i style={{ background: C_PROFIT }} /> Lợi nhuận tạm tính
        </button>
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
                {show.rev && bar(d.earnings, both ? cx - bw - 1 : cx - bw / 2, C_REV)}
                {show.profit && bar(d.profit, both ? cx + 1 : cx - bw / 2, C_PROFIT)}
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
            {show.rev && (
              <div>
                <i style={{ background: C_REV }} /> Doanh thu {usd(h.earnings)}
              </div>
            )}
            {show.profit && (
              <div>
                <i style={{ background: C_PROFIT }} /> Lợi nhuận {usd(h.profit)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
