import { rematchOpenOrders } from "./matching";

const g = globalThis as unknown as { __qldStarted?: boolean };

/** Giờ:phút hiện tại theo giờ Việt Nam, dạng "HH:MM". */
function nowVN() {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}

export function startupRematch() {
  if (!process.env.DATABASE_URL || g.__qldStarted) return;
  g.__qldStarted = true;
  setTimeout(async () => {
    try {
      const n = await rematchOpenOrders();
      console.log(`Đã ghép lại design cho ${n} đơn`);
    } catch (e) {
      console.error("Ghép design lúc khởi động lỗi:", e);
    }
  }, 3000);

  // Tự đồng bộ Printify vào các giờ admin chọn
  let lastSlot = "";
  setInterval(async () => {
    const slot = nowVN();
    if (slot === lastSlot) return;
    lastSlot = slot;
    try {
      const { getPrintifySettings } = await import("./settings");
      const s = await getPrintifySettings();
      if (!s.token || !s.shopId || !(s.syncTimes ?? []).includes(slot)) return;
      const { syncAll } = await import("./fulfill");
      const r = await syncAll(`Tự động ${slot}`);
      console.log("Đồng bộ Printify:", r.result);
    } catch (e) {
      console.error("Đồng bộ Printify lỗi:", e);
    }
  }, 20_000);
}
