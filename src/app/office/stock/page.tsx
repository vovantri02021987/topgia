import { requireUser } from "@/lib/auth";
import Stock from "./Stock";
export default async function Page() {
  const u = await requireUser();
  return <Stock canManage={u.perms.includes("sku.manage")} />;
}
