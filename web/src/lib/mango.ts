// Gọi API Mango Tee Prints. Tài liệu: https://docs.mangoteeprints.com/
import { mangoToken } from "./settings";

const BASE = () => (process.env.MANGO_API_BASE ?? "https://v3.mangoteeprints.com/api/public/v1").replace(/\/+$/, "");

export class MangoError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

type Envelope<T> = { status: boolean; code: string; message: string; data: T };

export async function mangoFetch<T>(path: string, init?: { method?: string; body?: unknown; token?: string }): Promise<T> {
  const token = init?.token ?? (await mangoToken());
  if (!token) throw new MangoError("Chưa nhập API key Mango (Admin → Kết nối Mango).", 0);
  const res = await fetch(BASE() + path, {
    method: init?.method ?? "GET",
    headers: { "X-API-Key": token, "Content-Type": "application/json", Accept: "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  const text = await res.text();
  let env: Envelope<T> | null = null;
  try {
    env = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok || (env && env.status === false)) {
    const errs = (env?.data as { errors?: { field?: string; message?: string }[] } | null)?.errors;
    const detail = errs?.length ? ` (${errs.map((e) => `${e.field ?? ""}: ${e.message ?? ""}`).join("; ")})` : "";
    throw new MangoError(`Mango báo lỗi: ${env?.message || env?.code || `HTTP ${res.status}`}${detail}`, res.status);
  }
  return (env?.data ?? null) as T;
}

type Page<T> = { items: T[]; pagination: { page: number; pages: number; total: number } };
export type MangoLine = { id: string; name: string; description?: string; is_active: boolean; supported_facilities: string[]; supported_shipping_methods: string[] };
export type MangoProduct = { id: string; name: string; catalog_name?: string; variations_count?: number; attributes?: { print_areas?: string[] } };
export type MangoVariation = { id: string; sku: string; name: string; color: string; size: string; price?: string; is_available?: boolean; attributes?: { print_areas?: string[] } };
export type MangoOrder = {
  id: string;
  order_id: string;
  status?: string;
  payment_status?: string;
  production_status?: string;
  subtotal?: number;
  shipping_fee?: number;
  box_fee?: number;
  tax?: number;
  discount?: number;
  total?: number;
  // Tài liệu chưa ghi rõ chỗ chứa tracking trong đơn, nên đọc thử các tên thường gặp
  tracking_number?: string;
  carrier?: string;
  tracking_url?: string;
  trackings?: { tracking_number?: string; carrier?: string; tracking_url?: string; primary?: boolean }[];
  tracking_events?: { tracking_number?: string; carrier?: string; tracking_url?: string; primary?: boolean }[];
};

export const productionLines = async (token?: string) => (await mangoFetch<Page<MangoLine>>("/production-lines?limit=100", { token })).items;

export async function searchProducts(name: string) {
  const q = new URLSearchParams({ name, limit: "50" });
  return (await mangoFetch<Page<MangoProduct>>(`/products?${q}`)).items;
}

export async function allVariations(productId: string, productionLineId?: string) {
  const out: MangoVariation[] = [];
  for (let page = 1; page <= 50; page++) {
    const q = new URLSearchParams({ page: String(page), limit: "200" });
    if (productionLineId) q.set("production_line_id", productionLineId);
    const d = await mangoFetch<Page<MangoVariation>>(`/products/${productId}/variations?${q}`);
    out.push(...d.items);
    if (page >= (d.pagination?.pages ?? 1)) break;
  }
  return out;
}

export const createOrder = (body: unknown) => mangoFetch<MangoOrder>("/orders", { method: "POST", body });
export const getOrder = (id: string) => mangoFetch<MangoOrder>(`/orders/${encodeURIComponent(id)}`);
export const cancelOrder = (id: string, reason: string) => mangoFetch(`/orders/${encodeURIComponent(id)}/cancel`, { method: "POST", body: { reason } });
export const createWebhook = (url: string) =>
  mangoFetch<{ id: string }>("/webhooks", { method: "POST", body: { name: "Quan ly don eBay", url, events: ["order.status", "order.shipment"] } });
export const deleteWebhook = (id: string) => mangoFetch(`/webhooks/${encodeURIComponent(id)}`, { method: "DELETE" });

export const MANGO_STATUS_LABEL: Record<string, string> = {
  new_order: "Đơn mới (chờ thanh toán / duyệt)",
  on_hold: "Tạm giữ",
  in_production: "Đang sản xuất",
  shipped: "Đã gửi hàng",
  delivered: "Đã giao",
  completed: "Hoàn tất",
  cancelled: "Đã huỷ",
  rejected: "Mango từ chối",
  refunded: "Đã hoàn tiền",
};
