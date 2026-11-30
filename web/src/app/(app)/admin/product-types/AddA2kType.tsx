"use client";

import { useState, useTransition } from "react";
import { a2kSearch, createA2kType } from "./actions";

type P = { code: string; title: string; category: string; techs: string[] };

export function AddA2kType() {
  const [q, setQ] = useState("");
  const [list, setList] = useState<P[]>([]);
  const [prod, setProd] = useState<P | null>(null);
  const [name, setName] = useState("");
  const [tech, setTech] = useState("");
  const [ship, setShip] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();

  const search = () =>
    start(async () => {
      setMsg({});
      const r = await a2kSearch(q);
      setList(r.products);
      if (r.error) setMsg({ error: r.error });
      else if (!r.products.length) setMsg({ error: "Không tìm thấy, thử mã sản phẩm (vd G5000) hoặc tên." });
    });
  const save = () =>
    start(async () => {
      if (!prod) return;
      const r = await createA2kType({ name, code: prod.code, title: prod.title, printTech: tech, shippingMethod: ship });
      setMsg(r);
      if (r.ok) setProd(null);
    });

  return (
    <div className="form">
      {!prod && (
        <>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), search())} placeholder="Mã sản phẩm A2K, vd: G5000" style={{ flex: 1 }} />
            <button type="button" className="btn secondary" onClick={search} disabled={pending || !q.trim()}>
              Tìm
            </button>
          </div>
          {list.map((p) => (
            <button
              key={p.code}
              type="button"
              className="btn small secondary"
              style={{ justifyContent: "flex-start", textAlign: "left", height: "auto", padding: "6px 10px" }}
              onClick={() => {
                setProd(p);
                setName(`${p.code}-A2K`);
                setTech(p.techs[0] ?? "DTG Print");
              }}
            >
              {p.code} · {p.title}
              {p.category ? ` · ${p.category}` : ""}
            </button>
          ))}
        </>
      )}
      {prod && (
        <>
          <div className="muted">
            Sản phẩm: <strong>{prod.title}</strong> ({prod.code}){" "}
            <button type="button" className="btn small secondary" onClick={() => setProd(null)}>
              Chọn lại
            </button>
          </div>
          <label>
            Công nghệ in
            <select value={tech} onChange={(e) => setTech(e.target.value)}>
              {(prod.techs.length ? prod.techs : ["DTG Print"]).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label>
            Cách ship (để trống = mặc định của A2K)
            <input value={ship} onChange={(e) => setShip(e.target.value)} placeholder="vd: Standard" />
          </label>
          <label>
            Tên hiển thị
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="button" className="btn" onClick={save} disabled={pending || !name.trim()}>
            {pending ? "Đang tải màu/size…" : "Thêm phôi A2K"}
          </button>
        </>
      )}
      {pending && !prod && <span className="muted">Đang tải…</span>}
      {msg.error && <div className="notice bad">{msg.error}</div>}
      {msg.ok && <div className="notice good">{msg.ok}</div>}
    </div>
  );
}
