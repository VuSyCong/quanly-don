import Link from "next/link";
import { SupplierBadge } from "@/components/SupplierBadge";
import { designSides, originalUrl } from "@/lib/filecache";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowedAccountIds, requireUser } from "@/lib/auth";
import { STATUS_LABEL, money } from "@/lib/format";
import { MATCH_LABEL, canEditDesigns, candidateInfo, matchScoreLabel } from "@/lib/designs";
import { POSITIONS, fileUrl } from "@/lib/storage";
import { DesignUpload } from "@/components/DesignUpload";
import { confirmMatch, holdAction, priorityAction, rejectMatch, releaseAction, setDesigning, syncOne, unlinkDesign } from "./actions";
import { CancelPrintifyButton, PlaceNowButton, DeleteOrderButton, ItemOptionsForm, AddressEditor, LinkDesignForm, ReshipForm, SendPinkButton, SubmitOrderButton } from "./forms";
import { RESHIP_KIND, RESHIP_REASONS, reasonLabel } from "@/lib/reship";
import { PINK_STATUS_LABEL } from "@/lib/pink";
import { CompareHost, CompareTrigger, type CompareEntry } from "@/components/Compare";
import { CopyBtn, CopyIcon } from "@/components/CopyBtn";
import { colorHex } from "@/lib/colors";
import { desc } from "drizzle-orm";
import { catalogForExtension, resolveVariant, typeLabel } from "@/lib/products";
import { CAN_SUBMIT, CANCELABLE, isA2kWaiting, SUPPLIER_NAME, supplierStatusLabel } from "@/lib/fulfill";
import { placeAtOf } from "@/lib/fulfill2";
import { timeAgo } from "@/lib/format";
import { ISSUE_ROLES, ISSUE_STATUS, ISSUE_TYPES } from "@/lib/issues";
import { NewIssueForm } from "../../issues/forms";
import { SplitForm } from "./SplitForm";
import { unsplitItem } from "./split";
import { PRE_PRODUCTION } from "@/lib/matching";

export default async function OrderDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ issue?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { issue: fromIssue } = await searchParams;
  const order = await db.query.orders.findFirst({
    where: eq(schema.orders.id, id),
    with: {
      account: { with: { seller: { columns: { name: true } } } },
      items: { with: { design: { with: { files: true } }, productType: { columns: { id: true, name: true, supplier: true, providerTitle: true, active: true } }, designRequest: true } },
      fulfillments: { orderBy: [desc(schema.fulfillments.createdAt)], with: { creator: { columns: { name: true } } } },
    },
  });
  const allowed = await allowedAccountIds(user);
  if (!order || (allowed && !allowed.includes(order.accountId))) notFound();
  // Dòng tách ra đứng ngay sau dòng gốc
  {
    const roots = order.items.filter((x) => !x.splitFrom);
    order.items = roots.flatMap((r) => [r, ...order.items.filter((x) => x.splitFrom === r.id)]).concat(order.items.filter((x) => x.splitFrom && !roots.some((r) => r.id === x.splitFrom)));
  }
  const st = STATUS_LABEL[order.status];
  // Tách sản phẩm: seller, fulfill, admin; chỉ khi đơn chưa gửi nhà in
  const splitter = ["ADMIN", "SUBADMIN", "SELLER", "FULFILL"].includes(user.role) && PRE_PRODUCTION.includes(order.status);
  const issueUser = ISSUE_ROLES.includes(user.role);
  const orderIssues = issueUser
    ? await db.query.issues.findMany({ where: eq(schema.issues.orderId, order.id), orderBy: desc(schema.issues.createdAt) })
    : [];
  const editor = canEditDesigns(user.role);
  const designer = user.role === "DESIGNER";
  const types = editor ? await catalogForExtension({ withInactive: true }) : [];
  const variantOk = new Map<string, boolean>();
  for (const it of order.items) variantOk.set(it.id, !!(await resolveVariant(it.productTypeId, it.color, it.size)));
  const activeF = order.fulfillments.find((f) => f.active && f.externalId && f.kind === "ORIGINAL");
  const reships = order.fulfillments.filter((f) => f.kind !== "ORIGINAL" && f.externalId);
  const lastError = order.fulfillments.find((f) => !f.active && f.error && f.kind === "ORIGINAL");
  const cand = await candidateInfo(order.items.flatMap((it) => (it.matchType === "POSSIBLE" ? (it.matchCandidates ?? []) : [])));
  const compare: CompareEntry[] = order.items.map((it) => {
    const df = it.design?.files.find((x) => x.position === "FRONT") ?? it.design?.files[0];
    return {
      key: it.id,
      orderId: order.id,
      ebayOrderId: order.ebayOrderId,
      title: it.title,
      variation: [it.variation, it.color].filter(Boolean).join(" · ") || null,
      ebayImage: it.imageUrl,
      ebayNote: it.imageShared ? "Ảnh dùng chung nhiều listing · không dùng để ghép design" : it.imageNote,
      designId: it.design?.id ?? null,
      designTitle: it.design ? `#${it.design.code} ${it.design.title}` : null,
      designPreview: df?.previewPath ? fileUrl(df.previewPath) : null,
      designFull: df ? originalUrl(df) : null,
        designFiles: designSides(it.design?.files),
      designStatus: it.design?.status ?? null,
      matchType: it.matchType,
      fromPink: !!it.designRequestId,
      matchScore: it.matchScore,
      matchImageScore: it.matchImageScore,
      shirtColor: it.color,
      shirtHex: colorHex(it.color),
      personalizationText: order.personalizationText,
      candidates: it.matchType === "POSSIBLE" ? (it.matchCandidates ?? []).map((id) => cand.get(id)).filter((x) => !!x) : undefined,
      // Đơn cá nhân hoá / dòng tách đang dùng design chung (gắn theo Item ID) → cần xác nhận riêng cho đơn
      needOrderConfirm: (order.personalized || it.split) && !!it.design && it.design.status === "ACTIVE" && ["EXACT", "CONFIRMED"].includes(it.matchType),
    };
  });
  const cents = (n: number | null) => (n === null || n === undefined ? "—" : `$${(n / 100).toFixed(2)}`);
  const costTotal = activeF && activeF.costProduction !== null ? (activeF.costProduction ?? 0) + (activeF.costShipping ?? 0) + (activeF.costTax ?? 0) : null;

  return (
    <>
      <Link href="/orders">← Đơn hàng</Link>
      <header>
        <div className="row">
          <h1>Đơn {order.ebayOrderId}</h1>
          <CopyIcon text={order.ebayOrderId} title="Copy mã đơn" />
          <span className={`badge ${st.tone}`}>{st.text}</span>
          {order.personalized && <span className="badge blue">Cá nhân hoá</span>}
          {order.priority && <span className="badge bad">Ưu tiên</span>}
          <span style={{ flex: 1 }} />
          {!designer && order.status === "ON_HOLD" && (
            <form action={releaseAction}>
              <input type="hidden" name="orderId" value={order.id} />
              <button className="btn small">{order.ebayCancel === "REQUESTED" ? "Khách vẫn lấy" : "Bỏ tạm giữ"}</button>
            </form>
          )}
          {!designer && !["ON_HOLD", "CANCELLED", "ADDED", "DONE"].includes(order.status) && (
            <form action={holdAction} className="row">
              <input type="hidden" name="orderId" value={order.id} />
              <input name="reason" placeholder="Lý do tạm giữ (không bắt buộc)" style={{ width: 220, height: 32 }} />
              <button className="btn small secondary">Tạm giữ</button>
            </form>
          )}
          {!designer && (
            <form action={priorityAction}>
              <input type="hidden" name="orderId" value={order.id} />
              <button className="btn small secondary">{order.priority ? "Bỏ ưu tiên" : "Ưu tiên"}</button>
            </form>
          )}
          {(user.role === "ADMIN" || user.role === "SUBADMIN") && <DeleteOrderButton orderId={order.id} />}
        </div>
        <p className="muted">
          {order.account.name} · {order.account.seller.name} · Bán {order.soldDate ?? "—"} · Hạn ship {order.shipBy ?? "—"}
        </p>
      </header>

      {order.splitNote && (
        <div className="notice splitnote">
          <strong>✂ Đơn đã tách sản phẩm</strong>
          <div style={{ whiteSpace: "pre-wrap" }}>{order.splitNote}</div>
          {order.splitImages.length > 0 && (
            <div className="evimgs">
              {order.splitImages.map((p) => (
                <a key={p} href={fileUrl(p)} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={fileUrl(p)} alt="" />
                </a>
              ))}
            </div>
          )}
        </div>
      )}
      {orderIssues.length > 0 && (
        <div className={`notice ${orderIssues.some((i) => i.status !== "DONE") ? "warn" : ""} issuebox`}>
          {orderIssues.map((i) => (
            <div key={i.id} className="row wrap">
              <strong>⚠ {ISSUE_TYPES[i.type as keyof typeof ISSUE_TYPES] ?? i.type}</strong>
              <span className="muted">· {i.status === "DONE" ? "Xong" : ISSUE_STATUS[i.status as keyof typeof ISSUE_STATUS]} · {timeAgo(i.createdAt)}</span>
              <Link href={`/issues/${i.id}`}>Mở phiếu →</Link>
            </div>
          ))}
        </div>
      )}
      {issueUser && order.status !== "CANCELLED" && !orderIssues.some((i) => i.status !== "DONE") && (
        <div style={{ margin: "0 0 12px" }}>
          <NewIssueForm orderId={order.id} />
        </div>
      )}
      {order.ebayCancel === "REQUESTED" && order.status === "ON_HOLD" && (
        <div className="notice warn">
          <strong>Khách đã yêu cầu huỷ trên eBay.</strong> Đơn đang tạm giữ, không đi đơn. Nếu thuyết phục được khách, bấm “Khách vẫn lấy”;
          nếu khách vẫn huỷ, chấp nhận huỷ trên eBay như bình thường.
        </div>
      )}
      {order.holdReason && order.ebayCancel !== "REQUESTED" && <div className="notice warn">Tạm giữ: {order.holdReason}</div>}
      {order.status === "CANCELLED" && (
        <div className="notice bad">
          <strong>Đơn đã huỷ{order.ebayCancel === "CANCELED" ? " trên eBay" : ""}.</strong>
          {order.fulfillments.some((f) => f.active && f.externalId && f.kind === "ORIGINAL") && " Đơn này vẫn còn đơn Printify — huỷ bên Printify nếu chưa sản xuất."}
        </div>
      )}

      {order.buyerNote && (
        <div className="notice warn">
          <strong>Ghi chú người mua:</strong> {order.buyerNote}
          {order.personalizationText && (
            <div style={{ marginTop: 6 }}>
              Nội dung in: <strong>{order.personalizationText}</strong>
            </div>
          )}
        </div>
      )}

      <div className="grid2">
        <section className="card" style={{ gridColumn: "1 / -1" }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 style={{ margin: 0 }}>Sản phẩm và design ({order.items.length})</h2>
            {editor && (order.status === "NO_DESIGN" || order.status === "NEW") && <SendPinkButton orderId={order.id} />}
            {editor && (order.status === "NO_DESIGN" || order.status === "DESIGNING") && (
              <form action={setDesigning}>
                <input type="hidden" name="orderId" value={order.id} />
                <input type="hidden" name="on" value={order.status === "DESIGNING" ? "0" : "1"} />
                <button className="btn small secondary">
                  {order.status === "DESIGNING" ? "Bỏ đánh dấu đang làm design" : "Đánh dấu đã gửi làm design"}
                </button>
              </form>
            )}
          </div>
          <div className="form" style={{ marginTop: 12 }}>
            {order.items.map((it) => {
              const m = MATCH_LABEL[it.matchType];
              const front = it.design?.files.find((f) => f.position === "FRONT") ?? it.design?.files[0];
              const templateOnly = (order.personalized && (it.matchType === "EXACT" || it.matchType === "CONFIRMED")) || (it.split && (it.matchType === "EXACT" || it.matchType === "CONFIRMED"));
              const kids = order.items.filter((x) => x.splitFrom === it.id).length;
              return (
                <div key={it.id} className="itembox">
                  <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                    <CompareTrigger k={it.id}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {it.imageUrl ? <img className="thumb" src={it.imageUrl} alt="" /> : <span className="thumb" title={it.imageNote ?? "Không có ảnh eBay"} />}
                    </CompareTrigger>
                    <div style={{ flex: 1 }}>
                      <strong>{it.title}</strong>
                      <div className="muted">
                        {it.variation ? `${it.variation} · ` : ""}SL {it.quantity} · Item {it.itemId}
                        {it.price ? ` · ${money(it.price, order.buyerCurrency ?? order.currency)}` : ""}
                      </div>
                    </div>
                    <span className={`badge ${templateOnly ? "warn" : m.tone}`}>
                      {templateOnly ? (it.split ? "Dòng tách: xác nhận design cho dòng này" : "Có mẫu gốc, cần design riêng") : m.text}
                      {it.matchType === "POSSIBLE" ? ` · ${matchScoreLabel(it.matchScore, it.matchImageScore)}` : ""}
                    </span>
                  </div>

                  {(it.split || (splitter && it.quantity > 1 && !activeF)) && (
                    <div className="row splitrow">
                      {it.split && <span className="badge blue">{it.splitFrom ? "Dòng tách ra" : `Dòng gốc · đã tách thêm ${kids} dòng`}</span>}
                      {splitter && !activeF && !it.splitFrom && it.quantity > 1 && <SplitForm orderItemId={it.id} quantity={it.quantity} />}
                      {splitter && !activeF && it.split && !it.splitFrom && (
                        <form action={unsplitItem}>
                          <input type="hidden" name="orderItemId" value={it.id} />
                          <button className="btn small secondary" title="Gộp các dòng tách ra về lại dòng này">
                            Bỏ tách
                          </button>
                        </form>
                      )}
                    </div>
                  )}
                  {it.designRequest && !(it.designId && ["EXACT", "CONFIRMED", "ORDER"].includes(it.matchType)) && (
                    <div className="muted">
                      PinkDesign task <strong>{it.designRequest.refId}</strong> ·{" "}
                      {PINK_STATUS_LABEL[it.designRequest.status ?? ""] ?? it.designRequest.status}
                      {it.designRequest.amount ? ` · phí $${it.designRequest.amount}` : ""}
                      {it.designRequest.error && it.designRequest.status !== "cancelled" && <span className="badge bad">{it.designRequest.error}</span>}
                    </div>
                  )}
                  <div className="row" style={{ gap: 6 }}>
                    <span className="muted">Đi đơn:</span>
                    <strong>{it.productType ? typeLabel(it.productType) : "chưa chọn phôi"}</strong>
                    <span>· {it.color ?? "chưa có màu"} · {it.size ?? "chưa có size"}</span>
                    <SupplierBadge pt={it.productType} ok={!!variantOk.get(it.id)} />
                  </div>
                  {editor && !activeF && (
                    <details>
                      <summary>Sửa phôi / màu / size</summary>
                      <div style={{ marginTop: 8 }}>
                        <ItemOptionsForm
                          orderItemId={it.id}
                          types={types}
                          productTypeId={it.productTypeId}
                          color={it.color}
                          size={it.size}
                        />
                      </div>
                    </details>
                  )}

                  {it.design && (
                    <div className="designrow">
                      <CompareTrigger k={it.id}>
                        <div className="dprev small">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {front?.previewPath ? <img src={fileUrl(front.previewPath)} alt="" /> : null}
                        </div>
                      </CompareTrigger>
                      <div className="form" style={{ gap: 6 }}>
                        <div>
                          {editor ? (
                            <Link href={`/designs/${it.design.id}`}>
                              <strong>
                                #{it.design.code} {it.design.title}
                              </strong>
                            </Link>
                          ) : (
                            <strong>
                              #{it.design.code} {it.design.title}
                            </strong>
                          )}
                          <div className="muted">
                            {it.design.files.map((f) => POSITIONS[f.position] ?? f.position).join(" · ") || "Chưa có file"}
                          </div>
                        </div>
                        {editor && (
                          <div className="row">
                            {it.matchType === "POSSIBLE" && (
                              <>
                                <form action={confirmMatch}>
                                  <input type="hidden" name="orderItemId" value={it.id} />
                                  <button className="btn small">Đúng design này</button>
                                </form>
                                <form action={rejectMatch}>
                                  <input type="hidden" name="orderItemId" value={it.id} />
                                  <button className="btn small secondary">Không phải</button>
                                </form>
                              </>
                            )}
                            {templateOnly && (
                              <form action={confirmMatch}>
                                <input type="hidden" name="orderItemId" value={it.id} />
                                <button className="btn small secondary">{it.split ? "Dùng mẫu này cho dòng này" : "Dùng luôn mẫu gốc cho đơn này"}</button>
                              </form>
                            )}
                            {it.matchType !== "POSSIBLE" && (
                              <form action={unlinkDesign}>
                                <input type="hidden" name="orderItemId" value={it.id} />
                                <button className="btn small danger">Bỏ ghép</button>
                              </form>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {(editor || designer) && (it.matchType === "NONE" || it.matchType === "POSSIBLE" || templateOnly || it.design?.status === "REJECTED") && (
                    <details>
                      <summary>{order.personalized || it.split ? "Tải design riêng cho dòng này / chọn design có sẵn" : "Tải design mới / chọn design có sẵn"}</summary>
                      <div className="form" style={{ marginTop: 10 }}>
                        {editor && (!order.personalized || it.split) && <LinkDesignForm orderItemId={it.id} />}
                        {designer && <p className="muted" style={{ margin: 0 }}>Design bạn tải lên sẽ chờ fulfill kiểm tra.</p>}
                        <DesignUpload
                          mode="new"
                          orderItemId={it.id}
                          defaultTitle={order.personalized || it.split ? `${it.title} – ${order.ebayOrderId}` : it.title}
                          personalized={order.personalized || it.split}
                        />
                      </div>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {!designer && (<>
        <section className="card">
          <h2>Đi đơn{activeF ? ` · ${SUPPLIER_NAME[activeF.supplier] ?? activeF.supplier}` : ""}</h2>
          {activeF ? (
            <dl className="kv">
              <dt>Mã đơn</dt>
              <dd>{(activeF.raw as { mangoOrderId?: string } | null)?.mangoOrderId ?? activeF.externalId}</dd>
              <dt>Trạng thái</dt>
              <dd>{supplierStatusLabel(activeF.supplier, activeF.status)}</dd>
              {editor && (
                <>
                  <dt>Giá vốn</dt>
                  <dd>
                    {costTotal === null ? (
                      <span className="muted">Supplier chưa tính xong</span>
                    ) : (
                      <>
                        <strong>{cents(costTotal)}</strong>{" "}
                        <span className="muted">
                          (phôi {cents(activeF.costProduction)} · ship {cents(activeF.costShipping)} · thuế {cents(activeF.costTax)})
                        </span>
                      </>
                    )}
                  </dd>
                </>
              )}
              <dt>Tracking</dt>
              <dd>
                {activeF.trackingNumber ? (
                  <>
                    <CopyBtn text={activeF.trackingNumber} /> {activeF.carrier ? `· ${activeF.carrier}` : ""}{" "}
                    {activeF.trackingUrl && (
                      <a href={activeF.trackingUrl} target="_blank" rel="noreferrer">
                        Xem
                      </a>
                    )}
                  </>
                ) : (
                  <span className="muted">Chưa có</span>
                )}
              </dd>
              <dt>Đồng bộ</dt>
              <dd>
                {activeF.lastSyncAt ? timeAgo(activeF.lastSyncAt) : "chưa"}
                {activeF.error && <div className="badge bad">{activeF.error}</div>}
              </dd>
            </dl>
          ) : (
            <p className="muted">Chưa đi đơn.</p>
          )}
          {editor && activeF && (
            <form action={syncOne} style={{ marginTop: 10 }}>
              <input type="hidden" name="fulfillmentId" value={activeF.id} />
              <button className="btn small secondary">Làm mới đơn này</button>
            </form>
          )}
          {lastError && !activeF && <div className="notice bad" style={{ marginBottom: 10 }}>Lần đi đơn trước lỗi: {lastError.error}</div>}
          {editor && !activeF && CAN_SUBMIT.includes(order.status) && (
            <SubmitOrderButton orderId={order.id} retry={order.status === "FAILED"} />
          )}
          {editor && isA2kWaiting(activeF) && (
            <div style={{ marginTop: 10 }}>
              <PlaceNowButton
                fulfillmentId={activeF!.id}
                at={placeAtOf(activeF!.raw)?.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" }) ?? null}
              />
            </div>
          )}
          {editor && activeF && (["CANCELLED", "ON_HOLD"].includes(order.status) || isA2kWaiting(activeF)) && CANCELABLE.includes(activeF.status ?? "") && (
            <div style={{ marginTop: 10 }}>
              <CancelPrintifyButton fulfillmentId={activeF.id} />
            </div>
          )}
          {editor && !activeF && !CAN_SUBMIT.includes(order.status) && (
            <p className="muted">Đơn cần ở trạng thái “Đủ điều kiện” (đã có design) mới đi được.</p>
          )}
        </section>

        {(reships.length > 0 || (editor && (activeF || ["TRACKED", "ADDED", "DONE"].includes(order.status)))) && (
          <section className="card" style={{ gridColumn: "1 / -1" }} id="reship">
            <h2>Đi lại / Đi thêm{reships.length ? ` (${reships.length})` : ""}</h2>
            {reships.length > 0 && (
              <div className="shiplist" style={{ marginBottom: 12 }}>
                {reships.map((r) => {
                  const total = r.costProduction === null ? null : (r.costProduction ?? 0) + (r.costShipping ?? 0) + (r.costTax ?? 0);
                  return (
                    <div key={r.id} className="shipcard">
                      <div className="head">
                        <span className={`badge ${r.kind === "RESHIP" ? "warn" : "blue"}`}>{RESHIP_KIND[r.kind] ?? r.kind}</span>
                        <strong>{reasonLabel(r.kind, r.reason)}</strong>
                        <span className="muted small">
                          {SUPPLIER_NAME[r.supplier] ?? r.supplier} {(r.raw as { mangoOrderId?: string } | null)?.mangoOrderId ?? r.externalId} ·{" "}
                          {timeAgo(r.createdAt)}
                          {r.creator ? ` · ${r.creator.name}` : ""}
                        </span>
                      </div>
                      {r.note && <div className="muted">{r.note}</div>}
                      <div className="row small">
                        <span>
                          Trạng thái: <b>{r.active ? supplierStatusLabel(r.supplier, r.status) : "Đã huỷ"}</b>
                        </span>
                        {editor && <span>Giá vốn: <b>{total === null ? "chưa tính" : cents(total)}</b></span>}
                        <span>
                          Tracking: {r.trackingNumber ? <CopyBtn text={r.trackingNumber} /> : <span className="muted">chưa có</span>}
                          {r.trackingUrl && (
                            <>
                              {" "}
                              <a href={r.trackingUrl} target="_blank" rel="noreferrer">
                                Xem
                              </a>
                            </>
                          )}
                        </span>
                      </div>
                      {r.error && <div className="badge bad">{r.error}</div>}
                      {editor && r.active && (
                        <div className="row">
                          <form action={syncOne}>
                            <input type="hidden" name="fulfillmentId" value={r.id} />
                            <button className="btn small secondary">Làm mới</button>
                          </form>
                          {CANCELABLE.includes(r.status ?? "") && <CancelPrintifyButton fulfillmentId={r.id} />}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {editor && (
              <ReshipForm
                key={fromIssue ?? "r"}
                issueId={fromIssue && orderIssues.some((i) => i.id === fromIssue && i.status === "RESHIP" && !i.reshipId) ? fromIssue : undefined}
                orderId={order.id}
                reasons={RESHIP_REASONS}
                types={types}
                items={order.items.map((it) => ({
                  id: it.id,
                  title: it.title,
                  quantity: it.quantity,
                  productTypeId: it.productTypeId,
                  color: it.color,
                  size: it.size,
                  designCode: it.design?.code ?? null,
                }))}
                address={{
                  shipName: order.shipName ?? order.buyerName ?? "",
                  address1: order.address1 ?? "",
                  address2: order.address2 ?? "",
                  city: order.city ?? "",
                  state: order.state ?? "",
                  postalCode: order.postalCode ?? "",
                  country: order.country ?? "",
                  phone: order.phone ?? "",
                }}
              />
            )}
          </section>
        )}

        <section className="card">
          <div>
            <h2>
              Giao hàng{" "}
              {order.originalAddress && (
                <span
                  className="badge warn"
                  style={{ fontSize: 12, verticalAlign: "middle" }}
                  title={`Địa chỉ gốc eBay: ${[order.originalAddress.shipName, order.originalAddress.address1, order.originalAddress.address2, order.originalAddress.city, order.originalAddress.state, order.originalAddress.postalCode, order.originalAddress.country].filter(Boolean).join(", ")}`}
                >
                  Đã đổi địa chỉ
                </span>
              )}
            </h2>
          </div>
          <dl className="kv">
            <dt>Người nhận</dt>
            <dd>{order.shipName ?? order.buyerName ?? "—"}</dd>
            <dt>Địa chỉ</dt>
            <dd>
              {[order.address1, order.address2].filter(Boolean).join(", ")}
              <br />
              {[order.city, order.state, order.postalCode].filter(Boolean).join(", ")}
              <br />
              {order.country}
            </dd>
            <dt>Điện thoại</dt>
            <dd>{order.phone ?? "—"}</dd>
            <dt>Dịch vụ ship</dt>
            <dd>{order.shippingService ?? "—"}</dd>
            <dt>Người mua</dt>
            <dd>
              {order.buyerName ?? "—"} {order.buyerUsername ? `(${order.buyerUsername})` : ""}
            </dd>
          </dl>
          {editor && (!activeF || isA2kWaiting(activeF)) && (
            <AddressEditor
              orderId={order.id}
              address={{
                shipName: order.shipName ?? order.buyerName ?? "",
                address1: order.address1 ?? "",
                address2: order.address2 ?? "",
                city: order.city ?? "",
                state: order.state ?? "",
                postalCode: order.postalCode ?? "",
                country: order.country ?? "",
                phone: order.phone ?? "",
              }}
            />
          )}
        </section>

        <section className="card">
          <h2>Tiền</h2>
          <dl className="kv">
            <dt>Order total</dt>
            <dd>{money(order.orderTotal, order.buyerCurrency ?? order.currency)}</dd>
            <dt>Doanh thu</dt>
            <dd>
              <strong>{money(order.earnings, order.currency)}</strong>{" "}
              <span className="muted">(Order earnings)</span>
            </dd>
            <dt>Sales record</dt>
            <dd>{order.salesRecord ?? "—"}</dd>
          </dl>
        </section>
        </>)}
      </div>
      <CompareHost entries={compare} canAct={editor} />
    </>
  );
}
