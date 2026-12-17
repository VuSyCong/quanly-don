import { eq, isNotNull, isNull, and, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { rematchOpenOrders } from "./matching";
import { parseShipBy, shipRef } from "./shipby";

/** Tính dấu ảnh eBay cho các sản phẩm get trước khi có tính năng so ảnh. */
async function backfillImageHashes() {
  const { orderItems } = schema;
  const { hashImageUrl } = await import("./imagehash");
  const rows = await db
    .select({ id: orderItems.id, url: orderItems.imageUrl })
    .from(orderItems)
    .where(and(isNull(orderItems.imageHash), isNotNull(orderItems.imageUrl), eq(orderItems.imageShared, false)));
  let n = 0;
  for (const r of rows) {
    const h = await hashImageUrl(r.url!);
    if (h) {
      await db.update(orderItems).set({ imageHash: h }).where(eq(orderItems.id, r.id));
      n++;
    }
  }
  if (rows.length) console.log(`Đã tính dấu ảnh cho ${n}/${rows.length} sản phẩm`);
}

/**
 * Tính dấu vùng hình in (v2) cho sản phẩm đã get trước khi có so ảnh mới.
 * Ưu tiên sản phẩm đã xác nhận design (thư viện ảnh) và đơn đang chờ design; xong thì ghép lại đơn đang mở.
 */
async function backfillPrintHashes() {
  const { orderItems, orders } = schema;
  const { hashImageBoth } = await import("./imagehash");
  const rows = await db
    .select({ id: orderItems.id, url: orderItems.imageUrl })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(isNull(orderItems.printHash), isNotNull(orderItems.imageUrl), eq(orderItems.imageShared, false)))
    .orderBy(
      sql`case when ${orderItems.matchType} in ('EXACT','CONFIRMED') then 0
               when ${orders.status} in ('NEW','NO_DESIGN','DESIGNING','CHECKING','READY') then 1 else 2 end`,
    )
    .limit(20000);
  if (!rows.length) return;
  let n = 0;
  for (const r of rows) {
    const h = await hashImageBoth(r.url!);
    if (h?.p) {
      await db.update(orderItems).set({ printHash: h.p, imageHash: h.d }).where(eq(orderItems.id, r.id));
      n++;
    }
  }
  console.log(`Đã tính dấu vùng hình in cho ${n}/${rows.length} sản phẩm`);
  const m = await rematchOpenOrders();
  console.log(`Ghép lại design (so ảnh vùng hình in) cho ${m} đơn`);
}

/** Tính hạn ship dạng thời điểm cho các đơn get trước khi có tính năng này. */
async function backfillShipBy() {
  const { orders } = schema;
  const rows = await db
    .select({ id: orders.id, shipBy: orders.shipBy, soldDate: orders.soldDate, createdAt: orders.createdAt })
    .from(orders)
    .where(and(isNull(orders.shipByAt), isNotNull(orders.shipBy)));
  for (const r of rows) {
    const at = parseShipBy(r.shipBy, shipRef(r.soldDate, r.createdAt));
    if (at) await db.update(orders).set({ shipByAt: at }).where(eq(orders.id, r.id));
  }
}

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
      await backfillShipBy();
      // Đơn supplier đã huỷ nhưng còn gắn với đơn eBay → ngắt để sửa phôi/đi lại được
      await db.execute(sql`update fulfillments set active = false, error = null where active and status in ('canceled', 'cancelled')`);
      // Ngày bán dạng thời điểm cho đơn cũ (lọc doanh thu)
      const rows = await db.select({ id: schema.orders.id, soldDate: schema.orders.soldDate, createdAt: schema.orders.createdAt }).from(schema.orders).where(isNull(schema.orders.soldAt));
      for (const r of rows) await db.update(schema.orders).set({ soldAt: shipRef(r.soldDate, r.createdAt) }).where(eq(schema.orders.id, r.id));
      // Ảnh sản phẩm bị lấy nhầm (cùng 1 ảnh cho nhiều sản phẩm khác nhau): xoá để lần get sau lấy lại đúng
      const bad = await db.execute(sql`
        update order_items set image_url = null, image_hash = null
        where image_url in (
          select image_url from order_items where image_url is not null
          group by image_url having count(distinct item_id) >= 3
        )`);
      if (bad.count) console.log(`Đã xoá ${bad.count} ảnh sản phẩm bị lấy nhầm`);
      await backfillImageHashes();
      // Phiên nhập design đang chạy dở trước khi khởi động lại → chạy tiếp
      const { kickImportWorker } = await import("./importer");
      kickImportWorker();
      // Task Pink đã bị xoá bên Pink (lỗi "task not found") → ghi là đã huỷ
      const gone = await (await import("./designreq")).fixGonePinkTasks().catch(() => 0);
      if (gone) console.log(`Đã chuyển ${gone} task Pink bị xoá sang "Pink đã huỷ task"`);
      // Design Pink lần trước tải lỗi (vd link thư mục Drive) → thử lại
      // Lần sao lưu dở dang trước khi khởi động lại: xoá cờ "đang chạy"
      const bk = await import("./backup");
      if ((await bk.getBackupSettings()).running) await bk.saveBackupSettings({ running: null });
      const { retryEmptyPink, fixStuckPinkRevisions, repairPinkUnlinks, repairSleevePositions, clearStalePinkErrors } = await import("./designreq");
      const ce = await clearStalePinkErrors().catch((e) => (console.error("clearStalePinkErrors", e), 0));
      if (ce) console.log(`Đã xoá lỗi cũ của ${ce} task Pink đã giao xong`);
      const ru = await repairPinkUnlinks().catch((e) => (console.error("repairPinkUnlinks", e), 0));
      const rsl = await repairSleevePositions().catch((e) => (console.error("repairSleevePositions", e), 0));
      if (rsl) console.log(`Sửa ${rsl} design Pink bị gán nhầm Tay trái (tên file có "Sleeve") → Mặt trước`);
      if (ru) console.log(`Đã gắn lại design Pink cho ${ru} sản phẩm bị gỡ nhầm`);
      const sp = await fixStuckPinkRevisions().catch((e) => (console.error("fixStuckPinkRevisions", e), 0));
      if (sp) console.log(`Đã tải bản sửa cho ${sp} design Pink đang kẹt ở Không đạt`);
      const rp = await retryEmptyPink().catch((e) => (console.error("retryEmptyPink", e), 0));
      if (rp) console.log(`Đã thử tải lại ${rp} design PinkDesign`);
      const { promoteStuckReships } = await import("./reship");
      const ps = await promoteStuckReships().catch((e) => (console.error("promoteStuckReships", e), 0));
      if (ps) console.log(`Đã lấy lần đi lại làm lần đi chính cho ${ps} đơn đang kẹt ở Lỗi`);
      const n = await rematchOpenOrders();
      console.log(`Đã ghép lại design cho ${n} đơn`);
      // Chạy nền (có thể mất vài phút với nhiều sản phẩm): dấu vùng hình in rồi ghép lại
      void backfillPrintHashes().catch((e) => console.error("backfillPrintHashes", e));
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
    // Mỗi phút: place các đơn A2K đã hết thời gian chờ
    try {
      const { placeDueA2k } = await import("./fulfill2");
      const n = await placeDueA2k();
      if (n) console.log(`Đã place ${n} đơn A2K`);
    } catch (e) {
      console.error("Place đơn A2K lỗi:", e);
    }
    // Kiểm tra tình trạng kết nối nhà in / Pink mỗi 30 phút (chấm đỏ trên menu Kết nối)
    if (slot.endsWith(":00") || slot.endsWith(":30")) {
      void import("./connhealth").then((m) => m.refreshConnHealth()).catch((e) => console.error("Kiểm tra kết nối lỗi:", e));
    }
    // 03:10 hằng ngày: dọn nhật ký đăng nhập cũ hơn 90 ngày
    if (slot === "03:10") void import("./loginguard").then((m) => m.pruneLoginAttempts()).catch(() => {});
    // Sao lưu tự động mỗi ngày vào giờ đã đặt
    try {
      const { getBackupSettings, backupConfigured, kickBackup, BACKUP_DEFAULT_TIME } = await import("./backup");
      const b = await getBackupSettings();
      if (backupConfigured(b) && slot === (b.time ?? BACKUP_DEFAULT_TIME)) await kickBackup(`Tự động ${slot}`);
    } catch (e) {
      console.error("Sao lưu tự động lỗi:", e);
    }
    try {
      const { getPrintifySettings } = await import("./settings");
      const s = await getPrintifySettings();
      if (!(s.syncTimes ?? []).includes(slot)) return;
      const { syncAll } = await import("./fulfill");
      const r = await syncAll(`Tự động ${slot}`);
      console.log("Đồng bộ Printify:", r.result);
      const { syncPink } = await import("./designreq");
      console.log("Đồng bộ PinkDesign:", (await syncPink(`Tự động ${slot}`)).result);
    } catch (e) {
      console.error("Đồng bộ Printify lỗi:", e);
    }
  }, 20_000);
}
