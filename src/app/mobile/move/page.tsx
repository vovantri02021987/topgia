import { Move } from "@/components/ops/Move";
export default async function Page({ searchParams }: { searchParams: Promise<{ lane?: string; edit?: string }> }) {
  const q = await searchParams;
  return <Move key={(q.lane ?? "") + (q.edit ?? "")} initial={q.lane} />;
}
