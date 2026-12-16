/**
 * 「此地人物」单一口径（2026-12-16 用户令）
 *
 * 用户指出两处错：
 *   ① 此地人物列表点了没指向、端到端断链；
 *   ② 列表里出现「终前」「从那封信」——它们不在场，也不是人。
 *
 * 根因是侧栏过去渲染 `hotspotNames`（项目全部角色卡名），
 * 而「在场」的真源是 `scene.present`（最近正文出现过的名字，见 core/game/scene.ts）。
 *
 * 这里的唯一职责：把「在场名单」收敛成一份可展示的此地人物——
 *   · 只认在场（presentNames），不拿全部角色卡冒充；
 *   · 过人名闸门静态地板，挡掉切分碎片；
 *   · 排除玩家自己；去重、保序（在场顺序本身是信息）。
 *
 * 纯函数，零 IO、零 LLM，可单测。
 */
import { isClearlyNotName } from "./name-admission";

export interface HerePeopleInput {
  /** 真正在场的人（loadScene().present） */
  presentNames?: string[];
  /** 角色卡名（保留参数，供将来排序/标注；当前不作为名单来源） */
  hotspotNames?: string[];
  /** 玩家自己，不出现在「此地人物」里 */
  playAsName?: string;
}

/**
 * 此地人物 = 在场名单 ∩ 人名闸门 − 玩家自己。
 * present 为空就返回空——「此刻身边没人」是诚实答案，不能拿名册顶替。
 */
export function deriveHerePeople(input: HerePeopleInput): string[] {
  const playAs = (input.playAsName || "").trim();
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of input.presentNames || []) {
    const name = String(raw || "").trim();
    if (!name || seen.has(name)) continue;
    if (name === playAs) continue;
    if (isClearlyNotName(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}
