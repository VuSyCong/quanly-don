"use client";

import { useActionToast } from "@/components/Toast";
import { TypeOptions } from "@/components/TypeOptions";
import { useActionState, useState } from "react";
import { cancelPrintifyAction, deleteOrderAction, placeNowAction, linkDesign, saveItemOptions, reshipAction, sendPinkOne, submitOne, updateAddress } from "./actions";

export function LinkDesignForm({ orderItemId }: { orderItemId: string }) {
  const [state, action, pending] = useActionState(linkDesign, undefined);
  useActionToast(state);
  return (
    <form action={action} className="row">
      <input type="hidden" name="orderItemId" value={orderItemId} />
      <input name="code" placeholder="Mã design, ví dụ 12" style={{ width: 170 }} />
      <button className="btn small secondary" disabled={pending}>
        Gắn design
      </button>
      {state?.error && <span className="badge bad">{state.error}</span>}
    </form>
  );
}

export function ItemOptionsForm({
  orderItemId,
  types,
  productTypeId,
  color,
  size,
}: {
  orderItemId: string;
  types: { id: string; name: string; colors: string[]; favorite?: boolean; inactive?: boolean }[];
  productTypeId: string | null;
  color: string | null;
  size: string | null;
}) {
  const [state, action, pending] = useActionState(saveItemOptions, undefined);
  useActionToast(state);
  const listId = `colors-${orderItemId}`;
  const [typeId, setTypeId] = useState(productTypeId ?? "");
  const colors = types.find((t) => t.id === typeId)?.colors ?? [];
  return (
    <form action={action} className="row" style={{ alignItems: "flex-end" }}>
      <input type="hidden" name="orderItemId" value={orderItemId} />
      <label>
        Phôi
        <select name="productTypeId" value={typeId} onChange={(e) => setTypeId(e.target.value)} style={{ width: "auto", minWidth: 200, maxWidth: "100%" }}>
          <option value="">— Chọn phôi —</option>
          <TypeOptions types={types} />
        </select>
      </label>
      <label>
        Màu
        <input name="color" defaultValue={color ?? ""} list={listId} style={{ width: 150 }} />
        <datalist id={listId}>
          {colors.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
      <label>
        Size
        <input name="size" defaultValue={size ?? ""} style={{ width: 80 }} />
      </label>
      <button className="btn small secondary" disabled={pending}>
        Lưu
      </button>
      {state?.error && <span className="badge warn">{state.error}</span>}
    </form>
  );
}

export function SubmitOrderButton({ orderId, retry }: { orderId: string; retry?: boolean }) {
  const [state, action, pending] = useActionState(submitOne, undefined);
  useActionToast(state);
  return (
    <form action={action} className="form" style={{ gap: 8 }}>
      <input type="hidden" name="orderId" value={orderId} />
      <button className="btn" disabled={pending}>
        {pending ? "Đang đi đơn…" : retry ? "Đi đơn lại" : "Đi đơn"}
      </button>
      {state?.error && <div className="notice bad">{state.error}</div>}
    </form>
  );
}

export function CancelPrintifyButton({ fulfillmentId }: { fulfillmentId: string }) {
  const [state, action, pending] = useActionState(cancelPrintifyAction, undefined);
  useActionToast(state);
  return (
    <form action={action} className="row">
      <input type="hidden" name="fulfillmentId" value={fulfillmentId} />
      <button className="btn small danger" disabled={pending}>
        {pending ? "Đang huỷ…" : "Huỷ đơn bên supplier"}
      </button>
      {state?.error && <span className="badge bad">{state.error}</span>}
    </form>
  );
}

export function SendPinkButton({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState(sendPinkOne, undefined);
  useActionToast(state);
  return (
    <form action={action} className="row">
      <input type="hidden" name="orderId" value={orderId} />
      <button className="btn small" disabled={pending}>
        {pending ? "Đang gửi…" : "Gửi PinkDesign"}
      </button>
      {state?.error && <span className="badge bad">{state.error}</span>}
    </form>
  );
}

type ReshipItem = {
  id: string;
  title: string;
  quantity: number;
  productTypeId: string | null;
  color: string | null;
  size: string | null;
  designCode: number | null;
};
type Addr = { shipName: string; address1: string; address2: string; city: string; state: string; postalCode: string; country: string; phone: string };

/** Hộp Đi lại / Đi thêm: chọn lý do, sản phẩm (đổi được phôi/màu/size/design), địa chỉ. */
export function ReshipForm({
  orderId,
  items,
  types,
  address,
  reasons,
  issueId,
}: {
  orderId: string;
  issueId?: string;
  items: ReshipItem[];
  types: { id: string; name: string; colors: string[]; sizes: string[]; favorite?: boolean; inactive?: boolean }[];
  address: Addr;
  reasons: Record<string, [string, string][]>;
}) {
  const [state, action, pending] = useActionState(reshipAction, undefined);
  useActionToast(state);
  // Mở từ phiếu Hỗ trợ khách ("Gửi lại hàng") thì mở sẵn form
  const [open, setOpen] = useState(!!issueId);
  const [kind, setKind] = useState<"RESHIP" | "EXTRA">("RESHIP");
  const [pts, setPts] = useState<Record<string, string>>(Object.fromEntries(items.map((i) => [i.id, i.productTypeId ?? ""])));
  const [lastOk, setLastOk] = useState<unknown>(null);
  if (state?.ok && state !== lastOk) {
    setLastOk(state);
    setOpen(false);
  }
  if (!open)
    return (
      <button type="button" className="btn secondary" onClick={() => setOpen(true)}>
        Đi lại / Đi thêm
      </button>
    );
  const fields: [keyof Addr, string, number][] = [
    ["shipName", "Người nhận", 2],
    ["phone", "Điện thoại", 1],
    ["address1", "Địa chỉ", 2],
    ["address2", "Địa chỉ 2", 1],
    ["city", "Thành phố", 1],
    ["state", "Bang", 1],
    ["postalCode", "Mã bưu điện", 1],
    ["country", "Nước", 1],
  ];
  return (
    <form action={action} className="form reship" id="reship" ref={(el) => { if (el && issueId) el.scrollIntoView({ block: "center" }); }}>
      <input type="hidden" name="orderId" value={orderId} />
          {issueId && <input type="hidden" name="issueId" value={issueId} />}
      <div className="row" style={{ justifyContent: "space-between" }}>
        <strong>Tạo đơn đi lại / đi thêm</strong>
        <button type="button" className="btn small secondary" onClick={() => setOpen(false)}>
          Đóng
        </button>
      </div>
      <div className="row">
        <div className="seg" role="radiogroup" aria-label="Loại">
          {(["RESHIP", "EXTRA"] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>
              {k === "RESHIP" ? "Đi lại" : "Đi thêm"}
            </button>
          ))}
        </div>
        <input type="hidden" name="kind" value={kind} />
        <select name="reason" key={kind} style={{ width: "auto" }} aria-label="Lý do">
          {reasons[kind].map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      </div>
      <input name="note" placeholder="Ghi chú (vd: khách gửi ảnh áo bị lem mực mặt sau)" />

      <div className="reshipitems">
        {items.map((it) => {
          const t = types.find((x) => x.id === pts[it.id]);
          return (
            <div key={it.id} className="itembox">
              <label className="inline" style={{ fontWeight: 600, color: "var(--ink)" }}>
                <input type="checkbox" name={`use_${it.id}`} defaultChecked style={{ width: 16, height: 16 }} /> {it.title}
              </label>
              <div className="row">
                <label style={{ width: 80 }}>
                  Số lượng
                  <input name={`qty_${it.id}`} type="number" min={1} max={50} defaultValue={it.quantity} />
                </label>
                <label style={{ minWidth: 180, flex: 1 }}>
                  Phôi
                  <select name={`pt_${it.id}`} value={pts[it.id]} onChange={(e) => setPts({ ...pts, [it.id]: e.target.value })}>
                    <option value="">— Chọn phôi —</option>
                    <TypeOptions types={types} />
                  </select>
                </label>
                <label style={{ width: 140 }}>
                  Màu
                  <input name={`color_${it.id}`} defaultValue={it.color ?? ""} list={`rc_${it.id}`} />
                  <datalist id={`rc_${it.id}`}>
                    {(t?.colors ?? []).map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </label>
                <label style={{ width: 90 }}>
                  Size
                  <input name={`size_${it.id}`} defaultValue={it.size ?? ""} list={`rs_${it.id}`} />
                  <datalist id={`rs_${it.id}`}>
                    {(t?.sizes ?? []).map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </label>
                <label style={{ width: 110 }}>
                  Design #
                  <input name={`design_${it.id}`} defaultValue={it.designCode ?? ""} placeholder="giữ nguyên" />
                </label>
              </div>
            </div>
          );
        })}
      </div>

      <details>
        <summary>Địa chỉ giao (mặc định như đơn gốc, bấm để sửa)</summary>
        <div className="addrgrid">
          {fields.map(([k, label, span]) => (
            <label key={k} style={{ gridColumn: `span ${span}` }}>
              {label}
              <input name={`a_${k}`} defaultValue={address[k]} />
            </label>
          ))}
        </div>
      </details>
      {state?.error && <div className="notice bad">{state.error}</div>}
      <button className="btn" disabled={pending}>
        {pending ? "Đang tạo đơn…" : kind === "RESHIP" ? "Tạo đơn đi lại" : "Tạo đơn đi thêm"}
      </button>
      <p className="muted small" style={{ margin: 0 }}>
        Đơn mới vào supplier ở trạng thái chờ duyệt như đi đơn thường. Trạng thái đơn eBay giữ nguyên.
      </p>
    </form>
  );
}

export function DeleteOrderButton({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState(deleteOrderAction, undefined);
  useActionToast(state);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm("Xoá hẳn đơn này khỏi web? Không khôi phục được (get lại từ eBay thì đơn sẽ về như đơn mới).")) e.preventDefault();
      }}
    >
      <input type="hidden" name="orderId" value={orderId} />
      <button className="btn small danger" disabled={pending}>
        {pending ? "Đang xoá…" : "Xoá đơn"}
      </button>
    </form>
  );
}

const ADDR_FIELDS: [keyof Addr, string, number][] = [
  ["shipName", "Người nhận", 2],
  ["phone", "Điện thoại", 1],
  ["address1", "Địa chỉ", 2],
  ["address2", "Địa chỉ 2", 1],
  ["city", "Thành phố", 1],
  ["state", "Bang", 1],
  ["postalCode", "Mã bưu điện", 1],
  ["country", "Nước", 1],
];

/** Nút "Sửa địa chỉ" trong ô Giao hàng (đơn chưa đi sang supplier). */
export function AddressEditor({ orderId, address }: { orderId: string; address: Addr }) {
  const [state, action, pending] = useActionState(updateAddress, undefined);
  useActionToast(state);
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState<Addr>(address);
  const [lastOk, setLastOk] = useState<unknown>(null);
  if (state?.ok && state !== lastOk) {
    setLastOk(state);
    setOpen(false);
  }
  if (!open)
    return (
      <button type="button" className="btn small secondary" style={{ marginTop: 10 }} onClick={() => { setVal(address); setOpen(true); }}>
        Sửa địa chỉ
      </button>
    );
  return (
    <form action={action} className="form" style={{ gap: 10, marginTop: 12 }}>
      <input type="hidden" name="orderId" value={orderId} />
      <p className="muted small" style={{ margin: 0 }}>
        Chỉ sửa theo địa chỉ khách gửi qua tin nhắn eBay (giữ tin nhắn làm bằng chứng). Get lại đơn sẽ không đè địa chỉ đã sửa.
      </p>
      <div className="addrgrid">
        {ADDR_FIELDS.map(([k, label, span]) => (
          <label key={k} style={{ gridColumn: `span ${span}` }}>
            {label}
            <input name={k} value={val[k]} onChange={(e) => setVal({ ...val, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      {state?.error && <div className="notice bad">{state.error}</div>}
      <div className="row">
        <button className="btn small" disabled={pending}>
          {pending ? "Đang lưu…" : "Lưu địa chỉ"}
        </button>
        <button type="button" className="btn small secondary" onClick={() => setOpen(false)}>
          Huỷ
        </button>
      </div>
    </form>
  );
}

export function PlaceNowButton({ fulfillmentId, at }: { fulfillmentId: string; at: string | null }) {
  const [state, action, pending] = useActionState(placeNowAction, undefined);
  useActionToast(state);
  return (
    <form action={action} className="row" style={{ gap: 8 }}>
      <input type="hidden" name="fulfillmentId" value={fulfillmentId} />
      <span className="badge warn">A2K · chờ xác nhận{at ? `, tự place lúc ${at}` : ""}</span>
      <button className="btn small" disabled={pending}>
        {pending ? "Đang place…" : "Place ngay"}
      </button>
    </form>
  );
}
