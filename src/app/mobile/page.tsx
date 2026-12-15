import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { OPS } from "@/lib/ops";
export const dynamic = "force-dynamic";
/** Điểm vào của ứng dụng đã cài trên điện thoại / PDA. */
export default async function MobileHome() {
  const u = await requireUser();
  if (u.role === "STAFF") redirect("/mobile/count");
  if (u.perms.includes("map.view")) redirect("/mobile/map");
  if (u.perms.includes("plan.view")) redirect("/mobile/ke-hoach");
  const first = OPS.find((o) => u.perms.includes(o.perm));
  redirect(first ? "/mobile/" + first.op : "/office");
}
