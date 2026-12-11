import "./globals.css";
import { Pwa } from "@/components/Pwa";
import { ThemeToggle } from "@/components/Theme";
import { ScrollTop } from "@/components/ScrollTop";
import { THEME_BOOT } from "@/lib/theme";
export const metadata = { title: "Topgia WMS", description: "Quản lý kho thành phẩm Topgia Củ Chi", applicationName: "Topgia WMS", appleWebApp: { capable: true, title: "Topgia WMS" } };
export const viewport = { width: "device-width", initialScale: 1, themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F5F1EA" }, { media: "(prefers-color-scheme: dark)", color: "#2A2623" }] };
export default function Root({ children }: { children: React.ReactNode }) {
  // Script đặt giao diện chạy trước khi vẽ trang để không nháy màu; suppressHydrationWarning vì nó thêm data-theme vào <html>.
  return <html lang="vi" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} /></head><body><ThemeToggle />{children}<ScrollTop /><Pwa /></body></html>;
}
