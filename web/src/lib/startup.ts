import { rematchOpenOrders } from "./matching";

export function startupRematch() {
  if (!process.env.DATABASE_URL) return;
  setTimeout(async () => {
    try {
      const n = await rematchOpenOrders();
      console.log(`Đã ghép lại design cho ${n} đơn`);
    } catch (e) {
      console.error("Ghép design lúc khởi động lỗi:", e);
    }
  }, 3000);
}
