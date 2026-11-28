import Link from "next/link";
import { ROLE_LABEL } from "@/lib/format";
import type { ReactNode } from "react";
import { requireUser, isAdminLike } from "@/lib/auth";
import { canEditDesigns, canUploadDesigns } from "@/lib/designs";
import { count, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { logout } from "../login/actions";


export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const admin = isAdminLike(user.role);
  // Số design chờ kiểm tra hiện cạnh menu để fulfill biết có việc
  const [{ n: checking }] = canEditDesigns(user.role)
    ? await db.select({ n: count() }).from(schema.designs).where(eq(schema.designs.status, "CHECKING"))
    : [{ n: 0 }];
  return (
    <div className="shell">
      <nav className={`nav ${admin ? "admin" : ""}`} aria-label="Menu chính">
        <span className="brand">Quản lý đơn eBay</span>
        <span className="who">
          {ROLE_LABEL[user.role]} · {user.name}
        </span>
        <Link href="/orders">Đơn hàng</Link>
        {canUploadDesigns(user.role) && (
          <Link href={checking ? "/designs?tab=CHECKING" : "/designs"}>
            Thư viện design{checking > 0 && <span className="navcount">{checking}</span>}
          </Link>
        )}
        {canEditDesigns(user.role) && <Link href="/review">Duyệt lướt</Link>}
        {admin && (
          <>
            <span className="sep" />
            <Link href="/admin/users">Người dùng và phân quyền</Link>
            <Link href="/admin/accounts">Seller và acc eBay</Link>
            <Link href="/admin/product-types">Loại phôi</Link>
            {user.role === "ADMIN" && <Link href="/admin/printify">Kết nối Printify</Link>}
          </>
        )}
        <form action={logout}>
          <button type="submit">Đăng xuất</button>
        </form>
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}
