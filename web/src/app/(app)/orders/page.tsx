import Link from "next/link";
import { cookies } from "next/headers";
import { originalUrl } from "@/lib/filecache";
import { and, asc, count, desc, eq, exists, gte, ilike, inArray, isNotNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { OrderStatus } from "@/db/schema";
import { allowedAccountIds, requireUser } from "@/lib/auth";
import { STATUS_LABEL, money, timeAgo } from "@/lib/format";
import { MATCH_LABEL, canEditDesigns, candidateInfo, matchScoreLabel } from "@/lib/designs";
import { CAN_SUBMIT, SUPPLIER_NAME, mergeKey, supplierStatusLabel } from "@/lib/fulfill";
import { catalogForExtension, defaultProductTypeId, resolveVariant, typeLabel } from "@/lib/products";
import { fileUrl, positionsLabel } from "@/lib/storage";
import { colorHex } from "@/lib/colors";
import { countryCode } from "@/lib/country";
import { CopyBtn, CopyIcon } from "@/components/CopyBtn";
import { CompareHost, CompareTrigger, type CompareEntry } from "@/components/Compare";
import { BulkBar } from "./BulkBar";
import { DensityToggle } from "@/components/Density";
import { CheckAll, ExpandAll, RowToggle, TitleToggle } from "./RowToggle";
import { SyncNowButton } from "../admin/printify/forms";
import { confirmMatch, holdAction, priorityAction, rejectMatch, releaseAction, setDesigning, syncOne } from "./[id]/actions";
import { CancelPrintifyButton, ItemOptionsForm, SendPinkButton, SubmitOrderButton } from "./[id]/forms";
import { PINK_STATUS_LABEL } from "@/lib/pink";

// Tab = nhóm trạng thái theo từng bước công việc
const TABS: { key: string; label: string; statuses: OrderStatus[] | null; alert?: boolean }[] = [
  { key: "all", label: "Tất cả", statuses: null },
  { key: "design", label: "Cần design", statuses: ["NEW", "NO_DESIGN", "DESIGNING"] },
  { key: "checking", label: "Chờ kiểm tra", statuses: ["CHECKING"] },
  { key: "ready", label: "Đủ điều kiện", statuses: ["READY"] },
  { key: "sent", label: "Đã đi đơn", statuses: ["DRAFTED"] },
  { key: "producing", label: "Đang SX", statuses: ["PRODUCING"] },
  { key: "tracked", label: "Có tracking", statuses: ["TRACKED"] },
  { key: "added", label: "Đã add", statuses: ["ADDED", "DONE"] },
  { key: "hold", label: "Tạm giữ", statuses: ["ON_HOLD"], alert: true },
  { key: "failed", label: "Lỗi", statuses: ["FAILED"], alert: true },
  { key: "cancelled", label: "Huỷ", statuses: ["CANCELLED"] },
  // Đơn có lần đi lại / đi thêm (không theo trạng thái)
  { key: "reship", label: "Đi lại", statuses: null },
];
const DESIGNER_TABS = ["design", "checking"];
// Ảnh eBay cỡ lớn cho chế độ Thẻ
const bigEbay = (url: string) => url.replace(/s-l\d+(\.\w+)/, "s-l500$1");
// Chữ trắng hay đen trên nền màu áo
function inkOn(hex: string) {
  const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  const l = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.6 ? "#16181d" : "#fff";
}
// Lời nhắn khi tab trống
const EMPTY_TEXT: Record<string, [string, string]> = {
  all: ["Chưa có đơn nào", "Mở trang đơn trên eBay và bấm Get đơn bằng tiện ích để đưa đơn về đây."],
  design: ["Không còn đơn nào cần design", "Mọi đơn đều đã có design hoặc đang được làm."],
  checking: ["Không có design nào chờ kiểm tra", "Design mới từ designer hoặc PinkDesign sẽ hiện ở đây."],
  ready: ["Không còn đơn nào cần đi", "Tất cả đơn đủ điều kiện đã được gửi sang supplier."],
  tracked: ["Không còn đơn nào cần add tracking", "Đơn có tracking từ supplier sẽ hiện ở đây để add lên eBay."],
  hold: ["Không có đơn tạm giữ", "Đơn khách xin huỷ hoặc bị giữ lại sẽ hiện ở đây."],
  failed: ["Không có đơn lỗi", "Đơn gửi supplier bị lỗi sẽ hiện ở đây."],
};
const SHIPPED: OrderStatus[] = ["TRACKED", "ADDED", "DONE", "CANCELLED"];
const MERGEABLE: OrderStatus[] = ["NEW", "NO_DESIGN", "DESIGNING", "CHECKING", "READY", "FAILED"];

type SP = {
  tab?: string;
  src?: string;
  q?: string;
  acc?: string;
  from?: string;
  to?: string;
  ship?: string;
  prio?: string;
  sort?: string;
  size?: string;
  page?: string;
};

export default async function OrdersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const cardView = (await cookies()).get("qld-view")?.value === "cards";
  const designer = user.role === "DESIGNER";
  const editor = canEditDesigns(user.role);
  const seesMoney = user.role !== "DESIGNER";
  const tabs = designer ? TABS.filter((t) => DESIGNER_TABS.includes(t.key)) : TABS;
  const tab = tabs.find((t) => t.key === sp.tab) ?? tabs[0];
  const size = [50, 100, 200].includes(Number(sp.size)) ? Number(sp.size) : 50;
  const page = Math.max(1, Number(sp.page) || 1);
  const { orders, orderItems, ebayAccounts, fulfillments } = schema;
  const allowed = await allowedAccountIds(user);

  // Điều kiện chung (không tính tab) — dùng để đếm số đơn của từng tab
  const base: SQL[] = [];
  if (allowed) base.push(allowed.length ? inArray(orders.accountId, allowed) : sql`false`);
  if (designer) base.push(inArray(orders.status, ["NEW", "NO_DESIGN", "DESIGNING", "CHECKING"]));
  if (sp.acc) base.push(eq(orders.accountId, sp.acc));
  if (sp.from) base.push(gte(orders.createdAt, new Date(`${sp.from}T00:00:00+07:00`)));
  if (sp.to) base.push(lte(orders.createdAt, new Date(`${sp.to}T23:59:59+07:00`)));
  const now = new Date();
  if (sp.ship === "overdue") base.push(and(isNotNull(orders.shipByAt), lt(orders.shipByAt, now), sql`${orders.status} not in ('TRACKED','ADDED','DONE','CANCELLED')`)!);
  if (sp.ship === "soon")
    base.push(and(gte(orders.shipByAt, now), lt(orders.shipByAt, new Date(now.getTime() + 86400_000)), sql`${orders.status} not in ('TRACKED','ADDED','DONE','CANCELLED')`)!);
  if (sp.prio === "1") base.push(eq(orders.priority, true));

  // Tìm: nhiều mã (cách nhau bởi dấu cách / phẩy / xuống dòng) → khớp chính xác mã đơn, tracking, Item ID
  const terms = (sp.q ?? "").split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean).slice(0, 200);
  if (terms.length > 1) {
    base.push(
      or(
        inArray(orders.ebayOrderId, terms),
        exists(db.select({ one: sql`1` }).from(orderItems).where(and(eq(orderItems.orderId, orders.id), inArray(orderItems.itemId, terms)))),
        exists(db.select({ one: sql`1` }).from(fulfillments).where(and(eq(fulfillments.orderId, orders.id), inArray(fulfillments.trackingNumber, terms)))),
      )!,
    );
  } else if (terms.length === 1) {
    const q = terms[0];
    const like = `%${q}%`;
    base.push(
      or(
        ilike(orders.ebayOrderId, like),
        ilike(orders.buyerName, like),
        ilike(orders.buyerUsername, like),
        exists(db.select({ one: sql`1` }).from(orderItems).where(and(eq(orderItems.orderId, orders.id), or(eq(orderItems.itemId, q), ilike(orderItems.title, like))))),
        exists(db.select({ one: sql`1` }).from(fulfillments).where(and(eq(fulfillments.orderId, orders.id), eq(fulfillments.trackingNumber, q)))),
      )!,
    );
  }

  // Nguồn design (chỉ ở tab Cần design): chưa gửi ai / đã gửi PinkDesign / đang làm tay
  const openPink = exists(
    db
      .select({ one: sql`1` })
      .from(orderItems)
      .innerJoin(schema.designRequests, eq(schema.designRequests.id, orderItems.designRequestId))
      .where(and(eq(orderItems.orderId, orders.id), inArray(schema.designRequests.status, ["draft", "new", "todo", "doing", "pink_check", "inreview", "needfix"]))),
  );
  const SRC: Record<string, SQL> = {
    none: and(inArray(orders.status, ["NEW", "NO_DESIGN"]), sql`not ${openPink}`)!,
    pink: openPink,
    manual: and(eq(orders.status, "DESIGNING"), sql`not ${openPink}`)!,
  };
  const srcCond = tab.key === "design" && sp.src && SRC[sp.src] ? [SRC[sp.src]] : [];
  const hasReship = exists(
    db
      .select({ one: sql`1` })
      .from(fulfillments)
      .where(and(eq(fulfillments.orderId, orders.id), sql`${fulfillments.kind} <> 'ORIGINAL'`, isNotNull(fulfillments.externalId))),
  );
  const where = and(
    ...base,
    ...(tab.statuses ? [inArray(orders.status, tab.statuses)] : []),
    ...(tab.key === "reship" ? [hasReship] : []),
    ...srcCond,
  );
  const orderBy =
    sp.sort === "ship"
      ? [desc(orders.priority), sql`${orders.shipByAt} asc nulls last`]
      : [desc(orders.priority), desc(orders.createdAt)];

  const [rows, [{ total }], accounts, statusCounts] = await Promise.all([
    db.query.orders.findMany({
      where,
      orderBy,
      limit: size,
      offset: (page - 1) * size,
      with: {
        account: { columns: { name: true } },
        items: { with: { design: { with: { files: true } }, productType: { columns: { id: true, name: true, supplier: true } }, designRequest: true } },
        fulfillments: { orderBy: [desc(fulfillments.createdAt)] },
      },
    }),
    db.select({ total: count() }).from(orders).where(where),
    db
      .select({ id: ebayAccounts.id, name: ebayAccounts.name })
      .from(ebayAccounts)
      .where(allowed ? (allowed.length ? inArray(ebayAccounts.id, allowed) : sql`false`) : undefined)
      .orderBy(asc(ebayAccounts.name)),
    db.select({ status: orders.status, n: count() }).from(orders).where(and(...base)).groupBy(orders.status),
  ]);
  const [{ n: reshipCount }] = designer ? [{ n: 0 }] : await db.select({ n: count() }).from(orders).where(and(...base, hasReship));
  const countOf = new Map(statusCounts.map((c) => [c.status, c.n]));
  const srcCount: Record<string, number> = {};
  if (tab.key === "design")
    for (const k of Object.keys(SRC)) {
      const [{ n }] = await db
        .select({ n: count() })
        .from(orders)
        .where(and(...base, inArray(orders.status, ["NEW", "NO_DESIGN", "DESIGNING"]), SRC[k]));
      srcCount[k] = n;
    }
  const tabCount = (t: (typeof TABS)[number]) =>
    t.key === "reship"
      ? reshipCount
      : t.statuses ? t.statuses.reduce((a, s) => a + (countOf.get(s) ?? 0), 0) : statusCounts.reduce((a, c) => a + c.n, 0);

  const types = editor ? await catalogForExtension() : [];
  const variantOk = new Map<string, boolean>();
  if (editor) for (const o of rows) for (const it of o.items) variantOk.set(it.id, !!(await resolveVariant(it.productTypeId, it.color, it.size)));

  // Gợi ý gộp: đơn chưa đi, cùng acc + cùng người nhận + cùng địa chỉ
  const mergeCount = new Map<string, number>();
  if (editor) {
    const cand = await db
      .select({ id: orders.id, accountId: orders.accountId, shipName: orders.shipName, address1: orders.address1, address2: orders.address2, postalCode: orders.postalCode })
      .from(orders)
      .where(and(inArray(orders.status, MERGEABLE), ...(allowed ? [allowed.length ? inArray(orders.accountId, allowed) : sql`false`] : [])));
    const byKey = new Map<string, string[]>();
    for (const c of cand) {
      const k = mergeKey(c);
      if (k) byKey.set(k, [...(byKey.get(k) ?? []), c.id]);
    }
    for (const g of byKey.values()) if (g.length > 1) for (const id of g) mergeCount.set(id, g.length - 1);
  }

  // Tổng giá vốn của các đơn trên trang
  let pageCost = 0;
  for (const o of rows) {
    const f = o.fulfillments.find((x) => x.active && x.externalId && x.kind === "ORIGINAL");
    if (f && f.costProduction !== null) pageCost += (f.costProduction ?? 0) + (f.costShipping ?? 0) + (f.costTax ?? 0);
  }

  // Design ứng viên (nhiều design giống nhau) để người xác nhận chọn
  const cand = await candidateInfo(rows.flatMap((o) => o.items.flatMap((it) => (it.matchType === "POSSIBLE" ? (it.matchCandidates ?? []) : []))));
  // Dữ liệu cho khung so sánh mẫu eBay | design (theo thứ tự trên trang)
  const compare: CompareEntry[] = rows.flatMap((o) =>
    o.items.map((it) => {
      const df = it.design?.files.find((x) => x.position === "FRONT") ?? it.design?.files[0];
      return {
        key: it.id,
        orderId: o.id,
        ebayOrderId: o.ebayOrderId,
        title: it.title,
        variation: [it.variation, it.color].filter(Boolean).join(" · ") || null,
        ebayImage: it.imageUrl,
        designId: it.design?.id ?? null,
        designTitle: it.design ? `#${it.design.code} ${it.design.title}` : null,
        designPreview: df?.previewPath ? fileUrl(df.previewPath) : null,
        designFull: df ? originalUrl(df) : null,
        designStatus: it.design?.status ?? null,
        matchType: it.matchType,
        matchScore: it.matchScore,
        matchImageScore: it.matchImageScore,
        shirtColor: it.color,
        shirtHex: colorHex(it.color),
        personalizationText: o.personalizationText,
        candidates: it.matchType === "POSSIBLE" ? (it.matchCandidates ?? []).map((id) => cand.get(id)).filter((x) => !!x) : undefined,
      };
    }),
  );

  const pages = Math.max(1, Math.ceil(total / size));
  const qs = (patch: Partial<SP>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) p.set(k, String(v));
    return `/orders?${p}`;
  };
  const cents = (n: number) => `$${(n / 100).toFixed(2)}`;
  const shipTone = (o: (typeof rows)[number]) => {
    if (!o.shipByAt || SHIPPED.includes(o.status)) return "";
    const left = o.shipByAt.getTime() - now.getTime();
    return left < 0 ? "late" : left < 86400_000 ? "soon" : "";
  };
  // Gộp trạng thái đơn + nguồn design thành 1 nhãn (solid = tô đặc, dùng ở chế độ Thẻ)
  const statusBadge = (o: (typeof rows)[number], solid = false) => {
    const b = (tone: string, text: string) => <span className={`badge ${tone}${solid ? " solid" : ""}`}>{text}</span>;
    const reqs = o.items.map((it) => it.designRequest).filter((r) => r && r.status !== "cancelled");
    if (reqs.length && ["NO_DESIGN", "DESIGNING", "CHECKING"].includes(o.status)) {
      const err = reqs.some((r) => r!.error);
      const rs = reqs[0]!.status ?? "new";
      if (err) return b("bad", "Pink · lỗi");
      if (o.status === "CHECKING" || rs === "inreview") return b("warn", "Pink · chờ kiểm tra");
      if (rs === "needfix") return b("blue", "Pink đang sửa");
      return b("blue", "Pink đang làm");
    }
    if (o.status === "DESIGNING") return b("blue", "Làm tay");
    const st = STATUS_LABEL[o.status];
    return b(st.tone, st.text);
  };
  // Cột Tracking chỉ hiện ở các tab đã đi đơn trở đi
  const showTracking = !["design", "checking", "ready"].includes(tab.key);
  const cols = 7 + (showTracking ? 1 : 0) + (editor ? 1 : 0);
  const defaultTypeId = await defaultProductTypeId();

  return (
    <>
      <header className="row" style={{ justifyContent: "space-between" }}>
        <div>
          <h1>Đơn hàng</h1>
          <p className="muted" style={{ margin: 0 }}>
            {total} đơn{user.role === "SELLER" ? " từ các acc của bạn" : ""}
            {designer ? " cần làm design" : ""}
          </p>
        </div>
        {editor && (
          <div className="row">
            {pageCost > 0 && (
              <span className="costpill" title="Tổng giá vốn Printify của các đơn đang hiện trên trang">
                Giá vốn trang này: <strong>{cents(pageCost)}</strong>
              </span>
            )}
            <SyncNowButton />
          </div>
        )}
      </header>

      <nav className="tabs">
        {tabs.map((t) => {
          const n = tabCount(t);
          return (
            <Link key={t.key} href={qs({ tab: t.key, page: undefined })} className={`${tab.key === t.key ? "on" : ""} ${t.alert && n ? "alert" : ""}`}>
              {t.label} <b>{n}</b>
            </Link>
          );
        })}
        <span style={{ marginLeft: "auto", alignSelf: "center", paddingBottom: 4 }}>
          <DensityToggle cards={cardView} />
        </span>
      </nav>

      {tab.key === "design" && (
        <div className="chips">
          {[
            ["", "Tất cả"],
            ["none", "Chưa gửi ai"],
            ["pink", "Đã gửi PinkDesign"],
            ["manual", "Đang làm tay"],
          ].map(([k, t]) => (
            <Link key={k} className={`chip ${(sp.src ?? "") === k ? "on" : ""}`} href={qs({ src: k || undefined, page: undefined })}>
              {t} {k && <b>{srcCount[k] ?? 0}</b>}
            </Link>
          ))}
        </div>
      )}

      <form className="row filters" method="get">
        <input type="hidden" name="tab" value={tab.key} />
        {sp.src && <input type="hidden" name="src" value={sp.src} />}
        <textarea
          name="q"
          rows={1}
          defaultValue={sp.q}
          placeholder="Tìm mã đơn, tracking, Item ID, tên khách… (dán nhiều mã cùng lúc)"
          style={{ width: 340, resize: "vertical", minHeight: 40, paddingTop: 10 }}
        />
        <select name="acc" defaultValue={sp.acc ?? ""}>
          <option value="">Tất cả acc</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select name="ship" defaultValue={sp.ship ?? ""}>
          <option value="">Mọi hạn ship</option>
          <option value="overdue">Quá hạn ship</option>
          <option value="soon">Hết hạn trong 24 giờ</option>
        </select>
        <button className="btn secondary">Lọc</button>
        <details className="morefilters" open={!!(sp.from || sp.to || sp.prio || sp.sort || sp.size)}>
          <summary className="btn small secondary">Bộ lọc khác{sp.from || sp.to || sp.prio || sp.sort || sp.size ? " •" : ""}</summary>
          <div className="panel">
        <label className="inline">
          Get từ <input type="date" name="from" defaultValue={sp.from} />
        </label>
        <label className="inline">
          đến <input type="date" name="to" defaultValue={sp.to} />
        </label>
        <select name="prio" defaultValue={sp.prio ?? ""}>
          <option value="">Mọi đơn</option>
          <option value="1">Chỉ đơn ưu tiên</option>
        </select>
        <select name="sort" defaultValue={sp.sort ?? ""}>
          <option value="">Mới get trước</option>
          <option value="ship">Hạn ship gần nhất trước</option>
        </select>
        <select name="size" defaultValue={String(size)}>
          <option value="50">50 / trang</option>
          <option value="100">100 / trang</option>
          <option value="200">200 / trang</option>
        </select>
          </div>
        </details>
        <Link className="btn small secondary" href={`/orders?tab=${tab.key}`} style={{ alignSelf: "center" }}>
          Xoá lọc
        </Link>
      </form>

      {editor && tab.key === "design" && (countOf.get("NEW") ?? 0) > 0 && (
        <div className="row">
          <Link className="btn" href="/review?mode=match">
            Duyệt lướt {countOf.get("NEW")} đơn chờ xác nhận design (phím Y / N)
          </Link>
        </div>
      )}

      {editor && <BulkBar types={types} tab={tab.key} canDelete={user.role === "ADMIN" || user.role === "SUBADMIN"} />}

      <section className="tablewrap">
        <table className={`orders${cardView ? " cards" : ""}`}>
          <thead>
            <tr>
              {editor && (
                <th style={{ width: 34 }}>
                  <CheckAll />
                </th>
              )}
              <th style={{ width: 28 }}>
                <ExpandAll />
              </th>
              <th>Design</th>
              <th>Đơn</th>
              <th>Sản phẩm</th>
              <th>Trạng thái</th>
              <th>Hạn ship</th>
              {showTracking && <th>Tracking</th>}
              <th>{seesMoney ? "Tiền" : ""}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={cols}>
                  <div className="emptystate">
                    <div className="emptyic">
                      <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        {sp.q ? (
                          <>
                            <circle cx="11" cy="11" r="7" />
                            <path d="M21 21l-4-4" />
                          </>
                        ) : (
                          <path d="M5 12l5 5L20 7" />
                        )}
                      </svg>
                    </div>
                    <h3>{sp.q ? "Không tìm thấy đơn nào" : EMPTY_TEXT[tab.key]?.[0] ?? "Không có đơn nào"}</h3>
                    <p>{sp.q ? "Thử tìm bằng mã đơn đầy đủ, số tracking hoặc Item ID." : EMPTY_TEXT[tab.key]?.[1] ?? "Thử đổi bộ lọc hoặc chọn tab khác."}</p>
                    {(sp.q || tab.key !== "all") && (
                      <Link className="btn small secondary" href="/orders">
                        Xem tất cả đơn
                      </Link>
                    )}
                  </div>
                </td>
              </tr>
            )}
            {rows.map((o) => {
              const first = o.items[0];
              const st = STATUS_LABEL[o.status];
              const f = o.fulfillments.find((x) => x.active && x.externalId && x.kind === "ORIGINAL");
              const lastErr = o.fulfillments.find((x) => !x.active && x.error && x.kind === "ORIGINAL");
              const front = first?.design?.files.find((x) => x.position === "FRONT") ?? first?.design?.files[0];
              const cost = f && f.costProduction !== null ? (f.costProduction ?? 0) + (f.costShipping ?? 0) + (f.costTax ?? 0) : null;
              const tone = shipTone(o);
              const merge = mergeCount.get(o.id);
              const parts = [
                <tr key={o.id} className={`${o.priority ? "prio" : ""} ${tone === "late" || tone === "soon" ? "late" : ""}`}>
                  {editor && (
                    <td>
                      <input type="checkbox" name="ids" value={o.id} form="bulk" style={{ height: 16, width: 16 }} aria-label={`Chọn đơn ${o.ebayOrderId}`} />
                    </td>
                  )}
                  <td>
                    <RowToggle id={o.id} />
                  </td>
                  <td>
                    {first && (
                      <CompareTrigger k={first.id}>
                        {front?.previewPath ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img className="thumb design" src={fileUrl(front.previewPath)} alt="" />
                        ) : first.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img className="thumb faded" src={first.imageUrl} alt="" title="Chưa có design" />
                        ) : (
                          <span className="thumb" />
                        )}
                      </CompareTrigger>
                    )}
                    {first?.design && first.design.files.length > 0 && <div className="pospill" style={{ marginTop: 4 }}>{positionsLabel(first.design.files)}</div>}
                  </td>
                  <td>
                    <span className="copywrap">
                      <Link href={`/orders/${o.id}`} className="orderlink">
                        {o.ebayOrderId}
                      </Link>
                      <CopyIcon text={o.ebayOrderId} title="Copy mã đơn" />
                    </span>
                    <div className="muted">
                      {o.account.name}
                      {(() => {
                        const cc = countryCode(o.country);
                        return cc && cc !== "US" ? (
                          <span className="ccbadge" title={o.country ?? ""}>
                            {cc}
                          </span>
                        ) : null;
                      })()}
                    </div>
                    {o.priority && <span className="badge bad">Ưu tiên</span>}
                  </td>
                  <td style={{ maxWidth: 340 }}>
                    <TitleToggle id={o.id} title={first?.title ?? "(không có sản phẩm)"} />
                    <div className="tchips">
                      {first?.productType && first.productType.id !== defaultTypeId && <span className="tchip pt">{typeLabel(first.productType)}</span>}
                      {first?.color &&
                        (() => {
                          const hex = colorHex(first.color);
                          return (
                            <span
                              className="tchip"
                              style={hex ? { background: hex, color: inkOn(hex), borderColor: hex.toLowerCase() === "#ffffff" ? "var(--input-line)" : hex } : undefined}
                            >
                              {first.color}
                            </span>
                          );
                        })()}
                      {first?.size && <span className="tchip">{first.size}</span>}
                      {!first?.color && !first?.size && first?.variation && <span className="muted small">{first.variation}</span>}
                      {first && first.quantity > 1 && <b className="small">×{first.quantity}</b>}
                      {o.items.length > 1 && <span className="muted small">+{o.items.length - 1} món</span>}
                      {o.personalized && <span className="badge blue">Cá nhân hoá</span>}
                      {merge && <span className="badge warn">Gộp được với {merge} đơn</span>}
                    </div>
                  </td>
                  <td>
                    {statusBadge(o, true)}
                    {(() => {
                      const n = Math.max(0, ...o.items.map((it) => (it.matchType === "POSSIBLE" ? (it.matchCandidates?.length ?? 0) : 0)));
                      return n > 1 ? <div className="small" style={{ marginTop: 4 }}><span className="badge warn">{n} design giống, cần chọn</span></div> : null;
                    })()}
                    {o.holdReason && <div className="muted small">{o.holdReason}</div>}
                    {(() => {
                      const rs = o.fulfillments.filter((x) => x.kind !== "ORIGINAL" && x.externalId);
                      return rs.length ? (
                        <div className="small" style={{ marginTop: 4 }}>
                          <Link href={`/orders/${o.id}#reship`} className="badge warn" style={{ textDecoration: "none" }}>
                            Đi lại / thêm ×{rs.length}
                          </Link>
                        </div>
                      ) : null;
                    })()}
                    {o.ebayCancel === "CANCELED" && f && <div className="badge bad">Còn đơn Printify!</div>}
                  </td>
                  <td className={`ship ${tone}`}>
                    {o.shipBy ?? "—"}
                    {tone === "late" && <div className="small">Quá hạn</div>}
                    {tone === "soon" && <div className="small">Còn dưới 24 giờ</div>}
                  </td>
                  {showTracking && (
                  <td>
                    {f?.trackingNumber ? (
                      <>
                        <CopyBtn text={f.trackingNumber} />
                        <div className="muted small">{f.carrier ?? ""}</div>
                      </>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  )}
                  <td>
                    {seesMoney && (
                      <>
                        {money(o.earnings, o.currency)}
                        {editor && cost !== null && <div className="muted small">vốn {cents(cost)}</div>}
                      </>
                    )}
                    <div className="muted small">{timeAgo(o.createdAt)}</div>
                  </td>
                </tr>,
                <tr key={`x-${o.id}`} id={`x-${o.id}`} className="xrow" hidden>
                  <td colSpan={cols}>
                    <div className="xgrid">
                      <div className="form" style={{ gap: 10 }}>
                        {o.items.map((it) => {
                          const m = MATCH_LABEL[it.matchType];
                          const df = it.design?.files.find((x) => x.position === "FRONT") ?? it.design?.files[0];
                          return (
                            <div key={it.id} className="itembox">
                              <div className="designrow">
                                <CompareTrigger k={it.id}>
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  {it.imageUrl ? <img className="thumb lg" src={it.imageUrl} alt="" /> : <span className="thumb lg" />}
                                </CompareTrigger>
                                <CompareTrigger k={it.id}>
                                  {df?.previewPath ? (
                                    <div className="dprev small">
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img src={fileUrl(df.previewPath)} alt="" />
                                    </div>
                                  ) : (
                                    <div className="dprev small">
                                      <span className="muted small">Chưa có design</span>
                                    </div>
                                  )}
                                </CompareTrigger>
                                <div className="form" style={{ gap: 6, flex: 1 }}>
                                  <div>
                                    <strong>{it.title}</strong>
                                    <div className="muted">
                                      {it.variation ? `${it.variation} · ` : ""}SL {it.quantity} · Item <CopyBtn text={it.itemId} />
                                    </div>
                                  </div>
                                  <div className="row" style={{ gap: 6 }}>
                                    <span className={`badge ${m.tone}`}>
                                      {m.text}
                                      {it.matchType === "POSSIBLE" ? ` · ${matchScoreLabel(it.matchScore, it.matchImageScore)}` : ""}
                                    </span>
                                    {it.design && (
                                      <Link href={`/designs/${it.design.id}`}>
                                        #{it.design.code} {it.design.title}
                                      </Link>
                                    )}
                                    {editor && (
                                      <span className={`badge ${variantOk.get(it.id) ? "good" : "bad"}`}>
                                        {variantOk.get(it.id) ? "Phôi có màu/size này" : "Chưa khớp phôi"}
                                      </span>
                                    )}
                                  </div>
                                  {it.designRequest && !(it.designId && ["EXACT", "CONFIRMED", "ORDER"].includes(it.matchType)) && (
                                    <div className="muted small">
                                      PinkDesign {it.designRequest.refId}: {PINK_STATUS_LABEL[it.designRequest.status ?? ""] ?? it.designRequest.status}
                                      {it.designRequest.error && it.designRequest.status !== "cancelled" && <span className="badge bad">{it.designRequest.error}</span>}
                                    </div>
                                  )}
                                  {editor && it.matchType === "POSSIBLE" && (
                                    <div className="row">
                                      <form action={confirmMatch}>
                                        <input type="hidden" name="orderItemId" value={it.id} />
                                        <button className="btn small">Đúng design này</button>
                                      </form>
                                      <form action={rejectMatch}>
                                        <input type="hidden" name="orderItemId" value={it.id} />
                                        <button className="btn small secondary">Không phải</button>
                                      </form>
                                    </div>
                                  )}
                                  {editor && !f && (
                                    <ItemOptionsForm orderItemId={it.id} types={types} productTypeId={it.productTypeId} color={it.color} size={it.size} />
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                        {o.buyerNote && (
                          <div className="notice warn">
                            <strong>Ghi chú khách:</strong> {o.buyerNote}
                            {o.personalizationText && (
                              <div>
                                Nội dung in: <strong>{o.personalizationText}</strong>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="form" style={{ gap: 10 }}>
                        {!designer && (
                          <div className="card tight">
                            <strong>Giao tới</strong>
                            <div>{o.shipName ?? o.buyerName}</div>
                            <div className="muted">
                              {[o.address1, o.address2].filter(Boolean).join(", ")}
                              <br />
                              {[o.city, o.state, o.postalCode].filter(Boolean).join(", ")} · {o.country}
                            </div>
                          </div>
                        )}
                        {f && (
                          <div className="card tight">
                            <strong>
                              {SUPPLIER_NAME[f.supplier] ?? f.supplier} {(f.raw as { mangoOrderId?: string } | null)?.mangoOrderId ?? f.externalId}
                            </strong>
                            <div className="muted">
                              {supplierStatusLabel(f.supplier, f.status)}
                              {editor && cost !== null && ` · vốn ${cents(cost)}`}
                            </div>
                            {f.error && <div className="badge bad">{f.error}</div>}
                          </div>
                        )}

                        {/* Nút thao tác nhanh theo trạng thái */}
                        <div className="row">
                          {editor && (o.status === "NO_DESIGN" || o.status === "NEW") && (
                            <>
                              <SendPinkButton orderId={o.id} />
                              <Link className="btn small secondary" href={`/orders/${o.id}`}>
                                Tải / gắn design
                              </Link>
                              <form action={setDesigning}>
                                <input type="hidden" name="orderId" value={o.id} />
                                <input type="hidden" name="on" value="1" />
                                <button className="btn small secondary">Đã gửi làm design</button>
                              </form>
                            </>
                          )}
                          {designer && (
                            <Link className="btn small" href={`/orders/${o.id}`}>
                              Tải design cho đơn này
                            </Link>
                          )}
                          {editor && o.status === "CHECKING" && (
                            <Link className="btn small" href={`/designs/${first?.design?.id ?? ""}`}>
                              Kiểm tra design
                            </Link>
                          )}
                          {editor && CAN_SUBMIT.includes(o.status) && !f && (
                            <>
                              {lastErr && <div className="notice bad small">Lỗi lần trước: {lastErr.error}</div>}
                              <SubmitOrderButton orderId={o.id} retry={o.status === "FAILED"} />
                            </>
                          )}
                          {editor && f && !["TRACKED", "ADDED", "DONE"].includes(o.status) && (
                            <form action={syncOne}>
                              <input type="hidden" name="fulfillmentId" value={f.id} />
                              <button className="btn small secondary">Đồng bộ đơn này</button>
                            </form>
                          )}
                          {editor && f && (o.status === "CANCELLED" || o.status === "ON_HOLD") && ["on-hold", "pending", "cost-calculation", "new_order", "on_hold"].includes(f.status ?? "") && (
                            <CancelPrintifyButton fulfillmentId={f.id} />
                          )}
                          {!designer && o.status === "ON_HOLD" && (
                            <form action={releaseAction}>
                              <input type="hidden" name="orderId" value={o.id} />
                              <button className="btn small">{o.ebayCancel === "REQUESTED" ? "Khách vẫn lấy" : "Bỏ tạm giữ"}</button>
                            </form>
                          )}
                          {!designer && !["ON_HOLD", "CANCELLED", "ADDED", "DONE"].includes(o.status) && (
                            <form action={holdAction}>
                              <input type="hidden" name="orderId" value={o.id} />
                              <button className="btn small secondary">Tạm giữ</button>
                            </form>
                          )}
                          {!designer && (
                            <form action={priorityAction}>
                              <input type="hidden" name="orderId" value={o.id} />
                              <button className="btn small secondary">{o.priority ? "Bỏ ưu tiên" : "Ưu tiên"}</button>
                            </form>
                          )}
                          <Link className="btn small secondary" href={`/orders/${o.id}`}>
                            Mở đơn
                          </Link>
                        </div>
                      </div>
                    </div>
                  </td>
                </tr>,
              ];
              if (cardView) {
                const rs = o.fulfillments.filter((x) => x.kind !== "ORIGINAL" && x.externalId);
                parts[0] = (
                  <tr key={o.id} className="cardrow">
                    <td colSpan={cols}>
                      <article className={`ocard ${tone === "late" || tone === "soon" ? "late" : ""} ${o.priority ? "prio" : ""}`}>
                        <div className="ochead">
                          {editor && <input type="checkbox" name="ids" value={o.id} form="bulk" style={{ height: 16, width: 16 }} aria-label={`Chọn đơn ${o.ebayOrderId}`} />}
                          <RowToggle id={o.id} />
                          <span className="oclbl">ĐƠN</span>
                          <span className="copywrap">
                            <Link href={`/orders/${o.id}`} className="ocid">
                              {o.ebayOrderId}
                            </Link>
                            <CopyIcon text={o.ebayOrderId} title="Copy mã đơn" />
                          </span>
                          <span className="ocacc">{o.account.name}</span>
                          {(() => {
                            const cc = countryCode(o.country);
                            return cc && cc !== "US" ? (
                              <span className="ccbadge" title={o.country ?? ""}>
                                {cc}
                              </span>
                            ) : null;
                          })()}
                          {o.priority && <span className="badge bad">Ưu tiên</span>}
                          {o.shipBy && (
                            <span className={`ocship ${tone}`}>
                              Hạn {o.shipBy}
                              {tone === "late" ? " · quá hạn" : tone === "soon" ? " · dưới 24 giờ" : ""}
                            </span>
                          )}
                          <span style={{ flex: 1 }} />
                          {seesMoney && (
                            <span className="ocmoney">
                              Earnings <b>{money(o.earnings, o.currency)}</b>
                            </span>
                          )}
                          {editor && cost !== null && (
                            <span className="ocmoney">
                              Vốn <b>{cents(cost)}</b>
                            </span>
                          )}
                          {statusBadge(o, true)}
                        </div>
                        {o.items.map((it, idx) => {
                          const df = it.design?.files.find((x) => x.position === "FRONT") ?? it.design?.files[0];
                          const hex = colorHex(it.color);
                          return (
                            <div key={it.id} className="ocitem">
                              <div className="ocimgs">
                                <CompareTrigger k={it.id}>
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  {it.imageUrl ? <img className="ocimg" src={bigEbay(it.imageUrl)} alt="" /> : <span className="ocimg" />}
                                </CompareTrigger>
                                <CompareTrigger k={it.id}>
                                  <span className="ocimg design">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    {df?.previewPath ? <img src={fileUrl(df.previewPath)} alt="" /> : <span className="muted small">Chưa có design</span>}
                                    {it.design && it.design.files.length > 0 && <span className="ocpos">{positionsLabel(it.design.files)}</span>}
                                  </span>
                                </CompareTrigger>
                              </div>
                              <div className="ocbody">
                                <div className="octitle">{it.title}</div>
                                <div className="muted small">
                                  Item {it.itemId}
                                  {it.design ? ` · Design #${it.design.code} ${it.design.title}` : ""}
                                </div>
                                <div className="occhips">
                                  {it.productType && <span className="occhip pt">{typeLabel(it.productType)}</span>}
                                  {it.color && (
                                    <span
                                      className="occhip"
                                      style={hex ? { background: hex, color: inkOn(hex), borderColor: hex.toLowerCase() === "#ffffff" ? "var(--input-line)" : hex } : undefined}
                                    >
                                      {it.color}
                                    </span>
                                  )}
                                  {it.size && <span className="occhip size">{it.size}</span>}
                                  <b>×{it.quantity}</b>
                                  {idx === 0 && o.personalized && <span className="badge blue">Cá nhân hoá</span>}
                                  {idx === 0 && merge && <span className="badge warn">Gộp được với {merge} đơn</span>}
                                </div>
                              </div>
                              {idx === 0 && (
                                <div className="ocside">
                                  {f ? (
                                    <span className="muted small">
                                      {SUPPLIER_NAME[f.supplier] ?? f.supplier} · {supplierStatusLabel(f.supplier, f.status)}
                                    </span>
                                  ) : (
                                    <span className="muted small">Chưa đi đơn</span>
                                  )}
                                  {f?.trackingNumber && <CopyBtn text={f.trackingNumber} />}
                                  {o.holdReason && <span className="muted small">{o.holdReason}</span>}
                                  {rs.length > 0 && (
                                    <Link href={`/orders/${o.id}#reship`} className="badge warn" style={{ textDecoration: "none" }}>
                                      Đi lại / thêm ×{rs.length}
                                    </Link>
                                  )}
                                  {o.ebayCancel === "CANCELED" && f && <span className="badge bad">Còn đơn Printify!</span>}
                                  <Link className="btn small secondary" href={`/orders/${o.id}`}>
                                    Xem đơn
                                  </Link>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </article>
                    </td>
                  </tr>
                );
              }
              return parts;
            })}
          </tbody>
        </table>
      </section>

      <CompareHost entries={compare} canAct={editor} />

      {pages > 1 && (
        <div className="row">
          {page > 1 && (
            <Link className="btn small secondary" href={qs({ page: String(page - 1) })}>
              Trước
            </Link>
          )}
          <span className="muted">
            Trang {page}/{pages}
          </span>
          {page < pages && (
            <Link className="btn small secondary" href={qs({ page: String(page + 1) })}>
              Sau
            </Link>
          )}
        </div>
      )}
    </>
  );
}
