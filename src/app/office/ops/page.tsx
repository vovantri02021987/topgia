import Link from "next/link";
import { Count } from "@/components/ops/Count";
import { LaneInfo } from "@/components/ops/LaneInfo";
import { Move } from "@/components/ops/Move";
import { Receive } from "@/components/ops/Receive";
import { requireUser } from "@/lib/auth";
import { OPS } from "@/lib/ops";
export default async function Page({ searchParams }: { searchParams: Promise<{ do?: string; lane?: string; edit?: string }> }) {
  const u = await requireUser(), q = await searchParams;
  const mine = OPS.filter((o) => u.perms.includes(o.perm));
  const op = mine.find((o) => o.op === q.do)?.op ?? mine[0]?.op;
  const key = `${op}|${q.lane ?? ""}|${q.edit ?? ""}`;
  return (<><h1>Cập nhật vị trí lưu kho</h1>
    <div className="row">{mine.map((o) => <Link key={o.op} prefetch={false} className={"btn" + (o.op === op ? "" : " alt")} href={`/office/ops?do=${o.op}`}>{o.label}</Link>)}</div>
    {!op ? <p className="msg">Vai trò của bạn không có thao tác cập nhật vị trí.</p> : <div className="pda opsbox">
      {op === "count" ? <Count key={key} initial={q.lane} edit={q.edit === "1"} /> : op === "move" ? <Move key={key} initial={q.lane} /> : op === "receive" ? <Receive key={key} initial={q.lane} /> : <LaneInfo key={key} initial={q.lane} />}</div>}</>);
}
