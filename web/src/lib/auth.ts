import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "./db";
import type { Role } from "@/db/schema";
import { SESSION_COOKIE, verifySession } from "./session";

const { users, ebayAccounts, fulfillAssignments, activityLogs } = schema;

export type CurrentUser = typeof users.$inferSelect;

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const store = await cookies();
  const session = await verifySession(store.get(SESSION_COOKIE)?.value);
  if (!session) return null;
  const user = await db.query.users.findFirst({ where: eq(users.id, session.uid) });
  if (!user || !user.active) return null;
  return user;
}

/** Bắt buộc đăng nhập; nếu truyền roles thì chỉ những vai trò đó được vào. */
export async function requireUser(roles?: Role[]) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (roles && !roles.includes(user.role)) redirect("/");
  return user;
}

export const isAdminLike = (role: Role) => role === "ADMIN" || role === "SUBADMIN";

/**
 * Danh sách id acc eBay mà người dùng được xem.
 * null = được xem tất cả (admin, admin phụ); seller: acc của mình; fulfill: acc của seller được phân công.
 */
export async function allowedAccountIds(user: { id: string; role: Role }): Promise<string[] | null> {
  // Admin, admin phụ và designer xem được mọi acc (designer bị ẩn địa chỉ, tiền ở giao diện)
  if (isAdminLike(user.role) || user.role === "DESIGNER") return null;
  let sellerIds: string[] = [user.id];
  if (user.role === "FULFILL") {
    const rows = await db
      .select({ sellerId: fulfillAssignments.sellerId })
      .from(fulfillAssignments)
      .where(eq(fulfillAssignments.fulfillId, user.id));
    sellerIds = rows.map((r) => r.sellerId);
    if (sellerIds.length === 0) return [];
  }
  const accs = await db
    .select({ id: ebayAccounts.id })
    .from(ebayAccounts)
    .where(and(inArray(ebayAccounts.sellerId, sellerIds)));
  return accs.map((a) => a.id);
}

export async function logActivity(userId: string | null, action: string, target?: string, detail?: unknown) {
  await db.insert(activityLogs).values({ userId, action, target, detail: detail ?? null });
}
