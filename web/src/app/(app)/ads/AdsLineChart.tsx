"use client";

import { useState } from "react";

export type AdsDay = { day: string; fees: number; sales: number; clicks: number; impressions: number; sold: number; state: "ok" | "missing" | "spread" | "none" };

const C_SALES = "#26215C";
const C_FEES = "#0F6E56";
const C_CLICKS = "#2457d6";
const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Biểu đồ đường kiểu eBay cho 1 loại ads: Sales ■ + Ad Fees ▲ (trục $), hoặc Clicks ● (bấm "Xem Clicks"). */
export function AdsLineChart({ title, days, roas }: { title: string; days: AdsDay[]; roas: string }) {
  const [mode, setMode] = useState<"money" | "clicks">("money");
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 260;
  const padL = 56;
  const padR = 14;
  const padT = 12;
  const padB = 26;
  const series =
    mode === "money"
      ? [
          { key: "sales" as const, label: "Sales", color: C_SALES, shape: "square" },
          { key: "fees" as const, label: "Ad Fees", color: C_FEES, shape: "tri" },
        ]
      : [{ key: "clicks" as const, label: "Clicks", color: C_CLICKS, shape: "dot" }];
  const vals = days.flatMap((d) => (d.state === "missing" || d.state === "none" ? [] : series.map((s) => d[s.key])));
  const rawMax = Math.max(mode === "money" ? 1 : 5, ...vals);
  const rough = rawMax / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((v) => v >= rough)!;
  const max = Math.ceil(rawMax / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step / 2; v += step) ticks.push(v);
  const n = days.length;
  const x = (i: number) => (n <= 1 ? padL + (W - padL - padR) / 2 : padL + ((W - padL - padR) * i) / (n - 1));
  const y = (v: number) => padT + ((max - v) / max) * (H - padT - padB);
  const slot = (W - padL - padR) / Math.max(1, n - 1);
  const labelEvery = Math.ceil(n / 8);
  const dm = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
  const fmtTick = (v: number) => (mode === "money" ? `$${v % 1 ? v.toFixed(1) : v}` : String(v));
  const h = hover !== null ? days[hover] : null;

  // Đoạn đường: nối các ngày có số liên tiếp; đoạn đi qua ngày "chia đều" vẽ nét đứt
  const segs = (key: "sales" | "fees" | "clicks") => {
    const out: { pts: string; dashed: boolean }[] = [];
    for (let i = 0; i < n - 1; i++) {
      const a = days[i];
      const b = days[i + 1];
      const okA = a.state === "ok" || a.state === "spread";
      const okB = b.state === "ok" || b.state === "spread";
      if (!okA || !okB) continue;
      out.push({ pts: `${x(i)},${y(a[key])} ${x(i + 1)},${y(b[key])}`, dashed: a.state === "spread" || b.state === "spread" });
    }
    return out;
  };
  const marker = (shape: string, cx: number, cy: number, color: string, k: string) =>
    shape === "square" ? (
      <rect key={k} x={cx - 4} y={cy - 4} width={8} height={8} fill={color} />
    ) : shape === "tri" ? (
      <path key={k} d={`M${cx} ${cy - 5}l5 9h-10z`} fill={color} />
    ) : (
      <circle key={k} cx={cx} cy={cy} r={4} fill={color} />
    );

  return (
    <section className="card adschart">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 4 }}>
        <h2 style={{ margin: 0 }}>{title}</h2>
        <span className="badge blue-soft">ROAS {roas}</span>
      </div>
      <div className="legend" style={{ justifyContent: "space-between" }}>
        <span style={{ display: "inline-flex", gap: 14 }}>
          {series.map((s) => (
            <span key={s.key}>
              <svg width="12" height="12" aria-hidden="true">
                {marker(s.shape, 6, 6, s.color, s.key)}
              </svg>{" "}
              {s.label}
            </span>
          ))}
        </span>
        <button type="button" className="btn small ghost" onClick={() => setMode(mode === "money" ? "clicks" : "money")}>
          {mode === "money" ? "Xem Clicks" : "Xem Sales / Ad Fees"}
        </button>
      </div>
      <div style={{ position: "relative" }}>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${title} theo ngày`} onPointerLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} style={{ stroke: t === 0 ? "var(--input-line)" : "var(--line)" }} strokeWidth={1} />
              <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize={11} style={{ fill: "var(--muted)" }}>
                {fmtTick(t)}
              </text>
            </g>
          ))}
          {days.map((d, i) =>
            d.state === "missing" ? (
              <g key={`m${d.day}`}>
                <rect x={x(i) - Math.min(14, slot / 2 - 1)} y={padT} width={Math.min(28, slot - 2)} height={H - padT - padB} rx={4} fill="none" stroke="var(--warn)" strokeDasharray="4 4" opacity={0.7} />
                {slot > 12 && (
                  <text x={x(i)} y={padT + 8} transform={`rotate(90 ${x(i)} ${padT + 8})`} dominantBaseline="middle" fontSize={10} style={{ fill: "var(--warn)" }}>
                    Chưa gửi
                  </text>
                )}
              </g>
            ) : null,
          )}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={H - padB} style={{ stroke: "var(--input-line)" }} strokeWidth={1} />}
          {series.map((s) => (
            <g key={s.key}>
              {segs(s.key).map((g, j) => (
                <polyline key={j} points={g.pts} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={g.dashed ? "5 4" : undefined} strokeLinejoin="round" />
              ))}
              {n <= 62 &&
                days.map((d, i) => (d.state === "ok" || d.state === "spread" ? marker(s.shape, x(i), y(d[s.key]), s.color, `${s.key}${i}`) : null))}
            </g>
          ))}
          {days.map((d, i) =>
            (i % labelEvery === 0 && (i === 0 || n - 1 - i >= labelEvery / 2)) || i === n - 1 ? (
              <text key={`l${d.day}`} x={x(i)} y={H - 7} textAnchor="middle" fontSize={11} style={{ fill: "var(--muted)" }}>
                {dm(d.day)}
              </text>
            ) : null,
          )}
          {days.map((d, i) => (
            <rect key={`h${d.day}`} x={x(i) - slot / 2} y={0} width={Math.max(slot, 6)} height={H} fill="transparent" onPointerMove={() => setHover(i)} />
          ))}
        </svg>
        {h && (
          <div className="charttip" style={{ left: `${Math.min(86, Math.max(14, (x(hover!) / W) * 100))}%` }}>
            <b>
              {dm(h.day)}/{h.day.slice(0, 4)}
            </b>
            {h.state === "missing" ? (
              <div style={{ color: "var(--warn)" }}>Chưa gửi ads ngày này</div>
            ) : h.state === "none" ? (
              <div className="muted">Chưa theo dõi</div>
            ) : (
              <>
                <div>Ad Fees {usd(h.fees)}</div>
                <div>Sales {usd(h.sales)}</div>
                <div>ROAS {h.fees > 0 ? (h.sales / h.fees).toFixed(2) : "—"}</div>
                <div>
                  Clicks {h.clicks} · CPC {h.clicks ? usd(h.fees / h.clicks) : "—"}
                </div>
                <div>Sold {h.sold}</div>
                {h.state === "spread" && <div className="muted">Số chia đều từ một khoảng nhiều ngày</div>}
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
