import Link from "next/link";
import { allowedAccountIds, requireUser } from "@/lib/auth";
import { LATE_DAYS, lateOrders } from "@/lib/late";
import { LateList } from "./LateList";

/** Đơn đặt quá 4 ngày chưa có tracking trên eBay — Fulfill xem các đơn seller báo và trả lời. */
export default async function LatePage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const user = await requireUser(["ADMIN", "SUBADMIN", "SELLER", "FULFILL"]);
  const { f } = await searchParams;
  const all = await lateOrders(await allowedAccountIds(user));
  const pinged = all.filter((o) => o.ping && !o.ping.repliedAt);
  const list = f === "pinged" ? pinged : f === "add" ? all.filter((o) => o.kind === "ADD") : all;
  return (
    <>
      <header>
        <h1>Đơn chậm tracking</h1>
        <p className="muted">Đơn khách đặt quá {LATE_DAYS} ngày mà eBay chưa có tracking, lâu nhất lên đầu.</p>
      </header>
      <nav className="chips" style={{ marginBottom: 12 }}>
        <Link href="/late" className={`chip ${!f ? "on" : ""}`}>
          Tất cả {all.length}
        </Link>
        <Link href="/late?f=pinged" className={`chip ${f === "pinged" ? "on" : ""}`}>
          Seller đã báo, chờ trả lời {pinged.length}
        </Link>
        <Link href="/late?f=add" className={`chip ${f === "add" ? "on" : ""}`}>
          Có tracking, cần add {all.filter((o) => o.kind === "ADD").length}
        </Link>
      </nav>
      <section className="card">
        <LateList list={list} seller={user.role !== "FULFILL"} fulfill={user.role !== "SELLER"} />
      </section>
    </>
  );
}
