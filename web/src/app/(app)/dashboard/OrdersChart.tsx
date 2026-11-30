"use client";

import { useState } from "react";

type Series = { id: string; name: string; values: number[] };
const MAX_LINES = 8;
// Tổng = xanh thương hiệu; các acc lấy lần lượt các màu còn lại (không lặp màu)
const SLOTS = ["var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)", "var(--s7)", "var(--s8)"];

/** Đường số đơn theo ngày: mặc định chỉ "Tổng"; bấm tên acc ở chú thích để bật/tắt (tối đa 8 đường). */
export function OrdersChart({ days, total, accounts }: { days: string[]; total: number[]; accounts: Series[] }) {
  const [showTotal, setShowTotal] = useState(true);
  // id acc → màu, giữ màu cố định khi đang bật
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [hover, setHover] = useState<number | null>(null);

  const lines: { id: string; name: string; values: number[]; color: string; width: number }[] = [];
  if (showTotal) lines.push({ id: "__total", name: "Tổng", values: total, color: "var(--accent)", width: 2.5 });
  for (const a of accounts) if (picked[a.id]) lines.push({ ...a, color: picked[a.id], width: 2 });
  const full = lines.length >= MAX_LINES;

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = { ...p };
      if (n[id]) delete n[id];
      else {
        const used = new Set(Object.values(n));
        const free = SLOTS.find((c) => !used.has(c));
        if (free) n[id] = free;
      }
      return n;
    });

  const W = 1000;
  const H = 220;
  const padL = 40;
  const padR = 12;
  const padB = 24;
  const padT = 10;
  const rawMax = Math.max(1, ...lines.flatMap((l) => l.values));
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

  return (
    <div className="chartwrap">
      <div className="olegend" role="group" aria-label="Chọn đường hiển thị">
        <button type="button" className={showTotal ? "on" : ""} aria-pressed={showTotal} onClick={() => setShowTotal(!showTotal)} disabled={!showTotal && full}>
          <i style={showTotal ? { background: "var(--accent)" } : undefined} /> Tổng
        </button>
        {accounts.map((a) => (
          <button key={a.id} type="button" className={picked[a.id] ? "on" : ""} aria-pressed={!!picked[a.id]} onClick={() => toggle(a.id)} disabled={!picked[a.id] && full}>
            <i style={picked[a.id] ? { background: picked[a.id] } : undefined} /> {a.name}
          </button>
        ))}
        {full && <span className="hint">Tối đa {MAX_LINES} đường</span>}
      </div>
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
          {lines.map((l) => (
            <g key={l.id}>
              <polyline
                points={l.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
                fill="none"
                style={{ stroke: l.color }}
                strokeWidth={l.width}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {hover !== null && <circle cx={x(hover)} cy={y(l.values[hover])} r={4} style={{ fill: l.color, stroke: "var(--surface)" }} strokeWidth={2} />}
            </g>
          ))}
          {days.map((d, i) => {
            const w = (W - padL - padR) / Math.max(1, days.length - 1);
            return <rect key={d} x={x(i) - w / 2} y={0} width={w} height={H} fill="transparent" onPointerMove={() => setHover(i)} />;
          })}
        </svg>
        {hover !== null && lines.length > 0 && (
          <div className="charttip" style={{ left: `${Math.min(88, Math.max(12, (x(hover) / W) * 100))}%` }}>
            <b>
              {dm(days[hover])}/{days[hover].slice(0, 4)}
            </b>
            {[...lines]
              .sort((a, b) => b.values[hover] - a.values[hover])
              .map((l) => (
                <div key={l.id}>
                  <i style={{ background: l.color }} /> {l.name}: <b>{l.values[hover]}</b> đơn
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
