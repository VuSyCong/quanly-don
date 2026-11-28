"use client";

import { useEffect, useState } from "react";

type Bg = "checker" | "black" | "white" | "shirt";
const BG: Record<Exclude<Bg, "shirt">, string> = {
  checker: "repeating-conic-gradient(#d9dce1 0% 25%, #fff 0% 50%) 50% / 24px 24px",
  black: "#111",
  white: "#fff",
};

/** Ảnh design bấm vào để xem lớn: phóng to/thu nhỏ, đổi nền caro / đen / trắng / màu áo của đơn. */
export function DesignZoom({
  preview,
  full,
  title,
  className = "dprev small",
  shirtColor,
  shirtHex,
}: {
  preview: string;
  full: string;
  title?: string;
  className?: string;
  shirtColor?: string | null;
  shirtHex?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [bg, setBg] = useState<Bg>(shirtHex ? "shirt" : "checker");
  const [loaded, setLoaded] = useState(false);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "+" || e.key === "=") setZoom((z) => (z === "fit" ? 0.25 : Math.min(2, z * 1.5)));
      if (e.key === "-") setZoom((z) => (z === "fit" ? "fit" : z <= 0.1 ? "fit" : z / 1.5));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const background = bg === "shirt" ? shirtHex ?? "#888" : BG[bg];
  const imgStyle: React.CSSProperties =
    zoom === "fit" || !nat
      ? { maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }
      : { width: Math.round(nat.w * zoom), maxWidth: "none" };

  return (
    <>
      <button type="button" className={`${className} zoomable`} onClick={() => setOpen(true)} title="Bấm để xem lớn">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={preview} alt="" />
      </button>
      {open && (
        <div className="zoombox" role="dialog" aria-label={title ?? "Xem design"}>
          <div className="zoombar">
            <strong>{title}</strong>
            <span className="grow" />
            <button type="button" className={zoom === "fit" ? "on" : ""} onClick={() => setZoom("fit")}>
              Vừa màn hình
            </button>
            <button type="button" onClick={() => setZoom((z) => (z === "fit" ? "fit" : z <= 0.1 ? "fit" : z / 1.5))}>
              −
            </button>
            <span className="zl">{zoom === "fit" ? "Vừa" : `${Math.round(zoom * 100)}%`}</span>
            <button type="button" onClick={() => setZoom((z) => (z === "fit" ? 0.25 : Math.min(2, z * 1.5)))}>
              +
            </button>
            <button type="button" className={zoom === 1 ? "on" : ""} onClick={() => setZoom(1)}>
              100%
            </button>
            <span className="sepv" />
            <span className="muted">Nền:</span>
            <button type="button" className={bg === "checker" ? "on" : ""} onClick={() => setBg("checker")}>
              Caro
            </button>
            <button type="button" className={bg === "black" ? "on" : ""} onClick={() => setBg("black")}>
              Đen
            </button>
            <button type="button" className={bg === "white" ? "on" : ""} onClick={() => setBg("white")}>
              Trắng
            </button>
            {shirtHex && (
              <button type="button" className={bg === "shirt" ? "on" : ""} onClick={() => setBg("shirt")}>
                Màu áo: {shirtColor}
              </button>
            )}
            <span className="sepv" />
            <button type="button" onClick={() => setOpen(false)}>
              Đóng (Esc)
            </button>
          </div>
          <div className="zoomarea" style={{ background }} onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={loaded ? full : preview}
              alt=""
              style={imgStyle}
              onClick={() => setZoom((z) => (z === "fit" ? 0.5 : "fit"))}
            />
            {/* tải ảnh gốc ở nền, xong mới thay vào để không bị trắng màn hình */}
            {!loaded && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={full}
                alt=""
                style={{ display: "none" }}
                onLoad={(e) => {
                  setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight });
                  setLoaded(true);
                }}
              />
            )}
            {!loaded && <div className="zoomloading">Đang tải ảnh gốc…</div>}
          </div>
        </div>
      )}
    </>
  );
}
