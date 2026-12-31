import type { BattleRound, BattleSide } from "./battle-types";
import type { UnifiedInventoryItem } from "./unified-inventory";
export const reactions = {
  pass: "什么都不干",
  run: "逃跑",
  counter: "对轰",
  block: "防御",
  protect: "保护身旁",
};
export function formationSlots(n: number, fighters?: readonly Pick<Seat, "side">[]) {
  if(n===9 && fighters?.length===9 && fighters[0].side==="left" && fighters.slice(1).every(f=>f.side==="right"))
    return ["s","n-left","w1","e1","w2","e2","nw","n-right","ne"];
  if (!Number.isInteger(n) || n < 2 || n > 8) throw Error("战阵限二至八人");
  const slots = [n >= 8 ? "sw" : "s", n >= 7 ? "nw" : "n", "w1", "e1", "w2", "e2", "ne", "se"].slice(0, n);
  // 下方首位始终和另一方首位对峙，同行者从翼侧排开。只交换坐标，不重排角色。
  const opposite = fighters?.findIndex((f) => f.side !== fighters[0].side) ?? 1;
  if (opposite > 1) [slots[1], slots[opposite]] = [slots[opposite], slots[1]];
  return slots;
}
export type Seat = {
  conditions?: import("./combat-traits").Condition[];
  id: string;
  name: string;
  side: BattleSide;
  hp: number;
  max: number;
  qi?: number;
  maxQi?: number;
  masked: boolean;
  out?: boolean;
  guard?: boolean;
  probes?: number;
};
export type FieldView = {
  gate?: boolean;
  hasSettlement?: boolean;
  aftermath?: { id:string; name:string; winner:string; mine:boolean }[];
  stock?: boolean;
  id: string;
  sessionId: string;
  backdrop?: string;
  revision: number;
  venue: "arena" | "street" | "spar";
  place: string;
  clock: string;
  night: boolean;
  fighters: (Seat & { portrait: string })[];
  queue: string[];
  me?: string;
  pending?: { actor: string; target: string; move: string; original?:string; intent?:string; fx?:string };
  offer?:string;
  dialogue?:{id:string;name:string;words:string}[];
  spent: { say?: boolean; bag?: boolean };
  skills: string[];
  footwork?: string[];
  blockedSkills?: Record<string, string>;
  aliases: Record<string, string>;
  bag: UnifiedInventoryItem[];
  ground: string[];
  notice?: { id: string; text: string }[];
  rounds: BattleRound[];
  result?: string;
};
