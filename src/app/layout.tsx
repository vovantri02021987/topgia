import "./globals.css";
import { Pwa } from "@/components/Pwa";
export const metadata = { title: "Topgia WMS", description: "Quản lý kho thành phẩm Topgia Củ Chi", applicationName: "Topgia WMS", appleWebApp: { capable: true, title: "Topgia WMS" } };
export const viewport = { width: "device-width", initialScale: 1, themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F5F1EA" }, { media: "(prefers-color-scheme: dark)", color: "#2A2623" }] };
export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="vi"><body>{children}<Pwa /></body></html>;
}
