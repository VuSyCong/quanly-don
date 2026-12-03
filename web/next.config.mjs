/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: ["exceljs"],
  // Ảnh chụp lỗi gửi kèm lý do "Không đạt" (tối đa 5 ảnh)
  experimental: { serverActions: { bodySizeLimit: "15mb" } },
};
export default nextConfig;
