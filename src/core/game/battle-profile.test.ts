/**
 * battle-profile 判别测试（maxloop 3.3：旧红新绿）· 2026-12-31 用户令
 *
 * baseline（旧行为，2026-12-31 前的实锚点）：
 *   - route.ts:459/692 maxHp[n]=100 硬编码 → 神君与炼气同血量，反杀随便发生；
 *   - route.ts:661 damage clamp(0,35) 无境界乘区 → 弱打强照样打满；
 *   - 毒只在 effect 文本里，不扣血；
 *   - 伤势不折血。
 * candidate（本模块）逐条反证上述旧行为。
 */
import { describe, it, expect } from "vitest";
import {
  battleDamageRule, battleMaxHp, ailmentsOf, injuryFactorOf,
  applyAilmentTick, ailmentFromMove, battleEntryBrief, battleEntryFor,
} from "./battle-profile";

describe("② 气血分级：境界档差伤害乘区（反杀锁死）", () => {
  it("差两大境界：弱打强 ×0.22 / 单次上限 6——打不动", () => {
    const r = battleDamageRule("练气十二层", "渡劫");
    expect(r.band).toBe("crush");
    expect(r.suppressed).toBe(true);
    expect(r.mul).toBe(0.22);
    expect(r.cap).toBe(6);
  });
  it("差两大境界：强打弱 ×2.2 / 上限 80——两三手带走", () => {
    const r = battleDamageRule("渡劫", "练气十二层");
    expect(r.band).toBe("crush");
    expect(r.suppressed).toBe(false);
    expect(r.mul).toBe(2.2);
    expect(r.cap).toBe(80);
  });
  it("同境界差四层：edge 下风 ×0.84", () => {
    const r = battleDamageRule("金丹三层", "金丹七层");
    expect(r.band).toBe("edge");
    expect(r.mul).toBe(0.84);
  });
  it("自造境界判不出：不约束（宁自由演，不用错表锁死）", () => {
    const r = battleDamageRule("域界巅峰", "渡劫");
    expect(r.bounded).toBe(false);
    expect(r.mul).toBe(1);
    expect(r.cap).toBe(35);
  });
});

describe("②③ 入场 maxHp：境界梯度 + 伤势折损", () => {
  it("无境界/认不出：回 100 基线（所有世界观不崩）", () => {
    expect(battleMaxHp({})).toBe(100);
    expect(battleMaxHp({ realm: "域界巅峰" })).toBe(100);
  });
  it("神君（realmVitalsBonus +120）：220 起——低阶摸不到这个血量", () => {
    expect(battleMaxHp({ realm: "神君" })).toBeGreaterThanOrEqual(220);
    expect(battleMaxHp({ realm: "炼气" })).toBe(100);
  });
  it("重伤入场：血量一折（旧版满血入场=根因）", () => {
    const sheet = { realm: "神君", status: { injury: "重伤垂危" } };
    expect(injuryFactorOf(sheet)).toBe(0.1);
    expect(battleMaxHp(sheet)).toBe(Math.round(battleMaxHp({ realm: "神君" }) * 0.1));
  });
  it("带伤入场：×0.7", () => {
    expect(injuryFactorOf({ status: { injury: "左臂骨裂，带伤" } })).toBe(0.7);
  });
  it("入场档案一站式：maxHp + ailments 齐活", () => {
    const e = battleEntryFor("张三", { realm: "神君", statusList: ["中毒"] });
    expect(e.maxHp).toBeGreaterThanOrEqual(220);
    expect(e.ailments.some((a) => a.kind === "poison")).toBe(true);
  });
});

describe("③ 状态变化：毒/流血 = 每轮 dot，真的扣血", () => {
  it("角色卡写中毒：每轮扣 maxHp 的 8%", () => {
    const list = ailmentsOf({ statusList: ["身中毒蛊"] }, 200);
    expect(list).toHaveLength(1);
    expect(list[0].kind).toBe("poison");
    expect(list[0].perRound).toBe(16);
  });
  it("轮首 tick：扣血落账 + 战录 events 记发作；血量见底保 1", () => {
    const battle = {
      hp: { 甲: 100, 乙: 5 },
      maxHp: { 甲: 100, 乙: 100 },
      ailments: {
        甲: [{ kind: "poison" as const, label: "七日醉", perRound: 8 }],
        乙: [{ kind: "bleed" as const, label: "血流不止", perRound: 30 }],
      },
      left: ["甲"], right: ["乙"],
    };
    const events = applyAilmentTick(battle);
    expect(battle.hp["甲"]).toBe(92);
    expect(battle.hp["乙"]).toBe(1);          // 最低保 1，不替模型写死
    expect(events.some((e) => e.includes("甲") && e.includes("-8"))).toBe(true);
  });
  it("战斗中命中带毒的招 → 目标挂 dot（本事效果真实落地）", () => {
    const ail = ailmentFromMove("袖中毒雾无声散开", "万蛊蚀心诀", 200);
    expect(ail).not.toBeNull();
    expect(ail!.kind).toBe("poison");
    expect(ail!.perRound).toBe(12);
    expect(ailmentFromMove("平平无奇一拳", "长拳", 200)).toBeNull();
  });
});

describe("④ 装备兼容：穿着才生效，损坏/未装备不进档案", () => {
  it("battleEntryBrief：未装备与损坏的装备不出现在穿着清单", () => {
    const brief = battleEntryBrief("李四", {
      realm: "金丹",
      items: [
        { name: "青霜剑", equipped: true },
        { name: "破甲残片", equipped: false },
        { name: "断裂的铁枪", damaged: true },
      ],
    });
    expect(brief).toContain("青霜剑");
    expect(brief).not.toContain("破甲残片");
    expect(brief).not.toContain("断裂的铁枪");
    expect(brief).toContain("气血上限");       // 战力卡带硬数值
  });
  it("battleEntryBrief：境界与档位写进战力卡（推演器看得见数值边界）", () => {
    const brief = battleEntryBrief("王五", { realm: "渡劫" });
    expect(brief).toContain("渡劫");
    expect(brief).toContain("战力档位");
  });
});
