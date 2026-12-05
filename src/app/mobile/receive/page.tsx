import { Receive } from "@/components/ops/Receive";
export default async function Page({ searchParams }: { searchParams: Promise<{ lane?: string; edit?: string }> }) {
  const q = await searchParams;
  return <Receive key={(q.lane ?? "") + (q.edit ?? "")} initial={q.lane} />;
}
