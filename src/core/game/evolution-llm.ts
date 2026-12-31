/**
 * evolution-llm.ts —— NPC 功法进阶的 LLM 构思层（2026-12-31 第四/五批用户令）
 *
 * 三层，纯函数（判据纪律：本层无 IO，LLM 调用点在上层回执/API）：
 *   ① artMomentumMul / countArtUses —— 递进累加：同一功法在同一场战斗里
 *      连用越打越猛（1 + 次数×递进率，封顶 ×1.5），速率由特性定——刚猛最快。
 *      （styleTraitsOf / TRAITS / StyleTraits 定义在核心层 artifact-tier.ts——
 *       fuseArts 也要用，防循环依赖；此处 re-export 保持调用面稳定。）
 *   ② evolutionBrief —— NPC 自我构思的 LLM 提示词：强约束「延续特性」，
 *      输出 JSON（newName/styleDesc），styleDesc 落 arts[].styleDesc，
 *      之后被 styleTraitsOf 读取 → 战斗联动闭环（描述驱动效果）。
 *
 * 落账纪律：LLM 只贡献「名字与描述」，数值（品级/倍率/递进参数）全部由系统表定死。
 */
import { artTierOf, styleTraitsOf, type StyleTraits } from "./artifact-tier";

export { styleTraitsOf, type StyleTraits };

export interface ArtMomentum {
  mul: number;
  traits: StyleTraits;
}

/** 递进累加：本场战斗里已用 count 次的功法，这一手 ×(1+count×rate)，封顶 ×1.5。
    count=0 首手不加成——递进要打出来才攒。 */
export function artMomentumMul(traits: StyleTraits, count: number): ArtMomentum {
  if (count <= 0) return { mul: 1, traits };
  const mul = Math.min(1.5, Math.round((1 + count * traits.momentumRate) * 100) / 100);
  return { mul, traits };
}

/** 本场战斗里某功法已经用过的次数（扫 rounds 的 moves.move 名含匹配）。
    空名守卫（第六批盲审 F3）；子串匹配仅当功法名 ≥2 字（单字功法名会误伤近似招名）。 */
export function countArtUses(
  rounds: Array<{ moves?: Array<{ move?: string; text?: string }> }>,
  artName: string,
): number {
  const name = String(artName || "").trim();
  if (!name) return 0;
  let n = 0;
  for (const r of rounds || []) {
    for (const m of r.moves || []) {
      const mv = String(m?.move || "");
      if (mv && (mv === name || (name.length >= 2 && mv.includes(name)))) n += 1;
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
${customHint ? `【方向提示（作者/机缘指定）】${customHint}` : `【方向提示】自拟，贴合功法与${holder}的处境。`}
【纪律】不要写数值、不要写「品级」「倍率」这类词；newName 若想不出更好的，就原样返回「${name}」。`;
}
