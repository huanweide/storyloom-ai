import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("@/core/llm/game-client", () => ({ completeText: vi.fn() }));

import { completeText } from "@/core/llm/game-client";
import {
  ACTION_SEMANTICS,
  buildSemanticBoard,
  classifySemanticsByRule,
  parseSemanticTags,
  reactionEventInput,
  reactionModeFor,
  reactionProfileFor,
  recentReactionOf,
  buildSemanticParsePrompt,
  normalizeGender,
  pronounOf,
  type ActionSemantic,
} from "./semantic-react";
import {
  autonomyEventInput,
  autonomyTendencyFor,
  buildAutonomyBoard,
  buildAutonomyPrompt,
  parseAutonomyLine,
  stockAutonomyLine,
} from "./autonomy";
import { generateAutonomySignals, resolveActionSemantics } from "./autonomy-runtime";
import { appendEvent, normalizeNpcEvents, type NpcEvent } from "./world-memory";
import { buildVerbReactionPrompt } from "./verb-react";
import type { VerbOutcome } from "./verb-core";

type Axes = { affection: number; trust: number; desire: number; fear: number };
function rel(axes: Partial<Axes> = {}, extra: { persuaded?: boolean; imprisoned?: boolean; dead?: boolean } = {}) {
  return {
    axes: { affection: 20, trust: 20, desire: 10, fear: 10, ...axes },
    persuaded: extra.persuaded ?? false,
    imprisoned: extra.imprisoned ?? false,
    dead: extra.dead ?? false,
  };
}
function tend(v: Partial<{ lust: number; pure: number; evil: number; kind: number }> = {}) {
  return { lust: 0, pure: 0, evil: 0, kind: 0, ...v };
}

const mockComplete = vi.mocked(completeText);
beforeEach(() => mockComplete.mockReset());

describe("语义解析：不查动词表，只归性质", () => {
  it("规则兜底能识别 强制 / 亲密 / 威胁 / 给予 / 羞辱 / 忽视", () => {
    expect(classifySemanticsByRule("我把她按在墙上")).toContain("coercion");
    expect(classifySemanticsByRule("我搂住她，吻了一下她的额头")).toContain("intimacy");
    expect(classifySemanticsByRule("我低声说再跑就别想逃")).toContain("threat");
    expect(classifySemanticsByRule("我把温茶递到她手里")).toContain("giving");
    expect(classifySemanticsByRule("我让她跪下舔干净")).toEqual(expect.arrayContaining(["humiliation"]));
    expect(classifySemanticsByRule("我不理她，转身走了")).toContain("neglect");
  });

  it("空输入与空过不产生语义", () => {
    expect(classifySemanticsByRule("")).toEqual([]);
    expect(classifySemanticsByRule("   ")).toEqual([]);
  });

  it("LLM 回包只取白名单里的标签，去重、最多三个、坏包为空", () => {
    expect(parseSemanticTags('{"tags":["coercion","intimacy","coercion","reward","hack"]}')).toEqual(["coercion", "intimacy"]);
    expect(parseSemanticTags('```json\n{"tags":["giving"]}\n```')).toEqual(["giving"]);
    expect(parseSemanticTags("不是 JSON")).toEqual([]);
    expect(parseSemanticTags('{"tags":["coercion","intimacy","threat","giving"]}').length).toBeLessThanOrEqual(3);
    expect(ACTION_SEMANTICS).toEqual(["coercion", "intimacy", "humiliation", "giving", "threat", "neglect"]);
  });

  it("语义解析提示要求六类标签、禁止判成败", () => {
    const pr = buildSemanticParsePrompt("我把她按在墙上");
    expect(pr.system).toContain("coercion");
    expect(pr.system).toContain("neglect");
    expect(pr.system).toContain("不要判断成没成");
    expect(pr.user).toContain("我把她按在墙上");
  });
});

describe("同一个语义，对不同状态的她是不同的接法", () => {
  it("强制：畏惧极高→崩溃；畏惧偏高→僵住；低信任高畏惧→挣扎；信任且亲口答应→顺从；本性淫→半推半就", () => {
    expect(reactionModeFor(rel({ fear: 85, trust: 20 }), tend(), "coercion")).toBe("collapse");
    expect(reactionModeFor(rel({ fear: 50, trust: 20, desire: 20 }), tend(), "coercion")).toBe("freeze");
    expect(reactionModeFor(rel({ fear: 30, trust: 15 }), tend(), "coercion")).toBe("struggle");
    expect(reactionModeFor(rel({ fear: 15, trust: 60, affection: 60 }, { persuaded: true }), tend(), "coercion")).toBe("submit");
    expect(reactionModeFor(rel({ fear: 15, trust: 60, affection: 60 }, { persuaded: false }), tend(), "coercion")).toBe("half");
    expect(reactionModeFor(rel({ fear: 20, trust: 45, affection: 40 }), tend({ lust: 70, pure: 5 }), "coercion")).toBe("half");
    expect(reactionModeFor(rel({ fear: 20, trust: 40 }), tend({ pure: 70 }), "coercion")).toBe("struggle");
    expect(reactionModeFor(rel({ fear: 20, trust: 55 }), tend({ pure: 70 }), "coercion")).toBe("resist");
  });

  it("亲密：高信任高情动→主动靠近；低信任→避开；高畏惧→僵住；淫荡高→主动", () => {
    expect(reactionModeFor(rel({ trust: 60, affection: 60, desire: 50 }), tend(), "intimacy")).toBe("approach");
    expect(reactionModeFor(rel({ trust: 20, fear: 10 }), tend(), "intimacy")).toBe("withdraw");
    expect(reactionModeFor(rel({ trust: 60, affection: 60, fear: 65 }), tend(), "intimacy")).toBe("freeze");
    expect(reactionModeFor(rel({ trust: 45, affection: 30 }), tend({ lust: 70 }), "intimacy")).toBe("approach");
    expect(reactionModeFor(rel({ trust: 30, affection: 30 }), tend({ pure: 65 }), "intimacy")).toBe("withdraw");
  });

  it("给予 / 威胁 / 羞辱 / 忽视 也各按轴与本性分叉", () => {
    expect(reactionModeFor(rel({ trust: 60 }), tend(), "giving")).toBe("approach");
    expect(reactionModeFor(rel({ trust: 25, fear: 10 }), tend(), "giving")).toBe("withdraw");
    expect(reactionModeFor(rel({ fear: 70 }), tend(), "threat")).toBe("collapse");
    expect(reactionModeFor(rel({ fear: 20, trust: 25 }), tend({ evil: 65 }), "threat")).toBe("resist");
    expect(reactionModeFor(rel({ trust: 40, fear: 20 }), tend({ lust: 70 }), "threat")).toBe("half");
    expect(reactionModeFor(rel({ trust: 40, fear: 10 }), tend({ lust: 70 }), "humiliation")).toBe("half");
    expect(reactionModeFor(rel({ trust: 30, fear: 10 }), tend({ pure: 70 }), "humiliation")).toBe("resist");
    expect(reactionModeFor(rel({ affection: 65, trust: 50, fear: 10 }), tend(), "neglect")).toBe("approach");
    expect(reactionModeFor(rel({ fear: 45, trust: 40 }), tend(), "neglect")).toBe("withdraw");
  });

  it("已逝不演反应（collapse）；同一输入多次判定稳定（无随机）", () => {
    const s = rel({ fear: 30, trust: 20 });
    expect(reactionModeFor(rel({}, { dead: true }), tend(), "coercion")).toBe("collapse");
    expect(reactionModeFor(s, tend(), "coercion")).toBe(reactionModeFor(s, tend(), "coercion"));
  });
});

describe("反应画像：只写她的状态，不给玩家奖励", () => {
  const profile = reactionProfileFor({
    name: "顾砚",
    state: rel({ fear: 50, trust: 20 }),
    tendency: tend(),
    semantic: "coercion",
  });

  it("画像带模式标签、演法与状态描述，正文不能跳过", () => {
    expect(profile.mode).toBe("freeze");
    expect(profile.label).toBe("僵住");
    expect(profile.acting).toContain("僵");
    expect(profile.stateNote).toContain("她");
    expect(profile.nextHint.length).toBeGreaterThan(4);
  });

  it("语义板列出语义标签与每个人的接法，并禁止在正文写标签/数值", () => {
    const board = buildSemanticBoard({ actionText: "我把她按在墙上", tags: ["coercion"], profiles: [profile] });
    expect(board).toContain("强制（coercion）");
    expect(board).toContain("顾砚");
    expect(board).toContain("僵住");
    expect(board).toContain("正文不写标签和数值");
    expect(board).toContain("未感知的人不因此反应");
    expect(board).not.toContain("+2");
    expect(buildSemanticBoard({ tags: [], profiles: [] })).toBe("");
  });

  it("反应事件只带 reactionMode/semantics/stateNote/nextHint，不含任何奖惩字段", () => {
    const input = reactionEventInput(profile, { round: 7, playerName: "阮白", semantics: ["coercion", "threat"] });
    expect(input.kind).toBe("reaction");
    expect(input.who).toEqual(["顾砚"]);
    expect(input.knownBy).toEqual(["顾砚"]);
    expect(input.turnId).toBe(7);
    expect(input.source).toBe("narrative");
    expect(input.line).toContain("顾砚");
    expect(Object.keys(input.effects).sort()).toEqual(["nextHint", "reactionMode", "semantics", "stateNote"]);
    expect(JSON.stringify(input)).not.toMatch(/relationChanged|money|reward|delta|affection|trust|\+[0-9]/);
  });

  it("写进 npcEvents 再 normalize 不丢状态；recentReactionOf 能读回", () => {
    const input = reactionEventInput(profile, { round: 7, playerName: "阮白", semantics: ["coercion", "threat"] });
    const events = normalizeNpcEvents(appendEvent([], input)) as NpcEvent[];
    expect(events).toHaveLength(1);
    expect(events[0]!.kind).toBe("reaction");
    expect(events[0]!.effects?.reactionMode).toBe("freeze");
    expect(events[0]!.effects?.semantics).toEqual(["coercion", "threat"]);
    expect(events[0]!.effects?.stateNote).toContain("顾砚");
    expect(events[0]!.effects?.stateNote).toContain("僵");
    const back = recentReactionOf(events, "顾砚");
    expect(back?.mode).toBe("freeze");
    expect(back?.stateNote).toBe(events[0]!.effects?.stateNote);
    expect(back?.semantics).toEqual(["coercion", "threat"]);
    expect(recentReactionOf(events, "旁人")).toBeNull();
  });

  it("性别代称：男角色用「他」不写成「她」；反应事件、余波与自主提示都按性别走", () => {
    expect(normalizeGender("男")).toBe("male");
    expect(normalizeGender("female")).toBe("female");
    expect(normalizeGender("女")).toBe("female");
    expect(normalizeGender("male")).toBe("male");
    expect(normalizeGender("")).toBe("");
    expect(pronounOf("男")).toBe("他");
    expect(pronounOf("女")).toBe("她");
    const male = reactionProfileFor({ name: "厉无殇", state: rel({ fear: 50, trust: 20 }), tendency: tend(), semantic: "coercion", gender: "男" });
    expect(male.pronoun).toBe("他");
    expect(male.acting).not.toContain("她");
    expect(male.stateNote).not.toContain("她");
    const ev = reactionEventInput(male, { round: 5, playerName: "阮白", semantics: ["coercion"] });
    expect(ev.effects.stateNote).not.toContain("她");
    expect(ev.effects.stateNote).toMatch(/他|厉无殇/);
    expect(ev.line).not.toContain("她");
    const pr = buildAutonomyPrompt({ name: "厉无殇", state: rel({ trust: 60, affection: 55 }), tendency: tend(), tendencyDef: autonomyTendencyFor({ state: rel({ trust: 60, affection: 55 }), tendency: tend() }), gender: "男" });
    expect(pr.system).toContain("男性");
    expect(pr.system).toContain("一律用「他」指代");
    expect(pr.user).toContain("厉无殇是男性");
  });
});

describe("自主行为：她的反应改变她下一步做什么", () => {
  it("上一步的余波决定她此刻的倾向（机械照做→找由头避开；半推半就→试探靠近又退回；主动→迎上来）", () => {
    const s = rel({ trust: 56, affection: 52, fear: 15 });
    expect(autonomyTendencyFor({ state: s, tendency: tend(), recentMode: "mechanical" }).id).toBe("avoid");
    expect(autonomyTendencyFor({ state: s, tendency: tend(), recentMode: "half" }).id).toBe("test-retreat");
    expect(autonomyTendencyFor({ state: s, tendency: tend(), recentMode: "approach" }).id).toBe("seek");
    expect(autonomyTendencyFor({ state: s, tendency: tend(), recentMode: "collapse" }).id).toBe("hide");
    expect(autonomyTendencyFor({ state: s, tendency: tend(), recentMode: "struggle" }).id).toBe("guard");
    expect(autonomyTendencyFor({ state: s, tendency: tend(), recentMode: null }).id).toBe("speak");
  });

  it("没有余波时按四轴与本性四刻面推：高畏惧低信任→躲；情动升信任不足→试探；高信任高好感→主动开口；淫荡高→靠近；纯净高→安静做小事", () => {
    expect(autonomyTendencyFor({ state: rel({ fear: 70, trust: 20 }), tendency: tend() }).id).toBe("hide");
    expect(autonomyTendencyFor({ state: rel({ desire: 55, trust: 30 }), tendency: tend() }).id).toBe("test-retreat");
    expect(autonomyTendencyFor({ state: rel({ trust: 60, affection: 55 }), tendency: tend() }).id).toBe("speak");
    expect(autonomyTendencyFor({ state: rel({ trust: 50, affection: 30 }), tendency: tend({ lust: 65 }) }).id).toBe("seek");
    expect(autonomyTendencyFor({ state: rel({ trust: 30, fear: 10 }), tendency: tend({ pure: 65 }) }).id).toBe("small-kind");
    expect(autonomyTendencyFor({ state: rel({ trust: 30, fear: 10 }), tendency: tend() }).id).toBe("quiet");
    expect(autonomyTendencyFor({ state: rel({ fear: 60, trust: 20 }, { imprisoned: true }), tendency: tend(), restrained: true }).id).toBe("untie");
  });

  it("回路：玩家强制→她僵住→写 npcEvents→下一轮自主行为读到 freeze→倾向缩在角落（不再等指令）", () => {
    const profile = reactionProfileFor({ name: "顾砚", state: rel({ fear: 50, trust: 20 }), tendency: tend(), semantic: "coercion" });
    const events = normalizeNpcEvents(appendEvent([], reactionEventInput(profile, { round: 7, playerName: "阮白", semantics: ["coercion"] })));
    const recent = recentReactionOf(events, "顾砚");
    const t = autonomyTendencyFor({ state: rel({ fear: 50, trust: 20 }), tendency: tend(), recentMode: recent?.mode });
    expect(t.id).toBe("hide");
    const signal = { name: "顾砚", line: stockAutonomyLine("顾砚", t), tendencyId: t.id, tendencyLabel: t.label, source: "stock" as const, recentMode: recent?.mode, recentNote: recent?.stateNote };
    const board = buildAutonomyBoard([signal]);
    expect(board).toContain("自主行为信号");
    expect(board).toContain("顾砚（缩在角落）");
    expect(board).toContain("顾砚");
    expect(board).toContain("僵住");
    expect(board).toContain("不许当作没发生");
  });

  it("自主信号提示带状态/倾向/禁止数值，解析拒绝带数值或等待指令的句子", () => {
    const t = autonomyTendencyFor({ state: rel({ trust: 60, affection: 55 }), tendency: tend() });
    const pr = buildAutonomyPrompt({ name: "顾砚", state: rel({ trust: 60, affection: 55 }), tendency: tend(), tendencyDef: t, recentNote: "她耳根红了。", place: "揽月殿" });
    expect(pr.system).toContain("顾砚");
    expect(pr.system).toContain(t.shape.slice(0, 8));
    expect(pr.system).toContain("绝对不写");
    expect(pr.user).toContain("揽月殿");
    expect(pr.user).toContain("耳根");
    expect(parseAutonomyLine('{"line":"顾砚没等你进来就抬了头，手还搭在门框上。"}')).toBe("顾砚没等你进来就抬了头，手还搭在门框上。");
    expect(parseAutonomyLine('{"line":"她好感度 +2，信任上升。"}')).toBe("");
    expect(parseAutonomyLine("她等待着你的指令。")).toBe("");
    expect(parseAutonomyLine("")).toBe("");
  });

  it("模型失败用保底句：每个倾向都有她自己的动作且带名字", () => {
    const ids: Array<Parameters<typeof autonomyTendencyFor>[0]> = [
      { state: rel({ fear: 70, trust: 20 }) },
      { state: rel({ trust: 60, affection: 55 }) },
    ];
    for (const input of ids) {
      const t = autonomyTendencyFor(input);
      const line = stockAutonomyLine("顾砚", t);
      expect(line).toContain("顾砚");
      expect(line.length).toBeGreaterThan(8);
      expect(line).not.toMatch(/等待指令|好感|信任|奖励/);
    }
  });

  it("自主事件写入 npcEvents 保留倾向，不含奖励；normalize 后仍是 autonomy", () => {
    const input = autonomyEventInput("顾砚", "顾砚缩在角落，没看你。", 8, "hide");
    expect(input.kind).toBe("autonomy");
    expect(input.source).toBe("autonomy");
    expect(input.turnId).toBe(8);
    expect(Object.keys(input.effects)).toEqual(["autonomyTendency"]);
    expect(JSON.stringify(input)).not.toMatch(/relationChanged|money|reward|delta/);
    const events = normalizeNpcEvents(appendEvent([], input));
    expect(events[0]!.kind).toBe("autonomy");
    expect(events[0]!.source).toBe("autonomy");
    expect(events[0]!.effects?.autonomyTendency).toBe("hide");
  });
});

describe("运行时：LLM 优先，失败退回纯函数兜底", () => {
  it("LLM 给出语义标签时优先用 LLM", async () => {
    mockComplete.mockResolvedValueOnce('{"tags":["coercion","intimacy"]}');
    const r = await resolveActionSemantics("我把她按在墙上，低头贴近");
    expect(r.source).toBe("llm");
    expect(r.tags).toEqual(["coercion", "intimacy"]);
  });

  it("LLM 失败退回字面规则", async () => {
    mockComplete.mockRejectedValueOnce(new Error("network"));
    const r = await resolveActionSemantics("我把她按在墙上");
    expect(mockComplete).toHaveBeenCalledTimes(1);
    expect(r.source).toBe("rule");
    expect(r.tags).toContain("coercion");
  });

  it("LLM 明确给空 tags 时不强行套规则", async () => {
    mockComplete.mockResolvedValueOnce('{"tags":[]}');
    const r = await resolveActionSemantics("我递给她一杯茶");
    expect(r.source).toBe("llm");
    expect(r.tags).toEqual([]);
  });

  it("空过不调模型", async () => {
    const r = await resolveActionSemantics("（空过）");
    expect(r.tags).toEqual([]);
    expect(mockComplete).not.toHaveBeenCalled();
  });

  it("自主信号：模型给句就用，模型失败用保底且仍是她自己的动作", async () => {
    mockComplete.mockResolvedValueOnce('{"line":"顾砚没等你进来就抬了头，手还搭在门框上。"}');
    const ok = await generateAutonomySignals({ people: [{ name: "顾砚", state: rel({ trust: 60, affection: 55 }), tendency: tend() }], place: "揽月殿" });
    expect(ok).toHaveLength(1);
    expect(ok[0]!.source).toBe("llm");
    expect(ok[0]!.line).toContain("门框");

    mockComplete.mockRejectedValueOnce(new Error("timeout"));
    const bad = await generateAutonomySignals({ people: [{ name: "顾砚", state: rel({ trust: 60, affection: 55 }), tendency: tend() }] });
    expect(bad[0]!.source).toBe("stock");
    expect(bad[0]!.line).toContain("顾砚");
    expect(bad[0]!.tendencyId).toBe("speak");
  });

  it("男角色的自主信号即使模型写了「她」也纠正为「他」", async () => {
    mockComplete.mockResolvedValueOnce('{"line":"她把袖口那道裂线绕在指节上，没抬眼看人。"}');
    const ok = await generateAutonomySignals({ people: [{ name: "厉无殇", state: rel({ trust: 60, affection: 55 }), tendency: tend(), gender: "男" }] });
    expect(ok[0]!.source).toBe("llm");
    expect(ok[0]!.line).not.toContain("她");
    expect(ok[0]!.line).toContain("他");
  });
});

describe("接线与即时回话", () => {
  it("verb-react 的即时回话读她最近一次反应状态（只读状态不读分）", () => {
    const outcome = { status: "done", line: "碰到了她的手", countsAttempt: true } as unknown as VerbOutcome;
    const base = { verb: "touch" as const, actor: "阮白", target: "顾砚", outcome, round: 3 };
    const withState = buildVerbReactionPrompt({ ...base, recentState: "她往后缩了缩，避开你的视线。" });
    expect(withState.user).toContain("余波");
    expect(withState.user).toContain("往后缩了缩");
    const without = buildVerbReactionPrompt(base);
    expect(without.user).not.toContain("余波");
  });

  it("engine / prompt / types / verbs 接线串都在（防静默失效）", () => {
    const root = process.cwd();
    const engine = readFileSync(join(root, "src/core/game/game-engine.ts"), "utf8");
    const prompts = readFileSync(join(root, "src/core/game/game-prompts.ts"), "utf8");
    const types = readFileSync(join(root, "src/core/game/types.ts"), "utf8");
    const verbs = readFileSync(join(root, "src/app/api/game/world/verbs/route.ts"), "utf8");
    expect(engine).toContain("intentTask=interpretTurn(");
    expect(engine).toContain("const sem = await intentTask");
    expect(engine).toContain("await generateAutonomySignals(");
    expect(engine).toContain("ctx.semanticBoard = buildSemanticBoard");
    expect(engine).toContain("ctx.autonomyBoard = buildAutonomyBoard(autos)");
    expect(engine).toContain("emergenceEventInputs.push(reactionEventInput(p,");
    expect(engine).toContain("emergenceEventInputs.push(autonomyEventInput(sig.name,");
    expect(engine).toMatch(/eventsForFinalWrite\s*=\s*appendEvent\(eventsForFinalWrite,\s*evInput\)/);
    expect(engine).toContain("const recent = recentReactionOf(extParsed.npcEvents, n)");
    expect(prompts).toContain("ctx.semanticBoard");
    expect(prompts).toContain("ctx.autonomyBoard");
    expect(types).toContain("semanticBoard?: string");
    expect(types).toContain("autonomyBoard?: string");
    expect(verbs).toContain("recentState: recentReaction?.stateNote || \"\"");
  });
});

// 保证类型导入被使用（语义字面量集合与 ActionSemantic 对齐）
const _semanticTypeCheck: ActionSemantic[] = ["coercion", "intimacy", "humiliation", "giving", "threat", "neglect"];
void _semanticTypeCheck;
