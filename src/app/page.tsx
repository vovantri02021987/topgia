import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
export const dynamic = "force-dynamic";
export default async function Home() { const u = await requireUser(); redirect(u.role === "STAFF" ? "/mobile/count" : u.role === "PLAN" ? "/office/ke-hoach" : "/office"); }
