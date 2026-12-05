export type Kind = "wall" | "door" | "door-in" | "door-out" | "aisle" | "staging" | "conveyor" | "column" | "return" | "area";
export type Mark = [kind: Kind, label: string, x: number, y: number, w: number, h: number];
export type Arrow = [x: number, y: number, deg: number];
