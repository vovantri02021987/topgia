import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { Logout } from "@/components/ui";
export const dynamic = "force-dynamic";
export default async function Mobile({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  return (<><header><b>Đếm tồn · Kho 8000</b><div className="row" style={{ margin: 0 }}><span className="m">{u.name}</span>{u.perms.includes("map.view") && u.role !== "STAFF" && <Link href="/office">Văn phòng</Link>}<Logout /></div></header><div className="pda">{children}</div></>);
}
