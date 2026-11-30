"use client";

import { useState, useTransition } from "react";
import { createProductType, listProviders, searchBlueprints } from "./actions";

export function AddProductType() {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: number; title: string }[]>([]);
  const [bp, setBp] = useState<{ id: number; title: string } | null>(null);
  const [provs, setProvs] = useState<{ id: number; title: string }[]>([]);
  const [prov, setProv] = useState<number | "">("");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();

  const search = () =>
    start(async () => {
      setMsg({});
      const r = await searchBlueprints(q);
      setHits(r.hits);
      if (r.error) setMsg({ error: r.error });
      else if (!r.hits.length) setMsg({ error: "Không tìm thấy, thử từ khoá khác (ví dụ: gildan 5000)." });
    });

  const pick = (b: { id: number; title: string }) =>
    start(async () => {
      setBp(b);
      setHits([]);
      setName(b.title.split(" — ")[0]);
      const r = await listProviders(b.id);
      setProvs(r.providers);
      const swift = r.providers.find((p) => /swift/i.test(p.title));
      setProv(swift ? swift.id : "");
      if (r.error) setMsg({ error: r.error });
    });

  const save = () =>
    start(async () => {
      if (!bp || !prov) return;
      const p = provs.find((x) => x.id === prov)!;
      const r = await createProductType({ name, blueprintId: bp.id, blueprintTitle: bp.title, providerId: p.id, providerTitle: p.title });
      setMsg(r);
      if (r.ok) {
        setBp(null);
        setProvs([]);
        setQ("");
      }
    });

  return (
    <div className="form">
      {!bp && (
        <>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), search())}
              placeholder="Tìm phôi (gildan 5000), số Blueprint hoặc dán link Printify"
              style={{ flex: 1 }}
            />
            <button type="button" className="btn secondary" onClick={search} disabled={pending || !q.trim()}>
              Tìm
            </button>
          </div>
          {hits.length > 0 && (
            <div className="form" style={{ gap: 4 }}>
              {hits.map((h) => (
                <button key={h.id} type="button" className="btn small secondary" style={{ justifyContent: "flex-start", textAlign: "left", height: "auto", padding: "6px 10px" }} onClick={() => pick(h)}>
                  #{h.id} {h.title}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {bp && (
        <>
          <div className="muted">
            Phôi: <strong>#{bp.id} {bp.title}</strong>{" "}
            <button type="button" className="btn small secondary" onClick={() => setBp(null)}>
              Chọn lại
            </button>
          </div>
          <label>
            Nhà in
            <select value={prov} onChange={(e) => setProv(Number(e.target.value) || "")}>
              <option value="">Chọn nhà in</option>
              {provs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tên hiển thị
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="ví dụ Gildan 5000" />
          </label>
          <button type="button" className="btn" onClick={save} disabled={pending || !prov || !name.trim()}>
            {pending ? "Đang tải màu/size…" : "Thêm loại phôi"}
          </button>
        </>
      )}
      {pending && !bp && <span className="muted">Đang tải…</span>}
      {msg.error && <div className="notice bad">{msg.error}</div>}
      {msg.ok && <div className="notice good">{msg.ok}</div>}
    </div>
  );
}
