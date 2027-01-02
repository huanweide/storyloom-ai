/**
 * 闪身判定（2027-01-02 · 主线第四轮）
 *
 * 以前「闪避」只是演出层的位移：判定里没有「躲开」这一说，只有挡、对轰、挨打，
 * 所谓闪避只出现在「逃跑成功」的战报里。这里把闪身接回判定：
 *   看速度差 → 看有没有踏出轻功身法 → 看是不是被境界压制 → 看对面是不是大招。
 * 确定性、零随机、可回放：同样的场面永远得同样的结果（战录回头重看不会变）。
 * 纯函数、零依赖。
 */

export type DodgeKind = "evade" | "graze";

export interface DodgeInput {
  /** 攻方身法速度（stats.speed） */
  attackerSpeed: number;
  /** 守方身法速度（stats.speed） */
  defenderSpeed: number;
  /** 守方这一手有没有踏出轻功身法（轻功 / 步法 / 遁术…） */
  footwork: boolean;
  /** 攻方境界压制（beats 判定的 crush） */
  crush?: boolean;
  /** 攻方这一手是势满三点的大招 */
  ultimate?: boolean;
}

export interface DodgeOutcome {
  kind: DodgeKind;
  /** 这一下吃几成伤害：evade = 0，graze 按情形 0.45–0.75 */
  dmgScale: number;
  /** 判定给正文补的那一句 */
  line: string;
  /** 靠身法闪开的（演出/战报标记用） */
  byFootwork: boolean;
}

/** 判定的尺子：所有阈值集中在这里，便于测试与调平衡 */
export const DODGE = {
  /** 身法能补上的速度差上限（再快就补不上了） */
  footworkGrace: 6,
  /** 速度差在这么多以内、又没身法：只擦中半边 */
  grazeGrace: 6,
  /** 擦中半边的伤害比例 */
  grazeScale: 0.45,
  /** 被甩开一大截时的伤害比例 */
  heavyGrazeScale: 0.7,
  /** 面对势满大招被擦中的伤害比例 */
  ultimateGrazeScale: 0.5,
  /** 被境界压制（crush）闪不开，硬擦的伤害比例 */
  crushGrazeScale: 0.75,
} as const;

const num = (n: unknown) => (Number.isFinite(n) ? (n as number) : 0);

/**
 * 一闪之判：
 * - 被境界压制（crush）：闪不开，只能硬偏半身（×0.75）
 * - 对面是势满大招：须「速度不吃亏 + 踏出身法」才闪得掉，否则擦中半边（×0.5）
 * - 普通一手：速度不吃亏 → 闪开；速度差 ≤ footworkGrace 且踏出身法 → 靠身法补上闪开；
 *   否则擦中：差得不多 ×0.45，差一大截 ×0.7
 */
export function dodgeOutcome(input: DodgeInput): DodgeOutcome {
  const gap = num(input.defenderSpeed) - num(input.attackerSpeed);
  const foot = !!input.footwork;

  if (input.crush) {
    return {
      kind: "graze",
      dmgScale: DODGE.crushGrazeScale,
      line: "被对方气势钉死在原地，只来得及偏开半边身子。",
      byFootwork: false,
    };
  }

  if (input.ultimate) {
    if (foot && gap >= 0) {
      return {
        kind: "evade",
        dmgScale: 0,
        line: "脚下踏着身法，抢在大招落下之前闪出了圈。",
        byFootwork: true,
      };
    }
    return {
      kind: "graze",
      dmgScale: DODGE.ultimateGrazeScale,
      line: "大招压得太沉，只擦着半边身子躲开。",
      byFootwork: foot,
    };
  }

  if (gap >= 0) {
    return {
      kind: "evade",
      dmgScale: 0,
      line: foot ? "脚下一错，踏着身法闪开来势。" : "肩头一沉，让过来势。",
      byFootwork: foot,
    };
  }
  if (foot && gap >= -DODGE.footworkGrace) {
    return {
      kind: "evade",
      dmgScale: 0,
      line: "身法一展，硬生生从来招底下滑了过去。",
      byFootwork: true,
    };
  }
  if (gap >= -DODGE.grazeGrace) {
    return {
      kind: "graze",
      dmgScale: DODGE.grazeScale,
      line: "闪得慢了半拍，被擦中半边。",
      byFootwork: foot,
    };
  }
  return {
    kind: "graze",
    dmgScale: DODGE.heavyGrazeScale,
    line: "来势太快，避无可避，只卸掉三分劲。",
    byFootwork: foot,
  };
}
