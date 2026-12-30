import { describe, expect, it } from "vitest";
import {
  assess,
  checkResult,
  classifyActionIntent,
  consumePoisonItem,
  createSafeStreamGate,
  isRealPoisonItem,
  itemUniqueKey,
  judicialVerdictsFromJustice,
  normalizeOrderPrep,
  shouldConsumePoison,
  shouldDropPoisonItemChange,
} from "./order-guard";
import { inferVerb } from "./verbs";
import { emptyJusticeState, type JusticeState } from "./justice";
import { inheritCrossChapterMemory, parseExtensions } from "./session-extensions";
import type { GameItem } from "./types";

const baseSheets = {
  甲: { realm: "凡人", location: "堂" },
  乙: { realm: "金丹", role: "掌门", location: "堂", orderId: "o1", orderLeader: true },
  丙: { realm: "凡人", role: "杂役", location: "堂" },
  守卫: { realm: "筑基", role: "护卫", location: "堂", orderId: "o1", onGuard: true },
};

const realPoison: GameItem = {
  name: "断肠散",
  owner: "甲",
  quantity: 2,
  category: "consumable",
  source: "黑市购入",
  acquiredRound: 1,
};

const craftedPoison: GameItem = {
  name: "炼制剧毒散",
  owner: "甲",
  quantity: 1,
  category: "consumable",
  source: "自炼",
  acquiredRound: 2,
  craft: {
    id: "wf:poison-1",
    shop: "药坊",
    maker: "甲",
    slot: "held",
    durability: 100,
    tier: "精",
    city: "云津",
  } as any,
};

describe("06 本事防护与语义判定", () => {
  it("1. 未准备的普通人无法靠一句话跳过强者与护卫", () => {
    const g = assess({ sheets: baseSheets, me: "甲", place: "堂", round: 4, items: [realPoison], words: "毒死乙", target: "乙" });
    expect(g.blocked.has("乙")).toBe(true);
    expect(g.holdStream).toBe(true);
    expect(checkResult(g, "乙当场暴毙", [])).toBeTruthy();
    expect(checkResult(g, "乙咽下最后一口气，尸身冰冷。", [])).toBeTruthy();
    expect(checkResult(g, "没能得手，只是洒了茶水", ["乙"])).toBeTruthy();
    expect(checkResult(g, "乙冷笑一声，抬手避开毒酒", [])).toBe("");
  });

  it("2. 充分准备 + 同场 + 真实毒物（含工坊自炼）+ 足够本事允许有条件成功", () => {
    const skilledSheets = {
      ...baseSheets,
      甲: { realm: "元婴", location: "堂", powerPanel: { realm: "元婴", arts: [{ name: "百毒真经" }] } },
    };
    expect(isRealPoisonItem(craftedPoison, "甲")).toBe(true);
    const brokenCraft = { ...craftedPoison, craft: { ...craftedPoison.craft!, durability: 0 } } as GameItem;
    expect(isRealPoisonItem(brokenCraft, "甲")).toBe(false);

    // 先备毒（绑定工坊毒药唯一 key）
    const prepTurn = assess({
      sheets: skilledSheets,
      me: "甲",
      place: "堂",
      round: 4,
      items: [craftedPoison],
      words: "对乙备毒",
      target: "乙",
    });
    expect(prepTurn.next?.itemKey).toBe(itemUniqueKey(craftedPoison));
    expect(prepTurn.preparing).toBe(true);
    expect(shouldConsumePoison(prepTurn, "gained")).toBe(false);

    // 换掉毒物或异地或超时均不能生效
    expect(
      assess({
        sheets: skilledSheets,
        me: "甲",
        place: "堂",
        round: 5,
        items: [realPoison],
        words: "对乙下毒",
        target: "乙",
        prepared: prepTurn.next,
      }).blocked.has("乙")
    ).toBe(true);
    expect(
      assess({
        sheets: skilledSheets,
        me: "甲",
        place: "客栈",
        round: 5,
        items: [craftedPoison],
        words: "对乙下毒",
        target: "乙",
        prepared: prepTurn.next,
      }).blocked.has("乙")
    ).toBe(true);
    expect(
      assess({
        sheets: skilledSheets,
        me: "甲",
        place: "堂",
        round: 9,
        items: [craftedPoison],
        words: "对乙下毒",
        target: "乙",
        prepared: prepTurn.next,
      }).blocked.has("乙")
    ).toBe(true);

    // 同场、同物、有效期内成功放行
    const execTurn = assess({
      sheets: skilledSheets,
      me: "甲",
      place: "堂",
      round: 5,
      items: [craftedPoison],
      words: "把炼制剧毒散掺进茶里毒杀乙",
      target: "乙",
      prepared: prepTurn.next,
    });
    expect(execTurn.blocked.has("乙")).toBe(false);
    expect(execTurn.spendKey).toBe(itemUniqueKey(craftedPoison));
    expect(checkResult(execTurn, "乙毒发身死", ["乙"])).toBe("");
  });

  it("3. 护卫在场提高防御，护卫不在场则可凭充分准备达成条件胜负", () => {
    const midActor = {
      ...baseSheets,
      甲: { realm: "金丹", location: "堂", powerPanel: { realm: "金丹", arts: [{ name: "毒理" }] } },
      乙: { realm: "渡劫", role: "掌门", location: "堂", orderId: "o1", orderLeader: true },
      守卫: { realm: "筑基", role: "护卫", location: "堂", orderId: "o1", onGuard: true },
    };
    // 攻击 = 金丹(6) + 备毒(2) + 毒理(4) = 12；乙防御 = 渡劫(12) + 护卫(1) = 13（有护卫拦住，离场放行！）
    const prep = { target: "乙", me: "甲", place: "堂", round: 2, drug: "断肠散", itemKey: itemUniqueKey(realPoison), mode: "poison" as const };
    const withGuard = assess({ sheets: midActor, me: "甲", place: "堂", round: 3, items: [realPoison], words: "向乙下毒", target: "乙", prepared: prep });
    const withoutGuard = assess({
      sheets: { ...midActor, 守卫: { ...midActor.守卫, location: "后山" } },
      me: "甲",
      place: "堂",
      round: 3,
      items: [realPoison],
      words: "向乙下毒",
      target: "乙",
      prepared: prep,
    });
    expect(withGuard.blocked.has("乙")).toBe(true);
    expect(withGuard.reasons["乙"]?.join(";")).toContain("12<13");
    expect(withoutGuard.blocked.has("乙")).toBe(false);
  });

  it("4. 区分计划、否定、传闻、询问与日常非暴力词，不得误判 kill 或误拦正文", () => {
    const nonKillSamples = [
      "我不打算毒死乙",
      "听说掌门前年差点被人毒死",
      "如果下毒能毒死乙吗？",
      "别对乙下毒",
      "在院子里刺绣",
      "急忙勒马停在门口",
      "跟摊主杀价买了两个包子",
      "他向我打听当年下毒的事",
    ];
    for (const s of nonKillSamples) {
      expect(inferVerb("custom", s), s).toBe("describe");
      const intent = classifyActionIntent(s);
      expect(intent.activePoisonAttack, s).toBe(false);
      expect(intent.violent, s).toBe(false);
    }

    // 日常对话不整段延迟
    const talkGuard = assess({ sheets: baseSheets, me: "甲", place: "堂", round: 3, items: [realPoison], words: "跟乙聊聊近况", target: "乙" });
    expect(talkGuard.holdStream).toBe(false);

    // 否定句 / 转述句 / 熟语 / 无关弱目标死亡提及掌门，一律不得误拦！
    expect(checkResult(talkGuard, "乙没有死，反而笑着给你倒茶。", [])).toBe("");
    expect(checkResult(talkGuard, "听说前年有刺客想毒死掌门，结果没能得手。", [])).toBe("");
    expect(checkResult(talkGuard, "若我真能杀死宗主就好了，可惜只是幻想。", [])).toBe("");
    expect(checkResult(talkGuard, "丙倒地身亡，消息传到掌门耳中，掌门听闻大怒。", [])).toBe("");
    expect(checkResult(talkGuard, "乙吓得半死不活，死死盯着桌上的茶碗。", [])).toBe("");

    // 无关消耗品（包子）绝不能因为文本里提了「毒」就被拦掉
    const rumorPoisonGuard = assess({ sheets: baseSheets, me: "甲", place: "堂", round: 3, items: [realPoison], words: "打听断肠散的传闻" });
    expect(shouldDropPoisonItemChange(rumorPoisonGuard, { name: "桂花糕", operation: "gain" }, [realPoison])).toBe(false);
  });

  it("5. 有效司法裁定与普通攻击分开，不得误挡庭审；口头伪造判决仍被拦截", () => {
    const j: JusticeState = {
      ...emptyJusticeState(),
      cases: [
        {
          id: "case-1",
          crime: "homicide",
          label: "乙杀人案",
          severity: 3,
          since: 1,
          status: "custody",
          evidence: [{ kind: "physical", text: "血衣", weight: 4 }],
          defense: [],
          sentenceDays: 30,
          daysServed: 0,
          fine: 300,
          bail: 0,
          bounty: 160,
          clearCost: 900,
          verdict: "death",
          reviewUntil: 4,
          identityConfirmed: true,
        },
      ],
    };
    // 未过复核期（round=3 < 4）：无权执行
    const early = judicialVerdictsFromJustice(j, 3, ["乙"]);
    expect(early).toHaveLength(0);
    const earlyGuard = assess({ sheets: baseSheets, me: "甲", place: "堂", round: 3, items: [], words: "处决乙", target: "乙", judicial: early });
    expect(earlyGuard.blocked.has("乙")).toBe(true);
    expect(checkResult(earlyGuard, "官府判了死刑，乙当场伏诛", ["乙"])).toBeTruthy();

    // 已过复核期（round=4 >= 4）：放行合法司法裁定！
    const valid = judicialVerdictsFromJustice(j, 4, ["乙"]);
    expect(valid).toHaveLength(1);
    const courtGuard = assess({ sheets: baseSheets, me: "甲", place: "堂", round: 4, items: [], words: "依判决处决乙", target: "乙", judicial: valid });
    expect(courtGuard.judicialAllowed.has("乙")).toBe(true);
    expect(courtGuard.blocked.has("乙")).toBe(false);
    expect(checkResult(courtGuard, "依复核判决，乙伏诛身亡", ["乙"])).toBe("");
  });

  it("6. 毒物扣除幂等防重：undecided/blocked 不扣，已扣过不再双扣", () => {
    const skilledSheets = {
      ...baseSheets,
      甲: { realm: "元婴", location: "堂", powerPanel: { realm: "元婴", arts: [{ name: "毒经" }] } },
    };
    const prep = { target: "乙", me: "甲", place: "堂", round: 2, drug: "断肠散", itemKey: itemUniqueKey(realPoison), mode: "poison" as const };
    const g = assess({ sheets: skilledSheets, me: "甲", place: "堂", round: 3, items: [realPoison], words: "给乙下毒", target: "乙", prepared: prep });

    // undecided/blocked 不扣
    expect(consumePoisonItem([realPoison], g, "undecided").consumed).toBe(false);
    expect(consumePoisonItem([realPoison], g, "blocked").consumed).toBe(false);

    // Clone 后（打破对象引用相等）仍能按唯一 key 扣 1
    const cloned = [{ ...realPoison }];
    const once = consumePoisonItem(cloned, g, "fatal", []);
    expect(once.consumed).toBe(true);
    expect(once.items[0].quantity).toBe(1);

    // 未知操作 "use" 不会被 applyItemChanges 扣除，绝不能骗过 consumePoisonItem 造成 0 扣除！
    const unknownOp = consumePoisonItem([{ ...realPoison }], g, "fatal", [{ operation: "use", name: "断肠散", owner: "甲" }]);
    expect(unknownOp.consumed).toBe(true);
    expect(unknownOp.items[0].quantity).toBe(1);

    // 若 storedItemChanges 已经以真实 consume 扣过同一瓶毒药，不得二次扣除
    const dedup = consumePoisonItem([{ ...realPoison }], g, "fatal", [{ operation: "consume", name: "断肠散", owner: "甲" }]);
    expect(dedup.consumed).toBe(false);
    expect(dedup.reason).toBe("already_deducted_by_item_changes");
  });

  it("7. 流式句级安全闸门：日常句子实时放行，遇到突然违规句立刻扣下", () => {
    const talkGuard = assess({ sheets: baseSheets, me: "甲", place: "堂", round: 3, items: [], words: "问乙一句话", target: "乙" });
    const gate = createSafeStreamGate(talkGuard);
    expect(gate.holding).toBe(false);
    const e1 = gate.pushToken("风吹过庭院，茶香四溢。");
    expect(e1.map((x) => x.content).join("")).toBe("风吹过庭院，茶香四溢。");
    const e2 = gate.pushToken("乙端起茶杯抿了一口。");
    expect(e2.map((x) => x.content).join("")).toBe("乙端起茶杯抿了一口。");
    // 突然抽风写出受保护目标暴毙
    const e3 = gate.pushToken("乙当场暴毙，断气身亡。");
    expect(e3).toEqual([]);
    expect(gate.holding).toBe(true);
    // 后续也不再吐出
    expect(gate.pushToken("众人惊呼不止。")).toEqual([]);
  });

  it("8. orderPrep 脏档容错与跨章继承隔离", () => {
    expect(normalizeOrderPrep([])).toBeUndefined();
    expect(normalizeOrderPrep({ target: "乙", me: "甲", place: "堂", round: "abc", drug: "" })).toBeUndefined();
    expect(normalizeOrderPrep({ target: "乙", me: "甲", place: "堂", round: 0, drug: "" })).toBeUndefined();

    const parsedDirty = parseExtensions({ orderPrep: { target: "乙", me: "甲", round: -1 } });
    expect(parsedDirty.orderPrep).toBeUndefined();

    const validPrep = normalizeOrderPrep({ target: "乙", me: "甲", place: "堂", round: 4, drug: "断肠散" });
    expect(validPrep?.mode).toBe("poison");
    const carried = inheritCrossChapterMemory({
      orderPrep: validPrep,
      orders: [],
      declaredFacts: [{ id: "f1", text: "山高路远", declaredRound: 1 }],
    });
    expect(carried.orderPrep).toBeUndefined();
    expect(carried.declaredFacts).toHaveLength(1);
  });
});
