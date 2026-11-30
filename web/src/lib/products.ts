// Loại phôi + màu/size thật lấy từ Printify.
import { asc, desc, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { variants as fetchVariants } from "./printify";
import { allVariations } from "./mango";
import { searchCatalog, variantOptions } from "./merchize";
import { allSkus, skuOptions } from "./a2k";
import { normalizeSize } from "./sizes";

const { productTypes, productVariants } = schema;

export const SUPPLIERS = ["PRINTIFY", "MANGO", "MERCHIZE", "A2K"] as const;
export const SUPPLIER_LABEL: Record<string, string> = { PRINTIFY: "Printify", MANGO: "Mango", MERCHIZE: "Merchize", A2K: "A2K" };

/** Tên phôi kèm supplier đứng trước: "Mango · G5000", "Printify · G5000-SwiftPOD". */
export function typeLabel(t: { supplier: string; name: string }) {
  return `${SUPPLIER_LABEL[t.supplier] ?? t.supplier} · ${t.name}`;
}

export type Placement = { mode: "top" | "center"; scale: number; offsetY: number };
export const DEFAULT_PLACEMENT: Placement = { mode: "top", scale: 100, offsetY: 0 };

export async function syncVariants(productTypeId: string) {
  const pt = await db.query.productTypes.findFirst({ where: eq(productTypes.id, productTypeId) });
  if (!pt) throw new Error("Không tìm thấy loại phôi.");
  if (pt.supplier === "MANGO") return syncMangoVariants(pt.id, pt.externalProductId!, pt.productionLineId ?? undefined);
  if (pt.supplier === "MERCHIZE") return syncMerchizeVariants(pt.id, pt.externalProductId!);
  if (pt.supplier === "A2K") return syncA2kVariants(pt.id, pt.externalProductId!, (pt.config as { printTech?: string } | null)?.printTech);
  const { variants } = await fetchVariants(pt.blueprintId, pt.providerId);
  await db.delete(productVariants).where(eq(productVariants.productTypeId, pt.id));
  const rows = variants
    .filter((v) => v.options?.color && v.options?.size)
    .map((v) => ({
      productTypeId: pt.id,
      variantId: v.id,
      color: v.options.color!,
      size: v.options.size!,
      placeholders: Object.fromEntries(v.placeholders.map((p) => [p.position, { width: p.width, height: p.height }])),
    }));
  for (let i = 0; i < rows.length; i += 200) await db.insert(productVariants).values(rows.slice(i, i + 200));
  await db.update(productTypes).set({ variantsSyncedAt: new Date() }).where(eq(productTypes.id, pt.id));
  return rows.length;
}

/** Phôi Mango: màu/size/SKU lấy từ danh sách biến thể của sản phẩm (lọc theo dây chuyền sản xuất). */
async function syncMangoVariants(productTypeId: string, productId: string, lineId?: string) {
  const list = await allVariations(productId, lineId);
  await db.delete(productVariants).where(eq(productVariants.productTypeId, productTypeId));
  const rows = list
    .filter((v) => v.color && v.size && v.sku && v.is_available !== false)
    .map((v, i) => ({
      productTypeId,
      variantId: i + 1,
      color: v.color,
      size: v.size,
      sku: v.sku,
      externalVariantId: v.id,
      placeholders: Object.fromEntries((v.attributes?.print_areas ?? ["front", "back"]).map((a) => [a, { width: 0, height: 0 }])),
    }));
  for (let i = 0; i < rows.length; i += 200) await db.insert(productVariants).values(rows.slice(i, i + 200));
  await db.update(productTypes).set({ variantsSyncedAt: new Date() }).where(eq(productTypes.id, productTypeId));
  return rows.length;
}

async function replaceVariants(productTypeId: string, rows: (typeof productVariants.$inferInsert)[]) {
  if (!rows.length) throw new Error("Supplier không trả về biến thể màu/size nào.");
  await db.delete(productVariants).where(eq(productVariants.productTypeId, productTypeId));
  // Bỏ trùng màu + size (giữ cái đầu)
  const seen = new Set<string>();
  const uniq = rows.filter((r) => {
    const k = `${r.color.toLowerCase()}|${normalizeSize(r.size)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  for (let i = 0; i < uniq.length; i += 200) await db.insert(productVariants).values(uniq.slice(i, i + 200));
  await db.update(productTypes).set({ variantsSyncedAt: new Date() }).where(eq(productTypes.id, productTypeId));
  return uniq.length;
}

/** Phôi Merchize: biến thể lấy từ catalog (mỗi màu/size có một merchize_sku). */
async function syncMerchizeVariants(productTypeId: string, productSku: string) {
  const list = await searchCatalog(productSku);
  const p = list.find((x) => x.sku === productSku) ?? list[0];
  if (!p) throw new Error(`Không tìm thấy sản phẩm ${productSku} trong catalog Merchize.`);
  const rows = (p.variants ?? [])
    .map((v, i) => ({ v, i, o: variantOptions(v) }))
    .filter((x) => x.v.sku && x.o.color && x.o.size)
    .map(({ v, i, o }) => ({
      productTypeId,
      variantId: i + 1,
      color: displayColor(o.color!),
      size: o.size!,
      sku: v.sku,
      externalVariantId: v._id,
      placeholders: { front: { width: 0, height: 0 }, back: { width: 0, height: 0 }, sleeve: { width: 0, height: 0 }, hood: { width: 0, height: 0 } },
    }));
  return replaceVariants(productTypeId, rows);
}

/** Phôi A2K: SKU (màu/size/giá) theo mã sản phẩm + công nghệ in. */
async function syncA2kVariants(productTypeId: string, productCode: string, printTech?: string) {
  const list = await allSkus(productCode, printTech);
  const rows = list
    .map((s, i) => ({ s, i, o: skuOptions(s) }))
    .filter((x) => x.o.color && x.o.size)
    .map(({ s, i, o }) => ({
      productTypeId,
      variantId: i + 1,
      color: displayColor(o.color!),
      size: o.size!,
      sku: s.sku,
      placeholders: { front: { width: 0, height: 0 }, back: { width: 0, height: 0 }, left_sleeve: { width: 0, height: 0 }, right_sleeve: { width: 0, height: 0 } },
    }));
  return replaceVariants(productTypeId, rows);
}

/** Viết hoa chữ đầu mỗi từ: "ANTIQUE IRISH GREEN" → "Antique Irish Green". */
export function displayColor(c: string) {
  return c
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/(^|[\s\-/(])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase());
}

/** Đổi màu người dùng gõ sang đúng tên màu của phôi (không phân biệt hoa thường, khoảng trắng). Không có thì giữ nguyên. */
export async function canonicalColor(productTypeId: string | null, color: string | null) {
  if (!color) return color;
  if (!productTypeId) return color.trim();
  const norm = (x: string) => x.trim().replace(/\s+/g, " ").toLowerCase();
  const rows = await db.selectDistinct({ color: productVariants.color }).from(productVariants).where(eq(productVariants.productTypeId, productTypeId));
  return rows.find((r) => norm(r.color) === norm(color))?.color ?? color.trim();
}

const FIRST = ["Black", "White"];

/** Danh sách màu của loại phôi (gộp trùng hoa/thường, viết hoa chữ đầu), Black/White lên đầu. */
export function sortColors(colors: string[]) {
  const uniq = [...new Set(colors.map(displayColor))];
  return [
    ...FIRST.filter((c) => uniq.includes(c)),
    ...uniq.filter((c) => !FIRST.includes(c)).sort((a, b) => a.localeCompare(b)),
  ];
}

/**
 * Danh sách phôi cho các ô chọn phôi: phôi yêu thích ★ lên đầu, rồi theo tên. Không có phôi chọn sẵn.
 * withInactive: kèm phôi đã tắt (để ô chọn vẫn hiện đúng phôi đơn đang dùng), đánh dấu "(đã tắt)".
 */
export async function catalogForExtension(opts?: { withInactive?: boolean }) {
  const types = await db.query.productTypes.findMany({
    where: opts?.withInactive ? undefined : eq(productTypes.active, true),
    orderBy: [desc(productTypes.favorite), asc(productTypes.supplier), asc(productTypes.name)],
    with: { variants: { columns: { color: true, size: true } } },
  });
  return types.map((t) => ({
    id: t.id,
    name: `${t.favorite && t.active ? "★ " : ""}${typeLabel(t)}${t.active ? "" : " (đã tắt)"}`,
    favorite: t.favorite && t.active,
    inactive: !t.active,
    supplier: t.supplier,
    colors: sortColors(t.variants.map((v) => v.color)),
    sizes: [...new Set(t.variants.map((v) => v.size))],
  }));
}

/** Tìm variant Printify theo màu + size (không phân biệt hoa thường). */
export async function resolveVariant(productTypeId: string | null, color: string | null, size: string | null) {
  if (!productTypeId || !color || !size) return null;
  const rows = await db.select().from(productVariants).where(eq(productVariants.productTypeId, productTypeId));
  const norm = (x: string) => x.trim().replace(/\s+/g, " ").toLowerCase();
  const c = norm(color);
  const s = normalizeSize(size);
  return rows.find((r) => norm(r.color) === c && normalizeSize(r.size) === s) ?? null;
}

/** "Printify · SwiftPOD" / "Mango · …" — nhà cung cấp + nhà in của phôi. */
export function supplierLabel(t: { supplier: string; name: string; providerTitle?: string | null }) {
  return `${SUPPLIER_LABEL[t.supplier] ?? t.supplier} · ${t.providerTitle || t.name}`;
}
