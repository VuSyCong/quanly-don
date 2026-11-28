"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DesignZoom } from "@/components/DesignZoom";
import { confirmMatch, rejectMatchGroup } from "../orders/[id]/actions";
import { approveDesign, rejectDesign } from "../designs/actions";

export type Card = {
  key: string;
  kind: "match" | "design";
  orderItemId?: string;
  itemId?: string;
  designId: string;
  title: string;
  imageUrl: string | null;
  subtitle: string;
  designTitle: string;
  files: { label: string; preview: string | null; full: string; warnings: string[] }[];
  shirtColor: string | null;
  shirtHex: string | null;
  notes: string[];
};

type Result = "yes" | "no" | "skip";

/** Duyệt từng thẻ một bằng phím: Y = đúng/đạt, N = không, S = bỏ qua, ← = quay lại. */
export function ReviewDeck({ cards, mode }: { cards: Card[]; mode: "match" | "design" }) {
  const router = useRouter();
  const [i, setI] = useState(0);
  const [done, setDone] = useState<Record<string, Result>>({});
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const card = cards[i];

  const next = useCallback(() => {
    setAsking(false);
    setReason("");
    setErr("");
    setI((x) => Math.min(cards.length, x + 1));
  }, [cards.length]);

  const act = useCallback(
    async (r: Result, why?: string) => {
      if (!card || busy) return;
      if (r === "skip") {
        setDone((d) => ({ ...d, [card.key]: "skip" }));
        return next();
      }
      if (r === "no" && card.kind === "design" && !why) {
        setAsking(true);
        setTimeout(() => reasonRef.current?.focus(), 0);
        return;
      }
      setBusy(true);
      const fd = new FormData();
      try {
        if (card.kind === "match") {
          if (r === "yes") {
            fd.set("orderItemId", card.orderItemId!);
            await confirmMatch(fd);
          } else {
            fd.set("itemId", card.itemId!);
            fd.set("designId", card.designId);
            await rejectMatchGroup(fd);
          }
        } else {
          fd.set("id", card.designId);
          if (r === "yes") await approveDesign(fd);
          else {
            fd.set("reason", why!);
            const res = await rejectDesign(undefined, fd);
            if (res?.error) {
              setErr(res.error);
              setBusy(false);
              return;
            }
          }
        }
        setDone((d) => ({ ...d, [card.key]: r }));
        next();
      } catch (e) {
        setErr((e as Error).message);
      }
      setBusy(false);
    },
    [card, busy, next],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (asking || (e.target as HTMLElement)?.tagName === "TEXTAREA" || (e.target as HTMLElement)?.tagName === "INPUT") return;
      if (document.querySelector(".zoombox")) return;
      const k = e.key.toLowerCase();
      if (k === "y") act("yes");
      else if (k === "n") act("no");
      else if (k === "s") act("skip");
      else if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [act, asking]);

  const counts = Object.values(done);
  if (!card) {
    return (
      <div className="card">
        <h2>Xong {cards.length} mục</h2>
        <p>
          {counts.filter((c) => c === "yes").length} {mode === "match" ? "đúng" : "đạt"} · {counts.filter((c) => c === "no").length}{" "}
          {mode === "match" ? "không phải" : "trả lại"} · {counts.filter((c) => c === "skip").length} bỏ qua
        </p>
        <div className="row">
          <button className="btn" onClick={() => router.refresh()}>
            Tải lại danh sách
          </button>
          <button className="btn secondary" onClick={() => setI(0)}>
            Xem lại từ đầu
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="deck">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <strong>
          {i + 1}/{cards.length}
        </strong>
        <span className="muted">
          Phím: <kbd>Y</kbd> {mode === "match" ? "đúng" : "đạt"} · <kbd>N</kbd> {mode === "match" ? "không phải" : "không đạt"} · <kbd>S</kbd> bỏ qua ·{" "}
          <kbd>←</kbd> quay lại · bấm ảnh design để xem lớn
        </span>
      </div>
      {done[card.key] && <div className="notice warn">Mục này đã xử lý ({done[card.key]}).</div>}
      <div className="deckgrid">
        <div className="card">
          <div className="muted small">Sản phẩm eBay</div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {card.imageUrl ? <img className="deckimg" src={card.imageUrl} alt="" /> : <div className="deckimg" />}
          <strong>{card.title}</strong>
          <div className="muted">{card.subtitle}</div>
          {card.notes.map((n) => (
            <div key={n} className="notice warn" style={{ marginTop: 8 }}>
              {n}
            </div>
          ))}
        </div>
        <div className="card">
          <div className="muted small">{mode === "match" ? "Design gợi ý" : "Design cần kiểm tra"}</div>
          <strong>{card.designTitle}</strong>
          <div className="deckfiles">
            {card.files.map((f) => (
              <div key={f.full}>
                {f.preview ? (
                  <DesignZoom className="dprev big" preview={f.preview} full={f.full} title={`${card.designTitle} — ${f.label}`} shirtColor={card.shirtColor} shirtHex={card.shirtHex} />
                ) : (
                  <div className="dprev big" />
                )}
                <div className="muted small">{f.label}</div>
                {f.warnings.length > 0 && (
                  <ul className="checks">
                    {f.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      {asking ? (
        <div className="card form">
          <label>
            Lý do không đạt (Enter để gửi, Esc để huỷ)
            <textarea
              ref={reasonRef}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (reason.trim()) act("no", reason.trim());
                }
                if (e.key === "Escape") setAsking(false);
              }}
            />
          </label>
        </div>
      ) : (
        <div className="row">
          <button className="btn" disabled={busy} onClick={() => act("yes")}>
            {mode === "match" ? "Đúng design này (Y)" : "Đạt (Y)"}
          </button>
          <button className="btn danger" disabled={busy} onClick={() => act("no")}>
            {mode === "match" ? "Không phải (N)" : "Không đạt (N)"}
          </button>
          <button className="btn secondary" disabled={busy} onClick={() => act("skip")}>
            Bỏ qua (S)
          </button>
          <button className="btn secondary" disabled={busy || i === 0} onClick={() => setI((x) => Math.max(0, x - 1))}>
            ← Quay lại
          </button>
          {busy && <span className="muted">Đang lưu…</span>}
        </div>
      )}
      {err && <div className="notice bad">{err}</div>}
    </div>
  );
}
