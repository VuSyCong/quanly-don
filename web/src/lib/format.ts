export function timeAgo(date: Date) {
  const s = Math.round((Date.now() - date.getTime()) / 1000);
  if (s < 60) return "vừa xong";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} phút trước`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} giờ trước`;
  return `${Math.round(h / 24)} ngày trước`;
}

export const ROLE_LABEL = {
  ADMIN: "Admin",
  SUBADMIN: "Admin phụ",
  SELLER: "Seller",
  FULFILL: "Fulfill",
  DESIGNER: "Designer",
} as const;

export function money(value: unknown, currency?: string | null) {
  if (value === null || value === undefined) return "—";
  const n = Number(value);
  if (Number.isNaN(n)) return "—";
  return `${currency && currency !== "USD" ? currency + " " : "$"}${n.toFixed(2)}`;
}

export const STATUS_LABEL: Record<string, { text: string; tone: string }> = {
  NEW: { text: "Chờ xác nhận design", tone: "warn" },
  NO_DESIGN: { text: "Chưa có design", tone: "bad" },
  DESIGNING: { text: "Đang làm design", tone: "blue" },
  CHECKING: { text: "Chờ kiểm tra", tone: "warn" },
  READY: { text: "Đủ điều kiện", tone: "good" },
  DRAFTED: { text: "Đã tạo nháp", tone: "blue" },
  PRODUCING: { text: "Đang sản xuất", tone: "blue" },
  TRACKED: { text: "Đã có tracking", tone: "blue" },
  ADDED: { text: "Đã add lên eBay", tone: "good" },
  DONE: { text: "Hoàn tất", tone: "good" },
  ON_HOLD: { text: "Tạm giữ", tone: "warn" },
  FAILED: { text: "Đi đơn lỗi", tone: "bad" },
  CANCELLED: { text: "Đã huỷ", tone: "bad" },
};
