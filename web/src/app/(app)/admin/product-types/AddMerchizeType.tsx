"use client";

import { useState, useTransition } from "react";
import { createMerchizeType, merchizeSearch } from "./actions";

type P = { sku: string; title: string; location: string; methods: string[]; variants: number };

export function AddMerchizeType() {
  const [q, setQ] = useState("");
  const [list, setList] = useState<P[]>([]);
  const [prod, setProd] = useState<P | null>(null);
  const [name, setName] = useState("");
  const [method, setMethod] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();

  const search = () =>
    start(async () => {
      setMsg({});
      const r = await merchizeSearch(q);
      setList(r.products);
      if (r.error) setMsg({ error: r.error });
      else if (!r.products.length) setMsg({ error: "Không tìm thấy, thử mã SKU sản phẩm hoặc từ khoá khác (vd: Gildan 5000)." });
    });
  const save = () =>
    start(async () => {
      if (!prod) return;
      const r = await createMerchizeType({ name, sku: prod.sku, title: prod.title, location: prod.location, printingMethod: method });
      setMsg(r);
      if (r.ok) setProd(null);
    });

  return (
    <div className="form">
      {!prod && (
        <>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), search())} placeholder="Tìm trong catalog Merchize, vd: Gildan 5000" style={{ flex: 1 }} />
            <button type="button" className="btn secondary" onClick={search} disabled={pending || q.trim().length < 3}>
              Tìm
            </button>
          </div>
          {list.map((p) => (
            <button
              key={p.sku}
              type="button"
              className="btn small secondary"
              style={{ justifyContent: "flex-start", textAlign: "left", height: "auto", padding: "6px 10px" }}
              onClick={() => {
                setProd(p);
                setName(`${p.title.split(" ").slice(0, 3).join(" ")}-Merchize`);
                setMethod(p.methods[0] ?? "");
              }}
            >
              {p.title} · {p.sku}
              {p.location ? ` · in tại ${p.location}` : ""} · {p.variants} biến thể
            </button>
          ))}
        </>
      )}
      {prod && (
        <>
          <div className="muted">
            Sản phẩm: <strong>{prod.title}</strong> ({prod.sku}){" "}
            <button type="button" className="btn small secondary" onClick={() => setProd(null)}>
              Chọn lại
            </button>
          </div>
          {prod.methods.length > 0 && (
            <label>
              Cách in
              <select value={method} onChange={(e) => setMethod(e.target.value)}>
                {prod.methods.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Tên hiển thị
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="button" className="btn" onClick={save} disabled={pending || !name.trim()}>
            {pending ? "Đang tải màu/size…" : "Thêm phôi Merchize"}
          </button>
        </>
      )}
      {pending && !prod && <span className="muted">Đang tải…</span>}
      {msg.error && <div className="notice bad">{msg.error}</div>}
      {msg.ok && <div className="notice good">{msg.ok}</div>}
    </div>
  );
}
