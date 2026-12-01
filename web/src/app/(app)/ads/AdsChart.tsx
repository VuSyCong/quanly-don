"use client";

import { useState } from "react";

type Day = { day: string; priority: number; offsite: number; sales: number; missing: number };
const C_P = "#2457d6";
const C_O = "#0f766e";
const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Cột chồng theo ngày: phí Priority + Offsite. Rê chuột xem chi tiết + ROAS. */
export function AdsChart({ days }: { days: Day[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000;
  const H = 220;
  const padL = 52;
  const padB = 24;
  const padT = 10;
  const rawMax = Math.max(1, ...days.map((d) => d.priority + d.offsite));
  const rough = rawMax / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((v) => v >= rough)!;
  const max = Math.ceil(rawMax / step) * step;
  const y = (v: number) => padT + ((max - v) / max) * (H - padT - padB);
  const slot = (W - padL) / Math.max(1, days.length);
  const bw = Math.max(3, Math.min(28, slot - 6));
  const ticks: number[] = [];
  for (let v = 0; v <= max + step / 2; v += step) ticks.push(v);
  const labelEvery = Math.ceil(days.length / 10);
  const h = hover !== null ? days[hover] : null;
  const dm = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
  return (
    <div className="chartwrap">
      <div className="legend">
        <span>
          <i style={{ background: C_P }} /> Priority
        </span>
        <span>
          <i style={{ background: C_O }} /> Offsite
        </span>
      </div>
      <div style={{ position: "relative" }}>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Phí quảng cáo theo ngày" onPointerLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W} y1={y(t)} y2={y(t)} style={{ stroke: t === 0 ? "var(--input-line)" : "var(--line)" }} strokeWidth={1} />
              <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize={11} style={{ fill: "var(--muted)" }}>
                ${t}
              </text>
            </g>
          ))}
          {days.map((d, i) => {
            const x = padL + slot * i + (slot - bw) / 2;
            const op = hover === null || hover === i ? 1 : 0.45;
            const pTop = y(d.priority);
            const oTop = y(d.priority + d.offsite);
            return (
              <g key={d.day}>
                {d.priority > 0 && <rect x={x} y={pTop} width={bw} height={y(0) - pTop} rx={Math.min(4, bw / 2)} fill={C_P} opacity={op} />}
                {d.offsite > 0 && <rect x={x} y={oTop} width={bw} height={Math.max(1, pTop - oTop - 2)} rx={Math.min(4, bw / 2)} fill={C_O} opacity={op} />}
                {d.missing > 0 && (
                  <text x={x + bw / 2} y={y(0) - 4} textAnchor="middle" fontSize={11} style={{ fill: "var(--warn)" }}>
                    ?
                  </text>
                )}
                {i % labelEvery === 0 && (
                  <text x={padL + slot * i + slot / 2} y={H - 6} textAnchor="middle" fontSize={11} style={{ fill: "var(--muted)" }}>
                    {dm(d.day)}
                  </text>
                )}
                <rect x={padL + slot * i} y={0} width={slot} height={H} fill="transparent" onPointerMove={() => setHover(i)} />
              </g>
            );
          })}
        </svg>
        {h && (
          <div className="charttip" style={{ left: `${Math.min(88, Math.max(12, ((padL + slot * (hover! + 0.5)) / W) * 100))}%` }}>
            <b>
              {dm(h.day)}/{h.day.slice(0, 4)}
            </b>
            <div>
              <i style={{ background: C_P }} /> Priority {usd(h.priority)}
            </div>
            <div>
              <i style={{ background: C_O }} /> Offsite {usd(h.offsite)}
            </div>
            <div>ROAS {h.priority + h.offsite > 0 ? (h.sales / (h.priority + h.offsite)).toFixed(2) : "—"}</div>
            {h.missing > 0 && <div style={{ color: "var(--warn)" }}>{h.missing} acc chưa gửi</div>}
          </div>
        )}
      </div>
    </div>
  );
}
