"use client";

import { useState } from "react";

/** Đường số đơn theo ngày (một đường Tổng, màu xanh thương hiệu). Lọc acc ở bộ lọc trên cùng. */
export function OrdersChart({ days, total }: { days: string[]; total: number[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000;
  const H = 220;
  const padL = 40;
  const padR = 12;
  const padB = 24;
  const padT = 10;
  const rawMax = Math.max(1, ...total);
  const rough = rawMax / 4;
  const mag = 10 ** Math.floor(Math.log10(Math.max(1, rough)));
  const step = Math.max(1, [1, 2, 5, 10].map((k) => k * mag).find((v) => v >= rough)!);
  const max = Math.ceil(rawMax / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= max; v += step) ticks.push(v);
  const x = (i: number) => (days.length <= 1 ? padL + (W - padL - padR) / 2 : padL + ((W - padL - padR) * i) / (days.length - 1));
  const y = (v: number) => padT + ((max - v) / max) * (H - padT - padB);
  const labelEvery = Math.ceil(days.length / 10);
  const dm = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
  const slotW = (W - padL - padR) / Math.max(1, days.length - 1);

  return (
    <div className="chartwrap">
      <div style={{ position: "relative" }}>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Số đơn theo ngày" onPointerLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} style={{ stroke: t === 0 ? "var(--input-line)" : "var(--line)" }} strokeWidth={1} />
              <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize={11} style={{ fill: "var(--muted)" }}>
                {t}
              </text>
            </g>
          ))}
          {days.map((d, i) =>
            i % labelEvery === 0 ? (
              <text key={d} x={x(i)} y={H - 6} textAnchor="middle" fontSize={11} style={{ fill: "var(--muted)" }}>
                {dm(d)}
              </text>
            ) : null,
          )}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={H - padB} style={{ stroke: "var(--input-line)" }} strokeWidth={1} />}
          <polyline
            points={total.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
            fill="none"
            style={{ stroke: "var(--accent)" }}
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {hover !== null && <circle cx={x(hover)} cy={y(total[hover])} r={4} style={{ fill: "var(--accent)", stroke: "var(--surface)" }} strokeWidth={2} />}
          {days.map((d, i) => (
            <rect key={d} x={x(i) - slotW / 2} y={0} width={slotW} height={H} fill="transparent" onPointerMove={() => setHover(i)} />
          ))}
        </svg>
        {hover !== null && (
          <div className="charttip" style={{ left: `${Math.min(88, Math.max(12, (x(hover) / W) * 100))}%` }}>
            <b>
              {dm(days[hover])}/{days[hover].slice(0, 4)}
            </b>
            <div>
              <b>{total[hover]}</b> đơn
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
