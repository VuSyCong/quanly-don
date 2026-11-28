"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Props = {
  /** new: tạo design mới · add: thêm file vào design có sẵn */
  mode: "new" | "add";
  designId?: string;
  orderItemId?: string;
  defaultTitle?: string;
  personalized?: boolean;
  /** Sau khi tạo xong thì mở trang design */
  openAfter?: boolean;
};

const POS = [
  ["FRONT", "Mặt trước"],
  ["BACK", "Mặt sau"],
  ["SLEEVE_L", "Tay trái"],
  ["SLEEVE_R", "Tay phải"],
  ["OTHER", "Khác"],
] as const;

export function DesignUpload({ mode, designId, orderItemId, defaultTitle, personalized, openAfter }: Props) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [slots, setSlots] = useState<string[]>(mode === "new" ? ["FRONT", "BACK"] : ["FRONT"]);
  const [progress, setProgress] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const out = new FormData();
    for (const k of ["title", "note", "itemIds"]) if (f.get(k)) out.set(k, String(f.get(k)));
    if (orderItemId) out.set("orderItemId", orderItemId);
    let n = 0;
    slots.forEach((pos, i) => {
      const file = f.get(`file_${i}`);
      const p = String(f.get(`pos_${i}`) ?? pos);
      if (file instanceof File && file.size > 0) {
        out.append("files", file);
        out.append("positions", p);
        n++;
      }
    });
    if (!n) return setMsg({ error: "Chọn ít nhất 1 file design." });

    const xhr = new XMLHttpRequest();
    xhr.open("POST", mode === "new" ? "/api/designs" : `/api/designs/${designId}/files`);
    xhr.upload.onprogress = (ev) => ev.lengthComputable && setProgress(Math.round((ev.loaded / ev.total) * 100));
    xhr.onload = () => {
      setProgress(null);
      let data: { ok?: boolean; id?: string; code?: number; error?: string; checking?: boolean } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status === 200 && data.ok) {
        setMsg({
          ok: mode === "new" ? `Đã lưu design #${data.code}${data.checking ? ", đang chờ kiểm tra" : ""}.` : "Đã thêm file.",
        });
        formRef.current?.reset();
        if (openAfter && data.id) router.push(`/designs/${data.id}`);
        else router.refresh();
      } else setMsg({ error: data.error ?? `Tải lên thất bại (mã ${xhr.status}).` });
    };
    xhr.onerror = () => {
      setProgress(null);
      setMsg({ error: "Mất kết nối khi tải lên." });
    };
    setMsg({});
    setProgress(0);
    xhr.send(out);
  }

  const busy = progress !== null;
  return (
    <form ref={formRef} onSubmit={submit} className="form">
      {mode === "new" && (
        <>
          <label>
            Tên design
            <input name="title" defaultValue={defaultTitle} placeholder="ví dụ Popcorn Clown 80s" required={!orderItemId} />
          </label>
          {!personalized && (
            <label>
              Item ID eBay dùng design này{orderItemId ? " (thêm, ngoài sản phẩm này)" : ""}
              <textarea name="itemIds" rows={2} placeholder="Mỗi Item ID cách nhau bởi dấu phẩy hoặc xuống dòng" />
            </label>
          )}
          {personalized && (
            <p className="muted" style={{ margin: 0 }}>
              Đơn cá nhân hoá: design này chỉ dùng cho đơn này, không đưa vào thư viện chung.
            </p>
          )}
        </>
      )}
      {slots.map((pos, i) => (
        <div key={i} className="row" style={{ flexWrap: "nowrap" }}>
          <select name={`pos_${i}`} defaultValue={pos} style={{ width: 130 }}>
            {POS.map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
          <input type="file" name={`file_${i}`} accept="image/png,image/jpeg,image/webp" style={{ paddingTop: 8 }} />
        </div>
      ))}
      <button type="button" className="btn small secondary" onClick={() => setSlots([...slots, "OTHER"])}>
        + Thêm vị trí in
      </button>
      {mode === "new" && (
        <label>
          Ghi chú
          <input name="note" placeholder="không bắt buộc" />
        </label>
      )}
      {busy && <div className="muted">Đang tải lên… {progress}%</div>}
      {msg.error && <div className="notice bad">{msg.error}</div>}
      {msg.ok && <div className="notice good">{msg.ok}</div>}
      <button className="btn" disabled={busy}>
        {mode === "new" ? "Lưu design" : "Thêm file"}
      </button>
    </form>
  );
}
