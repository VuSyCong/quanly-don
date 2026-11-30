"use client";

import { useActionState } from "react";
import { useActionToast } from "@/components/Toast";
import { deleteProductType } from "./actions";

export function DeleteTypeButton({ id, name }: { id: string; name: string }) {
  const [state, action, pending] = useActionState(deleteProductType, undefined);
  useActionToast(state);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm(`Xoá hẳn phôi ${name}? Đơn đã đi không bị ảnh hưởng.`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button className="btn small danger" disabled={pending}>
        {pending ? "Đang xoá…" : "Xoá"}
      </button>
    </form>
  );
}

/** Mở / thu gọn tất cả phôi trong một nhóm supplier. */
export function ExpandGroup({ group }: { group: string }) {
  const set = (open: boolean) => document.querySelectorAll<HTMLDetailsElement>(`details[data-group="${group}"]`).forEach((d) => (d.open = open));
  return (
    <span className="row" style={{ gap: 6 }}>
      <button type="button" className="btn small ghost" onClick={() => set(true)}>
        Mở tất cả
      </button>
      <button type="button" className="btn small ghost" onClick={() => set(false)}>
        Thu gọn
      </button>
    </span>
  );
}
