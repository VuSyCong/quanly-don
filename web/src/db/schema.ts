// Cơ sở dữ liệu giai đoạn 1: người dùng, acc eBay, đơn hàng, nhật ký.
import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const roleEnum = pgEnum("role", ["ADMIN", "SUBADMIN", "SELLER", "FULFILL", "DESIGNER"]);
export type Role = (typeof roleEnum.enumValues)[number];

export const orderStatusEnum = pgEnum("order_status", [
  "NEW",
  "NO_DESIGN",
  "DESIGNING",
  "CHECKING",
  "READY",
  "DRAFTED",
  "PRODUCING",
  "TRACKED",
  "ADDED",
  "DONE",
  "ON_HOLD",
  "FAILED",
  "CANCELLED",
]);
export type OrderStatus = (typeof orderStatusEnum.enumValues)[number];

export const designStatusEnum = pgEnum("design_status", ["CHECKING", "ACTIVE", "REJECTED", "ARCHIVED"]);
export type DesignStatus = (typeof designStatusEnum.enumValues)[number];

// Cách sản phẩm trong đơn được ghép với design
// EXACT: trùng Item ID · POSSIBLE: tiêu đề giống, chờ fulfill xác nhận · CONFIRMED: fulfill đã xác nhận
// ORDER: design làm riêng cho đơn (cá nhân hoá) · NONE: chưa có design
export const matchTypeEnum = pgEnum("match_type", ["EXACT", "POSSIBLE", "CONFIRMED", "ORDER", "NONE"]);
export type MatchType = (typeof matchTypeEnum.enumValues)[number];

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").notNull(),
  active: boolean("active").notNull().default(true),
  // Xác minh 2 bước (TOTP): khoá bí mật đã mã hoá, mã dự phòng lưu dạng băm
  totpSecret: text("totp_secret"),
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  totpBackup: jsonb("totp_backup").$type<string[]>(),
  totpLastStep: integer("totp_last_step"),
  // Tăng lên khi đổi mật khẩu / tắt 2FA → các phiên & máy đã nhớ cũ hết hiệu lực
  sessionVer: integer("session_ver").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// Nhật ký đăng nhập: FAIL (sai mật khẩu/mã), OK, UNLOCK (admin mở khoá)
export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: id(),
    email: text("email").notNull(),
    ip: text("ip"),
    kind: text("kind").notNull(),
    note: text("note"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("login_attempts_email_at").on(t.email, t.at), index("login_attempts_ip_at").on(t.ip, t.at)],
);

// Người fulfill được phân công cho những seller nào
export const fulfillAssignments = pgTable(
  "fulfill_assignments",
  {
    fulfillId: text("fulfill_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sellerId: text("seller_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.fulfillId, t.sellerId] })],
);

export const ebayAccounts = pgTable("ebay_accounts", {
  id: id(),
  // Tên do admin tự đặt cho acc
  name: text("name").notNull().unique(),
  // Username eBay thật, tiện ích tự nhận ở lần dùng đầu tiên rồi dùng để phát hiện nhầm acc
  ebayUsername: text("ebay_username"),
  note: text("note"),
  sellerId: text("seller_id")
    .notNull()
    .references(() => users.id),
  // Chỉ lưu bản băm của khoá tiện ích, không lưu khoá gốc
  keyHash: text("key_hash").notNull().unique(),
  keyLast4: text("key_last4").notNull(),
  active: boolean("active").notNull().default(true),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  // Acc không chạy quảng cáo: không tính thiếu ads, tiện ích không nhắc
  adsOff: boolean("ads_off").notNull().default(false),
  // Bật lại ads từ ngày này (YYYY-MM-DD giờ Mỹ): chỉ nhắc thiếu ads từ ngày này trở đi
  adsFrom: text("ads_from"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
},
(t) => [index("ebay_accounts_seller_idx").on(t.sellerId)]);

export const orders = pgTable(
  "orders",
  {
    id: id(),
    ebayOrderId: text("ebay_order_id").notNull().unique(),
    accountId: text("account_id")
      .notNull()
      .references(() => ebayAccounts.id),
    salesRecord: text("sales_record"),
    soldDate: text("sold_date"),
    // Ngày bán dạng thời điểm (tính từ soldDate, không đọc được thì lấy lúc get đơn) để lọc doanh thu
    soldAt: timestamp("sold_at", { withTimezone: true }),
    paidDate: text("paid_date"),
    shipBy: text("ship_by"),
    buyerName: text("buyer_name"),
    buyerUsername: text("buyer_username"),
    shipName: text("ship_name"),
    address1: text("address1"),
    address2: text("address2"),
    city: text("city"),
    state: text("state"),
    postalCode: text("postal_code"),
    country: text("country"),
    phone: text("phone"),
    // Địa chỉ gốc từ eBay khi đã sửa tay trên web (null = chưa sửa). Get lại đơn không đè địa chỉ đã sửa.
    // Số tracking tiện ích đọc được trên đơn eBay (trang All orders); khác số của web thì cảnh báo
    ebayTracking: text("ebay_tracking"),
    originalAddress: jsonb("original_address").$type<Record<string, string | null>>(),
    shippingService: text("shipping_service"),
    orderTotal: numeric("order_total", { precision: 12, scale: 2 }),
    earnings: numeric("earnings", { precision: 12, scale: 2 }),
    currency: text("currency"),
    // Tiền tệ khách trả (giá sản phẩm, tổng đơn) — site AU là AU $, còn earnings vẫn US $
    buyerCurrency: text("buyer_currency"),
    buyerNote: text("buyer_note"),
    // Ghi chú khi tách sản phẩm ("khách yêu cầu nhiều mẫu khác nhau") + ảnh tin nhắn của khách
    splitNote: text("split_note"),
    splitImages: jsonb("split_images").$type<string[]>().notNull().default([]),
    personalized: boolean("personalized").notNull().default(false),
    personalizationText: text("personalization_text"),
    status: orderStatusEnum("status").notNull().default("NEW"),
    priority: boolean("priority").notNull().default(false),
    // Hạn ship dạng thời điểm (tính từ chữ "Dec 4 at 11:59pm PST")
    shipByAt: timestamp("ship_by_at", { withTimezone: true }),
    // Tạm giữ: lý do + trạng thái trước đó để khôi phục
    holdReason: text("hold_reason"),
    prevStatus: orderStatusEnum("prev_status"),
    // Trạng thái huỷ đọc từ eBay: REQUESTED | CANCELED; cancelAck = seller đã bấm "Khách vẫn lấy"
    ebayCancel: text("ebay_cancel"),
    cancelAck: boolean("cancel_ack").notNull().default(false),
    raw: jsonb("raw"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("orders_account_created_idx").on(t.accountId, t.createdAt),
    index("orders_status_idx").on(t.status),
    index("orders_sold_at_idx").on(t.soldAt),
    index("orders_acc_status_idx").on(t.accountId, t.status),
    index("orders_ship_by_idx").on(t.shipByAt),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: id(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    transactionId: text("transaction_id"),
    variationId: text("variation_id"),
    title: text("title").notNull(),
    imageUrl: text("image_url"),
    // Ảnh này dùng chung cho nhiều listing khác nhau (ảnh mẫu, bảng size…): vẫn hiện, nhưng không dùng để ghép design bằng ảnh
    imageShared: boolean("image_shared").notNull().default(false),
    // Lý do không có ảnh (để tra khi đơn về thiếu ảnh)
    imageNote: text("image_note"),
    variation: text("variation"),
    quantity: integer("quantity").notNull().default(1),
    price: numeric("price", { precision: 12, scale: 2 }),
    designId: text("design_id").references(() => designs.id, { onDelete: "set null" }),
    matchType: matchTypeEnum("match_type").notNull().default("NONE"),
    matchScore: integer("match_score"),
    // Độ giống ảnh mẫu eBay (%) khi gợi ý theo ảnh
    matchImageScore: integer("match_image_score"),
    // "Dấu vân tay" ảnh mẫu eBay (dHash 64 bit, dạng hex) để so ảnh giữa các đơn
    imageHash: text("image_hash"),
    // Dấu vùng hình in (v2, chỉ phần ngực áo + màu) — so ảnh chính xác hơn dấu cả ảnh
    printHash: text("print_hash"),
    // Các design fulfill đã bấm "Không phải" để không gợi ý lại
    rejectedDesignIds: text("rejected_design_ids").array().notNull().default([]),
    // Nhiều design giống nhau ngang ngửa: danh sách để người xác nhận chọn (designId)
    matchCandidates: jsonb("match_candidates").$type<string[]>(),
    // Phôi, màu, size để đi đơn (seller chọn lúc Get, fulfill sửa được)
    productTypeId: text("product_type_id").references(() => productTypes.id, { onDelete: "set null" }),
    color: text("color"),
    size: text("size"),
    // Yêu cầu làm design đã gửi bên thiết kế (PinkDesign)
    designRequestId: text("design_request_id").references(() => designRequests.id, { onDelete: "set null" }),
    // Tách sản phẩm (khách mua nhiều cái nhưng muốn mẫu / màu / size khác nhau):
    // split = dòng thuộc nhóm đã tách (cả dòng gốc lẫn dòng tách ra) → design gắn riêng cho đơn, không học theo Item ID;
    // splitFrom = id dòng gốc (chỉ dòng tách ra). Đồng bộ từ eBay bỏ qua dòng tách ra và không ghi đè số lượng / màu / size dòng gốc.
    split: boolean("split").notNull().default(false),
    splitFrom: text("split_from"),
  },
  (t) => [
    index("order_items_order_idx").on(t.orderId),
    index("order_items_item_idx").on(t.itemId),
    index("order_items_match_idx").on(t.matchType),
    index("order_items_design_idx").on(t.designId),
  ],
);

// Cài đặt chung dạng key/value (token nhà cung cấp lưu đã mã hoá)
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value"),
  updatedAt: updatedAt(),
});

// Loại phôi: một blueprint + nhà in trên Printify
export const productTypes = pgTable("product_types", {
  id: id(),
  name: text("name").notNull(),
  supplier: text("supplier").notNull().default("PRINTIFY"),
  blueprintId: integer("blueprint_id").notNull(),
  blueprintTitle: text("blueprint_title"),
  providerId: integer("provider_id").notNull(),
  providerTitle: text("provider_title"),
  // Phôi của supplier khác Printify (Mango): mã sản phẩm, dây chuyền, kho, cách ship
  externalProductId: text("external_product_id"),
  productionLineId: text("production_line_id"),
  facility: text("facility"),
  shippingMethod: text("shipping_method"),
  isDefault: boolean("is_default").notNull().default(false),  // cũ, không dùng nữa (đã thay bằng Yêu thích)
  // Phôi yêu thích: lên đầu mọi ô chọn phôi (không tự chọn sẵn)
  favorite: boolean("favorite").notNull().default(false),
  // Cấu hình riêng theo supplier (vd A2K: print_tech, cỡ in; Merchize: cách in)
  config: jsonb("config").$type<Record<string, string>>(),
  active: boolean("active").notNull().default(true),
  // Cách đặt design: { mode: "top" | "center", scale: 100, offsetY: 0 }
  placement: jsonb("placement"),
  variantsSyncedAt: timestamp("variants_synced_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// Màu/size thật của từng loại phôi (lấy từ Printify)
// Chi phí quảng cáo Priority + Offsite theo ngày (ngày theo eBay), tiện ích đọc từ Advertising Dashboard.
// Tiền lưu theo cent. Phí General không lưu (eBay đã trừ trong Order earnings).
export const adSpend = pgTable(
  "ad_spend",
  {
    id: id(),
    accountId: text("account_id")
      .notNull()
      .references(() => ebayAccounts.id, { onDelete: "cascade" }),
    day: text("day").notNull(), // YYYY-MM-DD
    priorityFee: integer("priority_fee").notNull().default(0),
    offsiteFee: integer("offsite_fee").notNull().default(0),
    adSales: integer("ad_sales").notNull().default(0),
    budget: integer("budget"),
    // Gửi cả khoảng nhiều ngày thì chia đều: số ngày của khoảng (1 = đúng 1 ngày)
    spreadDays: integer("spread_days").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("ad_spend_acc_day").on(t.accountId, t.day), index("ad_spend_day_idx").on(t.day)],
);

// Bảng Campaign overview của eBay theo ngày: mỗi chiến dịch một dòng (Active, hoặc đã dừng nhưng ngày đó có phí).
// Tiền theo cent. General chỉ để xem (eBay đã trừ phí General trong Order earnings).
export const adCampaignDays = pgTable(
  "ad_campaign_days",
  {
    id: id(),
    accountId: text("account_id")
      .notNull()
      .references(() => ebayAccounts.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    campaignKey: text("campaign_key").notNull(),
    name: text("name").notNull(),
    type: text("type").notNull(), // PRIORITY | OFFSITE | GENERAL
    budget: integer("budget"),
    listings: integer("listings"),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    sold: integer("sold").notNull().default(0),
    sales: integer("sales").notNull().default(0),
    fees: integer("fees").notNull().default(0),
    limited: boolean("limited").notNull().default(false),
    spreadDays: integer("spread_days").notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("ad_campaign_days_key").on(t.accountId, t.day, t.campaignKey)],
);

export const productVariants = pgTable(
  "product_variants",
  {
    productTypeId: text("product_type_id")
      .notNull()
      .references(() => productTypes.id, { onDelete: "cascade" }),
    variantId: integer("variant_id").notNull(),
    color: text("color").notNull(),
    size: text("size").notNull(),
    // SKU + mã biến thể bên supplier (Mango đi đơn bằng SKU)
    sku: text("sku"),
    externalVariantId: text("external_variant_id"),
    // { front: {width, height}, back: {...} }
    placeholders: jsonb("placeholders"),
  },
  (t) => [primaryKey({ columns: [t.productTypeId, t.variantId] })],
);

// Nhớ phôi + màu theo Item ID eBay để lần sau tự điền
export const itemPresets = pgTable("item_presets", {
  itemId: text("item_id").primaryKey(),
  productTypeId: text("product_type_id").references(() => productTypes.id, { onDelete: "set null" }),
  color: text("color"),
  updatedAt: updatedAt(),
});

// Đơn đã đẩy sang nhà cung cấp
export const fulfillments = pgTable(
  "fulfillments",
  {
    id: id(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    supplier: text("supplier").notNull().default("PRINTIFY"),
    externalId: text("external_id"),
    status: text("status"),
    // Giá vốn (cent USD)
    costProduction: integer("cost_production"),
    costShipping: integer("cost_shipping"),
    costTax: integer("cost_tax"),
    trackingNumber: text("tracking_number"),
    carrier: text("carrier"),
    trackingUrl: text("tracking_url"),
    error: text("error"),
    active: boolean("active").notNull().default(true),
    // ORIGINAL = lần đi chính của đơn · RESHIP = đi lại (hàng lỗi, thất lạc…) · EXTRA = đi thêm cho khách
    kind: text("kind").notNull().default("ORIGINAL"),
    // Lý do đi lại / đi thêm (mã) và ghi chú
    reason: text("reason"),
    note: text("note"),
    createdBy: text("created_by").references(() => users.id),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    raw: jsonb("raw"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("fulfillments_order_idx").on(t.orderId), index("fulfillments_active_idx").on(t.active), index("fulfillments_kind_idx").on(t.kind)],
);

// Yêu cầu làm design gửi bên thiết kế ngoài (PinkDesign). Một yêu cầu có thể dùng cho nhiều đơn cùng Item ID.
export const designRequests = pgTable(
  "design_requests",
  {
    id: id(),
    supplier: text("supplier").notNull().default("PINK"),
    refId: text("ref_id").unique(),
    taskId: text("task_id"),
    status: text("status"),
    itemId: text("item_id"),
    title: text("title").notNull(),
    designType: text("design_type"),
    personalized: boolean("personalized").notNull().default(false),
    forOrderId: text("for_order_id").references(() => orders.id, { onDelete: "set null" }),
    designId: text("design_id").references(() => designs.id, { onDelete: "set null" }),
    // Phí design (USD) bên thiết kế báo
    amount: numeric("amount", { precision: 10, scale: 2 }),
    error: text("error"),
    createdBy: text("created_by").references(() => users.id),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    raw: jsonb("raw"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("design_requests_status_idx").on(t.status),
    index("design_requests_item_idx").on(t.itemId),
    // Webhook / đồng bộ Pink tìm theo ref_id; trang design tìm theo design_id
    index("design_requests_ref_idx").on(t.refId),
    index("design_requests_design_idx").on(t.designId),
  ],
);

// Thư viện design
export const designs = pgTable(
  "designs",
  {
    id: id(),
    code: integer("code").generatedAlwaysAsIdentity(),
    title: text("title").notNull(),
    note: text("note"),
    status: designStatusEnum("status").notNull().default("ACTIVE"),
    // Design làm riêng cho một đơn (cá nhân hoá): không dùng để ghép đơn khác
    forOrderId: text("for_order_id").references(() => orders.id, { onDelete: "set null" }),
    createdBy: text("created_by").references(() => users.id),
    checkedBy: text("checked_by").references(() => users.id),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    rejectReason: text("reject_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("designs_status_idx").on(t.status)],
);

export const designFiles = pgTable(
  "design_files",
  {
    id: id(),
    designId: text("design_id")
      .notNull()
      .references(() => designs.id, { onDelete: "cascade" }),
    // Vị trí in: FRONT, BACK, SLEEVE_L, SLEEVE_R, OTHER
    position: text("position").notNull().default("FRONT"),
    fileName: text("file_name").notNull(),
    storagePath: text("storage_path").notNull(),
    previewPath: text("preview_path"),
    mime: text("mime"),
    sizeBytes: integer("size_bytes"),
    width: integer("width"),
    height: integer("height"),
    // Kết quả tự kiểm tra: { transparent, margins: {top,right,bottom,left} (%), warnings: [] }
    checks: jsonb("checks"),
    // Design nhập từ link (Drive…): file gốc chỉ tải về khi cần (đi đơn, phóng to), storagePath rỗng = chưa có trên server
    sourceUrl: text("source_url"),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("design_files_design_idx").on(t.designId)],
);

// Item ID eBay dùng design nào. Một Item ID chỉ gắn với một design.
export const designItems = pgTable(
  "design_items",
  {
    itemId: text("item_id").primaryKey(),
    designId: text("design_id")
      .notNull()
      .references(() => designs.id, { onDelete: "cascade" }),
    // Tiêu đề listing lúc gắn, để ghép theo tiêu đề tốt hơn
    title: text("title"),
    createdAt: createdAt(),
  },
  (t) => [index("design_items_design_idx").on(t.designId)],
);

export const activityLogs = pgTable(
  "activity_logs",
  {
    id: id(),
    userId: text("user_id").references(() => users.id),
    action: text("action").notNull(),
    target: text("target"),
    detail: jsonb("detail"),
    createdAt: createdAt(),
  },
  (t) => [index("activity_logs_created_idx").on(t.createdAt)],
);

export const usersRelations = relations(users, ({ many }) => ({
  accounts: many(ebayAccounts),
  fulfillAssigned: many(fulfillAssignments, { relationName: "fulfill" }),
  sellerAssigned: many(fulfillAssignments, { relationName: "seller" }),
}));

export const fulfillAssignmentsRelations = relations(fulfillAssignments, ({ one }) => ({
  fulfill: one(users, { fields: [fulfillAssignments.fulfillId], references: [users.id], relationName: "fulfill" }),
  seller: one(users, { fields: [fulfillAssignments.sellerId], references: [users.id], relationName: "seller" }),
}));

export const ebayAccountsRelations = relations(ebayAccounts, ({ one, many }) => ({
  seller: one(users, { fields: [ebayAccounts.sellerId], references: [users.id] }),
  orders: many(orders),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  account: one(ebayAccounts, { fields: [orders.accountId], references: [ebayAccounts.id] }),
  items: many(orderItems),
  fulfillments: many(fulfillments),
}));

export const fulfillmentsRelations = relations(fulfillments, ({ one }) => ({
  order: one(orders, { fields: [fulfillments.orderId], references: [orders.id] }),
  creator: one(users, { fields: [fulfillments.createdBy], references: [users.id] }),
}));

export const productTypesRelations = relations(productTypes, ({ many }) => ({
  variants: many(productVariants),
}));

export const productVariantsRelations = relations(productVariants, ({ one }) => ({
  productType: one(productTypes, { fields: [productVariants.productTypeId], references: [productTypes.id] }),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  design: one(designs, { fields: [orderItems.designId], references: [designs.id] }),
  productType: one(productTypes, { fields: [orderItems.productTypeId], references: [productTypes.id] }),
  designRequest: one(designRequests, { fields: [orderItems.designRequestId], references: [designRequests.id] }),
}));

export const designRequestsRelations = relations(designRequests, ({ one, many }) => ({
  design: one(designs, { fields: [designRequests.designId], references: [designs.id] }),
  items: many(orderItems),
}));

export const designsRelations = relations(designs, ({ one, many }) => ({
  files: many(designFiles),
  items: many(designItems),
  creator: one(users, { fields: [designs.createdBy], references: [users.id] }),
  forOrder: one(orders, { fields: [designs.forOrderId], references: [orders.id] }),
}));

export const designFilesRelations = relations(designFiles, ({ one }) => ({
  design: one(designs, { fields: [designFiles.designId], references: [designs.id] }),
}));

export const designItemsRelations = relations(designItems, ({ one }) => ({
  design: one(designs, { fields: [designItems.designId], references: [designs.id] }),
}));


// Nhập design hàng loạt từ file Excel/CSV
export const importJobs = pgTable("import_jobs", {
  id: id(),
  createdBy: text("created_by").references(() => users.id),
  fileName: text("file_name").notNull(),
  // PREVIEW (chờ xác nhận) · RUNNING · DONE · CANCELLED
  status: text("status").notNull().default("PREVIEW"),
  // Tên trùng design có sẵn: skip (bỏ qua) · add (vẫn thêm)
  dupMode: text("dup_mode").notNull().default("skip"),
  totalRows: integer("total_rows").notNull().default(0),
  total: integer("total").notNull().default(0),
  dupCount: integer("dup_count").notNull().default(0),
  processed: integer("processed").notNull().default(0),
  okCount: integer("ok_count").notNull().default(0),
  failCount: integer("fail_count").notNull().default(0),
  skipCount: integer("skip_count").notNull().default(0),
  // Lỗi đọc file: [{ row, title, error }]
  parseErrors: jsonb("parse_errors").$type<{ row: number; title: string; error: string }[]>().notNull().default([]),
  createdAt: createdAt(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export const importRows = pgTable(
  "import_rows",
  {
    jobId: text("job_id")
      .notNull()
      .references(() => importJobs.id, { onDelete: "cascade" }),
    idx: integer("idx").notNull(),
    title: text("title").notNull(),
    files: jsonb("files").$type<{ url: string; position: string }[]>().notNull(),
    itemIds: jsonb("item_ids").$type<string[]>().notNull().default([]),
    rowNums: jsonb("row_nums").$type<number[]>().notNull().default([]),
    dup: boolean("dup").notNull().default(false),
    // PENDING · OK · SKIPPED · FAILED
    status: text("status").notNull().default("PENDING"),
    error: text("error"),
    warning: text("warning"),
    designId: text("design_id"),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.idx] }), index("import_rows_status_idx").on(t.jobId, t.status)],
)

// ── Hỗ trợ khách: mỗi vấn đề của người mua (không nhận được hàng, trả hàng…) là 1 phiếu gắn với đơn ──
// Quy trình: Seller báo → Fulfill kiểm tra / khiếu nại supplier → Seller hỏi khách → gửi lại hoặc hoàn tiền → Xong
export const issues = pgTable(
  "issues",
  {
    id: id(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    accountId: text("account_id")
      .notNull()
      .references(() => ebayAccounts.id, { onDelete: "cascade" }),
    // INR = không nhận được hàng · RETURN = khách muốn trả hàng · OTHER = khác
    type: text("type").notNull().default("INR"),
    // MESSAGE = khách mới nhắn tin · CASE = khách đã mở case / return trên eBay
    channel: text("channel").notNull().default("MESSAGE"),
    // Hạn phải trả lời (case eBay); null nếu chỉ là tin nhắn
    dueAt: timestamp("due_at", { withTimezone: true }),
    // NEW · CHECKING (Fulfill đang xử lý) · ASK_BUYER (chờ khách trả lời) · RESHIP (đang gửi lại) · DONE
    status: text("status").notNull().default("NEW"),
    // Bên cần làm tiếp: FULFILL · SELLER · NONE
    waitingOn: text("waiting_on").notNull().default("FULFILL"),
    // Kết quả khi xong: RESHIPPED · REFUNDED · RESOLVED · CANCELLED
    outcome: text("outcome"),
    // Tiền hoàn cho khách (cent, theo tiền tệ đơn) và ngày hoàn
    refundAmount: integer("refund_amount"),
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
    // Lần đi lại gắn với phiếu (fulfillments.kind = RESHIP)
    reshipId: text("reship_id").references(() => fulfillments.id, { onDelete: "set null" }),
    // Seller đã gửi tracking mới cho khách
    trackingSentAt: timestamp("tracking_sent_at", { withTimezone: true }),
    summary: text("summary").notNull().default(""),
    createdBy: text("created_by").references(() => users.id),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("issues_order_idx").on(t.orderId), index("issues_status_idx").on(t.status), index("issues_account_idx").on(t.accountId)],
);

export const issueEvents = pgTable(
  "issue_events",
  {
    id: id(),
    issueId: text("issue_id")
      .notNull()
      .references(() => issues.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id),
    // NOTE · STATUS · REFUND · RESHIP · CREATED
    kind: text("kind").notNull().default("NOTE"),
    text: text("text").notNull().default(""),
    // Ảnh đính kèm (đường dẫn trong UPLOAD_DIR)
    images: jsonb("images").$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [index("issue_events_issue_idx").on(t.issueId)],
);

export const issuesRelations = relations(issues, ({ one, many }) => ({
  order: one(orders, { fields: [issues.orderId], references: [orders.id] }),
  account: one(ebayAccounts, { fields: [issues.accountId], references: [ebayAccounts.id] }),
  reship: one(fulfillments, { fields: [issues.reshipId], references: [fulfillments.id] }),
  creator: one(users, { fields: [issues.createdBy], references: [users.id] }),
  events: many(issueEvents),
}));
export const issueEventsRelations = relations(issueEvents, ({ one }) => ({
  issue: one(issues, { fields: [issueEvents.issueId], references: [issues.id] }),
  user: one(users, { fields: [issueEvents.userId], references: [users.id] }),
}));

// ── Sức khoẻ acc: số từ trang CBT Performance Dashboard (export.dashboard.ebay.com), tiện ích gửi về ──
// Mỗi acc mỗi ngày giữ 1 bản (gửi lại trong ngày thì ghi đè) để xem xu hướng.
export const accountHealth = pgTable(
  "account_health",
  {
    id: id(),
    accountId: text("account_id")
      .notNull()
      .references(() => ebayAccounts.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    data: jsonb("data").$type<HealthData>().notNull(),
    // BAD · WARN · OK (tính lúc lưu, để đếm nhanh cho chuông / việc cần làm)
    risk: text("risk").notNull().default("OK"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("account_health_acc_day").on(t.accountId, t.day)],
);

export type HealthRatio = { rate: number; num: number; den: number };
export type HealthData = {
  user?: string;
  bbe?: { status: string; next?: string; rows: { key: string; label: string; ratio: HealthRatio; market: number | null; window?: string }[] };
  ship?: { status: string; window?: string; next?: string; rows: { label: string; ascan: HealthRatio; ontime: HealthRatio }[] };
  level?: { refresh?: string; sites: string[]; current: string[]; forecast: string[] };
  metrics?: { refresh?: string; inad?: { current: number[]; forecast: number[] }; inr?: { current: number[]; forecast: number[] } };
};

// ── Seller báo Fulfill về đơn chậm tracking (ghi chú nhanh, Fulfill trả lời rồi đánh dấu đã xử lý) ──
export const orderPings = pgTable(
  "order_pings",
  {
    id: id(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    accountId: text("account_id")
      .notNull()
      .references(() => ebayAccounts.id, { onDelete: "cascade" }),
    note: text("note").notNull().default(""),
    createdBy: text("created_by").references(() => users.id),
    reply: text("reply"),
    repliedBy: text("replied_by").references(() => users.id),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("order_pings_order_idx").on(t.orderId), index("order_pings_open_idx").on(t.repliedAt)],
);

// Tiền trên eBay (Payments → Summary) của từng acc — tiện ích gửi khi mở trang, giữ bản mới nhất
export const accountFunds = pgTable("account_funds", {
  accountId: text("account_id")
    .primaryKey()
    .references(() => ebayAccounts.id, { onDelete: "cascade" }),
  total: numeric("total", { precision: 12, scale: 2 }),
  available: numeric("available", { precision: 12, scale: 2 }),
  processing: numeric("processing", { precision: 12, scale: 2 }),
  onHold: numeric("on_hold", { precision: 12, scale: 2 }),
  // Monthly · Weekly · Daily · (chữ khác eBay hiện)
  schedule: text("schedule"),
  currency: text("currency").notNull().default("USD"),
  updatedAt: updatedAt(),
});
