/** 身法改变脱离攻击轨迹的机会。先按速度、封路和预备动作算窗口，再确定擦伤。 */
export type DodgeKind = "evade" | "graze";

export interface DodgeInput {
  /** 实战由服务器按本场、出手序号和双方生成。读档与重试复用同一判断。 */
  roll?: number;
  prepared?: boolean;
  pursuit?: boolean;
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
  /** 面对势满大招被擦中的伤害比例（绝招擦边依然极沉） */
  ultimateGrazeScale: 0.72,
  /** 被境界压制（crush）闪不开，硬擦的伤害比例 */
  crushGrazeScale: 0.75,
} as const;

const num = (n: unknown) => (Number.isFinite(n) ? (n as number) : 0);

export function dodgeChance(input: DodgeInput):number {
  const gap=num(input.defenderSpeed)-num(input.attackerSpeed);
  const base=input.footwork ? 0.78 : 0.42;
  const ready=input.footwork && input.prepared ? 0.14 : 0;
  const chance=Math.max(0, Math.min(0.98, base+ready+gap*0.028));
  return chance*(input.pursuit?0.42:1)*(input.crush ? 0.32 : 1)*(input.ultimate ? (input.footwork ? 0.68 : 0.24) : 1);
}

export function dodgeOutcome(input: DodgeInput): DodgeOutcome {
  const gap = num(input.defenderSpeed) - num(input.attackerSpeed);
  const foot = !!input.footwork;
  // 不带抽样值时用于预览通常结果。所有交手在服务端交入本次抽样值。
  if ((input.roll ?? 0.4) < dodgeChance(input)) {
    return {kind:"evade",dmgScale:0,byFootwork:foot,
      line:foot ? "身法一转，从来招外侧滑了过去。" : "肩头一沉，让过来势。"};
  }
  if (input.crush) {
    return {
      kind: "graze",
      dmgScale: DODGE.crushGrazeScale,
      line: "被对方气势钉死在原地，只来得及偏开半边身子。",
      byFootwork: foot,
    };
  }

  if (input.ultimate) {
    return {kind:"graze",dmgScale:DODGE.ultimateGrazeScale,line:"大招压得太沉，只避开半边。",byFootwork:foot};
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
