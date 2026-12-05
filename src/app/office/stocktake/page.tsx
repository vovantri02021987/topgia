import { Stocktake } from "@/components/stocktake/Detail";
import { Stocktakes } from "@/components/stocktake/List";
export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const id = Number((await searchParams).id);
  return Number.isInteger(id) && id > 0 ? <Stocktake key={id} id={id} /> : <Stocktakes />;
}
