"use client";

import { useActionState } from "react";
import Link from "next/link";
import { bulkSubmit } from "./bulk";

/** Thanh đi đơn hàng loạt; các ô chọn trong bảng gắn vào form này bằng thuộc tính form="bulk". */
export function BulkBar({ count }: { count: number }) {
  const [state, action, pending] = useActionState(bulkSubmit, undefined);
  const okN = state?.results?.filter((r) => r.ok).length ?? 0;
  return (
    <div className="form" style={{ gap: 8 }}>
      <form id="bulk" action={action} className="row">
        {count > 0 && (
          <button className="btn" disabled={pending}>
            {pending ? "Đang đi đơn…" : "Đi đơn Printify các đơn đã chọn"}
          </button>
        )}
        {count > 0 && <label className="row" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <input
            type="checkbox"
            style={{ height: 16, width: 16 }}
            onChange={(e) => document.querySelectorAll<HTMLInputElement>('input[form="bulk"][name="ids"]').forEach((c) => (c.checked = e.target.checked))}
          />
          Chọn tất cả {count} đơn trên trang
        </label>}
      </form>
      {state?.error && <div className="notice bad">{state.error}</div>}
      {state?.results && (
        <div className={`notice ${okN === state.results.length ? "good" : "warn"}`}>
          <strong>
            Thành công {okN}/{state.results.length} đơn.
          </strong>
          {state.results
            .filter((r) => !r.ok)
            .map((r) => (
              <div key={r.orderId}>
                <Link href={`/orders/${r.orderId}`}>{r.ebayOrderId}</Link>: {r.message}
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
