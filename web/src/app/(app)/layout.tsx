import Link from "next/link";
import type { ReactNode } from "react";
import { requireUser, isAdminLike } from "@/lib/auth";
import { canEditDesigns } from "@/lib/designs";
import { logout } from "../login/actions";

const ROLE_LABEL = { ADMIN: "Admin", SUBADMIN: "Admin phụ", SELLER: "Seller", FULFILL: "Fulfill" } as const;

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const admin = isAdminLike(user.role);
  return (
    <div className="shell">
      <nav className={`nav ${admin ? "admin" : ""}`} aria-label="Menu chính">
        <span className="brand">Quản lý đơn eBay</span>
        <span className="who">
          {ROLE_LABEL[user.role]} · {user.name}
        </span>
        <Link href="/orders">Đơn hàng</Link>
        {canEditDesigns(user.role) && <Link href="/designs">Thư viện design</Link>}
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
