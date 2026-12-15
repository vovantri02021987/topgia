import { requireUser } from "@/lib/auth";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { asWh, ROLES } from "@/lib/const";
import { WhProvider, WhScope, WhSelect } from "@/components/Wh";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { GroupNav } from "@/components/Nav";
import { Logout } from "@/components/ui";
export const dynamic = "force-dynamic";
// Mỗi thẻ thuộc một trong 4 nhóm chính; thứ tự trong nhóm là thứ tự hiện ra.
const GROUPS: { name: string; items: [string, string, string][] }[] = [
  { name: "Tổng quan", items: [["/office", "Tổng quan", "map.view"], ["/office/map", "Sơ đồ kho", "map.view"]] },
  { name: "Vận hành", items: [["/office/ops", "Cập nhật vị trí", "map.view"], ["/office/pl", "Vận hành khu PL", "map.view"], ["/office/chot-ca", "Chốt ca TMĐT", "shift.view"], ["/office/ke-hoach", "Kế hoạch SX", "plan.view"], ["/office/stocktake", "Đợt kiểm kê", "count.view"], ["/office/count", "Duyệt kiểm đếm", "count.view"], ["/mobile/count", "Màn hình PDA", "count.submit"]] },
  { name: "Dữ liệu", items: [["/office/stock", "Tồn kho", "stock.view"], ["/office/moves", "Thẻ kho", "stock.view"], ["/office/labels", "Tem đầu hàng", "label.print"], ["/office/skus", "Mã hàng", "sku.view"]] },
  { name: "Cài đặt", items: [["/office/users", "Tài khoản", "user.manage"], ["/office/audit", "Nhật ký", "audit.view"]] },
];
export default async function Office({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  // Nhân viên kho chỉ làm việc trên màn hình PDA, kể cả khi gõ thẳng địa chỉ văn phòng.
  if (u.role === "STAFF") redirect("/mobile");
  const wh = asWh((await cookies()).get("wh")?.value);
  return (<WhProvider initial={wh}>
    <header className="office"><div className="row" style={{ margin: 0 }}><Link href="/office" className="brand"><Logo size={30} /><small>WMS</small></Link><WhSelect /></div><GroupNav groups={GROUPS.map((g) => ({ name: g.name, items: g.items.filter((m) => u.perms.includes(m[2])).map((m) => [m[0], m[1]] as [string, string]) })).filter((g) => g.items.length)} />
      <div className="row who" style={{ margin: 0 }}><span className="m">{u.name} · {ROLES[u.role]}</span><Logout /></div></header>
    <main><WhScope>{children}</WhScope></main>
  </WhProvider>);
}
