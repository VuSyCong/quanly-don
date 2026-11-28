import "./globals.css";
import type { ReactNode } from "react";

export const metadata = { title: "Quản lý đơn eBay" };
// Mọi trang đều đọc dữ liệu mới nhất từ cơ sở dữ liệu
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
