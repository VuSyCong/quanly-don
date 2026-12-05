import type { MetadataRoute } from "next";

/** Cài web thành app trên điện thoại: biểu tượng riêng, mở toàn màn hình. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "EcomOps",
    short_name: "EcomOps",
    description: "Quản lý đơn eBay, design và đi đơn",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f5f6f8",
    theme_color: "#2457d6",
    lang: "vi",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
