import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { applyRelationReceipts, buildRelationBoard, parseRelationReceipt } from "./relation-narrative";
import { defaultRelationState, normalizeRelationState, type RelationState } from "./relation-state";
import { parseGameOutput } from "./game-prompts";

function stateWith(patch: Omit<Partial<RelationState>, "axes"> & { axes?: Partial<RelationState["axes"]> } = {}): Record<string, unknown> {
  const base: RelationState = defaultRelationState();
  const s: RelationState = {
    ...base,
    ...patch,
    axes: { ...base.axes, ...(patch.axes || {}) },
    history: patch.history || base.history,
    chat: patch.chat || base.chat,
  };
  return { ...s, ...(patch as any), lastScene: "上次她红着脸别过头。" } as unknown as Record<string, unknown>;
}

describe("v3.77.0 关系板 buildRelationBoard", () => {
  it("只列在场且已有关系状态的人；不相干的人与不在场的人不进板", () => {
    const sheets = {
      顾砚: { relationState: stateWith({ axes: { affection: 78, trust: 70, desire: 50, fear: 5 }, persuaded: true, persuasionNote: "我信你，也愿意把自己交给你" }) },
      青鸾: { relationState: stateWith({ axes: { affection: 30, trust: 42, desire: 20, fear: 10 } }) },
      路人: { relationState: stateWith({}) },
      无状态者: { name: "无状态者" },
    };
    const board = buildRelationBoard({ sheets, present: ["阮白", "顾砚", "青鸾", "无状态者"], me: "阮白" });
    expect(board).toContain("【关系此刻");
    expect(board).toContain("顾砚：");
    expect(board).toContain("好感 78 / 信任 70 / 情动 50 / 畏惧 5");
    expect(board).toContain("倾心");
    expect(board).toContain("我信你，也愿意把自己交给你".slice(0, 4));
    expect(board).toContain("上次相处：上次她红着脸别过头");
    expect(board).toContain("青鸾：");
    expect(board).not.toContain("路人：");
    expect(board).not.toContain("无状态者：");
    expect(board).not.toContain("阮白：");
  });

  it("没有在场关系状态或主角自己时返回空串，不污染提示词", () => {
    expect(buildRelationBoard({ sheets: null, present: ["顾砚"], me: "阮白" })).toBe("");
    expect(buildRelationBoard({ sheets: { 顾砚: { relationState: stateWith({}) } }, present: ["阮白"], me: "阮白" })).toBe("");
    expect(buildRelationBoard({ sheets: {}, present: [], me: "阮白" })).toBe("");
  });

  it("囚禁线把地点、压力与「不许写成欣然顺从」一起交给正文", () => {
    const sheets = { 青鸾: { relationState: stateWith({ imprisoned: true, imprisonPlace: "后山石室", pressure: 45, axes: { fear: 40, trust: 30 } }) } };
    const board = buildRelationBoard({ sheets, present: ["青鸾"], me: "阮白" });
    expect(board).toContain("后山石室");
    expect(board).toContain("被囚禁");
    expect(board).toContain("已经有人起疑");
    expect(board).toContain("绝不许写成欣然顺从");
    expect(board).not.toContain("已亲口答应并记得");
  });

  it("回执规则写在板上：只记四轴、不解锁门槛、正文不报数值", () => {
    const sheets = { 顾砚: { relationState: stateWith({}) } };
    const board = buildRelationBoard({ sheets, present: ["顾砚"] });
    expect(board).toContain("===关系回执===");
    expect(board).toContain("RELATION|");
    expect(board).toContain("正文里绝不许念出数字");
    expect(board).toContain("不会替你解锁说服、囚禁或调教门槛");
  });
});

describe("v3.77.0 关系回执 parseRelationReceipt", () => {
  it("只收已知人物；夹到 ±5 取整；丢掉 0 与非法数值；缺 note 有保底", () => {
    const raw = JSON.stringify({ changes: [
      { name: "顾砚", affection: 9, trust: -12, desire: 0, fear: 2.6, note: "她见你护着她，心里软了" },
      { name: "陌生人", affection: 3, trust: 3 },
      { name: "青鸾", affection: "abc", desire: -1 },
    ] });
    const got = parseRelationReceipt(raw, ["顾砚", "青鸾"]);
    expect(got).toHaveLength(2);
    expect(got[0]).toEqual({ name: "顾砚", delta: { affection: 5, trust: -5, fear: 3 }, note: "她见你护着她，心里软了" });
    expect(got[1].name).toBe("青鸾");
    expect(got[1].delta).toEqual({ desire: -1 });
    expect(got[1].note.length).toBeGreaterThan(0);
  });

  it("容忍多行 RELATION 与裸数组，忽略写坏的 JSON", () => {
    const raw = [
      '{"changes":[{"name":"顾砚","trust":1,"note":"一句实话"}]}',
      'not json at all',
      '[{"name":"青鸾","fear":2}]',
    ].join("\n");
    const got = parseRelationReceipt(raw, ["顾砚", "青鸾"]);
    expect(got.map((r) => r.name)).toEqual(["顾砚", "青鸾"]);
  });

  it("限流：同一人最多 3 条、总条数最多 6 条", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ name: "顾砚", affection: 1 }));
    expect(parseRelationReceipt(JSON.stringify({ changes: many }), ["顾砚"])).toHaveLength(3);
    const across = Array.from({ length: 8 }, () => ({ name: "顾砚", affection: 1 }));
    expect(parseRelationReceipt(JSON.stringify({ changes: across }), ["顾砚", "青鸾"]).length).toBeLessThanOrEqual(6);
  });

  it("空串 / null / 写坏返回空数组", () => {
    expect(parseRelationReceipt("", ["顾砚"])).toEqual([]);
    expect(parseRelationReceipt(null, ["顾砚"])).toEqual([]);
    expect(parseRelationReceipt("{oops", ["顾砚"])).toEqual([]);
  });
});

describe("v3.77.0 关系回执落账 applyRelationReceipts", () => {
  it("把相处记进四轴、history 与 lastScene；不改说服/囚禁/压力，也不动别人", () => {
    const rawA = stateWith({ axes: { affection: 58, trust: 54, desire: 20, fear: 8 }, persuaded: false, imprisoned: false, pressure: 0 });
    const rawB = stateWith({ imprisoned: true, imprisonPlace: "石室", pressure: 33, persuaded: false });
    const sheets = { 顾砚: { name: "顾砚", relationState: rawA, extra: "keep" }, 青鸾: { name: "青鸾", relationState: rawB } };
    const receipts = parseRelationReceipt(
      JSON.stringify({ changes: [
        { name: "顾砚", affection: 3, trust: 2, fear: -1, persuaded: true, imprisoned: true, pressure: 99, note: "她愿意听你把话说完" },
        { name: "青鸾", affection: 2, fear: 1, imprisoned: false, pressure: 0, note: "你没有逼她" },
      ] }),
      ["顾砚", "青鸾"],
    );
    const out = applyRelationReceipts(sheets, receipts, { at: "2026-12-23T21:00:00.000Z", kind: "narrative" });
    expect(out.applied.map((a) => a.name)).toEqual(["顾砚", "青鸾"]);
    const a = out.sheets.顾砚 as any;
    expect(a.relationState.axes).toEqual({ affection: 61, trust: 56, desire: 20, fear: 7 });
    expect(a.relationState.persuaded).toBe(false);
    expect(a.relationState.imprisoned).toBe(false);
    expect(a.relationState.pressure).toBe(0);
    expect(a.relationState.lastScene).toContain("愿意听你把话说完");
    expect(a.relationState.history.at(-1)).toMatchObject({ kind: "narrative", text: "她愿意听你把话说完", deltas: { affection: 3, trust: 2, fear: -1 } });
    expect(a.relationState.updatedAt).toBe("2026-12-23T21:00:00.000Z");
    expect(a.extra).toBe("keep");
    const b = out.sheets.青鸾 as any;
    expect(b.relationState.imprisoned).toBe(true);
    expect(b.relationState.pressure).toBe(33);
    expect(b.relationState.axes.affection).toBe(Math.min(100, Number(rawB.axes && (rawB.axes as any).affection) + 2));
    // 原对象不被就地改写
    expect((sheets.顾砚.relationState as any).axes.affection).toBe(58);
  });

  it("没有 relationState 的人被懒初始化并 upsert；不存在于 sheets 的人仍不写库", () => {
    const sheets = { 新面孔: { name: "新面孔" }, 顾砚: { relationState: stateWith({}) } };
    const out = applyRelationReceipts(sheets, [{ name: "新面孔", delta: { affection: 3 }, note: "x" }, { name: "不存在", delta: { trust: 1 }, note: "y" }]);
    expect(out.applied.map((a) => a.name)).toEqual(["新面孔"]);
    const neu = (out.sheets as Record<string, any>).新面孔;
    expect(neu.relationState.axes.affection).toBeGreaterThan(0);
    expect(neu.relationState.lastScene).toBe("x");
    expect((out.sheets as Record<string, any>).不存在).toBeUndefined();
    expect((sheets.新面孔 as any).relationState).toBeUndefined(); // 原对象不被就地改写
  });
});

describe("v3.77.0 主叙事回执解析 parseGameOutput", () => {
  it("从 ===关系回执=== 段抽走 RELATION 原文，不把回执行漏进玩家正文", () => {
    const raw = [
      "她把茶推到你面前，耳根有点红。",
      "",
      "1. 接过茶",
      "2. 起身告辞",
      "",
      "===关系回执===",
      'RELATION|{"changes":[{"name":"顾砚","affection":1,"trust":1,"note":"你记得她的口味"}]}',
    ].join("\n");
    const parsed = parseGameOutput(raw);
    expect(parsed.relationRaw).toContain('"name":"顾砚"');
    expect(parsed.relationRaw).not.toContain("RELATION|");
    expect(parsed.narrative).not.toContain("关系回执");
    expect(parsed.narrative).not.toContain("RELATION");
    expect(parsed.narrative).toContain("她把茶推到你面前");
  });

  it("内联的 RELATION 行不会残留在正文里；没有回执时为 null", () => {
    const raw = "她笑了。\nRELATION|{\"changes\":[{\"name\":\"青鸾\",\"trust\":1}]}\n\n1. 继续";
    const parsed = parseGameOutput(raw);
    expect(parsed.relationRaw).toContain("青鸾");
    expect(parsed.narrative).not.toContain("RELATION");
    expect(parseGameOutput("普通正文。\n1. 看看").relationRaw).toBeNull();
  });
});

describe("v3.77.0 接线", () => {
  const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
  it("主引擎读板并注入提示词", () => {
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("buildRelationBoard({ sheets: attireSheets, present: presentNames, me: who })");
    expect(engine).toContain("ctx.relationBoard");
    expect(engine).toContain('from "./relation-narrative"');
    const prompts = read("src/core/game/game-prompts.ts");
    expect(prompts).toContain("ctx.relationBoard ? `\\n\\n${ctx.relationBoard}` : \"\"");
    expect(prompts).toContain("ctx.relationBoard");
    const types = read("src/core/game/types.ts");
    expect(types).toContain("relationBoard?: string;");
  });
  it("主引擎用 stateWriter 落关系回执并回传 relationUpdates", () => {
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("parseRelationReceipt(parsed.relationRaw, knownNames)");
    expect(engine).toContain("await editSaga(sagaId, async (tx)");
    expect(engine).toContain("fillTurnRelations(changes, action, explicit");
    expect(engine).toContain("applyRelationReceipts(sheets, receipts");
    expect(engine).toMatch(/relationUpdates,/);
  });
  it("提示词钉了关系回执规则与尾提醒，回执不再残留正文", () => {
    const prompts = read("src/core/game/game-prompts.ts");
    expect(prompts).toContain("关系回执（v3.77.0");
    expect(prompts).toContain("===关系回执===");
    expect(prompts).toContain('RELATION| 加一行 JSON');
    expect(prompts).toMatch(/RELATION\|RESULT\|/);
  });
});

// 防止未使用告警：normalize 在落账后被用于形态校验的行为也确认一次
it("normalizeRelationState 不把回执引入的额外门槛字段当真", () => {
  const s = normalizeRelationState({ axes: { affection: 10 }, persuaded: "yes", imprisoned: 1 });
  expect(s.persuaded).toBe(false);
  expect(s.imprisoned).toBe(false);
});
