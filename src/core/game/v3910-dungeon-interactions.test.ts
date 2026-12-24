import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { applyTrainingButton, normalizeTrainingState } from "./training-buttons";
import { applyPhysiology } from "./training-physiology";
import { CHAT_ROUND_CAP, applyFreeChat, buildDungeonChatPrompt, normalizeCustomRules } from "./dungeon-chat";
import { actionReadiness, dungeonMilestones, dungeonWarnings, suggestNextAction } from "./dungeon-coach";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const BASE = () => normalizeTrainingState({ rules: ["hygiene", "no_masturbation", "no_orgasm"], stamina: 80, mood: 50, dependency: 20, resistance: 30 });

describe("v3.91.0 · 暗牢：自定义规矩 / 自由聊天推演 / 穿脱衣 / 昏倒·内射·延迟显脉", () => {
  it("自定义规矩：去重、压缩空白、截到 24 字、最多 8 条，并计入 3–6 条规则平衡", () => {
    expect(normalizeCustomRules(["  不许对别人笑  ", "不许对别人笑", "每句回答前先叫主人", "", 123])).toEqual(["不许对别人笑", "每句回答前先叫主人", "123"]);
    expect(normalizeCustomRules(Array.from({ length: 12 }, (_, i) => `规矩${i}`))).toHaveLength(8);
    expect(normalizeCustomRules(["x".repeat(40)])[0]).toHaveLength(24);

    const two = normalizeTrainingState({ rules: [], customRules: ["规矩一", "规矩二"], spoiling: 0 });
    const r2 = applyTrainingButton({ state: two, buttonId: "encourage", actor: "阮白", target: "阮白", round: 1 });
    expect(r2.ok).toBe(true);
    expect(r2.state.spoiling).toBe(2); // 2 条 < 3：娇惯 +2

    const three = normalizeTrainingState({ rules: [], customRules: ["规矩一", "规矩二", "规矩三"], spoiling: 0 });
    const r3 = applyTrainingButton({ state: three, buttonId: "encourage", actor: "阮白", target: "阮白", round: 1 });
    expect(r3.ok).toBe(true);
    expect(r3.state.spoiling).toBe(0); // 3 条：不触发漂移
    expect(dungeonMilestones(three).find((m) => m.id === "rule_balance")?.done).toBe(true);
  });

  it("自由聊天：安抚/命令会小幅增减数值；单句≤6、每轮总涨幅≤12，超过就只对话不加点", () => {
    const s0 = BASE();
    const a = applyFreeChat({ state: s0, text: "乖，别怕，我陪着你", actor: "阮白", target: "阮白", round: 5, nowIso: "2026-12-24T00:00:00.000Z", replyOverride: "……嗯。" });
    expect(a.ok).toBe(true);
    expect(a.fixedReply).toBe("……嗯。");
    expect(a.state.dependency).toBeGreaterThan(s0.dependency);
    expect(a.state.mood).toBeGreaterThan(s0.mood);
    const oneMsgGain = a.spent;
    expect(oneMsgGain).toBeGreaterThan(0);
    expect(oneMsgGain).toBeLessThanOrEqual(6);

    let s = a.state;
    let last = a;
    for (let i = 0; i < 5; i += 1) {
      last = applyFreeChat({ state: s, text: `乖，别怕，我陪着你${"～".repeat(i + 1)}`, actor: "阮白", target: "阮白", round: 5, replyOverride: "……" });
      expect(last.ok).toBe(true);
      s = last.state;
    }
    expect(s.chatRound).toBe(5);
    expect(s.chatSpent).toBeLessThanOrEqual(CHAT_ROUND_CAP);
    expect(last.spent).toBe(s.chatSpent);
    expect(last.budgetLeft).toBeGreaterThanOrEqual(0);
    expect(s.chatLog.length).toBe(12);
    expect(s.chatLog[0]).toMatchObject({ role: "user", round: 5, text: "乖，别怕，我陪着你" });
    expect(s.chatLog[1]).toMatchObject({ role: "her", round: 5, text: "……嗯。" });

    // 新的轮次重置本轮涨幅
    const nextRound = applyFreeChat({ state: s, text: "乖，别怕，我陪着你", actor: "阮白", target: "阮白", round: 6, replyOverride: "……" });
    expect(nextRound.ok).toBe(true);
    expect(nextRound.state.chatRound).toBe(6);
    expect(nextRound.spent).toBeLessThanOrEqual(6);
    expect(nextRound.spent).toBeGreaterThan(0);
  });

  it("聊天：自定义规矩与状态进入提示词；空话/昏倒被拦截；露骨挑逗可能高潮并触发「禁止高潮」违约", () => {
    const s = normalizeTrainingState({ rules: ["no_orgasm", "hygiene", "no_masturbation"], customRules: ["每句回答前先叫主人"], dependency: 60, mood: 70, resistance: 20 });
    const prompt = buildDungeonChatPrompt({ actor: "阮白", target: "青鸾", text: "叫一声听听", state: s, round: 3 });
    expect(prompt.system).toContain("青鸾");
    expect(prompt.system).not.toContain("未成年");
    expect(prompt.user).toContain("每句回答前先叫主人");
    expect(prompt.user).toContain("禁止高潮");
    expect(prompt.user).toContain("叫一声听听");

    const empty = applyFreeChat({ state: s, text: "   ", actor: "阮白", target: "青鸾", round: 3 });
    expect(empty.ok).toBe(false);
    const faint = applyFreeChat({ state: { ...s, fainted: true }, text: "乖", actor: "阮白", target: "青鸾", round: 3 });
    expect(faint.ok).toBe(false);
    expect(faint.error).toContain("昏倒");

    let breached = false;
    let hit = false;
    for (let i = 0; i < 40 && !breached; i += 1) {
      const r = applyFreeChat({ state: { ...s, chatRound: i, chatSpent: 0 }, text: `湿了……想要我弄你吗（${i}）`, actor: "阮白", target: "青鸾", round: i, replyOverride: "……" });
      expect(r.ok).toBe(true);
      if (r.climax) hit = true;
      if (r.ruleBreach && r.ruleBreach.includes("禁止高潮")) breached = true;
    }
    expect(hit).toBe(true);
    expect(breached).toBe(true);
  });

  it("昏倒：体力见底当场昏倒、普通按钮与聊天全锁，洗浴才能醒来并恢复体力", () => {
    const s0 = normalizeTrainingState({ stamina: 8, rules: ["hygiene", "no_masturbation", "no_orgasm"] });
    const flog = applyTrainingButton({ state: s0, buttonId: "flog", actor: "阮白", target: "青鸾", round: 3 });
    expect(flog.ok).toBe(true);
    expect(flog.state.stamina).toBe(2);
    expect(flog.fainted).toBe(true);
    expect(flog.state.fainted).toBe(true);
    expect(flog.fixedReply).toContain("昏倒");
    expect(flog.fixedReply).toContain("眼前一黑");

    const locked = applyTrainingButton({ state: flog.state, buttonId: "oral", actor: "阮白", target: "青鸾", round: 4 });
    expect(locked.ok).toBe(false);
    expect(locked.error).toContain("昏倒");
    expect(actionReadiness("oral", flog.state).status).toBe("locked");
    expect(actionReadiness("bath", flog.state).status).toBe("ready");
    expect(suggestNextAction(flog.state).actionId).toBe("bath");
    expect(dungeonWarnings(flog.state).some((w) => w.tone === "danger" && w.text.includes("昏倒"))).toBe(true);

    const bath = applyTrainingButton({ state: flog.state, buttonId: "bath", actor: "阮白", target: "青鸾", round: 4 });
    expect(bath.ok).toBe(true);
    expect(bath.state.fainted).toBe(false);
    expect(bath.state.stamina).toBeGreaterThanOrEqual(45);
    expect(bath.state.hygiene).toBe(95);

    // 额外按钮表同样被昏倒拦截
    const ex = applyTrainingButton({ state: flog.state, buttonId: "self_masturbation", actor: "阮白", target: "青鸾", round: 4 });
    expect(ex.ok).toBe(false);
  });

  it("被内射/怀孕：插入式高潮可能内射并留下种子，怀孕要过 4–6 轮才显脉，提前绝不泄漏", () => {
    const s0 = BASE();
    let creampieSeen = false;
    let pregnant: ReturnType<typeof normalizeTrainingState> | null = null;
    const conceivedRoundRef: { value: number } = { value: 0 };
    for (let round = 1; round <= 80 && !pregnant; round += 1) {
      const r = applyTrainingButton({ state: s0, buttonId: "vaginal", actor: "阮白", target: "青鸾", round });
      expect(r.ok).toBe(true);
      expect(r.climax).toBe(true);
      if (r.creampie) {
        creampieSeen = true;
        expect(r.state.creampieCount || 0).toBeGreaterThanOrEqual(1);
        expect(r.state.lastCreampieRound).toBe(round);
        expect(r.deltas.join("|")).toContain("被内射");
        expect(r.fixedReply).not.toContain("身孕");
        if (r.state.pregnancy) {
          pregnant = r.state;
          conceivedRoundRef.value = round;
        }
      }
      if (!r.creampie) expect(r.fixedReply).not.toContain("被内射");
    }
    expect(creampieSeen).toBe(true);
    expect(pregnant).toBeTruthy();
    const p = pregnant!.pregnancy!;
    expect(p.confirmed).toBe(false);
    expect(p.revealRound - p.conceivedRound).toBeGreaterThanOrEqual(4);
    expect(p.revealRound - p.conceivedRound).toBeLessThanOrEqual(6);
    expect(p.conceivedRound).toBe(conceivedRoundRef.value);

    // 显脉前一轮：仍不确认、无提示
    const before = applyPhysiology(pregnant!, { round: p.revealRound - 1, actionId: "bath", climax: false, target: "青鸾" });
    expect(before.state.pregnancy?.confirmed).toBe(false);
    expect(before.pregnancyNotice).toBeUndefined();
    expect(pregnant!.chatLog.join("")).not.toContain("身孕");

    // 到显脉轮次：确认并给出喜脉提示
    const at = applyPhysiology(pregnant!, { round: p.revealRound, actionId: "bath", climax: false, target: "青鸾" });
    expect(at.state.pregnancy?.confirmed).toBe(true);
    expect(at.state.pregnancy?.confirmedRound).toBe(p.revealRound);
    expect(at.pregnancyNotice).toContain("身孕");
    expect(dungeonWarnings(at.state).some((w) => w.text.includes("身孕"))).toBe(true);
  });

  it("路由/面板/样式已接好：set_dress/set_custom_rules/chat 写回同一人物卡，Doll3D 按衣层同步", () => {
    const route = read("src/app/api/game/world/dungeon/route.ts");
    expect(route).toContain('action === "chat"');
    expect(route).toContain("applyFreeChat");
    expect(route).toContain('action === "set_custom_rules"');
    expect(route).toContain('action === "set_dress"');
    expect(route).toContain("worn[slot] = { ...w, state: \"off\" }");
    expect(route).toContain("trainingState: res.state");
    const panel = read("src/components/game/saga/DungeonPanel.tsx");
    expect(panel).toContain("data-dress=\"nude\"");
    expect(panel).toContain("data-dress=\"clothed\"");
    expect(panel).toContain("data-chat=\"free\"");
    expect(panel).toContain("set_custom_rules");
    expect(panel).toContain("pinkLayersFromAttire");
    expect(panel).toContain("attire={cur.attire}");
    expect(panel).toContain("CHAT_ROUND_CAP");
    const css = read("src/styles/dungeon-hardcore.css");
    expect(css).toContain(".dg-dressbar");
    expect(css).toContain(".dg-chat-input");
    expect(css).toContain(".dg-custom-rule");
  });
});
