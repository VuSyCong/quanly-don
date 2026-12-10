"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { reloadPinkDesign } from "@/app/(app)/designs/actions";
import { toast } from "@/components/Toast";

/** Nút "Tải lại bản mới từ Pink": thợ thay file sau khi đã nộp, web tải lại file trong link Pink. */
export function ReloadPinkButton({ designId, className, onDone }: { designId: string; className?: string; onDone?: () => void }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const router = useRouter();
  return (
    <button
      type="button"
      className={className ?? "btn small secondary"}
      disabled={pending}
      title={msg || "Thợ Pink đã thay file sau khi nộp? Bấm để web tải lại file trong link Pink"}
      onClick={() =>
        start(async () => {
          const r = await reloadPinkDesign(designId);
          setMsg(r.message);
          toast(r.message, r.ok ? "good" : "bad");
          router.refresh();
          onDone?.();
        })
      }
    >
      {pending ? "Đang tải từ Pink…" : "↻ Tải lại bản mới từ Pink"}
    </button>
  );
}
