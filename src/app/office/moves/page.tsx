import { Moves } from "./Moves";
export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  return <Moves key={q ?? ""} initial={q ?? ""} />;
}
