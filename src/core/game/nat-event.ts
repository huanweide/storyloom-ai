/**
 * nat-event.ts —— 天生大成功 / 大失败的事件钩子（2026-12-16）
 *
 * 钩子只产出「附加提示词」交给正文生成，不直接宣判结果——
 * 无论是大成功还是大失败，都要由正文的下一段去演出来。
 * 纯函数，确定性：同 (d20, 题材, seed) 复现同一条。
 */

export type NatTier = "critical_success" | "critical_fail";

export interface NatEventResult {
  tier: NatTier;
  hint: string;
}

type Genre = "xianxia" | "urban" | "mystery" | "general";

/** 每条 3 个条目：保证不同 seed 能换文案，且 seed 取模落点可预测 */
const SUCCESS_HINTS: Record<Genre, string[]> = {
  xianxia: [
    "灵气恰在此时涌动，动作毫无滞涩，顺势带出一层意想不到的余韵",
    "经脉里那道旧伤忽然一松，手底比平日快了半分，招式竟自生变化",
    "仿佛有什么在暗中推了一把，眼前局面豁然开朗，顺势多露出一个破绽",
  ],
  urban: [
    "局面恰好转向有利：对方一时大意，细节里露出可乘之机",
    "环境帮了大忙——光线、人流或声响恰到好处，让你多了一拍余裕",
    "手感正顺，动作干净利落，旁观者一时都慢半拍",
  ],
  mystery: [
    "视野里忽然多出一处先前被忽略的细节，线索自己跳了出来",
    "某个不起眼的物件恰好挪了位置，露出停一会儿才被看见的痕迹",
    "对方的反应慢了半拍，神色里漏出一丝没来得及收好的慌张",
  ],
  general: [
    "时机正好，事情往顺的方向偏了偏，还带出一点意外的好处",
    "一个微小的巧合落在你这边，局面松动了",
    "顺手得不像话，顺势多占了一分先机",
  ],
};

const FAIL_HINTS: Record<Genre, string[]> = {
  xianxia: [
    "丹田里那道旧伤隐隐作痛，灵气一滞，动作慢了半拍",
    "经脉里的气机岔了一丝，力道偏了方向，落在空处",
    "恰逢灵潮退去，灵力衔接不上，招式露出破绽",
  ],
  urban: [
    "脚下忽然一滑或是手边东西碍事，动作被打了个岔",
    "对方恰好偏了一下头，你的动作落了空",
    "周围有人忽然出声打岔，这一下被搅了局",
  ],
  mystery: [
    "一团影子、一声响动或一个走神的瞬间，让你错过了最要紧的细节",
    "刚想看清，视线却被什么挡了一下，再看时那处已没了痕迹",
    "对方像是早有察觉，抢先一步把东西挪开了",
  ],
  general: [
    "偏偏这个节骨眼上出了岔子，事情往麻烦的方向歪了歪",
    "一个意外的小失误让这事多出几分波折",
    "顺手过了头，反倒在细处绊了一下",
  ],
};

const GENRES: Genre[] = ["xianxia", "urban", "mystery", "general"];

function pickGenre(genre: unknown): Genre {
  const g = typeof genre === "string" ? genre.trim() : "";
  return (GENRES as string[]).includes(g) ? (g as Genre) : "general";
}

/**
 * @param d20  骰面（只有 20 / 1 触发，其它一律 null）
 * @param genre 题材（xianxia / urban / mystery / general，未知回落 general）
 * @param seed 确定性种子（round 后取模；缺省 0）
 */
export function natEvent(d20: number, genre?: string, seed?: number): NatEventResult | null {
  if (d20 !== 20 && d20 !== 1) return null;
  const g = pickGenre(genre);
  const pool = d20 === 20 ? SUCCESS_HINTS[g] : FAIL_HINTS[g];
  const s = typeof seed === "number" && Number.isFinite(seed) ? Math.round(seed) : 0;
  const idx = ((s % pool.length) + pool.length) % pool.length;
  return {
    tier: d20 === 20 ? "critical_success" : "critical_fail",
    hint: pool[idx],
  };
}
