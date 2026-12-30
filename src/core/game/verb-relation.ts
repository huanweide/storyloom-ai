/**
 * v3.78.0 · 世界动词的后果也写进妆阁同一条关系轴
 *
 * 以前 verbs 只改 extensions.verbs.trust（旧渐进账），妆阁关系台读的是
 * characterSheets[name].relationState；同一句「交谈」或「威胁」两处各记各的。
 * 这里把 verb-core 已经裁好的确定性后果翻成关系轴小步：
 *   - trustDelta → trust（信任）；fearDelta → fear（畏惧）
 *   - 只有成功/被容许的亲近才加一点 desire（情动）或 affection（好感）
 *   - 偷窃得手（她没察觉）、观察、拿取、离开、被拒的空结果：不动关系
 *   - 赠予仍走妆阁自己的 giftRelationDelta，不在这里重复记
 * 门槛字段（persuaded / imprisoned / pressure）一概不动——动词不能替人过门槛。
 */
import type { VerbId, VerbOutcome } from "./verb-core";
import type { RelationDelta } from "./relation-state";

export type VerbRelationShift = { delta: RelationDelta; note: string };

const NONE: VerbRelationShift = { delta: {}, note: "" };

/** 只取判定需要的三格，测试可传字面量。 */
export type VerbRelationOutcome = Pick<VerbOutcome, "status" | "trustDelta" | "fearDelta">;

export function verbRelationShift(verb: VerbId, outcome: VerbRelationOutcome): VerbRelationShift {
  if (!outcome || !verb) return NONE;
  if (verb === "gift" || verb === "look" || verb === "take" || verb === "leave") return NONE;

  const trustDelta = Number.isFinite(Number(outcome.trustDelta)) ? Math.round(Number(outcome.trustDelta)) : 0;
  const fearDelta = Number.isFinite(Number(outcome.fearDelta)) ? Math.round(Number(outcome.fearDelta)) : 0;
  // 旧账里的信任/畏惧直接搬过来；轴本身在 applyRelationDelta 里再夹到 0..100。
  const trust = trustDelta ? Math.max(-100, Math.min(100, trustDelta)) : 0;
  const fear = fearDelta ? Math.max(-100, Math.min(100, fearDelta)) : 0;
  const ok = outcome.status === "done" || outcome.status === "continued" || outcome.status === "opened";

  switch (verb) {
    case "talk": {
      if (!trust) return NONE;
      const affection = ok && trust > 0 ? 1 : 0;
      return {
        delta: { ...(affection ? { affection } : {}), trust },
        note: affection ? "一句搭话，她应得自然，你也少了些生分。" : "一句搭话，她淡淡应了一声。",
      };
    }
    case "ask": {
      if (!trust) return NONE;
      return { delta: { trust }, note: "你问了她的近况，她愿意应你这一声。" };
    }
    case "invite": {
      if (!ok || !trust) return NONE;
      return { delta: { affection: 1, trust }, note: "她肯跟你换个清静处说话，对你更信了一分。" };
    }
    case "touch": {
      if (ok) {
        return {
          delta: { affection: 1, trust, desire: 1 },
          note: "她没有躲开你的触碰，心里的亲近与情动都多了一分。",
        };
      }
      if (!trust) return NONE;
      return { delta: { trust }, note: "她让开了你的手——这一下越了界，她心里多了分戒备。" };
    }
    case "steal": {
      if (outcome.status === "caught") {
        return {
          delta: { ...(trust ? { trust } : { trust: -20 }), ...(fear ? { fear } : {}) },
          note: "偷窃被当场识破，她对你寒了心。",
        };
      }
      // 得手且没被察觉：她并不知道，关系不该凭空变好或变坏。
      return NONE;
    }
    case "threaten": {
      if (outcome.status === "done") {
        return {
          delta: { affection: -2, ...(trust ? { trust } : {}), ...(fear ? { fear } : {}) },
          note: "你以武力压住了她——她退了半步，心里的怕多了，亲近少了。",
        };
      }
      if (!trust && !fear) return NONE;
      return {
        delta: { affection: -2, ...(trust ? { trust } : {}), ...(fear ? { fear } : {}) },
        note: "威胁没能压住她，反倒结下了怨。",
      };
    }
    case "detain": {
      if (!ok) return NONE;
      return {
        delta: { ...(trust ? { trust } : {}), fear: (fear || 0) + 3 },
        note: "你拦住了她的去路——她没立刻挣开，却开始防着你。",
      };
    }
    case "crossline": {
      if (!ok) return NONE;
      return {
        delta: { affection: 1, ...(trust ? { trust } : {}), desire: 2, ...(fear ? { fear } : {}) },
        note: "她没躲开你的靠近——这一步是她自己应下的。",
      };
    }
    default:
      return NONE;
  }
}
