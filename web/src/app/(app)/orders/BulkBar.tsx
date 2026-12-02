"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { bulkAction } from "./bulk";
import { toast } from "@/components/Toast";
import { TypeOptions } from "@/components/TypeOptions";

type Types = { id: string; name: string; colors: string[]; favorite?: boolean; inactive?: boolean }[];

/**
 * Thanh thao tác hàng loạt: hiện ở đầu bảng (dính dưới thanh trên cùng khi cuộn) khi đã tick đơn; nút chính đổi theo tab.
 * Các ô chọn trong bảng gắn vào form này bằng thuộc tính form="bulk".
 */
export function BulkBar({ types, tab, canDelete }: { types: Types; tab: string; canDelete?: boolean }) {
  const [state, action, pending] = useActionState(bulkAction, undefined);
  const [n, setN] = useState(0);
  const [typeId, setTypeId] = useState("");
  const [showResult, setShowResult] = useState(false);
  useEffect(() => {
    const count = () => setN(document.querySelectorAll('input[form="bulk"][name="ids"]:checked').length);
    document.addEventListener("change", count);
    return () => document.removeEventListener("change", count);
  }, []);
  useEffect(() => {
    if (!state) return;
    const res = state.results;
    const good = res?.filter((r) => r.ok).length ?? 0;
    if (state.error) toast(state.error, "bad");
    else if (res) {
      const skipped = res.filter((r) => (r as { skipped?: boolean }).skipped).length;
      toast(
        `Thành công ${good}/${res.length - skipped} đơn${skipped ? ` · bỏ qua ${skipped} đơn đang có design gợi ý` : ""}`,
        good < res.length - skipped ? "bad" : "good",
      );
    }
    else if (state.ok) toast(state.ok, "good");
    // Chỉ giữ khung chi tiết khi có đơn lỗi cần xem
    setShowResult(!!res && good < res.length);
  }, [state]);
  const colors = types.find((t) => t.id === typeId)?.colors ?? types.flatMap((t) => t.colors);
  const okN = state?.results?.filter((r) => r.ok).length ?? 0;
  const clearAll = () => {
    document.querySelectorAll<HTMLInputElement>('input[form="bulk"]').forEach((c) => (c.checked = false));
    document.dispatchEvent(new Event("change"));
  };

  const designTab = tab === "design";
  const readyTab = tab === "ready" || tab === "failed";
  const optionsForm = (
    <>
      <select name="productTypeId" value={typeId} onChange={(e) => setTypeId(e.target.value)} style={{ height: 32, width: "auto", minWidth: 180 }}>
        <option value="">Phôi: giữ nguyên</option>
        <TypeOptions types={types.filter((t) => !t.inactive)} />
      </select>
      <input name="color" list="bulk-colors" placeholder="Màu: giữ nguyên" style={{ height: 32, width: 140 }} />
      <datalist id="bulk-colors">
        {[...new Map(colors.map((c) => [c.toLowerCase(), c])).values()].map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <button className="btn small secondary" name="op" value="options" disabled={pending || !n}>
        Đổi phôi/màu
      </button>
    </>
  );

  return (
    <>
      <form id="bulk" action={action} className={`bulkbar ${n ? "show" : ""}`}>
        <span>
          Đã chọn <strong>{n}</strong> đơn
        </span>
        {designTab && (
          <>
            <button className="btn small" name="op" value="pink" disabled={pending || !n}>
              Gửi PinkDesign
            </button>
            <button className="btn small secondary" name="op" value="designing" disabled={pending || !n}>
              Đang làm design
            </button>
          </>
        )}
        {(readyTab || !designTab) && (
          <>
            <button className="btn small" name="op" value="submit" disabled={pending || !n}>
              Đi đơn
            </button>
            <label className="inline small">
              <input type="checkbox" name="merge" value="1" defaultChecked /> Gộp cùng acc + địa chỉ
            </label>
          </>
        )}
        <details className="more">
          <summary className="btn small secondary">⋯ Thêm</summary>
          <div className="morebox">
            {!designTab && (
              <>
                <button className="btn small secondary" name="op" value="pink" disabled={pending || !n}>
                  Gửi PinkDesign
                </button>
                <button className="btn small secondary" name="op" value="designing" disabled={pending || !n}>
                  Đang làm design
                </button>
              </>
            )}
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
            <div className="row">{optionsForm}</div>
            <button className="btn small secondary" formAction="/api/orders/export" formMethod="post" formTarget="_blank" disabled={!n}>
              Xuất Excel
            </button>
            {canDelete && (
              <button
                className="btn small danger"
                name="op"
                value="delete"
                disabled={pending || !n}
                onClick={(e) => {
                  if (!window.confirm(`Xoá hẳn ${n} đơn đã chọn khỏi web? Không khôi phục được (get lại từ eBay thì đơn sẽ về như đơn mới).`)) e.preventDefault();
                }}
              >
                Xoá đơn
              </button>
            )}
          </div>
        </details>
        <button type="button" className="btn small secondary" onClick={clearAll}>
          × Bỏ chọn
        </button>
        {pending && <span className="muted">Đang xử lý…</span>}
      </form>

      {showResult && state && (state.error || state.ok || state.results) && (
        <div className={`notice ${state.error ? "bad" : state.results && okN < state.results.length ? "warn" : "good"}`} style={{ position: "relative" }}>
          <button type="button" className="noticeclose" onClick={() => setShowResult(false)} aria-label="Đóng">
            ×
          </button>
          {state.error}
          {state.ok}
          {state.results && (
            <>
              <strong>
                Thành công {okN}/{state.results.length} đơn.
              </strong>
              {state.results.map((r) => (
                <div key={r.orderId}>
                  <Link href={`/orders/${r.orderId}`}>{r.ebayOrderId}</Link>: {r.message}
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </>
  );
}
