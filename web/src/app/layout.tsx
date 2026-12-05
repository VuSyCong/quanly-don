import "./globals.css";
import type { ReactNode } from "react";

import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: { default: "EcomOps", template: "%s · EcomOps" },
  description: "E-Commerce Operations Support",
  applicationName: "EcomOps",
  // Thêm vào màn hình chính trên iPhone: mở toàn màn hình như app
  appleWebApp: { capable: true, title: "EcomOps", statusBarStyle: "default" },
  icons: { icon: [{ url: "/favicon-32.png", sizes: "32x32" }], apple: "/apple-touch-icon.png" },
  formatDetection: { telephone: false },
};
// viewport-fit=cover: chừa chỗ tai thỏ / thanh vuốt của iPhone bằng env(safe-area-inset-*)
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#14161b" },
  ],
};
// Mọi trang đều đọc dữ liệu mới nhất từ cơ sở dữ liệu
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@600;700&display=swap" rel="stylesheet" />
        {/* Áp chế độ tối / mật độ bảng trước khi vẽ trang để không bị nháy */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var d=document.documentElement;var t=localStorage.getItem("qld-theme");if(t==="dark")d.classList.add("dark");if(localStorage.getItem("qld-nav-pinned")==="1")d.classList.add("nav-pinned")}catch(e){}`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
