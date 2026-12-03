// Gọi Public API v4 của A2K (Bearer token, không hết hạn). Đơn tạo ở trạng thái New, "place" mới trừ tiền và sản xuất.
import { A2K_DEFAULT_BASE, decrypt, getA2kSettings } from "./settings";

export class A2kError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function conf(override?: { baseUrl?: string; token?: string }) {
  const s = await getA2kSettings();
  const baseUrl = (override?.baseUrl ?? s.baseUrl ?? process.env.A2K_API_BASE ?? A2K_DEFAULT_BASE).replace(/\/+$/, "");
  const token = override?.token ?? (s.token ? decrypt(s.token) : null);
  if (!token) throw new A2kError("Chưa nhập token A2K (Admin → Kết nối A2K).", 0);
  return { baseUrl, token };
}

export async function a2kFetch<T>(path: string, init?: { method?: string; body?: unknown; override?: { baseUrl?: string; token?: string } }): Promise<T> {
  const { baseUrl, token } = await conf(init?.override);
  const res = await fetch(baseUrl + path, {
    method: init?.method ?? "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  const text = await res.text();
  let j: Record<string, unknown> | null = null;
  try {
    j = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok || (typeof j?.statusCode === "number" && (j.statusCode as number) >= 400)) {
    const m = j?.message;
    const msg = Array.isArray(m) ? m.join("; ") : (m as string) || (text && !j ? text.slice(0, 200) : "") || `HTTP ${res.status}`;
    throw new A2kError(`A2K báo lỗi: ${msg}`, res.status);
  }
  return j as T;
}

/** Bóc lớp {statusCode, message, data} nếu có. */
const unwrap = <T,>(j: unknown): T => (j && typeof j === "object" && "data" in (j as object) ? (j as { data: T }).data : (j as T));

export type A2kProduct = { name: string; product_code: string; category?: string; sub_category?: string; print_services?: { name: string; print_tech: string }[] };
export type A2kSku = Record<string, unknown> & { sku: string };
export type A2kOrder = {
  id?: string;
  OrderId?: string;
  Status?: string;
  total?: number;
  ship_fee?: number;
  product_fee?: number;
  surcharge_box_fee?: number;
  tracking_url?: string | null;
  tracking_number?: string | null;
  tracking_status?: string | null;
  carrier?: string | null;
};

export async function searchProducts(q: string, override?: { baseUrl?: string; token?: string }) {
  const p = new URLSearchParams({ page: "1", limit: "50" });
  const code = q.trim();
  // Gõ mã (G5000) thì tìm theo mã, còn lại tìm theo tên
  if (/^[A-Za-z0-9-]{2,20}$/.test(code)) p.set("product_code", code);
  else if (code) p.set("name", code);
  let list = unwrap<A2kProduct[]>(await a2kFetch(`/api/v4/products?${p}`, { override })) ?? [];
  if (!list.length && p.has("product_code")) {
    p.delete("product_code");
    p.set("name", code);
    list = unwrap<A2kProduct[]>(await a2kFetch(`/api/v4/products?${p}`, { override })) ?? [];
  }
  return list;
}

export async function allSkus(productCode: string, printTech?: string) {
  const out: A2kSku[] = [];
  for (let page = 1; page <= 20; page++) {
    const p = new URLSearchParams({ page: String(page), limit: "1000" });
    if (printTech) p.set("print_tech", printTech);
    const j = await a2kFetch<unknown>(`/api/v4/skus/${encodeURIComponent(productCode)}?${p}`);
    const rows = unwrap<unknown>(j);
    const list = (Array.isArray(rows) ? rows : ((rows as { items?: unknown[] })?.items ?? [])) as A2kSku[];
    out.push(...list.filter((x) => x && typeof x.sku === "string"));
    const total = Number((j as { total?: number; pagination?: { total?: number } })?.total ?? (j as { pagination?: { total?: number } })?.pagination?.total ?? 0);
    if (list.length < 1000 || (total && out.length >= total)) break;
  }
  return out;
}

/** Màu / size / giá của một SKU A2K (tài liệu không ghi tên trường nên đọc các tên thường gặp). */
export function skuOptions(s: A2kSku) {
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = s[k];
      if (typeof v === "string" && v.trim()) return v.trim();
      if (v && typeof v === "object" && typeof (v as { name?: string }).name === "string") return (v as { name: string }).name.trim();
    }
    return null;
  };
  const priceRaw = s.price ?? s.base_price ?? s.cost ?? s.product_fee;
  return { color: pick("color", "Color", "color_name", "colour"), size: pick("size", "Size", "size_name"), price: typeof priceRaw === "number" ? priceRaw : Number(priceRaw) || null };
}

export const createSingle = async (body: unknown) => unwrap<{ id?: string; order_id?: string; cost?: number }>(await a2kFetch("/api/v4/orders/single_order", { method: "POST", body }));
export const placeOrder = async (orderId: string) =>
  unwrap<{ order_id?: string; status?: string; total?: number }>(await a2kFetch(`/api/v4/orders/place?order_id=${encodeURIComponent(orderId)}`, { method: "POST" }));
export const getA2kOrder = async (orderId: string) => unwrap<A2kOrder>(await a2kFetch(`/api/v4/orders/${encodeURIComponent(orderId)}`));
export const deleteA2kOrder = (orderId: string) => a2kFetch(`/api/v4/orders/${encodeURIComponent(orderId)}`, { method: "DELETE" });
export const printTechs = async (override?: { baseUrl?: string; token?: string }) => unwrap<unknown>(await a2kFetch("/api/v4/print-techs", { override }));

export const A2K_STATUS_LABEL: Record<string, string> = {
  New: "Chờ xác nhận (chưa trừ tiền)",
  Confirmed: "Đã xác nhận",
  "In Production": "Đang sản xuất",
  Producing: "Đang sản xuất",
  Shipped: "Đã gửi hàng",
  Completed: "Hoàn tất",
  Cancelled: "Đã huỷ",
  Canceled: "Đã huỷ",
};

// ── Danh mục phụ: phương thức ship, khổ in (cache 6 giờ) ──
const catCache = new Map<string, { at: number; list: string[] }>();

/** Đọc danh sách chuỗi từ API danh mục (mảng chuỗi hoặc mảng đối tượng có name / value / code / title). */
function names(j: unknown): string[] {
  const rows = unwrap<unknown>(j);
  const list = Array.isArray(rows) ? rows : ((rows as { items?: unknown[] })?.items ?? []);
  const out: string[] = [];
  for (const r of list) {
    if (typeof r === "string") out.push(r);
    else if (r && typeof r === "object") {
      const o = r as Record<string, unknown>;
      const v = [o.name, o.value, o.code, o.title, o.print_size, o.shipping_method].find((x) => typeof x === "string" && x.trim());
      if (typeof v === "string") out.push(v.trim());
    }
  }
  return [...new Set(out)];
}

async function catalog(path: string): Promise<string[]> {
  const c = catCache.get(path);
  if (c && Date.now() - c.at < 6 * 3600_000) return c.list;
  try {
    const list = names(await a2kFetch<unknown>(path));
    if (list.length) catCache.set(path, { at: Date.now(), list });
    return list;
  } catch {
    return c?.list ?? [];
  }
}

export const a2kShippingMethods = () => catalog("/api/v4/shipping-methods");
export const a2kPrintSizes = () => catalog("/api/v4/print-sizes");

/** Phương thức ship: theo phôi; không có thì lấy "Standard" (hoặc cái đầu tiên A2K có). */
export async function pickShippingMethod(preferred?: string | null) {
  if (preferred?.trim()) return preferred.trim();
  const list = await a2kShippingMethods();
  return list.find((m) => /standard/i.test(m)) ?? list[0] ?? "Standard";
}

/**
 * Khổ in A2K (inch, dạng "14x16") từ khổ in px của phôi ở 300 DPI.
 * Chọn khổ A2K có sẵn gần nhất (ưu tiên khớp tỉ lệ rồi tới diện tích); không đọc được danh sách thì dùng số tính ra.
 */
export async function pickPrintSize(px: { w: number; h: number } | null): Promise<string> {
  const w = px ? px.w / 300 : 14;
  const h = px ? px.h / 300 : 16;
  const want = `${Math.round(w)}x${Math.round(h)}`;
  const list = await a2kPrintSizes();
  if (!list.length || list.includes(want)) return want;
  const parse = (s: string) => {
    const m = s.match(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i);
    return m ? { s, w: Number(m[1]), h: Number(m[2]) } : null;
  };
  const opts = list.map(parse).filter((x): x is { s: string; w: number; h: number } => !!x);
  if (!opts.length) return want;
  const score = (o: { w: number; h: number }) => Math.abs(Math.log(o.w / o.h / (w / h))) * 4 + Math.abs(Math.log((o.w * o.h) / (w * h)));
  return opts.sort((a, b) => score(a) - score(b))[0].s;
}
