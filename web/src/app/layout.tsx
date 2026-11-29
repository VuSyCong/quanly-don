import "./globals.css";
import type { ReactNode } from "react";

export const metadata = { title: { default: "EcomOps", template: "%s · EcomOps" }, description: "E-Commerce Operations Support" };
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
            __html: `try{var d=document.documentElement;var t=localStorage.getItem("qld-theme");if(t==="dark")d.classList.add("dark");if(localStorage.getItem("qld-density")==="roomy")d.classList.add("roomy");if(localStorage.getItem("qld-nav-pinned")==="1")d.classList.add("nav-pinned")}catch(e){}`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
