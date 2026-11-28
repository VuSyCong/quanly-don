"use client";

import { useState, useTransition } from "react";
import { createMangoType, mangoSearch } from "./actions";

type Line = { id: string; title: string; facilities: string[]; methods: string[] };

export function AddMangoType() {
  const [q, setQ] = useState("");
  const [products, setProducts] = useState<{ id: string; title: string }[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [prod, setProd] = useState<{ id: string; title: string } | null>(null);
  const [lineId, setLineId] = useState("");
  const [facility, setFacility] = useState("");
  const [method, setMethod] = useState("standard");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();
  const line = lines.find((l) => l.id === lineId);

  const search = () =>
    start(async () => {
      setMsg({});
      const r = await mangoSearch(q);
      setProducts(r.products);
      setLines(r.lines);
      if (r.error) setMsg({ error: r.error });
      else if (!r.products.length) setMsg({ error: "Không tìm thấy sản phẩm, thử từ khoá khác (ví dụ: gildan 5000)." });
    });

  const save = () =>
    start(async () => {
      if (!prod || !line) return;
      const r = await createMangoType({ name, productId: prod.id, productTitle: prod.title, lineId: line.id, lineTitle: line.title.split(" — ")[0], facility, shippingMethod: method });
      setMsg(r);
      if (r.ok) {
        setProd(null);
        setQ("");
      }
    });

  return (
    <div className="form">
      {!prod && (
        <>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), search())} placeholder="Tìm sản phẩm Mango, ví dụ: gildan 5000" style={{ flex: 1 }} />
            <button type="button" className="btn secondary" onClick={search} disabled={pending || !q.trim()}>
              Tìm
            </button>
          </div>
          {products.map((p) => (
            <button
              key={p.id}
              type="button"
              className="btn small secondary"
              style={{ justifyContent: "flex-start", textAlign: "left", height: "auto", padding: "6px 10px" }}
              onClick={() => {
                setProd(p);
                setName(p.title.split(" — ")[0]);
                const first = lines[0];
                if (first) {
                  setLineId(first.id);
                  setFacility(first.facilities[0] ?? "");
                  setMethod(first.methods.includes("standard") ? "standard" : first.methods[0] ?? "standard");
                }
              }}
            >
              {p.title}
            </button>
          ))}
        </>
      )}
      {prod && (
        <>
          <div className="muted">
            Sản phẩm: <strong>{prod.title}</strong>{" "}
            <button type="button" className="btn small secondary" onClick={() => setProd(null)}>
              Chọn lại
            </button>
          </div>
          <label>
            Dây chuyền sản xuất (production line)
            <select
              value={lineId}
              onChange={(e) => {
                const l = lines.find((x) => x.id === e.target.value);
                setLineId(e.target.value);
                setFacility(l?.facilities[0] ?? "");
                setMethod(l?.methods.includes("standard") ? "standard" : l?.methods[0] ?? "standard");
              }}
            >
              {lines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          </label>
          <div className="row">
            <label>
              Kho (facility)
              <select value={facility} onChange={(e) => setFacility(e.target.value)}>
                {(line?.facilities ?? []).map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Cách ship
              <select value={method} onChange={(e) => setMethod(e.target.value)}>
                {(line?.methods ?? ["standard"]).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Tên hiển thị
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="button" className="btn" onClick={save} disabled={pending || !lineId || !name.trim()}>
            {pending ? "Đang tải màu/size…" : "Thêm loại phôi Mango"}
          </button>
        </>
      )}
      {pending && !prod && <span className="muted">Đang tải…</span>}
      {msg.error && <div className="notice bad">{msg.error}</div>}
      {msg.ok && <div className="notice good">{msg.ok}</div>}
    </div>
  );
}
