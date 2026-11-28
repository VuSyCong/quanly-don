// Ghép sản phẩm trong đơn với thư viện design.
// 1) Trùng Item ID → chắc chắn (EXACT)
// 2) Tiêu đề giống > 30% → có thể khớp (POSSIBLE), fulfill xác nhận
// 3) Còn lại → chưa có design (NONE)
// Đơn cá nhân hoá luôn cần design riêng cho đơn (ORDER); design trùng Item ID chỉ là mẫu gốc.
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "./db";
import type { MatchType, OrderStatus } from "@/db/schema";

const { orders, orderItems, designs, designItems } = schema;

export const POSSIBLE_THRESHOLD = 30; // %
/** Trạng thái đơn còn ở giai đoạn design, được phép tự tính lại. */
export const PRE_PRODUCTION: OrderStatus[] = ["NEW", "NO_DESIGN", "DESIGNING", "CHECKING", "READY"];

// Từ chung chung trong tiêu đề listing, bỏ đi để so cho đúng phần nội dung design.
const STOP = new Set(
  (
    "a an and the of for to in on with by from at is new sale hot best gift gifts idea ideas " +
    "t shirt shirts tshirt tshirts tee tees tank top hoodie hoodies sweatshirt sweatshirts crewneck crew neck " +
    "unisex men mens women womens woman man kid kids youth adult adults ladies boys girls " +
    "size sizes all s m l xl xxl xxxl 2xl 3xl 4xl 5xl s5xl s3xl to sm " +
    "heavy blend cotton soft short long sleeve classic vintage retro graphic printed print usa made " +
    "black white sand navy grey gray red blue green pink color colors"
  ).split(/\s+/),
);

export function tokens(title: string | null | undefined): string[] {
  if (!title) return [];
  const words = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w.length > 1 && !STOP.has(w));
  return [...new Set(words)];
}

/** Độ giống (0–100) theo hệ số Dice trên tập từ. */
export function similarity(a: string[], b: string[]) {
  if (!a.length || !b.length) return 0;
  const B = new Set(b);
  const common = a.filter((w) => B.has(w)).length;
  return Math.round((200 * common) / (a.length + b.length));
}

type LibEntry = { designId: string; tokens: string[] };

/** Toàn bộ tiêu đề trong thư viện (design đang dùng, không phải design riêng của đơn). */
async function loadLibrary(): Promise<LibEntry[]> {
  const [ds, its] = await Promise.all([
    db
      .select({ id: designs.id, title: designs.title })
      .from(designs)
      .where(and(eq(designs.status, "ACTIVE"), isNull(designs.forOrderId))),
    db
      .select({ designId: designItems.designId, title: designItems.title })
      .from(designItems)
      .innerJoin(designs, eq(designs.id, designItems.designId))
      .where(and(eq(designs.status, "ACTIVE"), isNull(designs.forOrderId))),
  ]);
  return [
    ...ds.map((d) => ({ designId: d.id, tokens: tokens(d.title) })),
    ...its.filter((i) => i.title).map((i) => ({ designId: i.designId, tokens: tokens(i.title) })),
  ];
}

function bestTitleMatch(title: string, lib: LibEntry[], rejected: string[]) {
  const t = tokens(title);
  let best: { designId: string; score: number } | null = null;
  for (const e of lib) {
    if (rejected.includes(e.designId)) continue;
    const score = similarity(t, e.tokens);
    if (!best || score > best.score) best = { designId: e.designId, score };
  }
  return best && best.score > POSSIBLE_THRESHOLD ? best : null;
}

/** Tính trạng thái đơn từ kết quả ghép của các sản phẩm. */
export function deriveStatus(
  current: OrderStatus,
  personalized: boolean,
  items: { matchType: MatchType; designId: string | null; designStatus?: string | null }[],
): OrderStatus {
  if (!PRE_PRODUCTION.includes(current)) return current;
  // Design bị trả lại / ngừng dùng coi như chưa có
  const ok = (i: (typeof items)[number]) =>
    !!i.designId &&
    (i.designStatus === "ACTIVE" || i.designStatus === "CHECKING") &&
    (personalized ? i.matchType === "ORDER" : ["EXACT", "CONFIRMED", "ORDER"].includes(i.matchType));
  if (items.length && items.every(ok)) {
    return items.some((i) => i.designStatus === "CHECKING") ? "CHECKING" : "READY";
  }
  if (!personalized && items.some((i) => i.matchType === "POSSIBLE")) return "NEW";
  // Có design đang bị trả lại để làm lại → coi như đang làm design
  if (current === "DESIGNING" || items.some((i) => i.designStatus === "REJECTED")) return "DESIGNING";
  return "NO_DESIGN";
}

/** Ghép lại design cho một đơn và cập nhật trạng thái. */
export async function matchOrder(orderId: string, lib?: LibEntry[]) {
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId), with: { items: true } });
  if (!order || !PRE_PRODUCTION.includes(order.status)) return;
  const library = lib ?? (await loadLibrary());

  const itemIds = order.items.map((i) => i.itemId);
  const exactRows = itemIds.length
    ? await db
        .select({ itemId: designItems.itemId, designId: designItems.designId })
        .from(designItems)
        .innerJoin(designs, eq(designs.id, designItems.designId))
        .where(and(inArray(designItems.itemId, itemIds), eq(designs.status, "ACTIVE")))
    : [];
  const exact = new Map(exactRows.map((r) => [r.itemId, r.designId]));

  const result: { matchType: MatchType; designId: string | null; designStatus?: string | null }[] = [];
  for (const it of order.items) {
    let matchType: MatchType = it.matchType;
    let designId = it.designId;
    let score = it.matchScore;
    // Giữ nguyên ghép do người làm (xác nhận / design riêng của đơn) nếu design còn tồn tại
    const keep = (matchType === "CONFIRMED" || matchType === "ORDER") && designId;
    if (!keep) {
      const ex = exact.get(it.itemId);
      if (ex && !it.rejectedDesignIds.includes(ex)) {
        matchType = "EXACT";
        designId = ex;
        score = 100;
      } else {
        const best = bestTitleMatch(it.title, library, it.rejectedDesignIds);
        if (best) {
          matchType = "POSSIBLE";
          designId = best.designId;
          score = best.score;
        } else {
          matchType = "NONE";
          designId = null;
          score = null;
        }
      }
      if (matchType !== it.matchType || designId !== it.designId || score !== it.matchScore) {
        await db.update(orderItems).set({ matchType, designId, matchScore: score }).where(eq(orderItems.id, it.id));
      }
    }
    let designStatus: string | null = null;
    if (designId) {
      const d = await db.query.designs.findFirst({ where: eq(designs.id, designId), columns: { status: true } });
      designStatus = d?.status ?? null;
    }
    result.push({ matchType, designId, designStatus });
  }

  const status = deriveStatus(order.status, order.personalized, result);
  if (status !== order.status) await db.update(orders).set({ status }).where(eq(orders.id, order.id));
}

/** Sau khi thư viện thay đổi: ghép lại các đơn còn thiếu design hoặc đang chờ xác nhận. */
export async function rematchOpenOrders() {
  const lib = await loadLibrary();
  const rows = await db
    .selectDistinct({ id: orders.id })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(
      and(
        inArray(orders.status, PRE_PRODUCTION),
        sql`${orderItems.matchType} in ('NONE','POSSIBLE','EXACT')`,
      ),
    );
  for (const r of rows) await matchOrder(r.id, lib);
  return rows.length;
}
