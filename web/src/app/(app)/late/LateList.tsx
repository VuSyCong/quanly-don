import Link from "next/link";
import { SUPPLIER_NAME } from "@/lib/fulfill";
import { LATE_KIND, type LateOrder } from "@/lib/late";
import { timeAgo } from "@/lib/format";
import { CopyIcon } from "@/components/CopyBtn";
import { PingForm, ReplyForm } from "./forms";

const sup = (s: string | null) => (s ? (SUPPLIER_NAME[s as keyof typeof SUPPLIER_NAME] ?? s) : "");

/** Danh sách đơn chậm tracking: seller báo Fulfill, Fulfill trả lời. */
export function LateList({ list, seller, fulfill }: { list: LateOrder[]; seller: boolean; fulfill: boolean }) {
  if (!list.length) return <p className="muted small">Không có đơn nào.</p>;
  return (
    <ul className="latelist">
      {list.map((o) => {
        const open = o.ping && !o.ping.repliedAt;
        return (
          <li key={o.id} className={`late-${o.kind.toLowerCase()}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {o.image ? <img src={o.image} alt="" /> : <span className="noimg" />}
            <div className="lmain">
              <div className="row wrap">
                <Link href={`/orders/${o.id}`}>
                  <b>{o.ebayOrderId}</b>
                </Link>
                <CopyIcon text={o.ebayOrderId} title="Copy mã đơn" />
                <span className="muted small">{o.account}</span>
                <span className={`badge ${o.kind === "ADD" ? "warn" : o.kind === "NOTSENT" ? "bad" : ""}`}>{LATE_KIND[o.kind]}</span>
                <span className="badge bad">{o.days} ngày</span>
              </div>
              <div className="muted small">
                {o.kind === "ADD"
                  ? `Tracking ${o.tracking ?? ""} — add lên eBay ngay`
                  : o.sentAt
                    ? `Gửi ${sup(o.supplier)} ${timeAgo(o.sentAt)}`
                    : "Chưa gửi nhà in"}
              </div>
              {o.ping && (
                <div className="lping small">
                  <span>
                    <b>{o.ping.by ?? "Seller"}</b> báo Fulfill {timeAgo(o.ping.createdAt)}: {o.ping.note}
                  </span>
                  {o.ping.repliedAt ? (
                    <span className="lreply">
                      ↳ <b>{o.ping.replyBy ?? "Fulfill"}</b>: {o.ping.reply}
                    </span>
                  ) : (
                    <span className="muted">⏳ Chờ Fulfill trả lời</span>
                  )}
                </div>
              )}
              <div className="row wrap">
                {seller && o.kind !== "ADD" && !open && <PingForm key={o.ping?.id ?? "new"} orderId={o.id} />}
                {fulfill && open && <ReplyForm pingId={o.ping!.id} />}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
