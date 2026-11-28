"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { bulkAction } from "./bulk";

type Types = { id: string; name: string; colors: string[] }[];

/** Thanh thao tác hàng loạt; các ô chọn trong bảng gắn vào form này bằng thuộc tính form="bulk". */
export function BulkBar({ types }: { types: Types }) {
  const [state, action, pending] = useActionState(bulkAction, undefined);
  const [n, setN] = useState(0);
  const [typeId, setTypeId] = useState("");
  useEffect(() => {
    const count = () => setN(document.querySelectorAll('input[form="bulk"][name="ids"]:checked').length);
    document.addEventListener("change", count);
    return () => document.removeEventListener("change", count);
  }, []);
  const colors = types.find((t) => t.id === typeId)?.colors ?? types.flatMap((t) => t.colors);
  const okN = state?.results?.filter((r) => r.ok).length ?? 0;

  return (
    <div className="bulkbar">
      <form id="bulk" action={action} className="row">
        <span className="muted">
          Đã chọn <strong>{n}</strong> đơn
        </span>
        <button className="btn small" name="op" value="submit" disabled={pending || !n}>
          Đi đơn Printify
        </button>
        <label className="inline">
          <input type="checkbox" name="merge" value="1" defaultChecked /> Gộp đơn cùng acc + cùng địa chỉ
        </label>
        <span className="sepv" />
        <button className="btn small secondary" name="op" value="pink" disabled={pending || !n}>
          Gửi PinkDesign
        </button>
        <button className="btn small secondary" name="op" value="designing" disabled={pending || !n}>
          Đang làm design
        </button>
        <button className="btn small secondary" name="op" value="priority" disabled={pending || !n}>
          Ưu tiên
        </button>
        <button className="btn small secondary" name="op" value="unpriority" disabled={pending || !n}>
          Bỏ ưu tiên
        </button>
        <button className="btn small secondary" name="op" value="hold" disabled={pending || !n}>
          Tạm giữ
        </button>
        <button className="btn small secondary" name="op" value="release" disabled={pending || !n}>
          Bỏ tạm giữ
        </button>
        <span className="sepv" />
        <select name="productTypeId" value={typeId} onChange={(e) => setTypeId(e.target.value)} style={{ height: 32 }}>
          <option value="">Phôi: giữ nguyên</option>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <input name="color" list="bulk-colors" placeholder="Màu: giữ nguyên" style={{ height: 32, width: 140 }} />
        <datalist id="bulk-colors">
          {[...new Set(colors)].map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <button className="btn small secondary" name="op" value="options" disabled={pending || !n}>
          Đổi phôi/màu
        </button>
        <span className="sepv" />
        <button className="btn small secondary" formAction="/api/orders/export" formMethod="post" formTarget="_blank" disabled={!n}>
          Xuất Excel
        </button>
        {pending && <span className="muted">Đang xử lý…</span>}
      </form>
      {state?.error && <div className="notice bad">{state.error}</div>}
      {state?.ok && <div className="notice good">{state.ok}</div>}
      {state?.results && (
        <div className={`notice ${okN === state.results.length ? "good" : "warn"}`}>
          <strong>
            Thành công {okN}/{state.results.length} đơn.
          </strong>
          {state.results.map((r) => (
            <div key={r.orderId}>
              <Link href={`/orders/${r.orderId}`}>{r.ebayOrderId}</Link>: {r.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
