/**
 * evolution-llm.ts —— NPC 功法进阶的 LLM 构思层（2026-12-31 第四批用户令）
 *
 * 用户原话拆解：「NPC自我升级可以自己写LLM，比如NPC自我构思自己的功法，
 * 降龙十八掌刚猛正面，若是加以辅助升级：加入递进累加效果，描述中增加+战斗效果联动」
 *
 * 三层，前两层是纯函数（判据纪律：本层无 IO，LLM 调用点在上层回执/API）：
 *   ① styleTraitsOf —— 从功法名/描述抽特性（刚猛/诡变/绵长/护守），
 *      并映射成战斗联动参数（递进速率/命中修正/毒系倾向/护体加成）。
 *      判据：「降龙十八掌刚猛正面」→ 进阶延续刚猛 → 递进累加更快、命中略降。
 *   ② artMomentumMul —— 递进累加：同一功法在同一场战斗里连用越打越猛
 *      （1 + 次数×递进率，封顶 ×1.5），速率由特性定——刚猛累加最快。
 *   ③ evolutionBrief —— NPC 自我构思的 LLM 提示词：强约束「延续特性」，
 *      输出 JSON（newName/styleDesc），styleDesc 落卡后被 ① 读取 → 战斗联动闭环。
 *
 * 落账纪律：LLM 只贡献「名字与描述」，数值（品级/倍率/递进参数）全部由系统表定死。
 */
import { artTierOf } from "./artifact-tier";

export interface StyleTraits {
  key: "fierce" | "tricky" | "enduring" | "guardian" | "plain";
  label: string;
  desc: string;
  /** 递进累加速率：每多用一次的增幅（0.08-0.15） */
  momentumRate: number;
  /** 命中修正（刚猛大开大合略降，诡变加成） */
  accBonus: number;
  /** 护体加成（护守系） */
  guardBonus: number;
  /** 命中带毒倾向（诡变系） */
  poisonBias: boolean;
}

const TRAITS: Record<StyleTraits["key"], StyleTraits> = {
  fierce:   { key: "fierce",   label: "刚猛", desc: "大开大合，正面碾压，越战越勇", momentumRate: 0.15, accBonus: -3, guardBonus: 0, poisonBias: false },
  tricky:   { key: "tricky",   label: "诡变", desc: "诡峭难防，暗劲伤人，剑走偏锋", momentumRate: 0.08, accBonus: 4,  guardBonus: 0, poisonBias: true },
  enduring: { key: "enduring", label: "绵长", desc: "后劲绵长，叠浪递进，一浪高过一浪", momentumRate: 0.12, accBonus: 0,  guardBonus: 1, poisonBias: false },
  guardian: { key: "guardian", label: "护守", desc: "守中带攻，护体气机深厚", momentumRate: 0.08, accBonus: 0,  guardBonus: 3, poisonBias: false },
  plain:    { key: "plain",    label: "平实", desc: "朴实无华，稳扎稳打", momentumRate: 0.1,  accBonus: 0,  guardBonus: 0, poisonBias: false },
};

/** 从功法名+描述抽特性。优先级：护守 > 诡变 > 绵长 > 刚猛（护守词最特异）。 */
export function styleTraitsOf(artName: string, desc?: string): StyleTraits {
  const s = `${artName || ""} ${desc || ""}`;
  if (/护|盾|罡|守|不坏|御|金刚|铁布衫|罩|钟罩/.test(s)) return TRAITS.guardian;
  if (/诡|影|暗|毒|蛊|偷|无影|蛇|蚀骨|幽/.test(s)) return TRAITS.tricky;
  if (/绵|叠|浪|潮|回|连环|九式|十八掌|长拳连环/.test(s)) return TRAITS.enduring;
  if (/刚|猛|降龙|亢龙|霸|重|崩|裂|烈阳|焚|雷霆|昊天|飞龙/.test(s)) return TRAITS.fierce;
  return TRAITS.plain;
}

/** 递进累加：本场战斗里已用 count 次的功法，这一手 ×(1+count×rate)，封顶 ×1.5。
    count=0 首手不加成——递进要打出来才攒。 */
export function artMomentumMul(traits: StyleTraits, count: number): number {
  if (count <= 0) return 1;
  return Math.min(1.5, Math.round((1 + count * traits.momentumRate) * 100) / 100);
}

/** 本场战斗里某功法已经用过的次数（扫 rounds 的 moves.move 名含匹配）。 */
export function countArtUses(
  rounds: Array<{ moves?: Array<{ move?: string; text?: string }> }>,
  artName: string,
): number {
  let n = 0;
  for (const r of rounds || []) {
    for (const m of r.moves || []) {
      const mv = String(m?.move || "");
      if (mv && (mv === artName || mv.includes(artName))) n += 1;
    }
  }
  return n;
}

/** NPC 自我构思的 LLM 提示词：强约束「延续特性」。
    输出约定 JSON：{ newName, styleDesc }——styleDesc 落 arts[].styleDesc，
    之后被 styleTraitsOf 读取 → 战斗联动闭环（描述驱动效果）。
    调用点在上层（battle-aftermath 是同步纯函数层，不接 IO）：拿本 brief + completeText 即可。 */
export function evolutionBrief(
  name: string,
  holder: string,
  card?: Record<string, any> | null,
  customHint?: string,
): string {
  const tier = artTierOf(name, card, { force: 6 });
  const traits = styleTraitsOf(name);
  return `【功法进阶构思 · ${holder}的「${name}」】
功法气质：${traits.label}——${traits.desc}。
当前品级：${tier.label}。进阶后品级由系统结算，你只负责构思。
请严格延续「${traits.label}」这个气质：刚猛的进阶要更刚猛（力道/气势/正面碾压的方向），诡变的进阶要更诡变（暗劲/毒/身法的方向）——不要转向相反气质。
只输出 JSON：
{ "newName": "进阶后的功法名（延续原名气质，2-6 字）", "styleDesc": "一句话描述进阶后的特性与气象（用于战斗效果联动，25 字内）" }
${customHint ? `【方向提示（作者/机缘指定）】${customHint}` : "【方向提示】自拟，贴合功法与${holder}的处境。"}
【纪律】不要写数值、不要写「品级」「倍率」这类词；newName 若想不出更好的，就原样返回「${name}」。`;
}
