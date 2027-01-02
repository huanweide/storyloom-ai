import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  RELAY_ASK_MARKER,
  RELAY_ASK_MAX_PER_ROUND,
  RELAY_ASK_QUESTION_MAX,
  buildRelayAskPrompt,
  cleanRelayQuestion,
  parseRelayAskAnswer,
  relayAskEventLine,
  stockRelayAskAnswer,
} from "./relay-ask";
import { DEFAULT_WORLD_SETTINGS, normalizeWorldSettings } from "./npc-line";

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

describe("信息裂变 · 默认关闭（v3.58.0）", () => {
  it("WorldSettings 默认 infoFission=false，旧档/脏值都落到关", () => {
    expect(DEFAULT_WORLD_SETTINGS.infoFission).toBe(false);
    expect(normalizeWorldSettings(undefined).infoFission).toBe(false);
    expect(normalizeWorldSettings({}).infoFission).toBe(false);
    expect(normalizeWorldSettings({ infoFission: "yes" as never }).infoFission).toBe(false);
    expect(normalizeWorldSettings({ infoFission: true }).infoFission).toBe(true);
    expect(normalizeWorldSettings({ infoFission: false }).infoFission).toBe(false);
  });

  it("开或关不影响其余世界开关", () => {
    const s = normalizeWorldSettings({ infoFission: true, allLive: false, chaptersPerRound: 2, semanticExtract: false });
    expect(s.infoFission).toBe(true);
    expect(s.allLive).toBe(false);
    expect(s.chaptersPerRound).toBe(2);
    expect(s.semanticExtract).toBe(false);
    expect(s.itemCards).toBe(true);
  });

  it("引擎三处自动传音都受 infoFission 闸门：npcDrama 不调模型、relay 不发种子、chat confide 被拦", () => {
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("if (!infoFissionEarly) return [];");
    expect(engine).not.toContain("parseRelayBatchAnswer(");
    expect(engine).toContain("freezeNpcThreads: !infoFissionEarly");
    const round = read("src/core/game/world-social-round.ts");
    expect(round).toContain("freezeNpcThreads?: boolean");
    expect(round).toContain("if (due.length && !input.narrativeDriven && !input.freezeNpcThreads)");
    const chat = read("src/app/api/game/world/chat/route.ts");
    expect(chat).toContain("const infoFissionOn = normalizeWorldSettings((session.saga as any)?.worldSettings).infoFission;");
    expect(chat).not.toContain("applyNpcMessages({");
    expect(chat).toContain("worldSettings: true");
  });

  it("设置面板有「信息裂变（NPC 自行传音）」开关，走 PATCH 合并保存", () => {
    const panel = read("src/components/game/saga/CharacterSheetPanel.tsx");
    expect(panel).toContain("信息裂变（NPC 自行传音）");
    expect(panel).toContain("const toggleFission = async (next: boolean)");
    expect(panel).toContain("infoFission: next");
    expect(panel).toContain("checked={!!world.infoFission}");
    expect(panel).toContain("每轮至多 1 次");
  });
});

describe("托人传音打听 · 数额与内容（v3.58.0）", () => {
  it("每轮至多 1 次，问题 60 字内", () => {
    expect(RELAY_ASK_MAX_PER_ROUND).toBe(1);
    expect(RELAY_ASK_QUESTION_MAX).toBe(60);
    expect(RELAY_ASK_MARKER).toBe("受托传音");
    expect(cleanRelayQuestion("  帮我  问问青鸾\t最近在哪  ")).toBe("帮我 问问青鸾 最近在哪");
    expect(cleanRelayQuestion("问".repeat(120)).length).toBe(60);
    expect(cleanRelayQuestion(null)).toBe("");
  });

  it("提示词带上托付人、传话人、被问人的人设与问题，只要 ask/answer 两句", () => {
    const pr = buildRelayAskPrompt({
      me: "阮白",
      via: "顾砚",
      viaCard: "道侣；冷面热心",
      to: "青鸾",
      toCard: "守礼疏离",
      question: "神君今夜在何处",
    });
    expect(pr.system).toContain('{"ask":"…","answer":"…"}');
    expect(pr.system).toContain("阮白托顾砚传音向青鸾打听");
    expect(pr.user).toContain("【托付的人】阮白");
    expect(pr.user).toContain("顾砚：道侣；冷面热心");
    expect(pr.user).toContain("青鸾：守礼疏离");
    expect(pr.user).toContain("【要打听的事】神君今夜在何处");
  });

  it("解析回执：纯 JSON 与带围栏都认，坏 JSON/缺字段→null", () => {
    expect(parseRelayAskAnswer('{"ask":"青鸾姑娘，阮白托我问一句：神君可在？","answer":"神君在殿中，不见外客。"}')).toEqual({
      ask: "青鸾姑娘，阮白托我问一句：神君可在？",
      answer: "神君在殿中，不见外客。",
    });
    const fenced = parseRelayAskAnswer('```json\n{"ask":"问一句","answer":"答一句"}\n```');
    expect(fenced).toEqual({ ask: "问一句", answer: "答一句" });
    expect(parseRelayAskAnswer("没有 JSON")).toBeNull();
    expect(parseRelayAskAnswer('{"ask":"","answer":"答"}')).toBeNull();
    expect(parseRelayAskAnswer("{bad")).toBeNull();
    expect(parseRelayAskAnswer(null)).toBeNull();
  });

  it("保底话术不编造答案；事件句带「受托传音」记号可供计数", () => {
    const stock = stockRelayAskAnswer("青鸾");
    expect(stock.ask).toContain("青鸾");
    expect(stock.answer.length).toBeGreaterThan(2);
    const line = relayAskEventLine({ me: "阮白", via: "顾砚", to: "青鸾", question: "神君今夜在何处", answer: "神君在殿中。" });
    expect(line).toContain("顾砚受阮白所托");
    expect(line).toContain("传音向青鸾打听「神君今夜在何处」");
    expect(line).toContain("青鸾答：「神君在殿中。」");
    expect(line).toContain("受托传音");
  });

  it("路由：按本轮「受托传音」计数、超限 429、落 notable 事件、走玩家主动的小调用", () => {
    const route = read("src/app/api/game/world/relay-ask/route.ts");
    expect(route).toContain("e.round === round && String(e.line || \"\").includes(RELAY_ASK_MARKER)");
    expect(route).toContain("used >= RELAY_ASK_MAX_PER_ROUND");
    expect(route).toContain("status: 429");
    expect(route).toContain("每轮至多 ${RELAY_ASK_MAX_PER_ROUND} 次");
    expect(route).toContain("maxTokens: 240");
    expect(route).toContain("kind: \"talk\"");
    expect(route).toContain("weight: \"notable\"");
    expect(route).toContain("stateWriter.updateSession(sessionId");
    expect(route).toContain("appendEvent(current.ext.npcEvents");
    expect(route).toContain("remaining: Math.max(0, RELAY_ASK_MAX_PER_ROUND - used - 1)");
    expect(route).not.toContain("infoFission) return NextResponse.json({ ok: false");
  });

  it("传音面板：有「托打听」入口、目标选择、60 字输入与结果回执", () => {
    const ui = read("src/components/game/saga/ChatCenter.tsx");
    expect(ui).toContain("托打听");
    expect(ui).toContain("托{active}传音问");
    expect(ui).toContain("/api/game/world/relay-ask");
    expect(ui).toContain("maxLength={60}");
    expect(ui).toContain("每轮至多 1 次，本轮已用");
    expect(ui).toContain("setAskRes(null)");
  });
});
