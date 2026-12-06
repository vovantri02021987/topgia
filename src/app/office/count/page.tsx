import { requireUser } from "@/lib/auth";
import { Counts } from "./Counts";
export default async function Page() {
  const u = await requireUser();
  return <Counts canApprove={u.perms.includes("count.approve")} />;
}
