import { LaneInfo } from "@/components/ops/LaneInfo";
export default async function Page({ searchParams }: { searchParams: Promise<{ lane?: string; edit?: string }> }) {
  const q = await searchParams;
  return <LaneInfo key={(q.lane ?? "") + (q.edit ?? "")} initial={q.lane} />;
}
