import { Count } from "@/components/ops/Count";
export default async function Page({ searchParams }: { searchParams: Promise<{ lane?: string; edit?: string }> }) {
  const q = await searchParams;
  return <Count key={(q.lane ?? "") + (q.edit ?? "")} initial={q.lane} edit={q.edit === "1"} />;
}
