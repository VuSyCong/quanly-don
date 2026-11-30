"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { logActivity, requireUser } from "@/lib/auth";
import { blueprint, blueprints, providers } from "@/lib/printify";
import { syncVariants } from "@/lib/products";
import { productionLines, searchProducts } from "@/lib/mango";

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
  const any = await db.query.productTypes.findFirst();
  const [pt] = await db
    .insert(productTypes)
    .values({ ...input, name: input.name.trim(), isDefault: !any, placement: { mode: "top", scale: 100, offsetY: 0 } })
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

export async function setDefault(formData: FormData) {
  await requireUser([...ADMINS]);
  const id = String(formData.get("id"));
  await db.update(productTypes).set({ isDefault: false });
  await db.update(productTypes).set({ isDefault: true, active: true }).where(eq(productTypes.id, id));
  revalidatePath("/admin/product-types");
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
  await db
    .update(productTypes)
    .set({
      placement: { mode, scale, offsetY },
      ...(name ? { name } : {}),
      ...(facility !== null ? { facility: String(facility).trim() || null } : {}),
      ...(shippingMethod !== null ? { shippingMethod: String(shippingMethod) || "standard" } : {}),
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
  const any = await db.query.productTypes.findFirst();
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
      isDefault: !any,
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
