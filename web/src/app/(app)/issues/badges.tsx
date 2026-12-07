import { ISSUE_OUTCOME, ISSUE_STATUS } from "@/lib/issues";

export function StatusBadge({ status, outcome }: { status: string; outcome?: string | null }) {
  if (status === "DONE") return <span className="badge good">{outcome ? ISSUE_OUTCOME[outcome as keyof typeof ISSUE_OUTCOME] ?? "Xong" : "Xong"}</span>;
  const tone = status === "NEW" ? "warn" : status === "RESHIP" ? "blue" : "";
  return <span className={`badge ${tone}`}>{ISSUE_STATUS[status as keyof typeof ISSUE_STATUS] ?? status}</span>;
}

export function WaitBadge({ w }: { w: string }) {
  if (w === "NONE") return null;
  return <span className={`badge wait-${w.toLowerCase()}`}>Chờ {w === "FULFILL" ? "Fulfill" : "Seller"}</span>;
}

/** Case: đếm ngược hạn trả lời. Tin nhắn: nhắc trả lời trong ngày. */
export function DueBadge({ channel, dueAt, createdAt }: { channel: string; dueAt: Date | null; createdAt: Date }) {
  if (channel === "CASE" && dueAt) {
    const h = (dueAt.getTime() - Date.now()) / 3600e3;
    const text = h < 0 ? "Quá hạn case" : h < 24 ? `Case: còn ${Math.max(1, Math.round(h))} giờ` : `Case: còn ${Math.ceil(h / 24)} ngày`;
    return <span className={`badge ${h < 24 ? "bad" : "warn"}`}>{text}</span>;
  }
  const age = (Date.now() - createdAt.getTime()) / 3600e3;
  return <span className={`badge ${age > 20 ? "warn" : ""}`}>Tin nhắn · trả lời trong ngày</span>;
}
