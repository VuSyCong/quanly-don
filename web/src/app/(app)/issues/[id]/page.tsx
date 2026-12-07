import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowedAccountIds, requireUser } from "@/lib/auth";
import { fileUrl } from "@/lib/storage";
import { timeAgo } from "@/lib/format";
import { CopyBtn, CopyIcon } from "@/components/CopyBtn";
import { SUPPLIER_NAME } from "@/lib/fulfill";
import { ISSUE_OUTCOME, ISSUE_ROLES, ISSUE_STATUS, ISSUE_TYPES, isFulfillSide, waitingOf } from "@/lib/issues";
import { closeIssue, setChannel, trackingSent } from "../actions";
import { BuyerAnswerForm, FulfillStepForm, NoteForm } from "../forms";
import { DueBadge, StatusBadge, WaitBadge } from "../badges";

const fmt = (d: Date) => d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default async function IssuePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser(ISSUE_ROLES);
  const { id } = await params;
  const issue = await db.query.issues.findFirst({
    where: eq(schema.issues.id, id),
    with: {
      account: { columns: { id: true, name: true } },
      reship: true,
      creator: { columns: { name: true } },
      events: { orderBy: asc(schema.issueEvents.createdAt), with: { user: { columns: { name: true, role: true } } } },
      order: {
        with: {
          items: { columns: { id: true, title: true, imageUrl: true, quantity: true, color: true, size: true } },
          fulfillments: { orderBy: desc(schema.fulfillments.createdAt) },
        },
      },
    },
  });
  const allowed = await allowedAccountIds(user);
  if (!issue || (allowed && !allowed.includes(issue.accountId))) notFound();
  const o = issue.order;
  const fulfill = isFulfillSide(user.role);
  const sellerSide = user.role !== "FULFILL";
  const waiting = waitingOf(issue);
  const open = issue.status !== "DONE";
  const original = o.fulfillments.find((f) => f.kind === "ORIGINAL" && f.active) ?? o.fulfillments.find((f) => f.kind === "ORIGINAL");
  const reships = o.fulfillments.filter((f) => f.kind !== "ORIGINAL");
  const dueIso = issue.dueAt ? issue.dueAt.toISOString().slice(0, 10) : "";

  return (
    <>
      <Link href="/issues">← Hỗ trợ khách</Link>
      <header>
        <div className="row wrap">
          <h1>{ISSUE_TYPES[issue.type as keyof typeof ISSUE_TYPES] ?? issue.type}</h1>
          <StatusBadge status={issue.status} outcome={issue.outcome} />
          <WaitBadge w={waiting} />
          {open && <DueBadge channel={issue.channel} dueAt={issue.dueAt} createdAt={issue.createdAt} />}
        </div>
        <p className="muted">
          {issue.account.name} · đơn{" "}
          <Link href={`/orders/${o.id}`}>{o.ebayOrderId}</Link> <CopyIcon text={o.ebayOrderId} title="Copy mã đơn" /> · {o.buyerName ?? "—"} · báo bởi{" "}
          {issue.creator?.name ?? "—"} {timeAgo(issue.createdAt)}
        </p>
      </header>

      <div className="issuegrid">
        <div className="stack">
          {open && (
            <section className="card issuenext">
              <h2>Việc tiếp theo</h2>
              {(issue.status === "NEW" || issue.status === "CHECKING") &&
                (fulfill ? (
                  <>
                    <p className="muted small">Kiểm tra tracking, hỏi supplier. Ghi kết quả rồi chuyển Seller hỏi khách.</p>
                    <FulfillStepForm issueId={issue.id} checking={issue.status === "CHECKING"} />
                  </>
                ) : (
                  <p>⏳ Đang chờ Fulfill kiểm tra tracking / supplier.</p>
                ))}
              {issue.status === "ASK_BUYER" &&
                (sellerSide ? (
                  <>
                    <p className="muted small">Nhắn khách theo mẫu của bạn: hỏi khách có đồng ý nhận hàng gửi lại không. Rồi ghi câu trả lời:</p>
                    <BuyerAnswerForm issueId={issue.id} currency={o.currency ?? "USD"} />
                  </>
                ) : (
                  <p>⏳ Đang chờ Seller hỏi khách.</p>
                ))}
              {issue.status === "RESHIP" && !issue.reship && (
                fulfill ? (
                  <>
                    <p>Khách đồng ý nhận hàng gửi lại. Tạo lần đi lại cho đơn này:</p>
                    <Link className="btn small" href={`/orders/${o.id}?issue=${issue.id}#reship`}>
                      Tạo lần đi lại →
                    </Link>
                  </>
                ) : (
                  <p>⏳ Fulfill đang tạo lần đi lại.</p>
                )
              )}
              {issue.status === "RESHIP" && issue.reship && (
                issue.reship.trackingNumber ? (
                  <>
                    <p>
                      ✅ Đã có tracking mới: <CopyBtn text={issue.reship.trackingNumber} /> {issue.reship.carrier ? `· ${issue.reship.carrier}` : ""}{" "}
                      {issue.reship.trackingUrl && (
                        <a href={issue.reship.trackingUrl} target="_blank" rel="noreferrer">
                          Xem
                        </a>
                      )}
                    </p>
                    {sellerSide ? (
                      <form action={trackingSent} className="row">
                        <input type="hidden" name="issueId" value={issue.id} />
                        <span className="muted small">Gửi tracking mới cho khách, rồi bấm:</span>
                        <button className="btn small">Đã gửi cho khách → Xong</button>
                      </form>
                    ) : (
                      <p className="muted">Chờ Seller gửi tracking mới cho khách.</p>
                    )}
                  </>
                ) : (
                  <p>⏳ Đã tạo lần đi lại ({SUPPLIER_NAME[issue.reship.supplier as keyof typeof SUPPLIER_NAME] ?? issue.reship.supplier}), chờ tracking mới. Có tracking web sẽ báo Seller.</p>
                )
              )}
            </section>
          )}

          <section className="card">
            <h2>Lịch sử</h2>
            <ol className="ievents">
              {issue.events.map((e) => (
                <li key={e.id} className={`ev-${e.kind.toLowerCase()}`}>
                  <div className="muted small">
                    <strong>{e.user?.name ?? "Hệ thống"}</strong> · {fmt(e.createdAt)}
                  </div>
                  {e.text && <div className="evtext">{e.text}</div>}
                  {e.images.length > 0 && (
                    <div className="evimgs">
                      {e.images.map((p) => (
                        <a key={p} href={fileUrl(p)} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={fileUrl(p)} alt="" />
                        </a>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ol>
            <NoteForm issueId={issue.id} />
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <h2>Tracking</h2>
            <TrackRow label="Lần đi chính" f={original} />
            {reships.map((r, i) => (
              <TrackRow key={r.id} label={`${r.kind === "EXTRA" ? "Đi thêm" : "Đi lại"} ${reships.length > 1 ? reships.length - i : ""}`} f={r} />
            ))}
          </section>
          <section className="card">
            <h2>Sản phẩm</h2>
            {o.items.map((it) => (
              <div key={it.id} className="row iitem">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {it.imageUrl && <img src={it.imageUrl} alt="" />}
                <div>
                  <div className="small">{it.title}</div>
                  <div className="muted small">
                    {[it.color, it.size].filter(Boolean).join(" · ")} × {it.quantity}
                  </div>
                </div>
              </div>
            ))}
          </section>
          <section className="card stack">
            <h2>Phiếu</h2>
            <dl className="kv">
              <dt>Khách</dt>
              <dd>{issue.channel === "CASE" ? "Đã mở case / return trên eBay" : "Mới nhắn tin"}</dd>
              {issue.outcome && (
                <>
                  <dt>Kết quả</dt>
                  <dd>
                    {ISSUE_OUTCOME[issue.outcome as keyof typeof ISSUE_OUTCOME] ?? issue.outcome}
                    {issue.refundAmount ? ` · $${(issue.refundAmount / 100).toFixed(2)}` : ""}
                  </dd>
                </>
              )}
            </dl>
            {open && sellerSide && (
              <form action={setChannel} className="row wrap">
                <input type="hidden" name="issueId" value={issue.id} />
                {issue.channel === "CASE" ? (
                  <>
                    <label className="small">
                      Hạn trả lời <input type="date" name="due" defaultValue={dueIso} />
                    </label>
                    <input type="hidden" name="channel" value="CASE" />
                    <button className="btn small secondary">Lưu hạn</button>
                  </>
                ) : (
                  <>
                    <input type="hidden" name="channel" value="CASE" />
                    <button className="btn small secondary">Khách đã mở case</button>
                  </>
                )}
              </form>
            )}
            {open ? (
              <form action={closeIssue} className="row wrap">
                <input type="hidden" name="issueId" value={issue.id} />
                <button className="btn small secondary" name="outcome" value="RESOLVED">
                  Đóng: đã giải quyết
                </button>
                <button className="btn small secondary" name="outcome" value="CANCELLED">
                  Huỷ phiếu
                </button>
              </form>
            ) : (
              <form action={closeIssue}>
                <input type="hidden" name="issueId" value={issue.id} />
                <input type="hidden" name="reopen" value="1" />
                <button className="btn small secondary">Mở lại phiếu</button>
              </form>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

type F = { trackingNumber: string | null; carrier: string | null; trackingUrl: string | null; supplier: string; createdAt: Date } | undefined;
function TrackRow({ label, f }: { label: string; f: F }) {
  return (
    <div className="trow">
      <div className="muted small">
        {label}
        {f ? ` · ${SUPPLIER_NAME[f.supplier as keyof typeof SUPPLIER_NAME] ?? f.supplier} · ${f.createdAt.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}` : ""}
      </div>
      {f?.trackingNumber ? (
        <div className="row">
          <CopyBtn text={f.trackingNumber} />
          {f.carrier && <span className="muted">{f.carrier}</span>}
          {f.trackingUrl && (
            <a href={f.trackingUrl} target="_blank" rel="noreferrer">
              Xem hành trình
            </a>
          )}
        </div>
      ) : (
        <div className="muted">Chưa có tracking</div>
      )}
    </div>
  );
}
