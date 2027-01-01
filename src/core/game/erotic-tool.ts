/**
 * erotic-tool.ts —— 情趣器具单一真源（收口到黑市小概率刷新）
 *
 * 斯瑞定：假阳具、肛塞、拉珠等情趣道具不再随手可得，
 * 必须前往黑市、且按轮次小概率刷新才会出现；状态栏「此刻状态」也不直接挂这类标签。
 *
 * 纯函数、零 IO：判定 + 确定性刷新，供状态栏 / 黑市下发 / 快捷佩戴守卫共用。
 */

/** 情趣器具名判定（命中即视为情趣道具，需走黑市小概率刷新） */
const EROTIC_TOOL_RE = /假阳具|自慰棒|阳具|肛塞|拉珠|玉塞|后穴塞|跳蛋|按摩棒|成人玩具|情趣/;

export function isEroticTool(name: unknown): boolean {
  return EROTIC_TOOL_RE.test(String(name || "").trim());
}

/** 黑市本轮刷出情趣器具的默认概率（小概率） */
export const EROTIC_DROP_CHANCE = 0.18;

export interface EroticDropGood {
  id: string;
  name: string;
  price: number;
  heat: number;
  tag: string;
  note: string;
}

/** 黑市小概率刷新的情趣器具池（与旧 EROTIC_GOODS / BLACK_GOODS 情趣条目同源，改为非确定性常驻） */
export const EROTIC_DROP_POOL: ReadonlyArray<EroticDropGood> = Object.freeze([
  { id: "ed_dildo", name: "温润玉雕假阳具", price: 210, heat: 3, tag: "闺房器具", note: "黑市偶得，温润仿真，可于妆阁佩戴" },
  { id: "ed_obsidian_plug", name: "紫晶水滴肛塞", price: 68, heat: 2, tag: "后穴器具", note: "黑市偶得，光滑锥形带底座，可在暗牢/妆阁塞入" },
  { id: "ed_black_diamond_plug", name: "黑钻金属肛塞", price: 96, heat: 2, tag: "后穴器具", note: "黑市偶得，冰凉沉手，可在暗牢/妆阁塞入" },
  { id: "ed_jade_plug", name: "羊脂玉塞", price: 60, heat: 2, tag: "闺房器具", note: "黑市偶得，妆阁「体内物」直用，行动间始终有感" },
  { id: "ed_anal_beads", name: "黑曜渐变拉珠", price: 75, heat: 2, tag: "多节器具", note: "黑市偶得，共 5 节，可逐节塞入/拔出" },
  { id: "ed_vibrator", name: "自慰棒", price: 120, heat: 2, tag: "闺房器具", note: "黑市偶得，妆阁可用，随身起见" },
]);

/** FNV-1a 32 位哈希，输出 [0,1)，保证同 session+round 确定性 */
function unitHash(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

/**
 * 黑市本轮是否刷出一件情趣器具。
 * - 同一 sessionId + round 结果稳定（刷新页面不抖）
 * - round 推进即重新掷骰 → 小概率刷新
 * - chance=0 永不刷出、chance=1 必刷出
 */
export function blackMarketEroticDrop(input: {
  sessionId: string;
  round: number;
  chance?: number;
}): EroticDropGood | null {
  const chance = input.chance ?? EROTIC_DROP_CHANCE;
  const sid = String(input.sessionId || "");
  const round = Math.max(0, Math.trunc(Number(input.round) || 0));
  const gate = unitHash(`erotic:gate:${sid}:${round}`);
  if (!(gate < chance)) return null;
  const pick = unitHash(`erotic:pick:${sid}:${round}`);
  const idx = Math.min(EROTIC_DROP_POOL.length - 1, Math.floor(pick * EROTIC_DROP_POOL.length));
  return EROTIC_DROP_POOL[idx];
}
