// Loại phôi + màu/size thật lấy từ Printify.
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { variants as fetchVariants } from "./printify";
import { normalizeSize } from "./sizes";

const { productTypes, productVariants } = schema;

export type Placement = { mode: "top" | "center"; scale: number; offsetY: number };
export const DEFAULT_PLACEMENT: Placement = { mode: "top", scale: 100, offsetY: 0 };

export async function syncVariants(productTypeId: string) {
  const pt = await db.query.productTypes.findFirst({ where: eq(productTypes.id, productTypeId) });
  if (!pt) throw new Error("Không tìm thấy loại phôi.");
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

const FIRST = ["Black", "White"];

/** Danh sách màu của loại phôi, Black/White lên đầu. */
export function sortColors(colors: string[]) {
  const uniq = [...new Set(colors)];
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
    name: t.name,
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
  const c = color.trim().toLowerCase();
  const s = normalizeSize(size);
  return rows.find((r) => r.color.toLowerCase() === c && normalizeSize(r.size) === s) ?? null;
}
