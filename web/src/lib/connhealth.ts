// Tình trạng kết nối các nhà in / PinkDesign: xanh = kết nối được, xám = chưa nhập key, đỏ = gọi API lỗi.
// Kiểm tra nhẹ (1 lệnh đọc), lưu vào cài đặt; làm mới mỗi 30 phút và khi mở trang Kết nối (nếu cũ hơn 10 phút).
import { getA2kSettings, getMangoSettings, getMerchizeSettings, getPinkSettings, getPrintifySettings, getSetting, setSetting } from "./settings";

export const CONNS = [
  { key: "printify", label: "Printify", href: "/admin/printify" },
  { key: "mango", label: "Mango", href: "/admin/mango" },
  { key: "merchize", label: "Merchize", href: "/admin/merchize" },
  { key: "a2k", label: "A2K", href: "/admin/a2k" },
  { key: "pinkdesign", label: "PinkDesign", href: "/admin/pinkdesign" },
] as const;
export type ConnKey = (typeof CONNS)[number]["key"];
export type ConnState = "ok" | "none" | "error";
export type ConnHealth = Record<ConnKey, { state: ConnState; at: string; error?: string }>;

async function configured(): Promise<Record<ConnKey, boolean>> {
  const [p, m, mz, a, pk] = await Promise.all([getPrintifySettings(), getMangoSettings(), getMerchizeSettings(), getA2kSettings(), getPinkSettings()]);
  return {
    printify: !!(p.token && p.shopId),
    mango: !!m.token,
    merchize: !!mz.apiKey,
    a2k: !!a.token,
    pinkdesign: !!pk.token,
  };
}

const withTimeout = <T,>(p: Promise<T>, ms = 12_000) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("Quá thời gian chờ phản hồi")), ms))]);

const CHECKS: Record<ConnKey, () => Promise<unknown>> = {
  printify: async () => (await import("./printify")).shops(),
  mango: async () => (await import("./mango")).productionLines(),
  merchize: async () => (await import("./merchize")).searchCatalog("G5000"),
  a2k: async () => (await import("./a2k")).searchProducts("G5000"),
  pinkdesign: async () => (await import("./pink")).boardList(),
};

export async function getConnHealth(): Promise<Partial<ConnHealth>> {
  return (await getSetting<Partial<ConnHealth>>("connhealth")) ?? {};
}

/** Kiểm tra lại toàn bộ kết nối (song song). */
export async function refreshConnHealth(): Promise<Partial<ConnHealth>> {
  const conf = await configured();
  const at = new Date().toISOString();
  const entries = await Promise.all(
    CONNS.map(async ({ key }) => {
      if (!conf[key]) return [key, { state: "none" as const, at }] as const;
      try {
        await withTimeout(CHECKS[key]());
        return [key, { state: "ok" as const, at }] as const;
      } catch (e) {
        const msg = (e as Error).message || "Lỗi";
        const error = /fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT/i.test(msg) ? "không kết nối được máy chủ nhà in" : msg;
        return [key, { state: "error" as const, at, error: error.slice(0, 300) }] as const;
      }
    }),
  );
  const h = Object.fromEntries(entries) as ConnHealth;
  await setSetting("connhealth", h);
  return h;
}

/** Dùng khi mở trang Kết nối: số cũ hơn 10 phút thì kiểm tra lại. Trạng thái "chưa nhập key" luôn tính theo cài đặt hiện tại. */
export async function connHealthFresh(maxAgeMin = 10): Promise<Partial<ConnHealth>> {
  const h = await getConnHealth();
  const conf = await configured();
  const stale = CONNS.some(({ key }) => !h[key] || Date.now() - new Date(h[key]!.at).getTime() > maxAgeMin * 60_000 || (h[key]!.state === "none") !== !conf[key]);
  return stale ? refreshConnHealth() : h;
}

/** Có kết nối nào đang lỗi không (cho chấm đỏ trên menu, chỉ đọc số đã lưu). */
export async function anyConnError() {
  const h = await getConnHealth();
  return Object.values(h).some((x) => x?.state === "error");
}
