import type { MetadataRoute } from "next";
/** Khai báo cài lên màn hình chính điện thoại / PDA. Mở vào màn hình PDA, toàn màn hình. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", name: "Topgia WMS · Kho Củ Chi", short_name: "Topgia WMS", description: "Quản lý kho thành phẩm Topgia Củ Chi", lang: "vi",
    start_url: "/mobile", scope: "/", display: "standalone", background_color: "#F5F1EA", theme_color: "#F5F1EA",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
