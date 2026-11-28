// Gọi API Printify. Tài liệu: https://developers.printify.com/
import { printifyToken } from "./settings";

const BASE = () => (process.env.PRINTIFY_API_BASE ?? "https://api.printify.com/v1").replace(/\/+$/, "");

export class PrintifyError extends Error {
  constructor(
    message: string,
    public status: number,
    public body?: unknown,
  ) {
    super(message);
  }
}

export async function pfetch<T>(path: string, init?: { method?: string; body?: unknown; token?: string }): Promise<T> {
  const token = init?.token ?? (await printifyToken());
  if (!token) throw new PrintifyError("Chưa nhập API key Printify (Admin → Kết nối Printify).", 0);
  const res = await fetch(BASE() + path, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "User-Agent": "quanly-don/1.0",
      "Content-Type": "application/json",
    },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const d = data as { message?: string; errors?: { reason?: string } } | null;
    const msg = (d && (d.errors?.reason || d.message)) || `HTTP ${res.status}`;
    throw new PrintifyError(`Printify báo lỗi: ${typeof msg === "string" ? msg : JSON.stringify(msg)}`, res.status, data);
  }
  return data as T;
}

export type PShop = { id: number; title: string; sales_channel: string };
export type PBlueprint = { id: number; title: string; brand: string; model: string };
export type PProvider = { id: number; title: string };
export type PVariant = {
  id: number;
  title: string;
  options: { color?: string; size?: string };
  placeholders: { position: string; width: number; height: number }[];
};
export type POrder = {
  id: string;
  status: string;
  total_price?: number;
  total_shipping?: number;
  total_tax?: number;
  line_items?: { cost?: number; shipping_cost?: number; status?: string; quantity?: number }[];
  shipments?: { carrier?: string; number?: string; url?: string; delivered_at?: string }[];
};

export const shops = (token?: string) => pfetch<PShop[]>("/shops.json", { token });

let bpCache: { at: number; list: PBlueprint[] } | null = null;
export async function blueprints() {
  if (bpCache && Date.now() - bpCache.at < 86400_000) return bpCache.list;
  const list = await pfetch<PBlueprint[]>("/catalog/blueprints.json");
  bpCache = { at: Date.now(), list };
  return list;
}
export const blueprint = (id: number) => pfetch<PBlueprint>(`/catalog/blueprints/${id}.json`);
export const providers = (bp: number) => pfetch<PProvider[]>(`/catalog/blueprints/${bp}/print_providers.json`);
export const variants = (bp: number, pp: number) =>
  pfetch<{ variants: PVariant[] }>(`/catalog/blueprints/${bp}/print_providers/${pp}/variants.json?show-out-of-stock=1`);

export const createOrder = (shopId: number, body: unknown) =>
  pfetch<{ id: string }>(`/shops/${shopId}/orders.json`, { method: "POST", body });
export const getOrder = (shopId: number, id: string) => pfetch<POrder>(`/shops/${shopId}/orders/${id}.json`);
export const cancelOrder = (shopId: number, id: string) =>
  pfetch<POrder>(`/shops/${shopId}/orders/${id}/cancel.json`, { method: "POST", body: {} });
