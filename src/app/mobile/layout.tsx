import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { cookies } from "next/headers";
import { Mark } from "@/components/Logo";
import { Nav } from "@/components/Nav";
import { InstallApp } from "@/components/Pwa";
import { Logout } from "@/components/ui";
import { WhProvider, WhSelect } from "@/components/Wh";
import { asWh } from "@/lib/const";
import { OPS } from "@/lib/ops";
export const dynamic = "force-dynamic";
export default async function Mobile({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const wh = asWh((await cookies()).get("wh")?.value);
  return (<WhProvider initial={wh}><header><div className="row" style={{ margin: 0 }}><span className="brand"><Mark size={26} /><b>PDA</b></span><WhSelect /></div><div className="row" style={{ margin: 0 }}><span className="m">{u.name}</span>{u.perms.includes("map.view") && u.role !== "STAFF" && <Link href="/office">Văn phòng</Link>}<Logout /></div></header>
    <div className="pda"><div className="tabs"><Nav items={[...(u.perms.includes("map.view") ? [["/mobile/map", "Sơ đồ"] as [string, string], ["/mobile/pl", "Vận hành PL"] as [string, string]] : []), ...OPS.filter((o) => u.perms.includes(o.perm)).map((o) => ["/mobile/" + o.op, o.label] as [string, string]), ...(u.perms.includes("shift.view") ? [["/mobile/chot-ca", "Chốt ca"] as [string, string]] : []), ...(u.perms.includes("plan.view") ? [["/mobile/ke-hoach", "Kế hoạch ca"] as [string, string]] : [])]} /></div>{children}<InstallApp /></div></WhProvider>);
}
