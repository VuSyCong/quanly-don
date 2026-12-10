// Cài đặt lưu trong DB. Token nhà cung cấp được mã hoá bằng khoá suy ra từ SESSION_SECRET.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";

const { settings } = schema;

export async function getSetting<T>(key: string): Promise<T | null> {
  const row = await db.query.settings.findFirst({ where: eq(settings.key, key) });
  return (row?.value as T) ?? null;
}

export async function setSetting(key: string, value: unknown) {
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

function key() {
  return createHash("sha256").update(`${process.env.SESSION_SECRET ?? ""}:qld-secrets`).digest();
}

export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}

export function decrypt(blob: string): string | null {
  try {
    const [iv, tag, enc] = blob.split(".").map((s) => Buffer.from(s, "base64"));
    const d = createDecipheriv("aes-256-gcm", key(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export type PrintifySettings = {
  token?: string; // đã mã hoá
  tokenLast4?: string;
  shopId?: number;
  shopTitle?: string;
  syncTimes?: string[]; // "HH:MM" giờ Việt Nam
  lastSyncAt?: string;
  lastSyncResult?: string;
};

export async function getPrintifySettings() {
  return (await getSetting<PrintifySettings>("printify")) ?? {};
}

export async function savePrintifySettings(patch: Partial<PrintifySettings>) {
  const cur = await getPrintifySettings();
  await setSetting("printify", { ...cur, ...patch });
}

export async function printifyToken() {
  const s = await getPrintifySettings();
  return s.token ? decrypt(s.token) : null;
}

export type PinkSettings = {
  token?: string; // đã mã hoá
  tokenLast4?: string;
  boardId?: string;
  boardTitle?: string;
  productType?: string;
  productTypeTitle?: string;
  // Khổ design yêu cầu Pink trả về (px), mặc định 4200 × 4800
  designW?: number;
  designH?: number;
  webhookKey?: string;
  lastSyncAt?: string;
  lastSyncResult?: string;
};

export const PINK_SIZE_DEFAULT = { w: 4200, h: 4800 };
/** Khổ design yêu cầu Pink (px). */
export function pinkSize(s: PinkSettings) {
  return { w: s.designW || PINK_SIZE_DEFAULT.w, h: s.designH || PINK_SIZE_DEFAULT.h };
}

export async function getPinkSettings() {
  return (await getSetting<PinkSettings>("pinkdesign")) ?? {};
}

export async function savePinkSettings(patch: Partial<PinkSettings>) {
  const cur = await getPinkSettings();
  await setSetting("pinkdesign", { ...cur, ...patch });
}

export async function pinkToken() {
  const s = await getPinkSettings();
  return s.token ? decrypt(s.token) : null;
}

export type MatchSettings = { titleStrong: number; titleWeak: number; image: number };
export const DEFAULT_MATCH: MatchSettings = { titleStrong: 70, titleWeak: 30, image: 90 };

export async function getMatchSettings(): Promise<MatchSettings> {
  return { ...DEFAULT_MATCH, ...((await getSetting<Partial<MatchSettings>>("matching")) ?? {}) };
}

export type MangoSettings = {
  token?: string; // đã mã hoá
  tokenLast4?: string;
  productionLineId?: string;
  facility?: string;
  shippingMethod?: string;
  webhookSecret?: string;
  webhookId?: string;
  lastSyncAt?: string;
  lastSyncResult?: string;
};

export async function getMangoSettings() {
  return (await getSetting<MangoSettings>("mango")) ?? {};
}

export async function saveMangoSettings(patch: Partial<MangoSettings>) {
  const cur = await getMangoSettings();
  await setSetting("mango", { ...cur, ...patch });
}

export async function mangoToken() {
  const s = await getMangoSettings();
  return s.token ? decrypt(s.token) : null;
}

// ── Merchize (đơn AU) ──
export type MerchizeSettings = { baseUrl?: string; apiKey?: string; apiKeyLast4?: string };
export async function getMerchizeSettings() {
  return (await getSetting<MerchizeSettings>("merchize")) ?? {};
}
export async function saveMerchizeSettings(patch: Partial<MerchizeSettings>) {
  await setSetting("merchize", { ...(await getMerchizeSettings()), ...patch });
}

// ── A2K (đơn US) ──
export const A2K_DEFAULT_BASE = "https://pubapi.a2k.io";
export type A2kSettings = { baseUrl?: string; token?: string; tokenLast4?: string; holdMinutes?: number };
export async function getA2kSettings() {
  return (await getSetting<A2kSettings>("a2k")) ?? {};
}
export async function saveA2kSettings(patch: Partial<A2kSettings>) {
  await setSetting("a2k", { ...(await getA2kSettings()), ...patch });
}
