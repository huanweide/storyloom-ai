import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  addWish, buildWishBoardContext, isOverdue, normalizeWishes, removeWish, setWishNote, setWishStatus, splitMilestones, toggleMilestone, wishProgress,
} from "./wish-board";
import { applyKarmaOverrides, buildKarmaContext, deriveKarmaLedger, karmaDue, normalizeKarmaSettled } from "./karma-ledger";
import { addAuraBuff, buildAuraContext, normalizeAuraBuffs, tickAuraBuffs } from "./aura-buffs";
import { advancePlots, buildPlotsContext, normalizePlots, plotsTargeting, resolvePlot, upsertPlot } from "./world-plots";
import { isWorthGossip, normalizeDistortion, recentPlayerChats } from "./world-gossip";
import { parseNpcDramaAnswer, buildNpcDramaPrompt } from "./world-npc-drama";
import { lifespanOfSheet, resolveSeclusion, interruptionOf } from "./seclusion";
import { buildBondStageContext, eventBondScore, jealousyOf, playerRelationships, stageOfScore } from "./bond-stage";
import { contributeTo, deriveFactionsFromSheets, joinFaction, rankForContribution, buildFactionsContext } from "./world-factions";
import { parseExtensions, serializeExtensions, mergeExtensions, inheritCrossChapterMemory } from "./session-extensions";

describe("心愿板", () => {
  it("立愿：一句话自动拆里程碑；重名/满 8 条不收", () => {
    expect(splitMilestones("先活下去；再查清太阴炉鼎的来历；最后逃出圣殿")).toHaveLength(3);
    let { wishes, wish } = addWish([], { text: "脱身；查清身世", round: 3, day: 10, dueDay: 20 });
    expect(wish!.milestones.map((m) => m.text)).toEqual(["脱身", "查清身世"]);
    expect(wishes).toHaveLength(1);
    expect(addWish(wishes, { text: "脱身；查清身世", round: 4 }).error).toContain("已经在了");
    for (let i = 0; i < 7; i++) wishes = addWish(wishes, { text: `心愿${i}`, round: 4 }).wishes;
    expect(wishes).toHaveLength(8);
    expect(addWish(wishes, { text: "第九个", round: 5 }).error).toContain("最多");
  });
  it("勾里程碑：进度推进、全勾自动了结、取消勾回到 active", () => {
    let { wishes, wish } = addWish([], { text: "逃出去；找到船；上岛", round: 1 });
    const key = wish!.id;
    wishes = toggleMilestone(wishes, key, "m-1", 2);
    expect(wishProgress(wishes[0])).toBe(33);
    expect(wishes[0].status).toBe("active");
    wishes = toggleMilestone(wishes, key, "m-2", 3);
    wishes = toggleMilestone(wishes, key, "m-3", 4);
    expect(wishes[0].status).toBe("done");
    expect(wishes[0].milestones.every((m) => m.done)).toBe(true);
    wishes = toggleMilestone(wishes, key, "m-3", 5);
    expect(wishes[0].status).toBe("active");
  });
  it("过期判定与提示词：到期没做成会写进提示词，但不自动失败；能改备注、删、暂停", () => {
    let { wishes, wish } = addWish([], { text: "拿到解药", round: 1, day: 5, dueDay: 10 });
    expect(isOverdue(wishes[0], 11)).toBe(true);
    expect(isOverdue(wishes[0], 10)).toBe(false);
    const ctx = buildWishBoardContext(wishes, { round: 3, day: 12 });
    expect(ctx).toContain("拿到解药");
    expect(ctx).toContain("已过期仍未做成");
    wishes = setWishNote(wishes, wish!.id, "还差一味药", 6);
    expect(wishes[0].note).toBe("还差一味药");
    wishes = setWishStatus(wishes, wish!.id, "paused", 7);
    expect(wishes[0].status).toBe("paused");
    expect(buildWishBoardContext(wishes, { round: 7, day: 12 })).toContain("暂歇");
    expect(removeWish(wishes, wish!.id)).toEqual([]);
    expect(normalizeWishes("garbage")).toEqual([]);
  });
});

describe("因果账", () => {
  const promises = [
    { id: "p1", by: "墨渊", to: "阮白", what: "护你出圣殿", madeRound: 4, dueRound: 10, condition: {}, status: "open", knownBy: [] },
    { id: "p2", by: "阮白", to: "谢长歌", what: "替他寻回残页", madeRound: 5, dueRound: 7, condition: {}, status: "broken", knownBy: [] },
  ] as any[];
  const events = [
    { id: "e1", line: "花无瑕替阮白挡下一剑", kind: "help", who: ["花无瑕", "阮白"], round: 3, weight: "notable", knownBy: [] },
    { id: "e2", line: "顾砚背叛了阮白", kind: "betray", who: ["顾砚", "阮白"], round: 6, weight: "notable", knownBy: [] },
  ] as any[];
  it("从约定/经历/流水/关系链派生账目", () => {
    const ledger = deriveKarmaLedger({ promises, events, socialLog: [{ id: "s1", round: 2, actor: "周伯", target: "阮白", verb: "heal", text: "周伯替阮白疗了伤", outcome: "ok", knownBy: [] } as any], links: [{ id: "l1", a: "阮白", b: "厉无殇", status: "severed", requestedBy: "厉无殇", round: 8, ticket: "", severReason: "当众翻脸" } as any] });
    const byId = Object.fromEntries(ledger.map((e) => [e.id, e]));
    expect(byId["promise:p1"].kind).toBe("promise");
    expect(byId["promise:p1"].status).toBe("open");
    expect(byId["promise:p2"].status).toBe("broken");
    expect(byId["event:e1"].kind).toBe("favor");
    expect(byId["event:e2"].kind).toBe("betrayal");
    expect(byId["social:s1"].kind).toBe("favor");
    expect(byId["link:l1"].kind).toBe("betrayal");
  });
  it("提示词说清谁欠谁、谁记恨；到期点出来；手标覆盖生效", () => {
    let ledger = deriveKarmaLedger({ promises, events });
    let ctx = buildKarmaContext(ledger, "阮白", 9);
    expect(ctx).toContain("墨渊应下要替你「护你出圣殿」");
    expect(ctx).toContain("你应下要替谢长歌做「替他寻回残页」");
    expect(ctx).toContain("花无瑕对你有恩");
    expect(ctx).toContain("顾砚记恨你");
    expect(karmaDue(ledger, 11).map((e) => e.id)).toEqual(["promise:p1"]);
    ledger = applyKarmaOverrides(ledger, { "promise:p1": "settled" });
    expect(ledger.find((e) => e.id === "promise:p1")!.status).toBe("settled");
    expect(buildKarmaContext(ledger, "阮白", 11)).not.toContain("护你出圣殿");
    expect(normalizeKarmaSettled({ a: "settled", b: "nonsense" })).toEqual({ a: "settled" });
  });
});

describe("气运 buff", () => {
  it("同名叠加层数封顶、淡层消失、提示词写层数", () => {
    let r = addAuraBuff([], { name: "福缘", desc: "贵人相助", round: 1 });
    expect(r.buff!.stacks).toBe(1);
    r = addAuraBuff(r.buffs, { name: "福缘", round: 2 });
    expect(r.buff!.stacks).toBe(2);
    r = addAuraBuff(r.buffs, { name: "福缘", round: 3 });
    r = addAuraBuff(r.buffs, { name: "福缘", round: 4 });
    expect(r.buff!.stacks).toBe(3);
    r = addAuraBuff(r.buffs, { name: "福缘", round: 5 });
    expect(r.buff!.stacks).toBe(3);
    expect(r.stacked).toBe(false);
    const buf = r.buffs;
    expect(tickAuraBuffs(buf, 6)).toHaveLength(1);
    expect(tickAuraBuffs(buf, 6)[0].stacks).toBe(3);
    expect(tickAuraBuffs(buf, 9)[0].stacks).toBe(2);
    expect(tickAuraBuffs(buf, 100)).toEqual([]);
    expect(buildAuraContext(buf)).toContain("福缘 ×3");
    expect(normalizeAuraBuffs(null)).toEqual([]);
  });
});

describe("暗中图谋", () => {
  it("落账、同事合并加进度、每轮加深、到点标收网", () => {
    let plots = upsertPlot([], { owner: "神君", target: "阮白", goal: "盯着阮白，她一跑就截住", allies: ["厉无殇"], round: 5 });
    expect(plots).toHaveLength(1);
    expect(plots[0].progress).toBe(15);
    expect(plots[0].allies).toEqual(["厉无殇"]);
    plots = upsertPlot(plots, { owner: "神君", target: "阮白", goal: "盯着阮白，她一跑就截住", allies: ["谢长歌"], round: 6 });
    expect(plots).toHaveLength(1);
    expect(plots[0].allies.sort()).toEqual(["厉无殇", "谢长歌"].sort());
    expect(plots[0].progress).toBeGreaterThan(15);
    plots = advancePlots(plots, 4);
    expect(plots[0].progress).toBeGreaterThanOrEqual(60);
    expect(plots[0].status).toBe("closing_in");
    const ctx = buildPlotsContext(plots, "阮白");
    expect(ctx).toContain("神君");
    expect(ctx).toContain("盯着阮白，她一跑就截住");
    expect(ctx).toContain("会真的出手");
    expect(plotsTargeting(plots, "陌生人")).toEqual([]);
    expect(buildPlotsContext(plots, "陌生人")).toBe("");
    const done = resolvePlot(plots, plots[0].id, "done");
    expect(done[0].status).toBe("done");
    expect(plotsTargeting(done, "阮白")).toEqual([]);
    expect(normalizePlots("bad")).toEqual([]);
  });
});

describe("传音降噪与失真", () => {
  it("只把重话当值得转述的；寒暄不算", () => {
    expect(isWorthGossip("我tm跑了，有没有追我")).toBe(true);
    expect(isWorthGossip("今晚月色不错")).toBe(false);
    expect(isWorthGossip("你好")).toBe(false);
  });
  it("只摘主角说出去的重话", () => {
    const threads = [{ id: "t1", kind: "dm", with: "墨渊", members: ["阮白", "墨渊"], messages: [{ id: "m1", from: "阮白", round: 3, text: "我跑了，你千万别告诉神君" }, { id: "m2", from: "墨渊", round: 3, text: "好" }, { id: "m3", from: "阮白", round: 4, text: "今天吃什么" }] }] as any;
    const chats = recentPlayerChats(threads, "阮白");
    expect(chats).toHaveLength(1);
    expect(chats[0].to).toBe("墨渊");
    expect(chats[0].text).toContain("我跑了");
  });
  it("提示词含少传音与失真规矩；解析出 distortion / plot / aura / place", () => {
    const pr = buildNpcDramaPrompt({ round: 6, cast: [{ name: "厉无殇", knows: ["神君"] }, { name: "神君", knows: ["厉无殇"] }], recentPlayerChats: [{ from: "阮白", to: "厉无殇", text: "我跑了，别告诉神君", round: 5 }] });
    expect(pr.system).toContain("传音要少而准");
    expect(pr.system).toContain("不是把话原样搬一遍");
    expect(pr.user).toContain("我跑了");
    const ans = JSON.stringify([{ from: "厉无殇", to: "神君", text: "那女人要跑，赶紧截住她！", why: "急着报信", distortion: "急报", plot: { target: "阮白", goal: "她一跑就截住" }, aura: { name: "煞气缠身", desc: "被盯上了" }, place: "渡口" }]);
    const lines = parseNpcDramaAnswer(ans, ["厉无殇", "神君", "阮白"]);
    expect(lines[0].distortion).toBe("urgent");
    expect(lines[0].plot).toEqual({ target: "阮白", goal: "她一跑就截住" });
    expect(lines[0].aura!.name).toBe("煞气缠身");
    expect(lines[0].place).toBe("渡口");
    expect(normalizeDistortion("说谎")).toBe("lie");
    expect(normalizeDistortion("胡扯")).toBeUndefined();
  });
});

describe("闭关", () => {
  it("寿元读卡：有寿元按卡，没有按常人 100 岁", () => {
    expect(lifespanOfSheet({ age: 20, lifespan: 120 })).toEqual({ ageYears: 20, lifespanYears: 120 });
    expect(lifespanOfSheet({ age: "二十岁" })).toEqual({ ageYears: 20, lifespanYears: 100 });
    expect(lifespanOfSheet(undefined).lifespanYears).toBe(100);
  });
  it("常人 100 岁寿元闭 300 年：坐化在第 80 年（20 岁起）", () => {
    const out = resolveSeclusion({ years: 300, ageYears: 20, lifespanYears: 100, prep: { guards: true, wards: true, pills: true }, threats: [], seed: 1, day: 1 });
    expect(out.kind).toBe("died");
    expect(out.yearsElapsed).toBe(80);
    expect(out.reason).toContain("坐化");
    expect(out.newDay).toBe(1 + 80 * 360);
  });
  it("寿元 1000 且准备万全：有图谋也打断不了，真能闭满 300 年", () => {
    const prep = { guards: true, wards: true, pills: true };
    expect(interruptionOf({ years: 300, prep, threats: [{ label: "神君", weight: 3 }], seed: 7 })).toBeNull();
    const out = resolveSeclusion({ years: 300, ageYears: 20, lifespanYears: 1000, prep, threats: [{ label: "神君", weight: 3 }], seed: 7, day: 10, focus: "结丹" });
    expect(out.kind).toBe("completed");
    expect(out.yearsElapsed).toBe(300);
    expect(out.fullyPrepared).toBe(true);
    expect(out.newDay).toBe(10 + 300 * 360);
    expect(out.cultivationGain).toBeGreaterThan(1000);
    expect(out.diary.join("")).toContain("收功出关");
  });
  it("没准备万全、有人盯着：闭关被打断（不死），只闭了被打断前那几年", () => {
    const intr = interruptionOf({ years: 300, prep: { guards: false, wards: false, pills: false }, threats: [{ label: "神君", weight: 2 }], seed: 7 });
    expect(intr).not.toBeNull();
    expect(intr!.year).toBeLessThanOrEqual(10);
    const out = resolveSeclusion({ years: 300, ageYears: 20, lifespanYears: 1000, prep: { guards: false, wards: false, pills: false }, threats: [{ label: "神君", weight: 2 }], seed: 7, day: 1 });
    expect(out.kind).toBe("interrupted");
    expect(out.interruptedBy).toContain("神君");
    expect(out.yearsElapsed).toBeLessThan(300);
    expect(out.diary.join("")).toContain("闭关中断");
  });
  it("无人打扰但没有寿元：闭不满就坐化；已超寿元：入定即死", () => {
    const out = resolveSeclusion({ years: 50, ageYears: 95, lifespanYears: 100, prep: { guards: true, wards: true, pills: true }, threats: [], seed: 3, day: 1 });
    expect(out.kind).toBe("died");
    expect(out.yearsElapsed).toBe(5);
    expect(resolveSeclusion({ years: 1, ageYears: 100, lifespanYears: 100, prep: { guards: true, wards: true, pills: true }, threats: [], seed: 3, day: 1 }).kind).toBe("died");
  });
});

describe("关系阶 · 修罗场 · 势力", () => {
  it("关系分阶：从 bond 与经历算；两个知交以上才有修罗场", () => {
    expect(stageOfScore(-9)).toBe("enemy");
    expect(stageOfScore(0)).toBe("acquaintance");
    expect(stageOfScore(4)).toBe("familiar");
    expect(stageOfScore(8)).toBe("close");
    expect(stageOfScore(12)).toBe("vow");
    expect(eventBondScore([{ id: "e", line: "", kind: "help", who: ["阮白", "花无瑕"], round: 1, weight: "notable", knownBy: [] } as any], "阮白", "花无瑕")).toBe(3);
    const links = [{ id: "l1", a: "阮白", b: "墨渊", status: "accepted", requestedBy: "墨渊", round: 1, ticket: "", bond: "lover" }, { id: "l2", a: "阮白", b: "谢长歌", status: "accepted", requestedBy: "谢长歌", round: 1, ticket: "", bond: "ally" }] as any[];
    const events = [{ id: "e1", line: "谢长歌救过阮白", kind: "help", who: ["谢长歌", "阮白"], round: 2, weight: "notable", knownBy: [] }, { id: "e2", line: "谢长歌又救阮白", kind: "help", who: ["谢长歌", "阮白"], round: 3, weight: "notable", knownBy: [] }] as any[];
    const rows = playerRelationships({ playerName: "阮白", links, events });
    expect(rows.find((r) => r.name === "墨渊")!.stage).toBe("vow");
    expect(rows.find((r) => r.name === "谢长歌")!.score).toBe(10);
    expect(jealousyOf(rows).join()).toContain("修罗场".length ? "谢长歌" : "");
    const ctx = buildBondStageContext({ playerName: "阮白", links, events });
    expect(ctx).toContain("道侣");
    expect(ctx).toContain("修罗场");
    expect(jealousyOf([{ name: "甲", score: 1, stage: "acquaintance" }])).toEqual([]);
  });
  it("势力：从人物卡认门派、贡献升位阶、提示词写身份", () => {
    expect(rankForContribution(0)).toBe("外门弟子");
    expect(rankForContribution(130)).toBe("亲传弟子");
    expect(rankForContribution(10000)).toBe("掌门");
    const fs1 = deriveFactionsFromSheets({
      墨渊: { role: "玄天神宫宫主", background: "玄天神宫的主人" },
      厉无殇: { faction: "玄天神宫", title: "长老" },
      阮白: { background: "药铺孤女" },
    });
    expect(fs1[0].name).toBe("玄天神宫");
    expect(fs1[0].members.sort()).toEqual(["墨渊", "厉无殇"].sort());
    const joined = joinFaction([], "玄天神宫", 3);
    expect(joined.mine[0].rank).toBe("外门弟子");
    expect(joinFaction(joined.mine, "玄天神宫", 4).error).toContain("已经");
    const raised = contributeTo(joined.mine, "玄天神宫", 130);
    expect(raised.faction!.rank).toBe("亲传弟子");
    expect(contributeTo(joined.mine, "不存在", 5).error).toContain("没有加入");
    expect(buildFactionsContext(raised.mine, "阮白")).toContain("玄天神宫 · 亲传弟子");
  });
});

describe("扩展键落库与接线（v3.39.0）", () => {
  it("parse/serialize/merge/inherit 都带上新键；不认识的值不炸", () => {
    const raw = {
      wishes: [{ id: "w1", text: "逃出圣殿", milestones: [{ id: "m-1", text: "找到钥匙", done: false }], createdRound: 1, status: "active" }],
      plots: [{ owner: "神君", target: "阮白", goal: "盯着她", progress: 20, createdRound: 5, status: "lurking" }],
      karmaSettled: { "promise:p1": "settled", bad: "nope" },
      auraBuffs: [{ name: "福缘", stacks: 2, round: 1 }],
      factions: [{ name: "玄天神宫", contribution: 130, joinedRound: 2 }],
      seclusion: { at: "x", years: 300, kind: "completed", reason: "闭满 300 年", diary: ["第 300 年：收功出关。"], newDay: 108001 },
    };
    const ext = parseExtensions(raw);
    expect(ext.wishes![0].text).toBe("逃出圣殿");
    expect(ext.plots![0].owner).toBe("神君");
    expect(ext.karmaSettled).toEqual({ "promise:p1": "settled" });
    expect(ext.auraBuffs![0].stacks).toBe(2);
    expect(ext.factions![0].rank).toBe("亲传弟子");
    expect(ext.seclusion!.years).toBe(300);
    const ser = serializeExtensions(ext);
    expect(ser.wishes).toHaveLength(1);
    expect(ser.plots).toHaveLength(1);
    expect(ser.auraBuffs).toHaveLength(1);
    expect(ser.seclusion!.kind).toBe("completed");
    const merged = mergeExtensions({ clock: { day: 9, period: 1 } }, { wishes: ext.wishes, plots: ext.plots });
    expect(merged.wishes).toHaveLength(1);
    expect(merged.plots).toHaveLength(1);
    expect(merged.clock!.day).toBe(9);
    const inherited = inheritCrossChapterMemory(raw as any);
    expect(inherited.wishes).toHaveLength(1);
    expect(inherited.auraBuffs).toHaveLength(1);
    expect(inherited.factions).toHaveLength(1);
    expect(inherited.plots).toHaveLength(1);
    expect(parseExtensions(null)).toEqual({ causality: [], declaredFacts: [], goals: [] });
  });
  it("引擎与提示词接线：引擎真的把 plots/aura 落库并喂给提示词；不再被 mergeExtensions 白名单吞掉", () => {
    const root = path.resolve(__dirname, "../../..");
    const engine = fs.readFileSync(path.join(root, "src/core/game/game-engine.ts"), "utf8");
    expect(engine).toContain("buildPlotsContext(extParsed.plots, who)");
    expect(engine).toContain("plotsForWrite = advancePlots(rawExt.plots, 1)");
    expect(engine).toContain("plotsForWrite = upsertPlot(plotsForWrite, {");
    expect(engine).toContain("auraBuffs: auraForWrite");
    expect(engine).toContain("if(!pairs.has(key))continue");
    expect(engine).toContain("acquaintances: extForWrite.acquaintances,");
    expect(engine).toContain("chatMemory: extForWrite.chatMemory,");
    expect(engine).toContain("plots: extForWrite.plots,");
    const prompts = fs.readFileSync(path.join(root, "src/core/game/game-prompts.ts"), "utf8");
    expect(prompts).toContain("ctx.plotsBoard");
    expect(prompts).toContain("ctx.wishBoard");
    expect(prompts).toContain("ctx.karmaBoard");
    const secl = fs.readFileSync(path.join(root, "src/app/api/game/world/seclusion/route.ts"), "utf8");
    expect(secl).toContain("resolveSeclusion({ totalMonths, ageYears, lifespanYears, prep, threats, focus, seed, day })");
    expect(secl).toContain("clock: newClock, plots: nextPlots, seclusion: record,");
    expect(secl).toContain("prisma.gameSaga.update({ where: { id: session.sagaId }, data: { characterSheets: nextSheets as any } })");
    expect(secl).toContain("buildChroniclePrompt(");
  });
});
