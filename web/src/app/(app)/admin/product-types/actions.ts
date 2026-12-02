"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { OrderStatus } from "@/db/schema";
import { db, schema } from "@/lib/db";
import { logActivity, requireUser } from "@/lib/auth";
import { blueprint, blueprints, providers } from "@/lib/printify";
import { syncVariants } from "@/lib/products";
import { productionLines, searchProducts } from "@/lib/mango";
import { searchCatalog } from "@/lib/merchize";
import { searchProducts as a2kProducts } from "@/lib/a2k";

type State = { error?: string; ok?: string } | undefined;

const { productTypes } = schema;
const ADMINS = ["ADMIN", "SUBADMIN"] as const;

export async function searchBlueprints(q: string) {
  await requireUser([...ADMINS]);
  try {
    // Dán link Printify (…/products/1939/…) hoặc gõ số Blueprint (#1939) → lấy thẳng mẫu đó
    const direct = q.match(/printify\.com\/app\/products\/(\d+)/i)?.[1] ?? q.trim().match(/^#?(\d{1,6})(?:\s|$)/)?.[1];
    if (direct) {
      try {
        const b = await blueprint(Number(direct));
        return { hits: [{ id: b.id, title: `${b.title} — ${b.brand} ${b.model}`.trim() }] };
      } catch {
        // không có thì tìm theo chữ như bình thường
      }
    }
    const list = await blueprints();
    const words = q
      .toLowerCase()
      .replace(/https?:\/\/\S+/g, " ")
      .replace(/[#—–-]/g, " ")
      .split(/\s+/)
      .filter(Boolean);
    const hits = list
      .filter((b) => {
        const t = `${b.id} ${b.title} ${b.brand} ${b.model}`.toLowerCase();
        return words.every((w) => t.includes(w));
      })
      .slice(0, 25)
      .map((b) => ({ id: b.id, title: `${b.title} — ${b.brand} ${b.model}` }));
    return { hits };
  } catch (e) {
    return { error: (e as Error).message, hits: [] };
  }
}

export async function listProviders(blueprintId: number) {
  await requireUser([...ADMINS]);
  try {
    return { providers: (await providers(blueprintId)).map((p) => ({ id: p.id, title: p.title })) };
  } catch (e) {
    return { error: (e as Error).message, providers: [] };
  }
}

export async function createProductType(input: {
  name: string;
  blueprintId: number;
  blueprintTitle: string;
  providerId: number;
  providerTitle: string;
}) {
  const user = await requireUser([...ADMINS]);
  if (!input.name.trim() || !input.blueprintId || !input.providerId) return { error: "Thiếu thông tin." };
  const [pt] = await db
    .insert(productTypes)
    .values({ ...input, name: input.name.trim(), placement: { mode: "top", scale: 100, offsetY: 0 } })
    .returning();
  try {
    const n = await syncVariants(pt.id);
    await logActivity(user.id, "product_type_create", pt.id, input);
    revalidatePath("/admin/product-types");
    return { ok: `Đã thêm ${pt.name} với ${n} biến thể màu/size.` };
  } catch (e) {
    revalidatePath("/admin/product-types");
    return { error: `Đã thêm nhưng chưa tải được màu/size: ${(e as Error).message}` };
  }
}

export async function resyncVariants(formData: FormData) {
  await requireUser([...ADMINS]);
  await syncVariants(String(formData.get("id")));
  revalidatePath("/admin/product-types");
}

/** Bật/tắt yêu thích ★ (lên đầu các ô chọn phôi, không tự chọn sẵn). */
export async function toggleFavorite(formData: FormData) {
  await requireUser([...ADMINS]);
  const id = String(formData.get("id"));
  const pt = await db.query.productTypes.findFirst({ where: eq(productTypes.id, id) });
  if (pt) await db.update(productTypes).set({ favorite: !pt.favorite }).where(eq(productTypes.id, id));
  revalidatePath("/admin/product-types");
}

/** Trạng thái đơn coi là "chưa đi" (còn cần phôi để đi đơn). */
const OPEN: OrderStatus[] = ["NEW", "NO_DESIGN", "DESIGNING", "CHECKING", "READY", "FAILED", "ON_HOLD"];

/** Xoá hẳn loại phôi (chỉ admin). Còn đơn chưa đi dùng phôi này thì không cho xoá. */
export async function deleteProductType(_p: State, formData: FormData): Promise<State> {
  const user = await requireUser(["ADMIN"]);
  const id = String(formData.get("id"));
  const pt = await db.query.productTypes.findFirst({ where: eq(productTypes.id, id) });
  if (!pt) return { error: "Không tìm thấy loại phôi." };
  const [{ n }] = await db
    .select({ n: sql<number>`count(distinct ${schema.orders.id})::int` })
    .from(schema.orderItems)
    .innerJoin(schema.orders, eq(schema.orders.id, schema.orderItems.orderId))
    .where(and(eq(schema.orderItems.productTypeId, id), inArray(schema.orders.status, OPEN)));
  if (n > 0) return { error: `Còn ${n} đơn chưa đi đang dùng phôi ${pt.name}. Đổi phôi cho các đơn đó trước rồi xoá.` };
  await db.delete(productTypes).where(eq(productTypes.id, id));
  await logActivity(user.id, "product_type_delete", id, { name: pt.name, supplier: pt.supplier });
  revalidatePath("/admin/product-types");
  return { ok: `Đã xoá phôi ${pt.name}.` };
}

export async function toggleActive(formData: FormData) {
  await requireUser([...ADMINS]);
  const id = String(formData.get("id"));
  const pt = await db.query.productTypes.findFirst({ where: eq(productTypes.id, id) });
  if (pt) await db.update(productTypes).set({ active: !pt.active }).where(eq(productTypes.id, id));
  revalidatePath("/admin/product-types");
}

export async function savePlacement(formData: FormData) {
  await requireUser([...ADMINS]);
  const id = String(formData.get("id"));
  const mode = formData.get("mode") === "center" ? "center" : "top";
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  const scale = clamp(Number(formData.get("scale")) || 100, 10, 150);
  const offsetY = clamp(Number(formData.get("offsetY")) || 0, -50, 50);
  const name = String(formData.get("name") ?? "").trim();
  const facility = formData.get("facility");
  const shippingMethod = formData.get("shippingMethod");
  // Khổ in riêng của phôi (nhà in không có vùng in qua API)
  let config: Record<string, string> | undefined;
  if (formData.get("printW") !== null) {
    const cur = await db.query.productTypes.findFirst({ where: eq(productTypes.id, id), columns: { config: true } });
    const w = Math.round(Number(formData.get("printW")));
    const h = Math.round(Number(formData.get("printH")));
    config = { ...(cur?.config ?? {}) };
    if (w >= 100 && h >= 100 && w <= 20000 && h <= 20000) Object.assign(config, { printW: String(w), printH: String(h) });
    else {
      delete config.printW;
      delete config.printH;
    }
  }
  await db
    .update(productTypes)
    .set({
      ...(formData.get("mode") !== null ? { placement: { mode, scale, offsetY } } : {}),
      ...(name ? { name } : {}),
      ...(config ? { config } : {}),
      ...(facility !== null ? { facility: String(facility).trim() || null } : {}),
      ...(shippingMethod !== null ? { shippingMethod: String(shippingMethod).trim() || null } : {}),
    })
    .where(eq(productTypes.id, id));
  revalidatePath("/admin/product-types");
}

export async function mangoSearch(q: string) {
  await requireUser([...ADMINS]);
  try {
    const [products, lines] = await Promise.all([searchProducts(q), productionLines()]);
    return {
      products: products.map((p) => ({ id: p.id, title: `${p.name}${p.catalog_name ? ` — ${p.catalog_name}` : ""}` })),
      lines: lines.filter((l) => l.is_active).map((l) => ({ id: l.id, title: `${l.name}${l.description ? ` — ${l.description}` : ""}`, facilities: l.supported_facilities, methods: l.supported_shipping_methods })),
    };
  } catch (e) {
    return { error: (e as Error).message, products: [], lines: [] };
  }
}

export async function createMangoType(input: {
  name: string;
  productId: string;
  productTitle: string;
  lineId: string;
  lineTitle: string;
  facility: string;
  shippingMethod: string;
}) {
  const user = await requireUser([...ADMINS]);
  if (!input.name.trim() || !input.productId || !input.lineId) return { error: "Thiếu thông tin." };
  const [pt] = await db
    .insert(productTypes)
    .values({
      name: input.name.trim(),
      supplier: "MANGO",
      blueprintId: 0,
      providerId: 0,
      blueprintTitle: input.productTitle,
      providerTitle: `Mango · ${input.lineTitle}`,
      externalProductId: input.productId,
      productionLineId: input.lineId,
      facility: input.facility || null,
      shippingMethod: input.shippingMethod || "standard",
    })
    .returning();
  try {
    const n = await syncVariants(pt.id);
    await logActivity(user.id, "product_type_create", pt.id, { ...input, supplier: "MANGO" });
    revalidatePath("/admin/product-types");
    return { ok: `Đã thêm ${pt.name} (Mango) với ${n} biến thể màu/size.` };
  } catch (e) {
    revalidatePath("/admin/product-types");
    return { error: `Đã thêm nhưng chưa tải được màu/size: ${(e as Error).message}` };
  }
}

async function createAndSync(values: typeof productTypes.$inferInsert, userId: string, label: string): Promise<{ ok?: string; error?: string }> {
  const [pt] = await db.insert(productTypes).values(values).returning();
  try {
    const n = await syncVariants(pt.id);
    await logActivity(userId, "product_type_create", pt.id, { supplier: values.supplier, product: values.externalProductId });
    revalidatePath("/admin/product-types");
    return { ok: `Đã thêm ${pt.name} (${label}) với ${n} biến thể màu/size.` };
  } catch (e) {
    revalidatePath("/admin/product-types");
    return { error: `Đã thêm nhưng chưa tải được màu/size: ${(e as Error).message}` };
  }
}

export async function merchizeSearch(q: string) {
  await requireUser([...ADMINS]);
  if (q.trim().length < 3) return { error: "Gõ ít nhất 3 ký tự (mã SKU hoặc tên sản phẩm).", products: [] };
  try {
    const list = await searchCatalog(q.trim());
    return {
      products: list.map((p) => ({
        sku: p.sku,
        title: p.title,
        location: p.fulfillment_location?.name ?? "",
        methods: p.printing_methods ?? [],
        variants: p.variants?.length ?? 0,
      })),
    };
  } catch (e) {
    return { error: (e as Error).message, products: [] };
  }
}

export async function createMerchizeType(input: { name: string; sku: string; title: string; location: string; printingMethod: string }): Promise<{ ok?: string; error?: string }> {
  const user = await requireUser([...ADMINS]);
  if (!input.name.trim() || !input.sku) return { error: "Thiếu thông tin." };
  return createAndSync(
    {
      name: input.name.trim(),
      supplier: "MERCHIZE",
      blueprintId: 0,
      providerId: 0,
      blueprintTitle: input.title,
      providerTitle: input.location ? `Merchize ${input.location}` : "Merchize",
      externalProductId: input.sku,
      config: input.printingMethod ? { printingMethod: input.printingMethod } : null,
    },
    user.id,
    "Merchize",
  );
}

export async function a2kSearch(q: string) {
  await requireUser([...ADMINS]);
  if (!q.trim()) return { error: "Gõ mã sản phẩm (vd G5000) hoặc tên.", products: [] };
  try {
    const list = await a2kProducts(q);
    return {
      products: list.map((p) => ({
        code: p.product_code,
        title: p.name,
        category: [p.category, p.sub_category].filter(Boolean).join(" / "),
        techs: [...new Set((p.print_services ?? []).map((x) => x.print_tech).filter(Boolean))],
      })),
    };
  } catch (e) {
    return { error: (e as Error).message, products: [] };
  }
}

export async function createA2kType(input: { name: string; code: string; title: string; printTech: string; shippingMethod: string }): Promise<{ ok?: string; error?: string }> {
  const user = await requireUser([...ADMINS]);
  if (!input.name.trim() || !input.code) return { error: "Thiếu thông tin." };
  return createAndSync(
    {
      name: input.name.trim(),
      supplier: "A2K",
      blueprintId: 0,
      providerId: 0,
      blueprintTitle: input.title,
      providerTitle: `A2K ${input.printTech || "DTG Print"}`,
      externalProductId: input.code,
      shippingMethod: input.shippingMethod.trim() || null,
      config: { printTech: input.printTech || "DTG Print" },
    },
    user.id,
    "A2K",
  );
}
