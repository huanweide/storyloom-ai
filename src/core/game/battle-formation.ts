import type { BattleRound, BattleSide } from "./battle-types";
import type { UnifiedInventoryItem } from "./unified-inventory";
// 旧档只标作消耗品的普通物件可以取用，不猜测药效，不碰装备与任务物品。
export function plainConsumable(i:{name?:string;rawCategory?:string;category?:string;craft?:unknown;usable?:unknown;equipped?:boolean;effect?:unknown}) {
  return (i.rawCategory ?? i.category)==="consumable" && !i.craft && !i.usable && !i.equipped && !i.effect &&
    !/药|丹|毒|暗器|秘籍|medicine|potion/.test(i.name||"");
}

export type BattleStance = "feint" | "steady" | "heavy";
export const stances: Record<BattleStance, { label: string; cue: string }> = {
  feint: { label: "虚招", cue: "虚实难测" },
  steady: { label: "稳打", cue: "直逼中门" },
  heavy: { label: "重击", cue: "来势沉猛" },
};
export const reactions = {
  pass: "什么都不干",
  run: "逃跑",
  counter: "对轰",
  block: "防御",
  protect: "保护身旁",
  /** 闪身（2027-01-02 四轮）：侧身让开来招，判定见 battle-dodge */
  dodge: "闪身",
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
  /** 覆面实物仍在脸上。认出身份后也可能仍戴着。 */
  covered?: boolean;
  out?: boolean;
  guard?: boolean;
  readyFootwork?: string;
  readyWard?: string;
  probes?: number;
  /** 战势/连势层数（0-2） */
  momentum?: number;
  /** 破绽状态（0 或 1），下一击吃重手 */
  exposed?: number;
};
export type FieldView = {
  entrances?:{id:string;name:string;line:string;from:"sky"|"left"|"right";portrait?:string}[];
  displaced?:boolean;
  crowd?:{id:string;name:string}[];
  parley?:{line:string;agreed:string[]};
  hasMask?:boolean;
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
  pending?: {
    actor: string;
    target: string;
    move: string;
    original?: string;
    intent?: string;
    fx?: string;
    stance?: BattleStance;
  };
  offer?:string;
  dialogue?:{id:string;name:string;words:string}[];
  /** 仅本人可编辑的必杀。战录只可从当招得知对手已经亮出的内容。 */
  ultimates?: Record<string, {
    line: string;
    art?: string;
    drafted?: boolean;
    signature?: import("./battle-signature").Signature;
    /** 该换招了：新学成的必杀（登堂且劲道不低于旧必杀），阵前自动请角色重拟一句 */
    swapTo?: string;
  }>;
  spent: { say?: boolean; bag?: boolean };
  skills: string[];
  guardArts?:string[];
  footwork?: string[];
  blockedSkills?: Record<string, string>;
  aliases: Record<string, string>;
  bag: UnifiedInventoryItem[];
  ground: string[];
  notice?: { id: string; text: string }[];
  rounds: BattleRound[];
  result?: string;
};

// 旧版快照可能携带全场宣言。没有可靠的本人席位就不返回任何预设。
export function ownUltimate(field: Pick<FieldView, "fighters" | "me" | "ultimates">): NonNullable<FieldView["ultimates"]> {
  const name = field.me && field.fighters?.find(p => p.id === field.me)?.name;
  const entries = field.ultimates;
  return name && entries && Object.hasOwn(entries, name) ? { [name]: entries[name] } : {};
}

// 把旧本事面板与新定招一并投影，防止能力刷新绕过人物卡。原卡仍供本人出招。
function privateTitles(panel:unknown,profile:unknown):string[]{
  const old=panel as {ultimate?:{name?:string}} | undefined;
  const own=profile as {art?:string;title?:string;signature?:{title?:string}} | undefined;
  return [old?.ultimate?.name,own?.title,own?.signature?.title].filter((t):t is string=>typeof t==="string" && !!t.trim() && t!==own?.art);
}
export function visiblePower<T>(panel:T, profile?:unknown):T {
  if(!panel || typeof panel!=="object")return panel;
  const titles=privateTitles(panel,profile);
  const out={...panel,ultimate:null} as Record<string,unknown>;
  if(!titles.length)return out as T;
  if(Array.isArray(out.arts))out.arts=out.arts.filter(row=>!titles.includes(row?.name));
  // 概述和成长记要有时复述招名。在可见副本里处理，不回写角色。
  function mask(value:unknown):unknown {
    if(typeof value==="string")return titles.reduce((s,t)=>s.replaceAll(t,"一式武学"),value);
    if(!value || typeof value!=="object")return value;
    if(Array.isArray(value))return value.map(mask);
    return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,mask(item)]));
  }
  return mask(out) as T;
}
// 查询和保存角色时都只投影副本，不能从非本人卡片上预读必杀。
export function visibleFighterCard<T extends object>(card: T, name: string, viewer: string): T {
  // 约书的知情范围由约定簿校验，包括切换视角后的本人。
  if (name === viewer && !!viewer) {
    if(!Object.hasOwn(card,"captiveOaths"))return card;
    const self={...card};delete (self as Record<string,unknown>).captiveOaths;
    return self;
  }
  const out: T & { ultimate?: unknown; ultimateLine?: unknown } = { ...card };
  const projected=out as Record<string,unknown>;
  const titles=privateTitles(projected.powerPanel,out.ultimate);
  if(titles.length){
    for(const key of ["abilities","moves"]){
      const names=projected[key];
      if(Array.isArray(names))projected[key]=names.filter(n=>!titles.includes(n));
    }
    const study=projected.study as {lessons?:{name:string}[]}|undefined;
    if(Array.isArray(study?.lessons))projected.study={...study,lessons:study.lessons.filter(row=>!titles.includes(row?.name))};
  }
  if(projected.powerPanel)projected.powerPanel=visiblePower(projected.powerPanel,out.ultimate);
  delete out.ultimate;
  delete out.ultimateLine;
  delete projected.marketMask;
  delete projected.maskPurchase;
  delete projected.oathOpinions;
  delete projected.captiveOaths;
  return out;
}
