"use client";

import { useState } from "react";

/** Nút mở/thu phần chi tiết của một dòng đơn (dòng chi tiết có id="x-<orderId>"). */
export function RowToggle({ id }: { id: string }) {
  return (
    <button
      type="button"
      className="rowtoggle"
      aria-label="Mở rộng / thu gọn"
      onClick={(e) => {
        const row = document.getElementById(`x-${id}`);
        if (!row) return;
        row.hidden = !row.hidden;
        e.currentTarget.classList.toggle("open", !row.hidden);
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
      className="iconbtn"
      title={open ? "Thu gọn tất cả" : "Mở rộng tất cả"}
      onClick={() => {
        document.querySelectorAll<HTMLTableRowElement>("tr.xrow").forEach((r) => (r.hidden = open));
        document.querySelectorAll<HTMLButtonElement>("button.rowtoggle").forEach((b) => b.classList.toggle("open", !open));
        setOpen(!open);
      }}
    >
      {open ? "▴" : "▾"}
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

/** Tên sản phẩm: bấm để mở/thu dòng chi tiết (giống nút ▸). */
export function TitleToggle({ id, title }: { id: string; title: string }) {
  return (
    <button
      type="button"
      className="title1 titlebtn"
      onClick={() => {
        const row = document.getElementById(`x-${id}`);
        if (!row) return;
        row.hidden = !row.hidden;
        row.previousElementSibling?.querySelector("button.rowtoggle")?.classList.toggle("open", !row.hidden);
      }}
    >
      {title}
    </button>
  );
}
