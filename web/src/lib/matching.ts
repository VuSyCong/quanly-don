// Ghép sản phẩm trong đơn với thư viện design.
// 1) Trùng Item ID → chắc chắn (EXACT)
// 2) Tiêu đề giống ≥ 70%, hoặc tiêu đề ≥ 30% + ảnh eBay giống, hoặc ảnh eBay giống ≥ 90% → có thể khớp (POSSIBLE)
//    (các mốc chỉnh được ở Thư viện design → Cài đặt ghép)
// 3) Còn lại → chưa có design (NONE)
// Đơn cá nhân hoá luôn cần design riêng cho đơn (ORDER); design trùng Item ID chỉ là mẫu gốc.
import { and, eq, inArray, isNotNull, isNull, notInArray, or, sql } from "drizzle-orm";
import { hashSimilarity, printSimilarity } from "./imagehash";
import { getMatchSettings, type MatchSettings } from "./settings";
import { db, schema } from "./db";
import type { MatchType, OrderStatus } from "@/db/schema";

// Trạng thái task Pink đã đóng (trùng PINK_CLOSED trong designreq; để riêng tránh import vòng)
const PINK_CLOSED_M = ["done", "archived", "cancelled"];
const { orders, orderItems, designs, designItems } = schema;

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
    "black white sand navy grey gray red blue green pink color colors charcoal maroon " +
    "rare fan fans lover lovers funny cute awesome cool apparel merch band album tour concert " +
    "edition limited official style premium quality perfect present design designs"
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

/** Mọi từ của tiêu đề (kể cả từ chung), dùng để phân định khi nhiều design cùng điểm. */
export function allWords(title: string | null | undefined): string[] {
  if (!title) return [];
  return [
    ...new Set(
      title
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .split(" ")
        .filter(Boolean),
    ),
  ];
}

/** Độ giống (0–100) theo hệ số Dice trên tập từ. */
export function similarity(a: string[], b: string[]) {
  if (!a.length || !b.length) return 0;
  const B = new Set(b);
  const common = a.filter((w) => B.has(w)).length;
  return Math.round((200 * common) / (a.length + b.length));
}

type LibEntry = { designId: string; tokens: string[]; words: string[] };
type ImgEntry = { designId: string; hash: string; print: string | null };
type TitleIndex = { entries: LibEntry[]; byToken: Map<string, number[]> };
type Library = { titles: TitleIndex; images: ImgEntry[]; cfg: MatchSettings };

// Thư viện lớn (hàng trăm nghìn design): giữ chỉ mục tiêu đề trong bộ nhớ, chỉ dựng lại khi thư viện đổi.
const g = globalThis as unknown as { __qldTitles?: { sig: string; at: number; index: TitleIndex } };

/** Bỏ chỉ mục tiêu đề đang giữ (gọi sau khi thêm/sửa design hàng loạt). */
export function invalidateTitleIndex() {
  g.__qldTitles = undefined;
}

async function titleIndex(): Promise<TitleIndex> {
  const [sig] = await db.execute<{ a: number; b: string | null; c: number; d: string | null }>(sql`
    select (select count(*) from designs where status = 'ACTIVE' and for_order_id is null)::int as a,
           (select max(updated_at)::text from designs) as b,
           (select count(*) from design_items)::int as c,
           (select max(created_at)::text from design_items) as d`);
  const key = JSON.stringify(sig);
  const c = g.__qldTitles;
  if (c && c.sig === key && Date.now() - c.at < 30 * 60_000) return c.index;
  const entries = await loadTitles();
  const byToken = new Map<string, number[]>();
  entries.forEach((e, i) => {
    for (const t of e.tokens) {
      const arr = byToken.get(t);
      if (arr) arr.push(i);
      else byToken.set(t, [i]);
    }
  });
  const index = { entries, byToken };
  g.__qldTitles = { sig: key, at: Date.now(), index };
  return index;
}

/** Thư viện để ghép: tiêu đề các design đang dùng + dấu ảnh eBay của các đơn đã có design xác nhận. */
async function loadLibrary(): Promise<Library> {
  const [titles, images, cfg] = await Promise.all([titleIndex(), loadImages(), getMatchSettings()]);
  return { titles, images, cfg };
}

async function loadImages(): Promise<ImgEntry[]> {
  const rows = await db
    .selectDistinct({ designId: orderItems.designId, hash: orderItems.imageHash, print: orderItems.printHash })
    .from(orderItems)
    .innerJoin(designs, eq(designs.id, orderItems.designId))
    .where(
      and(
        inArray(orderItems.matchType, ["EXACT", "CONFIRMED"]),
        isNotNull(orderItems.imageHash),
        eq(designs.status, "ACTIVE"),
        isNull(designs.forOrderId),
      ),
    );
  return rows.filter((r) => r.designId && r.hash).map((r) => ({ designId: r.designId!, hash: r.hash!, print: r.print ?? null }));
}

async function loadTitles(): Promise<LibEntry[]> {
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
    ...ds.map((d) => ({ designId: d.id, tokens: tokens(d.title), words: allWords(d.title) })),
    ...its.filter((i) => i.title).map((i) => ({ designId: i.designId, tokens: tokens(i.title), words: allWords(i.title) })),
  ];
}

/** Điểm giống tiêu đề cao nhất của từng design (chỉ xét design có chung ít nhất 1 từ). */
function titleScores(title: string, lib: TitleIndex, rejected: string[], wordScore?: Map<string, number>) {
  const t = tokens(title);
  const w = allWords(title);
  const m = new Map<string, number>();
  const cand = new Set<number>();
  for (const w of t) for (const i of lib.byToken.get(w) ?? []) cand.add(i);
  for (const i of cand) {
    const e = lib.entries[i];
    if (rejected.includes(e.designId)) continue;
    const score = similarity(t, e.tokens);
    if (score > (m.get(e.designId) ?? -1)) m.set(e.designId, score);
    if (wordScore) {
      const ws = similarity(w, e.words);
      if (ws > (wordScore.get(e.designId) ?? -1)) wordScore.set(e.designId, ws);
    }
  }
  return m;
}

/**
 * Điểm giống ảnh eBay cao nhất của từng design.
 * Có dấu vùng hình in (v2) ở cả 2 bên thì dùng nó (chính xác); thiếu thì dùng dấu cả ảnh cũ nhưng đánh dấu "yếu".
 */
function imageScores(hash: string | null, print: string | null, lib: ImgEntry[], rejected: string[]) {
  const m = new Map<string, number>();
  const strong = new Set<string>();
  if (!hash && !print) return { m, strong };
  for (const e of lib) {
    if (rejected.includes(e.designId)) continue;
    const p = printSimilarity(print, e.print);
    const score = p ?? (hash ? hashSimilarity(hash, e.hash) : 0);
    if (score > (m.get(e.designId) ?? -1)) {
      m.set(e.designId, score);
      if (p !== null) strong.add(e.designId);
      else strong.delete(e.designId);
    }
  }
  return { m, strong };
}

const best = (m: Map<string, number>) => {
  let r: { designId: string; score: number } | null = null;
  for (const [designId, score] of m) if (!r || score > r.score) r = { designId, score };
  return r;
};

/**
 * Ghép theo tiêu đề + ảnh:
 * tiêu đề ≥ ngưỡng mạnh → gợi ý; tiêu đề ≥ ngưỡng yếu và ảnh cùng design ≥ ngưỡng ảnh → gợi ý; ảnh ≥ ngưỡng ảnh → gợi ý.
 */
export function suggest(item: { title: string; imageHash: string | null; printHash?: string | null; rejectedDesignIds: string[] }, lib: Library) {
  const ws = new Map<string, number>();
  const ts = titleScores(item.title, lib.titles, item.rejectedDesignIds, ws);
  const { m: is, strong } = imageScores(item.imageHash, item.printHash ?? null, lib.images, item.rejectedDesignIds);
  const { titleStrong, titleWeak, image } = lib.cfg;
  // Ảnh vùng hình in khác hẳn (có dấu v2 cả 2 bên, < 70%) = mâu thuẫn với tiêu đề → không gợi ý design đó
  const contradicts = (id: string) => strong.has(id) && (is.get(id) ?? 100) < 70;
  const bt = best(new Map([...ts].filter(([id, v]) => !(contradicts(id) && v < 90))));
  if (bt && bt.score >= titleStrong) {
    // Nhiều design điểm ngang nhau (thư viện có nhiều mẫu cùng tên): xếp theo ảnh giống, rồi độ giống cả câu (kể cả từ chung)
    const near = [...ts].filter(([id, v]) => v >= bt.score - 3 && !(contradicts(id) && v < 90)).map(([id]) => id);
    near.sort((a, b) => (is.get(b) ?? 0) - (is.get(a) ?? 0) || (ws.get(b) ?? 0) - (ws.get(a) ?? 0) || (ts.get(b) ?? 0) - (ts.get(a) ?? 0));
    const top = near[0];
    const sure = (is.get(top) ?? 0) >= image || (ws.get(top) ?? 0) === 100;
    const candidates = near.length > 1 && !sure ? near.slice(0, 8) : null;
    return { designId: top, title: ts.get(top)!, image: is.get(top) ?? null, candidates };
  }
  // Tiêu đề lưng chừng: cần ảnh xác nhận cùng design
  let combo: { designId: string; title: number; image: number } | null = null;
  for (const [designId, t] of ts) {
    const im = is.get(designId);
    // Dấu cả ảnh cũ (chưa có dấu vùng hình in) dễ nhầm giữa các áo cùng kiểu → đòi cao hơn
    const need = strong.has(designId) ? image : Math.max(image, 95);
    if (t >= titleWeak && im !== undefined && im >= need && (!combo || t + im > combo.title + combo.image))
      combo = { designId, title: t, image: im };
  }
  if (combo) return combo;
  // Chỉ dựa vào ảnh: phải là dấu vùng hình in (v2) và tiêu đề có chung ít nhất 1 từ có nghĩa,
  // hoặc ảnh gần như y hệt (≥ 97%). Tránh kiểu "áo đen có logo tròn" giống nhau nhưng hình in khác.
  let bi: { designId: string; score: number } | null = null;
  for (const [designId, score] of is) {
    if (!strong.has(designId) || score < image) continue;
    if ((ts.get(designId) ?? 0) < 15 && score < 97) continue;
    if (!bi || score > bi.score) bi = { designId, score };
  }
  if (bi) return { designId: bi.designId, title: ts.get(bi.designId) ?? 0, image: bi.score };
  return null;
}

/** Tính trạng thái đơn từ kết quả ghép của các sản phẩm. */
export function deriveStatus(
  current: OrderStatus,
  personalized: boolean,
  items: { matchType: MatchType; designId: string | null; designStatus?: string | null; split?: boolean; pinkPending?: boolean }[],
): OrderStatus {
  if (!PRE_PRODUCTION.includes(current)) return current;
  // Design bị trả lại / ngừng dùng coi như chưa có
  const ok = (i: (typeof items)[number]) =>
    !!i.designId &&
    (i.designStatus === "ACTIVE" || i.designStatus === "CHECKING") &&
    // Đơn cá nhân hoá / dòng đã tách: mỗi dòng phải được xác nhận design riêng (ORDER)
    (personalized || i.split ? i.matchType === "ORDER" : ["EXACT", "CONFIRMED", "ORDER"].includes(i.matchType));
  if (items.length && items.every(ok)) {
    return items.some((i) => i.designStatus === "CHECKING") ? "CHECKING" : "READY";
  }
  if (!personalized && items.some((i) => i.matchType === "POSSIBLE")) return "NEW";
  // Có design đang bị trả lại để làm lại, hoặc đang chờ task Pink (dùng chung) → đang làm design
  if (current === "DESIGNING" || items.some((i) => i.designStatus === "REJECTED" || i.pinkPending)) return "DESIGNING";
  return "NO_DESIGN";
}

/** Ghép lại design cho một đơn và cập nhật trạng thái. */
export async function matchOrder(orderId: string, lib?: Library) {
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

  const result: { matchType: MatchType; designId: string | null; designStatus?: string | null; split?: boolean; pinkPending?: boolean }[] = [];
  for (const it of order.items) {
    let matchType: MatchType = it.matchType;
    let designId = it.designId;
    let score = it.matchScore;
    let imgScore: number | null = matchType === "POSSIBLE" ? it.matchImageScore : null;
    let candidates: string[] | null = matchType === "POSSIBLE" ? (it.matchCandidates ?? null) : null;
    // Giữ nguyên ghép do người làm (xác nhận / design riêng của đơn) nếu design còn tồn tại
    const keep = (matchType === "CONFIRMED" || matchType === "ORDER") && designId;
    if (!keep) {
      const ex = exact.get(it.itemId);
      if (ex && !it.rejectedDesignIds.includes(ex)) {
        matchType = "EXACT";
        designId = ex;
        score = 100;
        imgScore = null;
      } else {
        const sg = suggest(it, library);
        if (sg) {
          matchType = "POSSIBLE";
          designId = sg.designId;
          score = sg.title;
          imgScore = sg.image;
          candidates = "candidates" in sg ? (sg.candidates ?? null) : null;
        } else {
          matchType = "NONE";
          designId = null;
          score = null;
        }
      }
      if (matchType !== "POSSIBLE") candidates = null;
      if (
        matchType !== it.matchType ||
        designId !== it.designId ||
        score !== it.matchScore ||
        imgScore !== it.matchImageScore ||
        JSON.stringify(candidates) !== JSON.stringify(it.matchCandidates ?? null)
      ) {
        await db
          .update(orderItems)
          .set({ matchType, designId, matchScore: score, matchImageScore: imgScore, matchCandidates: candidates })
          .where(eq(orderItems.id, it.id));
      }
    }
    // Chưa có design mà cùng Item ID đang có task Pink mở → dùng chung task đó (không gửi Pink lại)
    let pinkPending = false;
    if (!designId && !order.personalized && !it.split) {
      const req = it.designRequestId
        ? await db.query.designRequests.findFirst({ where: eq(schema.designRequests.id, it.designRequestId) })
        : await db.query.designRequests.findFirst({
            where: and(
              eq(schema.designRequests.itemId, it.itemId),
              eq(schema.designRequests.personalized, false),
              or(isNull(schema.designRequests.status), notInArray(schema.designRequests.status, PINK_CLOSED_M)),
            ),
          });
      if (req && !(req.status && PINK_CLOSED_M.includes(req.status))) {
        if (req.designId && !it.rejectedDesignIds.includes(req.designId)) {
          // Pink đã trả design (đang chờ duyệt) → gắn luôn như các đơn dùng chung task
          designId = req.designId;
          matchType = "CONFIRMED";
          await db
            .update(orderItems)
            .set({ designRequestId: req.id, designId, matchType, matchScore: 100, matchImageScore: null, matchCandidates: null })
            .where(eq(orderItems.id, it.id));
        } else {
          pinkPending = true;
          if (it.designRequestId !== req.id) await db.update(orderItems).set({ designRequestId: req.id }).where(eq(orderItems.id, it.id));
        }
      }
    }
    let designStatus: string | null = null;
    if (designId) {
      const d = await db.query.designs.findFirst({ where: eq(designs.id, designId), columns: { status: true } });
      designStatus = d?.status ?? null;
    }
    result.push({ matchType, designId, designStatus, split: it.split, pinkPending });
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
