// Hỗ trợ khách: phiếu vấn đề của người mua gắn với đơn.
// Quy trình: Seller báo → Fulfill kiểm tra / khiếu nại supplier → Seller hỏi khách → gửi lại hoặc hoàn tiền → Xong.
import { COUNT_TTL, memo } from "./memo";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { and, desc, eq, inArray, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "./db";
import type { Role } from "@/db/schema";
import { allowedAccountIds } from "./auth";
import { resolveUpload } from "./storage";

const { issues, issueEvents, fulfillments } = schema;

export const ISSUE_TYPES = { INR: "Không nhận được hàng", RETURN: "Khách muốn trả hàng", OTHER: "Vấn đề khác" } as const;
export const ISSUE_STATUS = {
  NEW: "Mới báo",
  CHECKING: "Fulfill đang xử lý",
  ASK_BUYER: "Chờ hỏi khách",
  RESHIP: "Đang gửi lại",
  DONE: "Xong",
} as const;
export const ISSUE_OUTCOME = { RESHIPPED: "Đã gửi lại", REFUNDED: "Đã hoàn tiền", RESOLVED: "Đã giải quyết", CANCELLED: "Huỷ phiếu" } as const;
export type IssueType = keyof typeof ISSUE_TYPES;

/** Fulfill xử lý phiếu: vai trò Fulfill, admin, admin phụ. */
export const FULFILL_SIDE: Role[] = ["ADMIN", "SUBADMIN", "FULFILL"];
export const ISSUE_ROLES: Role[] = ["ADMIN", "SUBADMIN", "FULFILL", "SELLER"];
export const isFulfillSide = (r: Role) => FULFILL_SIDE.includes(r);

/** Cộng N ngày làm việc (bỏ thứ 7, chủ nhật) — hạn trả lời case eBay là 3 ngày làm việc. */
export function addBusinessDays(d: Date, n: number) {
  const x = new Date(d);
  let left = n;
  while (left > 0) {
    x.setDate(x.getDate() + 1);
    const wd = x.getDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return x;
}

/**
 * Bên cần làm tiếp (tính lại khi đọc): phiếu đang gửi lại mà lần đi lại đã có tracking, seller chưa báo khách
 * → chờ Seller gửi tracking mới cho khách.
 */
export function waitingOf(i: { status: string; waitingOn: string; trackingSentAt: Date | null; reship?: { trackingNumber: string | null } | null }) {
  if (i.status === "DONE") return "NONE";
  if (i.status === "RESHIP") {
    if (!i.reship) return "FULFILL";
    return i.reship.trackingNumber && !i.trackingSentAt ? "SELLER" : "NONE";
  }
  return i.waitingOn;
}

/** Điều kiện SQL "phiếu đang chờ bên này". */
export function waitingCond(side: "SELLER" | "FULFILL"): SQL {
  const hasTracking = sql`exists (select 1 from ${fulfillments} f where f.id = ${issues.reshipId} and f.tracking_number is not null)`;
  return side === "FULFILL"
    ? or(and(ne(issues.status, "DONE"), ne(issues.status, "RESHIP"), eq(issues.waitingOn, "FULFILL")), and(eq(issues.status, "RESHIP"), isNull(issues.reshipId)))!
    : or(
        and(ne(issues.status, "DONE"), ne(issues.status, "RESHIP"), eq(issues.waitingOn, "SELLER")),
        and(eq(issues.status, "RESHIP"), isNotNull(issues.reshipId), isNull(issues.trackingSentAt), hasTracking),
      )!;
}

/** Phạm vi acc người dùng được xem phiếu (seller: acc của mình). */
export async function issueScope(user: { id: string; role: Role }): Promise<SQL[]> {
  const allowed = await allowedAccountIds(user);
  return allowed ? [allowed.length ? inArray(issues.accountId, allowed) : sql`false`] : [];
}

/** Số phiếu đang chờ người dùng này xử lý (cho chuông, menu, Việc cần làm). */
export async function issueCountsRaw(user: { id: string; role: Role }) {
  if (!ISSUE_ROLES.includes(user.role)) return { mine: 0, overdue: 0, open: 0 };
  const scope = await issueScope(user);
  const side = isFulfillSide(user.role) ? "FULFILL" : "SELLER";
  const [r] = await db
    .select({
      mine: sql<number>`count(*) filter (where ${waitingCond(side)})`.mapWith(Number),
      overdue: sql<number>`count(*) filter (where ${issues.dueAt} is not null and ${issues.dueAt} < now() + interval '24 hours' and ${issues.status} <> 'DONE')`.mapWith(Number),
      open: sql<number>`count(*) filter (where ${issues.status} <> 'DONE')`.mapWith(Number),
    })
    .from(issues)
    .where(and(...scope));
  return r ?? { mine: 0, overdue: 0, open: 0 };
}

/** (nhớ tạm COUNT_TTL) */
export async function issueCounts(user: { id: string; role: Role }) {
  return memo(`issueCounts:${user.id}`, COUNT_TTL, () => issueCountsRaw(user));
}

export async function addEvent(issueId: string, userId: string | null, kind: string, text: string, images: string[] = []) {
  await db.insert(issueEvents).values({ issueId, userId, kind, text, images });
  await db.update(issues).set({ updatedAt: new Date() }).where(eq(issues.id, issueId));
}

/** Lưu ảnh khách gửi / ảnh chụp lỗi đính kèm phiếu (giữ lâu dài cùng phiếu). */
export async function saveIssueImages(issueId: string, formData: FormData): Promise<string[]> {
  return saveShots(path.join("issues", issueId.slice(0, 12)), formData);
}

/** Lưu tối đa 5 ảnh (ô "shots" của form) vào UPLOAD_DIR/<dir>, trả về đường dẫn tương đối. */
export async function saveShots(dir: string, formData: FormData): Promise<string[]> {
  const files = formData.getAll("shots").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
  const out: string[] = [];
  for (const f of files.slice(0, 5)) {
    if (!f.size || f.size > 12 * 1024 * 1024 || (f.type && !f.type.startsWith("image/"))) continue;
    try {
      const buf = await sharp(Buffer.from(await f.arrayBuffer()))
        .rotate()
        .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 85 })
        .toBuffer();
      const rel = path.join(dir, `${Date.now().toString(36)}-${randomBytes(3).toString("hex")}.jpg`);
      const abs = resolveUpload(rel)!;
      await mkdir(path.dirname(abs), { recursive: true });
      await writeFile(abs, buf);
      out.push(rel);
    } catch {}
  }
  return out;
}

/** Phiếu đang mở của 1 đơn (hiện trên trang đơn / bảng đơn). */
export async function openIssuesOf(orderIds: string[]) {
  if (!orderIds.length) return new Map<string, { id: string; type: string; status: string }>();
  const rows = await db
    .select({ id: issues.id, orderId: issues.orderId, type: issues.type, status: issues.status })
    .from(issues)
    .where(and(inArray(issues.orderId, orderIds), ne(issues.status, "DONE")))
    .orderBy(desc(issues.createdAt));
  const m = new Map<string, { id: string; type: string; status: string }>();
  for (const r of rows) if (!m.has(r.orderId)) m.set(r.orderId, r);
  return m;
}

/** Sau khi tạo lần đi lại từ phiếu: gắn lần đi lại mới nhất của đơn vào phiếu. */
export async function attachLatestReship(issueId: string, orderId: string, userId: string) {
  const r = await db.query.fulfillments.findFirst({
    where: and(eq(fulfillments.orderId, orderId), eq(fulfillments.kind, "RESHIP")),
    orderBy: desc(fulfillments.createdAt),
  });
  if (!r) return;
  const upd = await db
    .update(issues)
    .set({ reshipId: r.id, status: "RESHIP", waitingOn: "NONE" })
    .where(and(eq(issues.id, issueId), eq(issues.orderId, orderId)))
    .returning({ id: issues.id });
  if (!upd.length) return;
  await addEvent(issueId, userId, "RESHIP", "Fulfill đã tạo lần đi lại. Có tracking mới thì Seller gửi cho khách.");
}
