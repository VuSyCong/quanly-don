import { ROLE_LABEL } from "@/lib/format";
import type { ReactNode } from "react";
import { allowedAccountIds, requireUser, isAdminLike } from "@/lib/auth";
import { canEditDesigns, canUploadDesigns } from "@/lib/designs";
import { count, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { Sidebar, type NavItem } from "@/components/Sidebar";
import { logout } from "../login/actions";
import { Topbar } from "@/components/Topbar";
import { Toaster } from "@/components/Toast";
import { MobileTabs, type MobileTab } from "@/components/MobileTabs";
import { PullRefresh } from "@/components/PullRefresh";
import { Suspense } from "react";
import { loadAlerts } from "@/lib/alerts";
import { ISSUE_ROLES, issueCounts } from "@/lib/issues";
import { healthCounts } from "@/lib/health";
import { openPingCount } from "@/lib/late";
import { twofaRequired } from "@/lib/twofa";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const admin = isAdminLike(user.role);
  // Admin bắt buộc bật xác minh 2 bước nhưng chưa bật → chỉ được vào trang Tài khoản để bật
  if (admin && !user.totpEnabled && (await twofaRequired(user.role))) {
    const path = (await headers()).get("x-pathname") ?? "";
    if (!path.startsWith("/account")) redirect("/account?bat2fa=1");
  }
  // Số design chờ kiểm tra hiện trên menu để fulfill biết có việc
  const [{ n: checking }] = canEditDesigns(user.role)
    ? await db.select({ n: count() }).from(schema.designs).where(eq(schema.designs.status, "CHECKING"))
    : [{ n: 0 }];

  // Doanh thu đứng đầu (admin, seller), rồi tới Đơn hàng
  const items: NavItem[] = [];
  const seller = user.role === "SELLER";
  const alerts = await loadAlerts(user);
  const urgent = alerts.filter((a) => a.tone !== "blue").reduce((s, a) => s + a.n, 0);
  // Seller: "Việc cần làm" đứng đầu menu và là trang mở đầu
  if (seller) items.push({ href: "/todo", match: "/todo", label: "Việc cần làm", icon: "check", count: urgent });
  if (admin || user.role === "SELLER") items.push({ href: "/dashboard", match: "/dashboard", label: admin ? "Doanh thu" : "Thống kê đơn", icon: "chart" });
  items.push({ href: "/orders", match: "/orders", label: "Đơn hàng", icon: "truck" });
  if (admin || user.role === "SELLER") items.push({ href: "/ads", match: "/ads", label: "Quảng cáo", icon: "megaphone" });
  if (admin || seller) {
    const hc = await healthCounts(await allowedAccountIds(user));
    items.push({ href: "/health", match: "/health", label: "Sức khoẻ acc", icon: "pulse", count: hc.bad });
  }
  if (admin) items.push({ href: "/funds", match: "/funds", label: "Tiền eBay", icon: "wallet" });
  if (admin || user.role === "FULFILL") {
    const pc = await openPingCount(await allowedAccountIds(user));
    items.push({ href: "/late", match: "/late", label: "Đơn chậm tracking", icon: "clock", count: pc });
  }
  if (ISSUE_ROLES.includes(user.role)) {
    const ic = await issueCounts(user);
    items.push({ href: "/issues", match: "/issues", label: "Hỗ trợ khách", icon: "lifebuoy", count: ic.mine });
  }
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
      // 5 trang kết nối gộp thành 1 mục, chuyển qua lại bằng tab đầu trang
      const { CONNS, anyConnError } = await import("@/lib/connhealth");
      items.push({
        href: "/admin/printify",
        match: CONNS.map((c) => c.href),
        label: "Kết nối",
        icon: "plug",
        alert: await anyConnError().catch(() => false),
      });
      const backupWarn = await (await import("@/lib/backup")).backupAlert().catch(() => null);
      // Sao lưu lỗi: chỉ báo bằng chấm đỏ trên menu; chi tiết xem trong trang Sao lưu
      items.push({ href: "/admin/backup", match: "/admin/backup", label: "Sao lưu", icon: "database", alert: !!backupWarn });
    }
  }

  // Thanh menu dưới cùng trên điện thoại: Tổng quan · Đơn · Design · Báo (seller: Việc)
  const mtabs: MobileTab[] = [];
  if (admin || user.role === "SELLER") mtabs.push({ href: "/dashboard", match: ["/dashboard"], label: "Tổng quan", icon: "home" });
  mtabs.push({ href: "/orders", match: ["/orders"], label: "Đơn", icon: "truck" });
  if (canEditDesigns(user.role)) mtabs.push({ href: "/review?mode=design", match: ["/review", "/designs"], label: "Design", icon: "image", count: checking });
  else if (canUploadDesigns(user.role)) mtabs.push({ href: "/designs", match: ["/designs"], label: "Design", icon: "image" });
  if (seller) mtabs.push({ href: "/todo", match: ["/todo", "/alerts", "/issues"], label: "Việc", icon: "check", count: urgent });
  else mtabs.push({ href: "/alerts", match: ["/alerts"], label: "Báo", icon: "bell", count: urgent });
  // Cảnh báo ổ đĩa gần đầy cho admin
  const disk = admin ? await (await import("@/lib/filecache")).diskUsage() : null;

  return (
    <div className="shell">
      <Sidebar items={items} who={`${ROLE_LABEL[user.role]} · ${user.name}`} admin={admin} logoutAction={logout} />
      <div className="navscrim" aria-hidden="true" />
      <div className="content">
      <Topbar name={user.name} role={ROLE_LABEL[user.role]} alerts={alerts} logoutAction={logout} twofa={user.totpEnabled} />
      <main className="main">
        {disk && disk.pct >= 80 && (
          <div className="notice bad">
            Ổ đĩa server đã dùng {disk.pct}%. Cần nâng gói Lightsail hoặc dọn bớt file, đầy ổ web sẽ ngừng chạy.
          </div>
        )}
        {children}
      </main>
      </div>
      <Toaster />
      <Suspense fallback={null}>
        <MobileTabs tabs={mtabs} />
      </Suspense>
      <PullRefresh />
    </div>
  );
}
