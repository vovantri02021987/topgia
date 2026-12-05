import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { cookies } from "next/headers";
import { Logout } from "@/components/ui";
import { WhProvider, WhSelect } from "@/components/Wh";
import { asWh } from "@/lib/const";
export const dynamic = "force-dynamic";
export default async function Mobile({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const wh = asWh((await cookies()).get("wh")?.value);
  return (<WhProvider initial={wh}><header><div className="row" style={{ margin: 0 }}><b>Đếm tồn</b><WhSelect /></div><div className="row" style={{ margin: 0 }}><span className="m">{u.name}</span>{u.perms.includes("map.view") && u.role !== "STAFF" && <Link href="/office">Văn phòng</Link>}<Logout /></div></header><div className="pda">{children}</div></WhProvider>);
}
