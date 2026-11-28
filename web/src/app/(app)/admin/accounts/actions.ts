"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { logActivity, requireUser } from "@/lib/auth";
import { generateExtKey } from "@/lib/extkey";

const { users, ebayAccounts } = schema;
export type KeyState = { error?: string; key?: string; account?: string } | undefined;

const createSchema = z.object({
  name: z.string().trim().min(1, "Nhập tên user eBay"),
  sellerId: z.string().min(1, "Chọn seller"),
  note: z.string().trim().optional(),
});

const findSeller = (id: string) =>
  db.query.users.findFirst({ where: and(eq(users.id, id), eq(users.role, "SELLER")) });
const findAccount = (id: string) => db.query.ebayAccounts.findFirst({ where: eq(ebayAccounts.id, id) });

export async function createAccount(_prev: KeyState, formData: FormData): Promise<KeyState> {
  const actor = await requireUser(["ADMIN", "SUBADMIN"]);
  const parsed = createSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { name, sellerId, note } = parsed.data;

  if (!(await findSeller(sellerId))) return { error: "Seller không tồn tại." };
  if (await db.query.ebayAccounts.findFirst({ where: eq(ebayAccounts.name, name) })) {
    return { error: "Acc này đã có trên web." };
  }

  const { key, hash, last4 } = generateExtKey();
  const [account] = await db
    .insert(ebayAccounts)
    .values({ name, sellerId, note: note || null, keyHash: hash, keyLast4: last4 })
    .returning();
  await logActivity(actor.id, "account_create", account.id, { name, sellerId });
  revalidatePath("/admin/accounts");
  return { key, account: name };
}

/** Tạo khoá mới cho acc. Khoá cũ hết hiệu lực ngay. */
export async function regenerateKey(_prev: KeyState, formData: FormData): Promise<KeyState> {
  const actor = await requireUser(["ADMIN", "SUBADMIN"]);
  const id = String(formData.get("id"));
  const acc = await findAccount(id);
  if (!acc) return { error: "Không tìm thấy acc." };
  const { key, hash, last4 } = generateExtKey();
  await db.update(ebayAccounts).set({ keyHash: hash, keyLast4: last4, ebayUsername: null }).where(eq(ebayAccounts.id, id));
  await logActivity(actor.id, "account_regenerate_key", id);
  revalidatePath("/admin/accounts");
  return { key, account: acc.name };
}

export async function toggleAccount(formData: FormData) {
  const actor = await requireUser(["ADMIN", "SUBADMIN"]);
  const id = String(formData.get("id"));
  const acc = await findAccount(id);
  if (!acc) return;
  await db.update(ebayAccounts).set({ active: !acc.active }).where(eq(ebayAccounts.id, id));
  await logActivity(actor.id, acc.active ? "account_lock" : "account_unlock", id);
  revalidatePath("/admin/accounts");
}

/** Chuyển acc sang seller khác. Đơn cũ vẫn gắn với acc; đối soát theo thời điểm làm ở giai đoạn 4. */
export async function moveAccount(formData: FormData) {
  const actor = await requireUser(["ADMIN", "SUBADMIN"]);
  const id = String(formData.get("id"));
  const sellerId = String(formData.get("sellerId"));
  const [seller, acc] = await Promise.all([findSeller(sellerId), findAccount(id)]);
  if (!seller || !acc || acc.sellerId === sellerId) return;
  await db.update(ebayAccounts).set({ sellerId }).where(eq(ebayAccounts.id, id));
  await logActivity(actor.id, "account_move", id, { from: acc.sellerId, to: sellerId });
  revalidatePath("/admin/accounts");
}
