import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";

/** Tạo khoá tiện ích mới. Khoá gốc chỉ hiện một lần cho admin, DB chỉ lưu bản băm. */
export function generateExtKey() {
  const key = "qld_" + randomBytes(24).toString("base64url");
  return { key, hash: hashExtKey(key), last4: key.slice(-4) };
}

export function hashExtKey(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

/** Tìm acc eBay theo khoá trong header X-Ext-Key. Trả về null nếu khoá sai hoặc acc/seller bị khoá. */
export async function accountFromRequest(req: Request) {
  const key = req.headers.get("x-ext-key")?.trim();
  if (!key) return null;
  const account = await db.query.ebayAccounts.findFirst({
    where: eq(schema.ebayAccounts.keyHash, hashExtKey(key)),
    with: { seller: { columns: { id: true, active: true, name: true } } },
  });
  if (!account || !account.active || !account.seller.active) return null;
  return account;
}

export async function touchAccount(accountId: string) {
  await db.update(schema.ebayAccounts).set({ lastSeenAt: new Date() }).where(eq(schema.ebayAccounts.id, accountId));
}

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Ext-Key",
};

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: corsHeaders });
}
