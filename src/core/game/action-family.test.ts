/**
 * 动作语义族：把「八动词认领不了的自由输入」归到有代价的族里
 *
 * 锁的是三个真实缺口（不是假设）：
 *   ① 「推下悬崖」「扇他一巴掌」原本落到 describe，关系账本 `if (verb === "describe") return []`
 *      → 好感零变化、时间照旧走一段，玩家觉得"世界不认我做的事"。
 *   ② 同一条输入里同时出现移动词与暴力词（「冲过去把他推下悬崖」）时，
 *      顺序判定会把重动作误判成移动。
 *   ③ 分不清的输入**不许**凭空产生后果——这是"宁可维持现状"的红线。
 */

import { describe, it, expect } from "vitest";
import {
  classifyActionFamily,
  familyProfile,
  profileForDescribe,
  type ActionFamily,
} from "./action-family";
import { BASE_VERBS } from "./verbs";
import { deltasFor, describeFamilyDelta } from "./relation-ledger";

describe("classifyActionFamily · 语义族判定", () => {
  const cases: Array<[string, ActionFamily]> = [
    ["把他推下悬崖", "violence"],
    ["扇他一巴掌", "violence"],
    ["抄起板凳砸过去", "violence"],
    ["把剑架在他脖子上", "coercion"], // 「架住」在 coercion 里，比 violence 的「架」更准
    ["揪住他的衣领把他拖走", "coercion"],
    ["逼他交出令牌", "coercion"],
    ["骗他签下契书", "deceive"],
    ["冒充官差进城", "deceive"],
    ["替他挡下那一刀", "guard"],
    ["把她护在身后", "guard"],
    ["跪下求他放人", "plea"],
    ["低头认错", "plea"],
    ["抱住她", "intimate"],
    ["牵起她的手", "intimate"],
    ["翻墙溜进后院", "stealth"],
    ["蹲在暗处偷听", "stealth"],
    ["把桌上的信揣进怀里", "stealth"],
    ["把玉佩递给他", "give"],
    ["典当这块玉", "trade"],
    ["打坐运功三个时辰", "skill"],
    ["打量四周", "observe"],
    ["走向渡口", "move"],
    ["朝城西走去", "move"],
    ["整理一下衣襟", "other"],
    ["", "other"],
  ];

  for (const [text, expected] of cases) {
    it(`「${text || "(空)"}」→ ${expected}`, () => {
      expect(classifyActionFamily(text, "custom")).toBe(expected);
    });
  }

  it("优先级：同时含移动与暴力词时判暴力（重的先）", () => {
    expect(classifyActionFamily("冲过去把他推下悬崖", "custom")).toBe("violence");
    expect(classifyActionFamily("走过去踹他一脚", "custom")).toBe("violence");
  });

  it("优先级：逼人下跪判强迫，不判求饶", () => {
    expect(classifyActionFamily("逼他跪下认错", "custom")).toBe("coercion");
  });

  it("actionType=combat 直接判暴力（不看文本）", () => {
    expect(classifyActionFamily("看着他", "combat")).toBe("violence");
  });
});

describe("familyProfile · 代价与后果", () => {
  it("暴力档与既有扩展动作口径一致（不另立一套数值）", () => {
    const p = familyProfile("violence");
    expect(p.relationSuccess).toBe(-8);
    expect(p.costPeriods).toBe(1);
    expect(p.risk).toBe(true);
  });

  it("观察/移动/技艺档：有代价刻度但不改好感（只走路不结仇）", () => {
    expect(familyProfile("observe").relationSuccess).toBe(0);
    expect(familyProfile("move").costPeriods).toBe(1);
    expect(familyProfile("skill").relationFail).toBe(0);
  });

  it("other 全零：与改动前逐字一致", () => {
    const p = familyProfile("other");
    expect([p.costPeriods, p.relationSuccess, p.relationCost, p.relationFail]).toEqual([0, 0, 0, 0]);
    expect(p.risk).toBe(false);
    expect(p.difficulty).toBe(0);
  });
});

describe("profileForDescribe · 只在分得清族时接管", () => {
  it("分不清的输入返回 null（不凭空发明后果）", () => {
    expect(profileForDescribe("整理一下衣襟")).toBeNull();
    expect(profileForDescribe("")).toBeNull();
  });

  it("只花时间不改关系的族：照常返回 profile（时间要走），但关系增量全 0", () => {
    const move = profileForDescribe("走向渡口");
    expect(move?.family).toBe("move");
    expect(move?.costPeriods).toBe(1);
    expect([move?.relationSuccess, move?.relationCost, move?.relationFail]).toEqual([0, 0, 0]);

    const skill = profileForDescribe("打坐运功");
    expect(skill?.family).toBe("skill");
    expect(skill?.relationSuccess).toBe(0);
  });

  it("纯观察连时间都不花：返回 null", () => {
    expect(profileForDescribe("打量四周")).toBeNull();
  });

  it("有后果的族返回 profile", () => {
    expect(profileForDescribe("把他推下悬崖")?.family).toBe("violence");
    expect(profileForDescribe("跪下求他")?.family).toBe("plea");
  });
});

describe("关系账本 · describe 档的族兜底", () => {
  it("向后兼容：不传 actionText 时 describe 仍然零变化", () => {
    expect(deltasFor({ verb: "describe", outcome: "success", target: "陈伯" })).toEqual([]);
  });

  it("原本被吞掉的暴力动作现在会记账", () => {
    const d = deltasFor({
      verb: "describe",
      outcome: "success",
      target: "陈伯",
      actionText: "把他推下悬崖",
      actionType: "custom",
    });
    expect(d).toHaveLength(1);
    expect(d[0].name).toBe("陈伯");
    expect(d[0].delta).toBeLessThan(0);
    expect(d[0].reason).toBeTruthy();
  });

  it("求饶类成功是正增量（与暴力相反的方向）", () => {
    const d = deltasFor({
      verb: "describe",
      outcome: "success",
      target: "陈伯",
      actionText: "跪下求他放人",
      actionType: "custom",
    });
    expect(d[0].delta).toBeGreaterThan(0);
  });

  it("分不清的动作仍零变化", () => {
    expect(
      deltasFor({ verb: "describe", outcome: "success", target: "陈伯", actionText: "整理衣襟", actionType: "custom" }),
    ).toEqual([]);
  });

  it("只花时间不改关系：账本里不出现零变化条目（不刷无意义的'他看在眼里'）", () => {
    expect(
      deltasFor({ verb: "describe", outcome: "success", target: "陈伯", actionText: "走向渡口", actionType: "custom" }),
    ).toEqual([]);
  });

  it("模型给了原因时优先用模型的原因", () => {
    const d = deltasFor({
      verb: "describe",
      outcome: "fail",
      target: "陈伯",
      reason: "你手一滑，他自己退了半步",
      actionText: "扇他一巴掌",
      actionType: "custom",
    });
    expect(d[0].reason).toBe("你手一滑，他自己退了半步");
  });

  it("describeFamilyDelta 是纯函数，三档结果都能取到", () => {
    expect(describeFamilyDelta("把他按住", "custom", "success")!.delta).toBeLessThan(0);
    expect(describeFamilyDelta("把他按住", "custom", "cost")!.delta).toBeLessThan(0);
    expect(describeFamilyDelta("把玉佩递给他", "custom", "success")!.delta).toBeGreaterThan(0);
    expect(describeFamilyDelta("整理衣襟", "custom", "success")).toBeNull();
  });
});

describe("与既有动词表不冲突", () => {
  it("八动词仍优先：送礼/聊天/偷窃/杀死/切磋/论道/教诲/描述 的数值没被改动", () => {
    expect(BASE_VERBS.gift.relationSuccess).toBe(3);
    expect(BASE_VERBS.talk.relationSuccess).toBe(2);
    expect(BASE_VERBS.steal.relationSuccess).toBe(-6);
    expect(BASE_VERBS.kill.relationSuccess).toBe(-40);
    expect(BASE_VERBS.spar.relationSuccess).toBe(4);
    expect(BASE_VERBS.discuss.relationSuccess).toBe(3);
    expect(BASE_VERBS.teach.relationSuccess).toBe(2);
    expect(BASE_VERBS.describe.relationSuccess).toBe(0);
  });
});
