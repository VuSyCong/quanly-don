// Gọi API Merchize (tài liệu trong tài khoản Merchize: Integrations → API). Xác thực bằng API key (header x-api-key).
import { decrypt, getMerchizeSettings } from "./settings";

export class MerchizeError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/** Mã nhóm đơn gửi kèm mỗi đơn (Merchize gắn tag api_ecomops) — dùng để tra lại đơn theo mã eBay. */
export const MERCHIZE_IDENTIFIER = "ecomops";

async function conf(override?: { baseUrl?: string; apiKey?: string }) {
  const s = await getMerchizeSettings();
  const baseUrl = (override?.baseUrl ?? s.baseUrl ?? process.env.MERCHIZE_API_BASE ?? "").replace(/\/+$/, "");
  const apiKey = override?.apiKey ?? (s.apiKey ? decrypt(s.apiKey) : null);
  if (!baseUrl) throw new MerchizeError("Chưa nhập Base URL Merchize (Admin → Kết nối Merchize).", 0);
  if (!apiKey) throw new MerchizeError("Chưa nhập API key Merchize (Admin → Kết nối Merchize).", 0);
  return { baseUrl, apiKey };
}

export async function merchizeFetch<T>(path: string, init?: { method?: string; body?: unknown; override?: { baseUrl?: string; apiKey?: string } }): Promise<T> {
  const { baseUrl, apiKey } = await conf(init?.override);
  const res = await fetch(baseUrl + path, {
    method: init?.method ?? "GET",
    headers: { "x-api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  const text = await res.text();
  let env: { success?: boolean; message?: string; data?: T } | null = null;
  try {
    env = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok || env?.success === false) {
    throw new MerchizeError(`Merchize báo lỗi: ${env?.message || (text && !env ? text.slice(0, 200) : "") || `HTTP ${res.status}`}`, res.status);
  }
  return (env?.data ?? null) as T;
}

export type MzAttr = { name?: string; type?: string; value_text?: string; value_code?: string };
export type MzVariant = { _id: string; sku: string; attributes?: MzAttr[]; tiers?: { name: string; price: number }[] };
export type MzProduct = { _id: string; sku: string; title: string; printing_methods?: string[]; fulfillment_location?: { name?: string; code?: string }; variants?: MzVariant[] };

/** Tìm sản phẩm trong catalog Merchize (theo SKU hoặc tên, ≥ 3 ký tự). */
export async function searchCatalog(search: string, override?: { baseUrl?: string; apiKey?: string }) {
  const q = new URLSearchParams({ limit: "50", page: "1" });
  if (search) q.set("search", search);
  const d = await merchizeFetch<{ products?: MzProduct[]; total?: number }>(`/product/catalog?${q}`, { override });
  return d?.products ?? [];
}

/** Màu / size của một biến thể Merchize. */
export function variantOptions(v: MzVariant) {
  const find = (k: string) => v.attributes?.find((a) => (a.type ?? a.name ?? "").toLowerCase() === k)?.value_text ?? null;
  return { color: find("color"), size: find("size") };
}

export type MzOrderDetail = {
  _id?: string;
  code?: string;
  external_number?: string;
  order_status?: string;
  invoice?: { amount?: number; shipping?: number; subtotal?: number; total?: number };
  fulfillment_cost?: { shipping_cost?: number; fulfillment_cost?: number; branding_cost?: number; label_handling_fee?: number; total?: number; discount_amount?: number; usps_peak_surcharge?: number; additional_fee?: number };
  shipment_statuses?: unknown[];
};

export const importOrder = (body: unknown) => merchizeFetch<{ _id?: string; status?: string }>("/order/external/orders/catalog", { method: "POST", body });

const ref = (externalNumber: string) => new URLSearchParams({ external_number: externalNumber, identifier: MERCHIZE_IDENTIFIER });
export const orderDetail = (externalNumber: string) => merchizeFetch<MzOrderDetail>(`/order/external/orders/order-detail?${ref(externalNumber)}`);
export const orderTracking = (externalNumber: string) => merchizeFetch<unknown>(`/order/external/orders/tracking?${ref(externalNumber)}`);
export const cancelMerchize = (code: string, externalNumber: string) =>
  merchizeFetch<boolean>("/order/external/orders/cancel", { method: "POST", body: { order: { code, external_number: externalNumber, identifier: MERCHIZE_IDENTIFIER } } });

/** Lấy tracking từ kết quả "Get order tracking" (gói hàng). Tài liệu không ghi rõ tên trường nên đọc các tên thường gặp. */
export function pickTracking(x: unknown): { number?: string; carrier?: string; url?: string } {
  const list = Array.isArray(x) ? x : x && typeof x === "object" ? [x] : [];
  for (const p of list as Record<string, unknown>[]) {
    const t = (p.tracking ?? {}) as Record<string, unknown>;
    const number = (p.tracking_number ?? p.tracking_code ?? t.tracking_number ?? t.number ?? t.code) as string | undefined;
    if (number) {
      return {
        number: String(number),
        carrier: (p.tracking_company ?? p.carrier ?? p.shipping_carrier ?? t.company ?? t.carrier) as string | undefined,
        url: (p.tracking_url ?? t.url ?? t.tracking_url) as string | undefined,
      };
    }
  }
  return {};
}

export const MERCHIZE_STATUS_LABEL: Record<string, string> = {
  importing: "Đang nhập đơn vào Merchize",
  unfulfilled: "Chưa sản xuất",
  pending: "Đang chờ",
  processing: "Đang sản xuất",
  partial: "Đã gửi một phần",
  fulfilled: "Đã gửi hàng",
  completed: "Hoàn tất",
  cancelled: "Đã huỷ",
  canceled: "Đã huỷ",
  refunded: "Đã hoàn tiền",
};
