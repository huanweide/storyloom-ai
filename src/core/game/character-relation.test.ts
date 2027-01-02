import { describe, expect, it } from "vitest";
import { createRelationReader, fillTurnRelations, bumpSagaRelations } from "./character-relation";
import { applyRelationReceipts, parseRelationReceipt } from "./relation-narrative";
import { applyRelations, type RelationInput } from "./relation-ledger";
import { seedRelationState } from "./relation-state";

const target = "青松";
const me = "红叶";
const initial = { affection: 52, trust: 61, desire: 6, fear: 2 };
function fresh() {
  return { me, sheets: {
    青松: { relationState: { axes: initial, imprisoned: false, persuaded: true, flag: "保留" }, rank: 7 },
    红叶: {},
    木兰: { relations: [{name: me, relation:"师父"}] },
  }, sagaRelations: { 青松: { level: 15, reason: "旧识" } } };
}

function step(action: Partial<RelationInput>, raw = "") {
  const ctx = fresh();
  const input: RelationInput = { target, verb: "gift", outcome: "success", ...action };
  const { changes } = applyRelations(ctx.sagaRelations, [input]);
  const receipts = parseRelationReceipt(raw, Object.keys(ctx.sheets));
  const read = createRelationReader(ctx);
  const result = applyRelationReceipts(ctx.sheets, fillTurnRelations(changes, input, receipts, read, me), { seed: name => read(name).state });
  expect(ctx.sheets.青松.relationState.axes).toEqual(initial);
  return { ...result, sheet: result.sheets.青松 as any };
}
describe("行动和传音共用人物栏的四轴", () => {
  it("接礼入账并保留旧档与门槛", () => {
    const out = step({});
    expect(out.sheet.relationState.axes).toEqual({ ...initial, affection: 55, trust: 62 });
    expect(out.sheet.relationState).toMatchObject({ persuaded: true, flag: "保留" });
    expect(out.sheet.rank).toBe(7);
    expect(out.applied).toHaveLength(1);
  });
  it("描述无结算不猜变化，自己不算目标", () => {
    expect(step({verb:"describe", actionText:"看星空"}).applied).toEqual([]);
    expect(step({target:me}, '[{"name":"红叶","fear":5}]').applied).toEqual([]);
  });
  it("模型明确变化优先，同一轴不重复，其他轴照常补齐", () => {
    const out = step({}, '[{"name":"青松","affection":-2,"fear":2,"note":"他不喜欢这份礼"}]');
    expect(out.sheet.relationState.axes).toEqual({ ...initial, affection: 50, trust: 62, fear: 4 });
    expect(out.sheet.relationState.lastScene).toBe("他不喜欢这份礼");
  });
  it("现实行动按种类覆盖关联属性，失手不奖励亲近", () => {
    const threats = step({ verb:"describe", actionText:"威胁青松离开" });
    expect(threats.sheet.relationState.axes.fear).toBeGreaterThan(initial.fear);
    expect(threats.sheet.relationState.axes.trust).toBeLessThan(initial.trust);
    expect(step({ verb:"dual" }).sheet.relationState.axes.desire).toBeGreaterThan(initial.desire);
    expect(step({ verb:"dual", outcome:"fail" }).sheet.relationState.axes.desire).toBe(initial.desire);
    expect(step({ verb:"steal", outcome:"fail" }).sheet.relationState.axes.trust).toBeLessThan(initial.trust);
  });
  it("传音增量同步到已有卡，群聊分人，不凭空创建角色", () => {
    const ctx = fresh();
    const old = createRelationReader(ctx)("木兰").state.axes;
    const result = bumpSagaRelations(ctx, {青松:3,木兰:-2,路人:1,红叶:3});
    const read = createRelationReader({ ...ctx, sheets: result.sheets, sagaRelations: result.next });
    expect(read(target).state.axes).toEqual({ ...initial, affection: 55 });
    expect(result.next.青松.level).toBe(18);
    expect(read("木兰").state.axes).toEqual({ ...old, affection: old.affection-2 });
    expect(result.sheets).not.toHaveProperty("路人");
    expect(result.next).not.toHaveProperty("红叶");
    expect(ctx.sagaRelations.青松.level).toBe(15);
  });
  it("传音只落真实增量，封顶或零增量不重复记", () => {
    const ctx = fresh();
    ctx.sagaRelations.青松.level=99;
    const result = bumpSagaRelations(ctx,{青松:5,木兰:0});
    expect((result.sheets.青松 as any).relationState.axes.affection).toBe(53);
    expect(bumpSagaRelations({...ctx, sagaRelations:result.next}, {青松:3}).sheets).toBe(ctx.sheets);
  });
});
