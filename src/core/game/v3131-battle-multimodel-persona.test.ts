import { describe, expect, it } from "vitest";
import { begin, resolveExchange, step, type Context } from "./battle-exchange";
import { chooseOppositeModel, profileFighterCombat } from "./battle-persona";
import { effectOf, visualFor } from "./study-loadout";
import { mergeBattleNarrative } from "./battle-narrative";

function mkCtx(): Context {
  return {
    me: "阿飞",
    sheets: {
      阿飞: {
        role: "快剑游侠",
        personality: "冷峻寡言，出手极快",
        abilities: ["小李飞刀", "追风刺"],
        weapons: ["飞刀"],
        place: "市集",
      },
      洪七公: {
        role: "丐帮帮主",
        personality: "豪爽不羁，前辈宗师",
        abilities: ["亢龙有悔", "打狗棒法"],
        weapons: ["竹杖"],
        place: "市集",
      },
      黄药师: {
        role: "东邪宗师",
        personality: "孤傲儒雅，精通奇门",
        abilities: ["落英神剑掌", "碧玉灵箫"],
        place: "市集",
      },
      欧阳锋: {
        role: "西毒",
        personality: "阴狠毒辣，心机深沉",
        abilities: ["蛤蟆功", "灵蛇杖法"],
        place: "市集",
      },
    },
    items: [
      { name: "薄刃飞刀", owner: "主角", quantity: 1, equipped: true },
      { name: "金疮符", owner: "主角", quantity: 2, usable: { kind: "heal", power: 20 } },
    ],
    ext: { places: { current: "市集" } },
    sagaId: "s-persona",
    sessionId: "sess-persona",
    round: 1,
  };
}

describe("battle-persona · 不同角色不同流派与多模型博弈", () => {
  it("按人物卡与兵器推导截然不同的战斗流派与采样温度", () => {
    const c = mkCtx();
    const afei = profileFighterCombat("阿飞", c.sheets.阿飞, c.items);
    const hong = profileFighterCombat("洪七公", c.sheets.洪七公, []);
    const huang = profileFighterCombat("黄药师", c.sheets.黄药师, []);
    const ouyang = profileFighterCombat("欧阳锋", c.sheets.欧阳锋, []);
    expect(afei.archetype).toBe("assassin");
    expect(hong.archetype).toBe("grandmaster");
    expect(huang.archetype).toBe("tactician");
    expect(ouyang.archetype).toBe("venom");
    expect(new Set([afei.styleLabel, hong.styleLabel, huang.styleLabel, ouyang.styleLabel]).size).toBe(4);
    expect(ouyang.temperature).toBeGreaterThan(hong.temperature);
  });

  it("硅基流动配置下，为交锋双方分配不同家族大语言模型", () => {
    const cfg = {
      baseURL: "https://api.siliconflow.cn/v1",
      architectModel: "deepseek-ai/DeepSeek-V4.1-Flash",
    };
    const mA = chooseOppositeModel("阿飞", ["洪七公"], "assassin", cfg);
    const mB = chooseOppositeModel("洪七公", ["阿飞"], "grandmaster", cfg);
    expect(mA).toBeTruthy();
    expect(mB).toBeTruthy();
    expect(mA).not.toBe(mB);
  });
});

describe("study-loadout · 不同人物招式差异化视觉色板", () => {
  it("降龙/打狗/落英/小李 各有专属色调与招式轨型", () => {
    expect(effectOf("亢龙有悔").tone).toBe("sun");
    expect(effectOf("打狗棒法").tone).toBe("wind");
    expect(effectOf("落英神剑掌").tone).toBe("petal");
    expect(effectOf("小李飞刀").tone).toBe("shadow");
    expect(visualFor("小李", "hit")).toBe("hidden");
    expect(visualFor("亢龙有悔", "hit")).toBe("ranged");
    expect(visualFor("打狗棒法", "hit")).toBe("attack");
  });
});

describe("小说化战报与正文同步", () => {
  it("去重复路数提示、去面板数字腔，保留武侠伤势描写与招式流派元信息", async () => {
    const c = mkCtx();
    c.sheets.阿飞.study = { lessons: [{ source: "teach", name: "小李飞刀", xp: 5, need: 3, teacher: "李寻欢" }] };
    const b = begin(c, { left: ["阿飞"], right: ["洪七公"], mode: "spar" });
    const renamed = step(c, b, { kind: "rename", skill: "小李飞刀", alias: "追魂小李", battleId: b.id, revision: b.revision });
    const next = await resolveExchange(
      c,
      renamed,
      { kind: "attack", target: "p1", skill: "小李飞刀", stance: "heavy", battleId: b.id, revision: renamed.revision },
      async (sys, _p, meta) => {
        expect(sys).toContain("宗师沉劲");
        expect(meta?.archetype).toBe("grandmaster");
        meta?.onModelUsed?.("Qwen/Qwen2.5-72B-Instruct");
        return JSON.stringify({
          action: "counter",
          move: "亢龙有悔",
          scene: "洪七公踏前沉腰，掌风如潮",
          words: "来得好！",
        });
      },
    );
    const round = next.rounds.at(-1)!;
    expect(round.narration).not.toMatch(/气血减\d|受创\d/);
    expect((round.narration.match(/路数/g) || []).length).toBeLessThanOrEqual(1);
    expect(round.narration).toContain("踏前沉腰，掌风如潮");
    expect(round.narration).not.toContain("洪七公洪七公");
    expect(round.moves[0].effects?.model).toBe("Qwen/Qwen2.5-72B-Instruct");
    expect(round.moves[1].effects?.model).toBe("Qwen/Qwen2.5-72B-Instruct");
    expect(round.moves[0].damage).toBeGreaterThan(0);
    expect(round.moves[1].damage).toBeGreaterThan(0);
  });

  it("背景故事提及毒功不误判为毒锋，且过滤非战斗情报特长", async () => {
    const c = mkCtx();
    c.sheets.洪七公.background = "曾与西毒欧阳锋数次交手，亦曾险中其毒计。";
    c.sheets.洪七公.abilities = ["丐帮天下耳目", "降龙十八掌"];
    expect(profileFighterCombat("洪七公", c.sheets.洪七公, []).archetype).toBe("grandmaster");
    const b = begin(c, { left: ["阿飞"], right: ["洪七公"], mode: "spar" });
    await resolveExchange(
      c,
      b,
      { kind: "attack", target: "p1", skill: "小李飞刀", battleId: b.id, revision: b.revision },
      async (_s, p) => {
        const env = JSON.parse(p);
        expect(env.本人.可用招式).not.toContain("丐帮天下耳目");
        expect(env.本人.可用招式).toContain("降龙十八掌");
        return JSON.stringify({ action: "block" });
      },
    );
  });

  it("行囊 use 动作可消耗物品并生效", () => {
    const c = mkCtx();
    const b = begin(c, { left: ["阿飞"], right: ["洪七公"], mode: "spar" });
    b.fighters[0].hp = 40;
    const next = step(c, b, { kind: "bag", op: "use", item: "金疮符", battleId: b.id, revision: b.revision });
    expect(next.fighters[0].hp).toBe(60);
    expect(c.items[1].quantity).toBe(1);
  });

  it("mergeBattleNarrative 多次同步幂等不叠加", () => {
    const first = mergeBattleNarrative("夜风微凉。", "arena_1", "阿飞拔刀，洪七公沉掌相迎。");
    const second = mergeBattleNarrative(first.narrative, "arena_1", "阿飞拔刀，洪七公沉掌相迎。胜负已分。");
    expect((second.narrative.match(/【战录·arena_1】/g) || []).length).toBe(1);
    expect(second.narrative).toContain("胜负已分。");
  });
});
