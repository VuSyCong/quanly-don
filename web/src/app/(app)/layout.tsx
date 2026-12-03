import { ROLE_LABEL } from "@/lib/format";
import type { ReactNode } from "react";
import { requireUser, isAdminLike } from "@/lib/auth";
import { canEditDesigns, canUploadDesigns } from "@/lib/designs";
import { count, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { Sidebar, type NavItem } from "@/components/Sidebar";
import { logout } from "../login/actions";
import { Topbar } from "@/components/Topbar";
import { Toaster } from "@/components/Toast";
import { loadAlerts } from "@/lib/alerts";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const admin = isAdminLike(user.role);
  // Số design chờ kiểm tra hiện trên menu để fulfill biết có việc
  const [{ n: checking }] = canEditDesigns(user.role)
    ? await db.select({ n: count() }).from(schema.designs).where(eq(schema.designs.status, "CHECKING"))
    : [{ n: 0 }];

  // Doanh thu đứng đầu (admin, seller), rồi tới Đơn hàng
  const items: NavItem[] = [];
  if (admin || user.role === "SELLER") items.push({ href: "/dashboard", match: "/dashboard", label: admin ? "Doanh thu" : "Thống kê đơn", icon: "chart" });
  items.push({ href: "/orders", match: "/orders", label: "Đơn hàng", icon: "truck" });
  if (admin || user.role === "SELLER") items.push({ href: "/ads", match: "/ads", label: "Quảng cáo", icon: "megaphone" });
  if (canUploadDesigns(user.role))
    items.push({ href: checking ? "/designs?tab=CHECKING" : "/designs", match: "/designs", label: "Thư viện design", icon: "image", count: checking });
  if (canEditDesigns(user.role)) items.push({ href: "/review", match: "/review", label: "Duyệt lướt", icon: "bolt" });
  if (admin) {
    items.push(
      { href: "/admin/users", match: "/admin/users", label: "Người dùng và phân quyền", icon: "users", groupStart: true },
      { href: "/admin/accounts", match: "/admin/accounts", label: "Seller và acc eBay", icon: "store" },
      { href: "/admin/product-types", match: "/admin/product-types", label: "Loại phôi", icon: "shirt" },
    );
    if (user.role === "ADMIN") {
      items.push({ href: "/admin/printify", match: "/admin/printify", label: "Kết nối Printify", icon: "plug" });
      items.push({ href: "/admin/mango", match: "/admin/mango", label: "Kết nối Mango", icon: "box" });
      items.push({ href: "/admin/merchize", match: "/admin/merchize", label: "Kết nối Merchize", icon: "box" });
      items.push({ href: "/admin/a2k", match: "/admin/a2k", label: "Kết nối A2K", icon: "box" });
      items.push({ href: "/admin/pinkdesign", match: "/admin/pinkdesign", label: "Kết nối PinkDesign", icon: "brush" });
      items.push({ href: "/admin/backup", match: "/admin/backup", label: "Sao lưu", icon: "database" });
    }
  }

  const alerts = await loadAlerts(user);
  // Cảnh báo ổ đĩa gần đầy cho admin
  const disk = admin ? await (await import("@/lib/filecache")).diskUsage() : null;
  // Sao lưu lỗi / lâu chưa chạy được → báo admin
  const backupWarn = user.role === "ADMIN" ? await (await import("@/lib/backup")).backupAlert().catch(() => null) : null;

  return (
    <div className="shell">
      <Sidebar items={items} who={`${ROLE_LABEL[user.role]} · ${user.name}`} admin={admin} logoutAction={logout} />
      <div className="navscrim" aria-hidden="true" />
      <div className="content">
      <Topbar name={user.name} role={ROLE_LABEL[user.role]} alerts={alerts} logoutAction={logout} />
      <main className="main">
        {disk && disk.pct >= 80 && (
          <div className="notice bad">
            Ổ đĩa server đã dùng {disk.pct}%. Cần nâng gói Lightsail hoặc dọn bớt file, đầy ổ web sẽ ngừng chạy.
          </div>
        )}
        {backupWarn && <div className="notice bad">{backupWarn}</div>}
        {children}
      </main>
      </div>
      <Toaster />
    </div>
  );
}
