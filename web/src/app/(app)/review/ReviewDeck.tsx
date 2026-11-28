"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CompareView } from "@/components/Compare";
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
export function ReviewDeck({ cards: initial, mode }: { cards: Card[]; mode: "match" | "design" }) {
  // Giữ nguyên danh sách lúc mở trang: xử lý xong 1 thẻ thì trang tải lại dữ liệu, nhưng thứ tự duyệt không bị xáo
  const [cards] = useState(initial);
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
      const k = e.key.toLowerCase();
      if (k === "y") act("yes");
      else if (k === "n") act("no");
      else if (k === "s") act("skip");
      else if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
      else if (e.key === "ArrowRight") act("skip");
      else if (e.key === "Escape") router.push("/orders");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [act, asking, router]);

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

  const tabs = (
    <span className="cmptabs">
      <Link href="/review?mode=match" className={mode === "match" ? "on" : ""}>
        Xác nhận design gợi ý
      </Link>
      <Link href="/review?mode=design" className={mode === "design" ? "on" : ""}>
        Kiểm tra design mới
      </Link>
    </span>
  );

  return (
    <CompareView
      resetKey={card.key}
      heading={card.title}
      topExtra={tabs}
      counter={`${i + 1}/${cards.length}`}
      onPrev={() => setI((x) => Math.max(0, x - 1))}
      onNext={() => act("skip")}
      prevDisabled={i === 0}
      onClose={() => router.push("/orders")}
      ebayImage={card.imageUrl}
      ebayLabel={card.subtitle}
      designTitle={card.designTitle}
      files={card.files.map((f) => ({ label: f.label, preview: f.preview, full: f.full, warnings: f.warnings }))}
      shirtColor={card.shirtColor}
      shirtHex={card.shirtHex}
      footer={
        <>
          {card.notes.map((n) => (
            <span key={n} className="badge warn">
              {n}
            </span>
          ))}
          {done[card.key] && <span className="badge good">Đã xử lý mục này</span>}
          <span className="grow" />
          {asking ? (
            <>
              <textarea
                ref={reasonRef}
                rows={1}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (reason.trim()) act("no", reason.trim());
                  }
                  if (e.key === "Escape") setAsking(false);
                }}
                placeholder="Lý do không đạt — Enter để gửi, Esc để huỷ"
                style={{ width: 380, height: 36 }}
              />
              <button className="btn small danger" disabled={busy || !reason.trim()} onClick={() => act("no", reason.trim())}>
                Trả lại
              </button>
            </>
          ) : (
            <>
              <button className="btn" disabled={busy} onClick={() => act("yes")}>
                {mode === "match" ? "Đúng design này (Y)" : "Đạt (Y)"}
              </button>
              <button className="btn danger" disabled={busy} onClick={() => act("no")}>
                {mode === "match" ? "Không phải (N)" : "Không đạt (N)"}
              </button>
              <button className="btn secondary" disabled={busy} onClick={() => act("skip")}>
                Bỏ qua (S)
              </button>
            </>
          )}
          {busy && <span className="muted">Đang lưu…</span>}
          {err && <span className="badge bad">{err}</span>}
          <span className="muted small">Bấm ảnh để phóng to · ← quay lại · Esc thoát</span>
        </>
      }
    />
  );
}
