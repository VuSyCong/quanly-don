"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "./Toast";

type Props = {
  /** new: tạo design mới · add: thêm file vào design có sẵn */
  mode: "new" | "add";
  designId?: string;
  orderItemId?: string;
  defaultTitle?: string;
  personalized?: boolean;
  /** Sau khi tạo xong thì mở trang design */
  openAfter?: boolean;
  /** Ở lại thư viện: design mới hiện đầu danh sách (được tô sáng), form trống để nhập tiếp */
  stayLibrary?: boolean;
};

const POS = [
  ["FRONT", "Mặt trước"],
  ["BACK", "Mặt sau"],
  ["SLEEVE_L", "Tay trái"],
  ["SLEEVE_R", "Tay phải"],
  ["OTHER", "Khác"],
] as const;

export function DesignUpload({ mode, designId, orderItemId, defaultTitle, personalized, openAfter, stayLibrary }: Props) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [slots, setSlots] = useState<string[]>(mode === "new" ? ["FRONT", "BACK"] : ["FRONT"]);
  // Mỗi vị trí chọn tải file hay dán link
  const [kinds, setKinds] = useState<("file" | "link")[]>(mode === "new" ? ["file", "file"] : ["file"]);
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
      const p = String(f.get(`pos_${i}`) ?? pos);
      if (kinds[i] === "link") {
        const link = String(f.get(`link_${i}`) ?? "").trim();
        if (link) {
          out.append("links", link);
          out.append("linkPositions", p);
          n++;
        }
        return;
      }
      const file = f.get(`file_${i}`);
      if (file instanceof File && file.size > 0) {
        out.append("files", file);
        out.append("positions", p);
        n++;
      }
    });
    if (!n) return setMsg({ error: "Chọn ít nhất 1 file design hoặc dán link." });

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
        const okText = mode === "new" ? `Đã lưu design #${data.code}${data.checking ? ", đang chờ kiểm tra" : ""}.` : "Đã thêm file.";
        setMsg({ ok: okText });
        toast(okText);
        formRef.current?.reset();
        if (mode === "new") {
          setSlots(["FRONT", "BACK"]);
          setKinds(["file", "file"]);
        }
        if (stayLibrary && data.id) router.replace(`/designs?tab=${data.checking ? "CHECKING" : "ACTIVE"}&new=${data.id}`, { scroll: false });
        else if (openAfter && data.id) router.push(`/designs/${data.id}`);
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
          <div className="seg">
            <button type="button" className={kinds[i] !== "link" ? "on" : ""} onClick={() => setKinds(kinds.map((k, j) => (j === i ? "file" : k)))}>
              File
            </button>
            <button type="button" className={kinds[i] === "link" ? "on" : ""} onClick={() => setKinds(kinds.map((k, j) => (j === i ? "link" : k)))}>
              Link
            </button>
          </div>
          {kinds[i] === "link" ? (
            <input name={`link_${i}`} type="url" placeholder="Dán link Google Drive / Dropbox / link ảnh" style={{ flex: 1, minWidth: 0 }} />
          ) : (
            <input type="file" name={`file_${i}`} accept="image/png,image/jpeg,image/webp" style={{ paddingTop: 8 }} />
          )}
        </div>
      ))}
      <button
        type="button"
        className="btn small secondary"
        onClick={() => {
          setSlots([...slots, "OTHER"]);
          setKinds([...kinds, "file"]);
        }}
      >
        + Thêm vị trí in
      </button>
      {mode === "new" && (
        <label>
          Ghi chú
          <input name="note" placeholder="không bắt buộc" />
        </label>
      )}
      {busy && <div className="muted">{progress !== null && progress < 100 ? `Đang tải lên… ${progress}%` : "Đang xử lý (tải file từ link, tạo ảnh xem trước)…"}</div>}
      {msg.error && <div className="notice bad">{msg.error}</div>}
      {msg.ok && <div className="notice good">{msg.ok}</div>}
      <button className="btn" disabled={busy}>
        {mode === "new" ? "Lưu design" : "Thêm file"}
      </button>
    </form>
  );
}
