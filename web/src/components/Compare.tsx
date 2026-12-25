"use client";

import { ReloadPinkButton } from "./ReloadPinkButton";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { confirmMatch, dropCandidate, rejectMatch, unlinkDesign } from "@/app/(app)/orders/[id]/actions";
import { approveDesign, rejectDesign } from "@/app/(app)/designs/actions";
import { ShotStrip, useShots } from "@/components/ShotPaste";

export type CompareEntry = {
  key: string; // orderItemId
  orderId: string;
  ebayOrderId: string;
  title: string;
  variation: string | null;
  ebayImage: string | null;
  // Ảnh dùng chung / lý do không có ảnh
  ebayNote?: string | null;
  needOrderConfirm?: boolean;
  designId: string | null;
  designTitle: string | null;
  designPreview: string | null;
  designFull: string | null;
  designStatus: string | null;
  // Đủ các mặt của design (trước, sau, tay áo); không có thì chỉ dùng designFull (mặt trước)
  designFiles?: ViewFile[];
  matchType: string;
  // Design đến từ PinkDesign: có nút tải lại bản mới từ Pink khi kiểm tra
  fromPink?: boolean;
  matchScore: number | null;
  matchImageScore?: number | null;
  shirtColor: string | null;
  shirtHex: string | null;
  personalizationText: string | null;
  // Nhiều design giống ngang nhau: cho người xác nhận chọn
  candidates?: { designId: string; title: string; preview: string | null; full: string | null }[];
};

/** Ảnh eBay cỡ lớn: đổi s-l140 / s-l300… thành s-l1600. */
export function bigEbayImage(url: string | null) {
  return url ? url.replace(/s-l\d+(\.\w+)/, "s-l1600$1") : null;
}

/** Bọc ảnh: bấm vào thì mở khung so sánh ở đúng sản phẩm đó. */
export function CompareTrigger({ k, children, className }: { k: string; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="button"
      className={`comparetrigger ${className ?? ""}`}
      title="Bấm để so sánh mẫu eBay và design"
      onClick={(e) => {
        e.stopPropagation();
        window.dispatchEvent(new CustomEvent("qld-compare", { detail: k }));
      }}
    >
      {children}
    </button>
  );
}

type Bg = "checker" | "black" | "white" | "shirt";
const BG: Record<Exclude<Bg, "shirt">, string> = {
  checker: "repeating-conic-gradient(#d9dce1 0% 25%, #fff 0% 50%) 50% / 24px 24px",
  black: "#111",
  white: "#fff",
};

export type ViewFile = { label: string; preview: string | null; full: string; warnings?: string[] };

/**
 * Khung so sánh toàn màn hình dùng chung (trang Đơn hàng và Duyệt lướt):
 * mẫu eBay bên trái (ảnh cỡ lớn), design bên phải (ảnh gốc, đổi nền theo màu áo), thanh dưới do nơi dùng truyền vào.
 */
export function CompareView(props: {
  resetKey: string;
  heading: React.ReactNode;
  topExtra?: React.ReactNode;
  counter: string;
  onPrev: () => void;
  onNext: () => void;
  prevDisabled?: boolean;
  nextDisabled?: boolean;
  onClose?: () => void;
  ebayImage: string | null;
  ebayNote?: string | null;
  ebayLabel?: string | null;
  designTitle: string | null;
  files: ViewFile[];
  shirtColor: string | null;
  shirtHex: string | null;
  footer: React.ReactNode;
  designStrip?: React.ReactNode;
  /** Điện thoại: vuốt phải = đồng ý (yes), vuốt trái = không (no) */
  onSwipe?: (dir: "yes" | "no") => void;
}) {
  const [bg, setBg] = useState<Bg>("shirt");
  const [zoomL, setZoomL] = useState(false);
  const [zoomR, setZoomR] = useState(false);
  const [fileIdx, setFileIdx] = useState(0);
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setZoomL(false);
    setZoomR(false);
    setFileIdx(0);
  }, [props.resetKey]);

  // Phím 1–4 đổi mặt design (trước / sau / tay áo) khi design có nhiều mặt
  const nFiles = props.files.length;
  useEffect(() => {
    if (nFiles < 2) return;
    const onKey = (ev: KeyboardEvent) => {
      const tag = (ev.target as HTMLElement)?.tagName;
      if (tag === "TEXTAREA" || tag === "INPUT") return;
      const k = Number(ev.key);
      if (k >= 1 && k <= nFiles) setFileIdx(k - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nFiles]);

  // Vuốt ngang trên khung ảnh (chỉ màn hình cảm ứng): kéo theo ngón tay, quá 90px thì tính là chọn
  const [dx, setDx] = useState(0);
  const touch = useRef<{ x: number; y: number; lock: "h" | "v" | null } | null>(null);
  const swipe = props.onSwipe
    ? {
        onTouchStart: (ev: React.TouchEvent) => {
          if (zoomL || zoomR || ev.touches.length > 1) return;
          touch.current = { x: ev.touches[0].clientX, y: ev.touches[0].clientY, lock: null };
        },
        onTouchMove: (ev: React.TouchEvent) => {
          const t = touch.current;
          if (!t) return;
          const mx = ev.touches[0].clientX - t.x;
          const my = ev.touches[0].clientY - t.y;
          if (!t.lock && Math.abs(mx) + Math.abs(my) > 10) t.lock = Math.abs(mx) > Math.abs(my) ? "h" : "v";
          if (t.lock === "h") setDx(mx);
        },
        onTouchEnd: () => {
          const d = dx;
          touch.current = null;
          setDx(0);
          if (Math.abs(d) > 90) props.onSwipe!(d > 0 ? "yes" : "no");
        },
      }
    : {};

  const f = props.files[fileIdx] ?? props.files[0];
  const designSrc = f ? (loaded[f.full] ? f.full : f.preview) : null;
  const big = bigEbayImage(props.ebayImage);
  const background = bg === "shirt" ? props.shirtHex ?? BG.checker : BG[bg];

  return (
    <div className="cmpbox" role="dialog" aria-label="So sánh mẫu eBay và design">
      <div className="zoombar">
        <strong>{props.counter}</strong>
        <span className="muted">{props.heading}</span>
        {props.topExtra}
        <span className="grow" />
        <button type="button" onClick={props.onPrev} disabled={props.prevDisabled}>
          ← Trước
        </button>
        <button type="button" onClick={props.onNext} disabled={props.nextDisabled}>
          Sau →
        </button>
        {props.onClose && (
          <>
            <span className="sepv" />
            <button type="button" onClick={props.onClose}>
              Đóng (Esc)
            </button>
          </>
        )}
      </div>

      <div
        className={`cmpgrid${dx ? " swiping" : ""}`}
        {...swipe}
        style={dx ? { transform: `translateX(${dx * 0.6}px) rotate(${dx / 60}deg)` } : undefined}
      >
        {dx !== 0 && (
          <div className={`swipehint ${dx > 0 ? "yes" : "no"}`} style={{ opacity: Math.min(1, Math.abs(dx) / 90) }} aria-hidden="true">
            {dx > 0 ? "Đạt ✓" : "Không đạt ✕"}
          </div>
        )}
        <div className="cmppane">
          <div className="cmphead">
            Mẫu eBay <span className="muted">{props.ebayLabel ?? ""}</span>
          </div>
          <div className={`cmpimg ${zoomL ? "zoomed" : ""}`} style={{ background: "#fff" }} onClick={() => setZoomL(!zoomL)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {big ? <img src={big} alt="" /> : <span className="muted">{props.ebayNote ? `Không có ảnh eBay · ${props.ebayNote}` : "Không có ảnh eBay"}</span>}
            {big && props.ebayNote && <span className="cmpnote">{props.ebayNote}</span>}
          </div>
        </div>
        <div className="cmppane">
          <div className="cmphead">
            {props.designTitle ? <>Design {props.designTitle}</> : "Chưa có design"}
            {props.files.length > 1 && (
              <span className="badge blue-soft" title="Design có nhiều mặt: bấm từng thẻ hoặc phím 1, 2… để xem">
                {props.files.length} mặt
              </span>
            )}
            {props.files.length > 1 &&
              props.files.map((x, i) => (
                <button key={x.full} type="button" className={i === fileIdx ? "on" : ""} onClick={() => setFileIdx(i)} title={`Phím ${i + 1}`}>
                  {x.label}
                </button>
              ))}
            <span className="grow" />
            <span className="muted">Nền:</span>
            {props.shirtHex && (
              <button type="button" className={bg === "shirt" ? "on" : ""} onClick={() => setBg("shirt")}>
                Áo {props.shirtColor}
              </button>
            )}
            <button type="button" className={bg === "checker" || (bg === "shirt" && !props.shirtHex) ? "on" : ""} onClick={() => setBg("checker")}>
              Caro
            </button>
            <button type="button" className={bg === "black" ? "on" : ""} onClick={() => setBg("black")}>
              Đen
            </button>
            <button type="button" className={bg === "white" ? "on" : ""} onClick={() => setBg("white")}>
              Trắng
            </button>
          </div>
          {props.designStrip}
          {f?.warnings && f.warnings.length > 0 && (
            <div className="cmpwarn">
              {f.warnings.map((w) => (
                <div key={w}>⚠ {w}</div>
              ))}
            </div>
          )}
          <div className={`cmpimg ${zoomR ? "zoomed" : ""}`} style={{ background }} onClick={() => setZoomR(!zoomR)}>
            {designSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={designSrc} alt="" />
            ) : (
              <span className="muted">Chưa có design</span>
            )}
            {f && !loaded[f.full] && (
              // tải ảnh gốc ở nền, xong mới thay vào cho nét
              // eslint-disable-next-line @next/next/no-img-element
              <img src={f.full} alt="" style={{ display: "none" }} onLoad={() => setLoaded((m) => ({ ...m, [f.full]: true }))} />
            )}
            {f && !loaded[f.full] && <div className="zoomloading">Đang tải ảnh gốc…</div>}
          </div>
        </div>
      </div>

      <div className="cmpfoot">{props.footer}</div>
    </div>
  );
}

/** Khung so sánh toàn màn hình: mẫu eBay bên trái, design bên phải; xử lý luôn bằng phím Y / N, chuyển đơn bằng ← →. */
export function CompareHost({ entries, canAct }: { entries: CompareEntry[]; canAct: boolean }) {
  const router = useRouter();
  const [idx, setIdx] = useState<number | null>(null);
  const [done, setDone] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const shots = useShots();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState<Record<string, string>>({});
  // Design đã bấm × gỡ khỏi danh sách giống nhau (theo sản phẩm)
  const [dropped, setDropped] = useState<Record<string, string[]>>({});
  const [undoDrop, setUndoDrop] = useState<{ key: string; designId: string; title: string } | null>(null);
  const e = idx === null ? null : entries[idx];
  const visible = e?.candidates && e.candidates.length > 1 ? e.candidates.filter((c) => !(dropped[e.key] ?? []).includes(c.designId)) : null;
  const cands = visible && visible.length > 1 ? visible : null;
  const chosen = e && visible && visible.length ? (visible.find((c) => c.designId === (pick[e.key] ?? e.designId)) ?? visible[0]) : null;

  useEffect(() => {
    const open = (ev: Event) => {
      const i = entries.findIndex((x) => x.key === (ev as CustomEvent).detail);
      if (i >= 0) {
        setIdx(i);
        setErr("");
        setAsking(false);
      }
    };
    window.addEventListener("qld-compare", open);
    return () => window.removeEventListener("qld-compare", open);
  }, [entries]);

  const go = useCallback(
    (d: number) => {
      setAsking(false);
      setReason("");
      setErr("");
      setIdx((i) => (i === null ? null : Math.min(entries.length - 1, Math.max(0, i + d))));
    },
    [entries.length],
  );

  const mode = !e
    ? null
    : e.matchType === "POSSIBLE" || e.needOrderConfirm
      ? "match"
      : e.designStatus === "CHECKING"
        ? "check"
        : e.designId && e.designStatus === "REJECTED"
          ? "rejected"
          : e.designId
            ? "linked"
            : "none";

  const act = useCallback(
    async (yes: boolean, why?: string) => {
      if (!e || busy || !canAct || done[e.key]) return;
      if (mode === "check" && !yes && !why) {
        setAsking(true);
        return;
      }
      setBusy(true);
      setErr("");
      const fd = new FormData();
      try {
        if (mode === "match") {
          fd.set("orderItemId", e.key);
          if (yes && chosen) fd.set("designId", chosen.designId);
          await (yes ? confirmMatch(fd) : rejectMatch(fd));
          setDone((d) => ({ ...d, [e.key]: yes ? "Đã xác nhận đúng" : "Đã bỏ gợi ý" }));
        } else if (mode === "check" && e.designId) {
          fd.set("id", e.designId);
          if (yes) await approveDesign(fd);
          else {
            fd.set("reason", why!);
            shots.attach(fd);
            const r = await rejectDesign(undefined, fd);
            if (r?.error) throw new Error(r.error);
            shots.clear();
          }
          if ("vibrate" in navigator) navigator.vibrate?.(15);
          // Mọi sản phẩm khác dùng cùng design này cũng xong luôn (không bắt kiểm tra / bấm lại)
          const label = yes ? "Đã duyệt đạt" : "Đã trả lại";
          const same = entries.filter((x) => x.designId === e.designId).map((x) => x.key);
          setDone((d) => ({ ...d, ...Object.fromEntries(same.map((k) => [k, label])) }));
          router.refresh();
          setAsking(false);
          setReason("");
          // Nhảy tới sản phẩm kế tiếp dùng design khác
          const next = entries.findIndex((x, i) => idx !== null && i > idx && x.designId !== e.designId && !done[x.key]);
          if (next >= 0) {
            setIdx(next);
            setErr("");
          }
          setBusy(false);
          return;
        } else if (mode === "linked" && !yes) {
          fd.set("orderItemId", e.key);
          await unlinkDesign(fd);
          setDone((d) => ({ ...d, [e.key]: "Đã bỏ ghép" }));
        } else {
          setBusy(false);
          return;
        }
        router.refresh();
        setAsking(false);
        setReason("");
        if (idx !== null && idx < entries.length - 1) go(1);
      } catch (x) {
        setErr((x as Error).message);
      }
      setBusy(false);
    },
    [e, busy, canAct, done, mode, router, idx, entries, go, shots],
  );

  useEffect(() => {
    if (idx === null) return;
    const onKey = (ev: KeyboardEvent) => {
      const tag = (ev.target as HTMLElement)?.tagName;
      if (tag === "TEXTAREA" || tag === "INPUT") {
        if (ev.key === "Escape") setAsking(false);
        return;
      }
      if (ev.key === "Escape") setIdx(null);
      else if (ev.key === "ArrowRight") go(1);
      else if (ev.key === "ArrowLeft") go(-1);
      // Phím Y / N chỉ dùng để xác nhận gợi ý hoặc kiểm tra design; KHÔNG bao giờ gỡ design (Bỏ ghép chỉ bấm chuột)
      else if (ev.key.toLowerCase() === "y" && (mode === "match" || mode === "check")) act(true);
      else if (cands && /^[1-8]$/.test(ev.key) && e && cands[Number(ev.key) - 1]) setPick((p) => ({ ...p, [e.key]: cands[Number(ev.key) - 1].designId }));
      else if (ev.key.toLowerCase() === "n" && (mode === "match" || mode === "check")) act(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [idx, go, act, cands, e, mode]);

  const drop = async (designId: string, title: string) => {
    if (!e || busy) return;
    const left = (visible ?? []).filter((c) => c.designId !== designId);
    setDropped((d) => ({ ...d, [e.key]: [...(d[e.key] ?? []), designId] }));
    setUndoDrop({ key: e.key, designId, title });
    if (pick[e.key] === designId) setPick((p) => ({ ...p, [e.key]: left[0]?.designId ?? "" }));
    try {
      await dropCandidate(e.key, designId);
    } catch (x) {
      setErr((x as Error).message);
    }
    // Gỡ hết → coi như "Không phải", sang sản phẩm tiếp theo
    if (!left.length) {
      setDone((d) => ({ ...d, [e.key]: "Đã bỏ gợi ý" }));
      router.refresh();
      if (idx !== null && idx < entries.length - 1) go(1);
    }
  };
  const undo = async () => {
    if (!undoDrop) return;
    const u = undoDrop;
    setUndoDrop(null);
    setDropped((d) => ({ ...d, [u.key]: (d[u.key] ?? []).filter((x) => x !== u.designId) }));
    setDone((d) => {
      const n = { ...d };
      if (n[u.key] === "Đã bỏ gợi ý") delete n[u.key];
      return n;
    });
    try {
      await dropCandidate(u.key, u.designId, true);
    } catch (x) {
      setErr((x as Error).message);
    }
  };

  if (!e) return null;
  const files: ViewFile[] = chosen
    ? chosen.full
      ? [{ label: "Mặt trước", preview: chosen.preview, full: chosen.full }]
      : []
    : e.designFiles?.length
      ? e.designFiles
      : e.designFull
        ? [{ label: "Mặt trước", preview: e.designPreview, full: e.designFull }]
        : [];

  return (
    <CompareView
      onSwipe={canAct && (mode === "match" || mode === "check") && !done[e.key] ? (d) => act(d === "yes") : undefined}
      resetKey={e.key + (chosen?.designId ?? "")}
      heading={<>Đơn {e.ebayOrderId} · {e.title}</>}
      counter={`${idx! + 1}/${entries.length}`}
      onPrev={() => go(-1)}
      onNext={() => go(1)}
      prevDisabled={idx === 0}
      nextDisabled={idx === entries.length - 1}
      onClose={() => setIdx(null)}
      ebayImage={e.ebayImage}
      ebayNote={e.ebayNote}
      ebayLabel={e.variation}
      designTitle={chosen?.title ?? e.designTitle}
      files={files}
      designStrip={
        mode === "match" && cands && !done[e.key] ? (
          <div className="cmpcands">
            <span className="muted">Có {cands.length} design giống nhau, chọn đúng cái (phím 1–{cands.length}):</span>
            {cands.map((c, i) => (
              <span key={c.designId} className={`cmpcand ${chosen?.designId === c.designId ? "on" : ""}`}>
                <button type="button" title={c.title} onClick={() => setPick((p) => ({ ...p, [e.key]: c.designId }))}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {c.preview ? <img src={c.preview} alt="" /> : <span className="muted">—</span>}
                  <span>
                    {i + 1}. {c.title}
                  </span>
                </button>
                {canAct && (
                  <button type="button" className="cmpx" title="Bỏ design này khỏi danh sách" aria-label="Bỏ design này" onClick={() => drop(c.designId, c.title)}>
                    ×
                  </button>
                )}
              </span>
            ))}
            {undoDrop && undoDrop.key === e.key && <UndoChip title={undoDrop.title} onUndo={undo} onGone={() => setUndoDrop(null)} />}
          </div>
        ) : undoDrop && e && undoDrop.key === e.key ? (
          <div className="cmpcands">
            <UndoChip title={undoDrop.title} onUndo={undo} onGone={() => setUndoDrop(null)} />
          </div>
        ) : null
      }
      shirtColor={e.shirtColor}
      shirtHex={e.shirtHex}
      footer={
        <>
          {e.personalizationText && (
            <span className="badge warn">
              Khách yêu cầu in: <strong>{e.personalizationText}</strong>
            </span>
          )}
          {mode === "match" && e.needOrderConfirm && <span className="badge warn">Đơn cá nhân hoá · xác nhận design này dùng cho đơn</span>}
          {mode === "match" && !e.needOrderConfirm && (
            <span className="badge warn">
              Design gợi ý · {[e.matchScore ? `tiêu đề ${e.matchScore}%` : "", e.matchImageScore ? `ảnh ${e.matchImageScore}%` : ""].filter(Boolean).join(" · ")}
            </span>
          )}
          {mode === "check" && <span className="badge warn">Design chờ kiểm tra</span>}
          {mode === "check" && e.fromPink && e.designId && !done[e.key] && canAct && <ReloadPinkButton designId={e.designId} />}
          <span className="grow" />
          {done[e.key] ? (
            <span className="badge good">{done[e.key]}</span>
          ) : !canAct ? null : asking ? (
            <>
              <input
                autoFocus
                value={reason}
                onChange={(x) => setReason(x.target.value)}
                onKeyDown={(x) => x.key === "Enter" && reason.trim() && act(false, reason.trim())}
                placeholder={mode === "check" ? "Lý do không đạt — Ctrl+V dán ảnh, Enter gửi" : "Lý do không đạt, Enter để gửi"}
                style={{ width: 360 }}
                {...(mode === "check" ? shots.handlers : {})}
              />
              {mode === "check" && <ShotStrip s={shots} />}
              <button type="button" className="btn small danger" disabled={!reason.trim() || busy} onClick={() => act(false, reason.trim())}>
                Trả lại
              </button>
            </>
          ) : mode === "match" ? (
            <>
              <button type="button" className="btn" disabled={busy} onClick={() => act(true)}>
                Đúng design này (Y)
              </button>
              <button type="button" className="btn danger" disabled={busy} onClick={() => act(false)}>
                Không phải (N)
              </button>
            </>
          ) : mode === "check" ? (
            <>
              <button type="button" className="btn" disabled={busy} onClick={() => act(true)}>
                Đạt (Y)
              </button>
              <button type="button" className="btn danger" disabled={busy} onClick={() => act(false)}>
                Không đạt (N)
              </button>
            </>
          ) : mode === "rejected" ? (
            <span className="badge warn">Đã trả lại Pink, chờ sửa</span>
          ) : mode === "linked" ? (
            <button
              type="button"
              className="btn secondary"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Gỡ design "${e.designTitle ?? ""}" khỏi đơn này? Liên kết Item ID với design này cũng bị xoá.`)) act(false);
              }}
            >
              Bỏ ghép…
            </button>
          ) : (
            <Link className="btn" href={`/orders/${e.orderId}`}>
              Tải / gắn design
            </Link>
          )}
          {busy && <span className="muted">Đang lưu…</span>}
          {err && <span className="badge bad">{err}</span>}
          <span className="muted small">Bấm ảnh để phóng to · ← → chuyển sản phẩm</span>
        </>
      }
    />
  );
}

function UndoChip({ title, onUndo, onGone }: { title: string; onUndo: () => void; onGone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onGone, 8000);
    return () => clearTimeout(t);
  }, [onGone, title]);
  return (
    <span className="cmpundo">
      Đã bỏ “{title.length > 28 ? title.slice(0, 28) + "…" : title}”
      <button type="button" onClick={onUndo}>
        Hoàn tác
      </button>
    </span>
  );
}
