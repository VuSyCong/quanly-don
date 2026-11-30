// Nghiệp vụ thư viện design dùng chung cho route upload và server action.
import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { db, schema } from "./db";
import { allowedAccountIds, type CurrentUser } from "./auth";
import type { Role } from "@/db/schema";

const { designs, designItems, orderItems, orders } = schema;

/** Người xử lý đơn: sửa design, duyệt design, đi đơn. */
export const DESIGN_EDITORS: Role[] = ["ADMIN", "SUBADMIN", "FULFILL"];
export const canEditDesigns = (role: Role) => DESIGN_EDITORS.includes(role);
/** Được tải design lên (designer tải lên thì phải chờ kiểm tra). */
export const DESIGN_UPLOADERS: Role[] = [...DESIGN_EDITORS, "DESIGNER"];
export const canUploadDesigns = (role: Role) => DESIGN_UPLOADERS.includes(role);

export const DESIGN_STATUS_LABEL: Record<string, { text: string; tone: string }> = {
  ACTIVE: { text: "Đang dùng", tone: "good" },
  CHECKING: { text: "Chờ kiểm tra", tone: "warn" },
  REJECTED: { text: "Không đạt, cần làm lại", tone: "bad" },
  ARCHIVED: { text: "Ngừng dùng", tone: "" },
};

export const MATCH_LABEL: Record<string, { text: string; tone: string }> = {
  EXACT: { text: "Khớp Item ID", tone: "good" },
  CONFIRMED: { text: "Đã chọn design", tone: "good" },
  ORDER: { text: "Design riêng đơn", tone: "good" },
  POSSIBLE: { text: "Có thể khớp", tone: "warn" },
  NONE: { text: "Chưa có design", tone: "bad" },
};

/** Lấy danh sách Item ID eBay từ ô nhập (cách nhau bởi dấu phẩy, khoảng trắng, xuống dòng). */
export function parseItemIds(input: string | null | undefined) {
  return [...new Set((input ?? "").split(/[^0-9]+/).filter((s) => /^\d{9,15}$/.test(s)))];
}

/** Gắn danh sách Item ID cho design (thay thế toàn bộ). Item ID đang thuộc design khác sẽ chuyển sang. */
export async function setDesignItemIds(designId: string, itemIds: string[]) {
  if (itemIds.length) {
    await db
      .delete(designItems)
      .where(and(eq(designItems.designId, designId), notInArray(designItems.itemId, itemIds)));
  } else {
    await db.delete(designItems).where(eq(designItems.designId, designId));
  }
  if (!itemIds.length) return;
  // Lấy tiêu đề listing gần nhất của từng Item ID để ghép theo tiêu đề tốt hơn
  const titles = await db
    .select({ itemId: orderItems.itemId, title: orderItems.title })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(inArray(orderItems.itemId, itemIds))
    .orderBy(desc(orders.createdAt));
  const titleOf = new Map<string, string>();
  for (const t of titles) if (!titleOf.has(t.itemId)) titleOf.set(t.itemId, t.title);
  for (const itemId of itemIds) {
    await db
      .insert(designItems)
      .values({ itemId, designId, title: titleOf.get(itemId) ?? null })
      .onConflictDoUpdate({ target: designItems.itemId, set: { designId, title: titleOf.get(itemId) ?? null } });
  }
}

/** Sản phẩm trong đơn mà người dùng được phép thao tác (kèm thông tin đơn). */
export async function orderItemForUser(user: CurrentUser, orderItemId: string) {
  const item = await db.query.orderItems.findFirst({
    where: eq(orderItems.id, orderItemId),
    with: { order: true },
  });
  if (!item) return null;
  const allowed = await allowedAccountIds(user);
  if (allowed && !allowed.includes(item.order.accountId)) return null;
  return item;
}

export async function ordersUsingDesign(designId: string, limit = 30) {
  return db
    .selectDistinct({
      id: orders.id,
      ebayOrderId: orders.ebayOrderId,
      status: orders.status,
      createdAt: orders.createdAt,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(eq(orderItems.designId, designId))
    .orderBy(desc(orders.createdAt))
    .limit(limit);
}

export { designs };

/** Nhãn điểm gợi ý: "tiêu đề 55% · ảnh 94%". */
export function matchScoreLabel(title: number | null, image: number | null) {
  const parts = [];
  if (title) parts.push(`tiêu đề ${title}%`);
  if (image) parts.push(`ảnh ${image}%`);
  return parts.join(" · ");
}

/** Thông tin ngắn của các design ứng viên (tên, ảnh mặt trước) để hiện cho người chọn. */
export async function candidateInfo(ids: string[]) {
  const map = new Map<string, { designId: string; title: string; preview: string | null; full: string | null }>();
  const uniq = [...new Set(ids)];
  if (!uniq.length) return map;
  const { fileUrl } = await import("./storage");
  const { originalUrl } = await import("./filecache");
  const ds = await db.query.designs.findMany({ where: inArray(schema.designs.id, uniq), with: { files: true } });
  for (const d of ds) {
    const f = d.files.find((x) => x.position === "FRONT") ?? d.files[0];
    map.set(d.id, { designId: d.id, title: `#${d.code} ${d.title}`, preview: f?.previewPath ? fileUrl(f.previewPath) : null, full: f ? originalUrl(f) : null });
  }
  return map;
}
