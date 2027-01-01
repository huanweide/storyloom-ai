/**
 * ability-ledger.test.ts —— 能力体系账本测试（TDD 红测先行）
 *
 * 用户令（2026-12-16）：「我修炼了剑法，就有了剑法的能力；功法升级了，也会升级能力。
 * 一些不需要的，可以分成生活技能和战斗技能，而不是什么都放进去。通过语义判断就行了，
 * 这其实也是一种填表。」
 *
 * 能力 = 角色卡上的结构化事实，不是数值面板。抽出来的能力喂给检定官（sheetBrief），
 * 由 LLM 判断"这次用不用得上"，不做正则数值碾压。
 */
import { describe, it, expect } from "vitest";
import {
  applyAbilityOps,
  toSheetLines,
  classifyAbility,
  type AbilityOp,
  type AbilityEntry,
} from "./ability-ledger";

const base: AbilityEntry[] = [
  { name: "基础剑法", category: "combat", level: 1, source: "前传", round: 0 },
];

describe("classifyAbility · 生活/战斗分两类，不是什么都塞", () => {
  it("功法武技归战斗", () => {
    expect(classifyAbility("青云剑诀", "修炼青云剑诀有成")).toBe("combat");
    expect(classifyAbility("铁布衫", "习得铁布衫")).toBe("combat");
    expect(classifyAbility("金钟罩", "练成金钟罩")).toBe("combat");
  });
  it("琴棋书画医厨归生活", () => {
    expect(classifyAbility("抚琴", "学会了抚琴")).toBe("life");
    expect(classifyAbility("医术", "跟随药师学医")).toBe("life");
    expect(classifyAbility("烹饪", "学会烹饪")).toBe("life");
  });
  it("判不出来的归杂项，不硬塞", () => {
    expect(classifyAbility("未知之物", "若有所悟")).toBe("misc");
  });
});

describe("applyAbilityOps · 语义抽取的 insert/update 落账", () => {
  it("修炼新能力 = insert 一条战斗能力", () => {
    const ops: AbilityOp[] = [
      { op: "insert", name: "流云剑法", category: "combat", level: 1, source: "修炼", round: 3 },
    ];
    const out = applyAbilityOps(base, ops);
    expect(out).toHaveLength(2);
    expect(out[1]).toMatchObject({ name: "流云剑法", category: "combat", level: 1 });
  });

  it("功法升级 = update 同一条等级，不新增重复行", () => {
    const ops: AbilityOp[] = [
      { op: "update", name: "基础剑法", level: 2, round: 5 },
    ];
    const out = applyAbilityOps(base, ops);
    expect(out).toHaveLength(1);
    expect(out[0].level).toBe(2);
    expect(out[0].name).toBe("基础剑法");
  });

  it("升级不会降级：update 的等级低于现值则忽略", () => {
    const ops: AbilityOp[] = [{ op: "update", name: "基础剑法", level: 1, round: 6 }];
    const out = applyAbilityOps(base, ops);
    expect(out[0].level).toBe(1);
    expect(out[0].round).toBe(0); // 没被低等级更新污染
  });

  it("名称零杜撰：insert 空白名/超长名被丢弃", () => {
    const ops: AbilityOp[] = [
      { op: "insert", name: "", category: "combat", level: 1, round: 3 },
      { op: "insert", name: "这是一段长得离谱完全不像能力名字的句子超过二十字了", category: "combat", level: 1, round: 3 },
      { op: "insert", name: "   ", category: "life", level: 1, round: 3 },
    ];
    expect(applyAbilityOps(base, ops)).toHaveLength(1);
  });

  it("update 一个不存在的能力 = 当作 insert（语义抽取常见）", () => {
    const ops: AbilityOp[] = [{ op: "update", name: "轻身术", category: "combat", level: 1, round: 7 }];
    const out = applyAbilityOps(base, ops);
    expect(out.find((e) => e.name === "轻身术")).toMatchObject({ level: 1, category: "combat" });
  });

  it("等级封顶 10，类别非法归 misc", () => {
    const ops: AbilityOp[] = [
      { op: "insert", name: "炼体", category: "combat" as any, level: 999, round: 1 },
      { op: "insert", name: "种花", category: "nonsense" as any, level: 1, round: 1 },
    ];
    const out = applyAbilityOps([], ops);
    expect(out.find((e) => e.name === "炼体")!.level).toBe(10);
    expect(out.find((e) => e.name === "种花")!.category).toBe("misc");
  });

  it("能力总数封顶 24，超出的新能力丢弃（防膨胀）", () => {
    const many: AbilityEntry[] = Array.from({ length: 24 }, (_, i) => ({
      name: `能力${i}`, category: "combat" as const, level: 1, source: "", round: 0,
    }));
    const out = applyAbilityOps(many, [
      { op: "insert", name: "第25个", category: "combat", level: 1, round: 1 },
    ]);
    expect(out).toHaveLength(24);
    expect(out.find((e) => e.name === "第25个")).toBeUndefined();
  });

  it("不 mutate 输入", () => {
    const snapshot = JSON.stringify(base);
    applyAbilityOps(base, [{ op: "update", name: "基础剑法", level: 5, round: 9 }]);
    expect(JSON.stringify(base)).toBe(snapshot);
  });
});

describe("toSheetLines · 写回角色卡 abilities/moves 的文本", () => {
  it("战斗能力带等级后缀，能喂给检定官", () => {
    const lines = toSheetLines([{ name: "流云剑法", category: "combat", level: 3, source: "修炼", round: 2 }]);
    expect(lines.combat).toContain("流云剑法（三层）");
    expect(lines.life).toHaveLength(0);
  });

  it("生活能力与战斗能力分开写，不混进 moves", () => {
    const lines = toSheetLines([
      { name: "流云剑法", category: "combat", level: 1, source: "", round: 0 },
      { name: "抚琴", category: "life", level: 2, source: "", round: 0 },
    ]);
    expect(lines.combat).toHaveLength(1);
    expect(lines.life).toEqual(["抚琴（二层）"]);
  });

  it("杂项不写回（用户：不需要的分出去，不是什么都放进去）", () => {
    const lines = toSheetLines([
      { name: "似有所悟", category: "misc", level: 1, source: "", round: 0 },
      { name: "轻身术", category: "combat", level: 1, source: "", round: 0 },
    ]);
    expect(lines.combat).toEqual(["轻身术（一层）"]);
    expect(lines.life).toHaveLength(0);
  });
});
