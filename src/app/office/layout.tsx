import { requireUser } from "@/lib/auth";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { asWh, ROLES } from "@/lib/const";
import { WhProvider, WhScope, WhSelect } from "@/components/Wh";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { Nav } from "@/components/Nav";
import { Logout } from "@/components/ui";
export const dynamic = "force-dynamic";
const MENU: [string, string, string][] = [
  ["/office", "Tổng quan", "map.view"], ["/office/map", "Sơ đồ kho", "map.view"], ["/office/ops", "Cập nhật vị trí", "map.view"], ["/office/skus", "Mã hàng", "sku.view"],
  ["/office/labels", "Tem ô", "label.print"], ["/office/stocktake", "Đợt kiểm kê", "count.view"], ["/office/count", "Duyệt kiểm đếm", "count.view"], ["/office/stock", "Tồn kho", "stock.view"], ["/office/moves", "Thẻ kho", "stock.view"],
  ["/mobile/count", "Màn hình PDA", "count.submit"], ["/office/users", "Tài khoản", "user.manage"], ["/office/audit", "Nhật ký", "audit.view"],
];
export default async function Office({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  // Nhân viên kho chỉ làm việc trên màn hình PDA, kể cả khi gõ thẳng địa chỉ văn phòng.
  if (u.role === "STAFF") redirect("/mobile");
  const wh = asWh((await cookies()).get("wh")?.value);
  return (<WhProvider initial={wh}>
    <header className="office"><div className="row" style={{ margin: 0 }}><Link href="/office" className="brand"><Logo size={30} /><small>WMS</small></Link><WhSelect /></div><Nav items={MENU.filter((m) => u.perms.includes(m[2])).map((m) => [m[0], m[1]])} />
      <div className="row who" style={{ margin: 0 }}><span className="m">{u.name} · {ROLES[u.role]}</span><Logout /></div></header>
    <main><WhScope>{children}</WhScope></main>
  </WhProvider>);
}
