/**
 * W4 接引擎测试：回执结算与 applyRelations 逐项等价
 */
import { describe, it, expect } from "vitest";
import { applyRelations, type RelationMap } from "./relation-ledger";
import { applyRelationChangesByReceipts } from "./turn-settlement";

describe("W4 · 关系变化走回执结算与 applyRelations 等价", () => {
  it("普通成功/失败/代价三类动作：新表与 applied.next 完全一致", () => {
    type RelInput = Parameters<typeof applyRelations>[1][number];
    const cases: Array<{ prev: RelationMap | null; target: string; verb: RelInput["verb"]; outcome: RelInput["outcome"] }> = [
      { prev: null as RelationMap | null, target: "苏绾", verb: "talk" as const, outcome: "success" as const },
      { prev: { 苏绾: { level: 10, reason: "" } }, target: "苏绾", verb: "dual" as const, outcome: "fail" as const },
      { prev: { 沈砚: { level: -95, reason: "" } }, target: "沈砚", verb: "kill" as const, outcome: "cost" as const },
      { prev: { 苏绾: { level: 95, reason: "" } }, target: "苏绾", verb: "gift" as const, outcome: "success" as const }, // 夹取边界 95→100
    ];
    for (const c of cases) {
      const applied = applyRelations(c.prev, [{ verb: c.verb, outcome: c.outcome, target: c.target }]);
      const settled = applyRelationChangesByReceipts(c.prev, applied.changes, 3);
      expect(settled.next).toEqual(applied.next);
      expect(settled.appliedIds.length).toBe(applied.changes.length);
    }
  });

  it("目击者折算：多条变化都正确落到回执结算结果", () => {
    const prev: RelationMap = { 苏绾: { level: 0, reason: "" }, 沈砚: { level: 5, reason: "" } };
    const applied = applyRelations(prev, [
      { verb: "spar", outcome: "success", target: "苏绾", witnesses: ["沈砚"] },
    ]);
    expect(applied.changes.length).toBe(2);
    const settled = applyRelationChangesByReceipts(prev, applied.changes, 4);
    expect(settled.next).toEqual(applied.next);
    expect(settled.next["苏绾"].reason).toBe(applied.changes.find((c) => c.name === "苏绾")!.reason);
    expect(settled.next["沈砚"]).toEqual({ level: applied.next["沈砚"].level, reason: "他看见了" });
  });

  it("没有变化（changes 为空）→ 原表不变", () => {
    const prev: RelationMap = { 苏绾: { level: 3, reason: "旧" } };
    const settled = applyRelationChangesByReceipts(prev, [], 1);
    expect(settled.next).toEqual(prev);
    expect(settled.next).not.toBe(prev);
    expect(settled.appliedIds).toEqual([]);
  });

  it("带 actionFamily 兜底的 describe 动作同样等价", () => {
    const prev: RelationMap = { 苏绾: { level: 0, reason: "" } };
    const applied = applyRelations(prev, [
      { verb: "describe", outcome: "cost", target: "苏绾", actionText: "推下悬崖", actionType: "custom" },
    ]);
    const settled = applyRelationChangesByReceipts(prev, applied.changes, 2);
    expect(settled.next).toEqual(applied.next);
  });
});
