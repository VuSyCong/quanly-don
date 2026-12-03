"use client";

import { useEffect, useState } from "react";

export const MAX_SHOTS = 5;

/** Thu nhỏ ảnh chụp (cạnh dài ≤ 1800px, JPEG) để gửi nhanh và không vượt giới hạn dung lượng. */
async function shrink(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.88));
    return blob ? new File([blob], "shot.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

/** Lấy ảnh từ sự kiện dán (Ctrl+V) hoặc kéo thả. */
export function imagesFrom(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  return [...dt.files].filter((f) => f.type.startsWith("image/"));
}

/** Quản lý danh sách ảnh chụp lỗi: dán / kéo thả, xem trước, bỏ ảnh. */
export function useShots() {
  const [shots, setShots] = useState<{ file: File; url: string }[]>([]);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => () => shots.forEach((s) => URL.revokeObjectURL(s.url)), [shots]);
  async function add(files: File[]) {
    if (!files.length) return false;
    const room = MAX_SHOTS - shots.length;
    if (room <= 0) {
      setNote(`Tối đa ${MAX_SHOTS} ảnh.`);
      return true;
    }
    setNote(files.length > room ? `Chỉ lấy thêm ${room} ảnh (tối đa ${MAX_SHOTS}).` : null);
    const small = await Promise.all(files.slice(0, room).map(shrink));
    setShots((cur) => [...cur, ...small.map((f) => ({ file: f, url: URL.createObjectURL(f) }))].slice(0, MAX_SHOTS));
    return true;
  }
  const handlers = {
    onPaste: (e: React.ClipboardEvent) => {
      const files = imagesFrom(e.clipboardData);
      if (files.length) {
        e.preventDefault();
        void add(files);
      }
    },
    onDrop: (e: React.DragEvent) => {
      const files = imagesFrom(e.dataTransfer);
      if (files.length) {
        e.preventDefault();
        void add(files);
      }
    },
    onDragOver: (e: React.DragEvent) => {
      if ([...e.dataTransfer.items].some((i) => i.kind === "file")) e.preventDefault();
    },
  };
  return {
    shots,
    handlers,
    note,
    clear: () => setShots([]),
    remove: (i: number) => setShots((cur) => cur.filter((_, j) => j !== i)),
    /** Gắn ảnh vào FormData gửi lên server action. */
    attach: (fd: FormData) => shots.forEach((s) => fd.append("shots", s.file)),
  };
}

/** Hàng ảnh xem trước dưới ô lý do. */
export function ShotStrip({ s }: { s: ReturnType<typeof useShots> }) {
  if (!s.shots.length && !s.note) return null;
  return (
    <div className="shotstrip">
      {s.shots.map((x, i) => (
        <span key={x.url} className="shot">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={x.url} alt={`Ảnh ${i + 1}`} />
          <button type="button" aria-label="Bỏ ảnh" onClick={() => s.remove(i)}>
            ×
          </button>
        </span>
      ))}
      {s.note && <span className="muted small">{s.note}</span>}
    </div>
  );
}
