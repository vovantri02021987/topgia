export const WH = "8000";
export const ROLES = { ADMIN: "Quản trị", KEEPER: "Thủ kho", LEAD: "Tổ trưởng", DATA: "Nhân viên data", QC: "QC", STAFF: "Nhân viên kho" } as const;
export type Role = keyof typeof ROLES;
