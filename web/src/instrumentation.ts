// Chạy một lần khi server khởi động: ghép lại design cho các đơn đang chờ (kể cả đơn get trước khi có thư viện).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startupRematch } = await import("./lib/startup");
    startupRematch();
  }
}
