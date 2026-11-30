// Loại phôi + màu/size thật lấy từ Printify.
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { variants as fetchVariants } from "./printify";
import { allVariations } from "./mango";
import { normalizeSize } from "./sizes";

const { productTypes, productVariants } = schema;

/** Tên phôi kèm supplier đứng trước: "Mango · G5000", "Printify · G5000-SwiftPOD". */
export function typeLabel(t: { supplier: string; name: string }) {
  return `${t.supplier === "MANGO" ? "Mango" : "Printify"} · ${t.name}`;
}

export type Placement = { mode: "top" | "center"; scale: number; offsetY: number };
export const DEFAULT_PLACEMENT: Placement = { mode: "top", scale: 100, offsetY: 0 };

export async function syncVariants(productTypeId: string) {
  const pt = await db.query.productTypes.findFirst({ where: eq(productTypes.id, productTypeId) });
  if (!pt) throw new Error("Không tìm thấy loại phôi.");
  if (pt.supplier === "MANGO") return syncMangoVariants(pt.id, pt.externalProductId!, pt.productionLineId ?? undefined);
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

export async function catalogForExtension() {
  const types = await db.query.productTypes.findMany({
    where: eq(productTypes.active, true),
    orderBy: [asc(productTypes.name)],
    with: { variants: { columns: { color: true, size: true } } },
  });
  return types.map((t) => ({
    id: t.id,
    name: typeLabel(t),
    isDefault: t.isDefault,
    colors: sortColors(t.variants.map((v) => v.color)),
    sizes: [...new Set(t.variants.map((v) => v.size))],
  }));
}

export async function defaultProductTypeId() {
  const t =
    (await db.query.productTypes.findFirst({ where: and(eq(productTypes.isDefault, true), eq(productTypes.active, true)) })) ??
    (await db.query.productTypes.findFirst({ where: eq(productTypes.active, true), orderBy: [asc(productTypes.createdAt)] }));
  return t?.id ?? null;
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
  return `${t.supplier === "MANGO" ? "Mango" : "Printify"} · ${t.providerTitle || t.name}`;
}
