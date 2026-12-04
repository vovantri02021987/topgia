import "./globals.css";
export const metadata = { title: "Topgia WMS", description: "Quản lý kho thành phẩm Topgia Củ Chi" };
export const viewport = { width: "device-width", initialScale: 1 };
export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="vi"><body>{children}</body></html>;
}
