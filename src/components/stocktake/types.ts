export type Sum = { lanes: number; todo: number; recount: number; pending: number; done: number; diff: number; opening: number; checked: number; matched: number };
export const accuracy = (s: Sum) => (s.checked ? `${((s.matched / s.checked) * 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%` : "–");
export type Line = { depth: number; sku: string; name: string; lot: string; system: number; count: number };
export type LaneRow = { lane: string; rack: string; zone: string; assigneeId: number | null; assignee: string | null; state: "TODO" | "RECOUNT" | "PENDING" | "DONE"; diff: boolean | null; opening: boolean; rounds: number; countId: number | null; docNo: string | null; byId: number | null; by: string | null; at: string | null; decider: string | null; note: string | null; lines: Line[] | null };
export const STATE = { TODO: "Chưa đếm", RECOUNT: "Cần đếm lại", PENDING: "Chờ duyệt", DONE: "Đã duyệt" } as const;
export const result = (r: LaneRow) => (r.diff === null || r.state === "RECOUNT" ? "" : r.opening ? "Đầu kỳ" : r.diff ? "Lệch" : "Khớp");
