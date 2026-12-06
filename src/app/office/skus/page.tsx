import { requireUser } from "@/lib/auth";
import { Skus } from "./Skus";
export default async function Page() {
  const u = await requireUser();
  return <Skus canImport={u.perms.includes("sku.manage")} canAssign={u.perms.includes("slot.assign")} />;
}
