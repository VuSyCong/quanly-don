"use client";

import { useState } from "react";

/** Nút mở/thu phần chi tiết của một dòng đơn (dòng chi tiết có id="x-<orderId>"). */
export function RowToggle({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      className={`rowtoggle ${open ? "open" : ""}`}
      aria-expanded={open}
      aria-label={open ? "Thu gọn" : "Mở rộng"}
      onClick={() => {
        const row = document.getElementById(`x-${id}`);
        if (row) row.hidden = open;
        setOpen(!open);
      }}
    >
      ▸
    </button>
  );
}

export function ExpandAll() {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      className="btn small secondary"
      onClick={() => {
        document.querySelectorAll<HTMLTableRowElement>("tr.xrow").forEach((r) => (r.hidden = open));
        document.querySelectorAll<HTMLButtonElement>("button.rowtoggle").forEach((b) => b.classList.toggle("open", !open));
        setOpen(!open);
      }}
    >
      {open ? "Thu gọn tất cả" : "Mở rộng tất cả"}
    </button>
  );
}

/** Ô "chọn tất cả" ở đầu bảng. */
export function CheckAll() {
  return (
    <input
      type="checkbox"
      aria-label="Chọn tất cả đơn trên trang"
      style={{ height: 16, width: 16 }}
      onChange={(e) => {
        document.querySelectorAll<HTMLInputElement>('input[form="bulk"][name="ids"]').forEach((c) => (c.checked = e.target.checked));
        document.dispatchEvent(new Event("change"));
      }}
    />
  );
}
