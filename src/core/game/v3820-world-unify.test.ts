import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { appendEvent, markEventsConsumed, normalizeNpcEvents, pendingEventsOf, renderPendingEventsBoard } from "./world-memory";
import { canExecuteWorldAction, pronounOfSheet, resolvePresentNames, resolveTargetPresence } from "./world-action";
import { attackEventKind, attackRelationDelta } from "./body-attack";
import { applyRelationReceipts, buildRelationBoard } from "./relation-narrative";
import { seedRelationState } from "./relation-state";
import { buildGameSystemPrompt } from "./game-prompts";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

describe("v3.82.0 · 面板不再是平行世界：同前提 / 同事实 / 同记忆", () => {
  it("在场：顾砚在云桥，揽月殿里的面板就不能对他伸手；场景名单优先、人物卡地点兜底", () => {
    const ext: any = { places: { current: "揽月殿" } };
    const sheets = { 阮白: {}, 顾砚: { status: { location: "云桥" } } };
    const absent = resolveTargetPresence({ me: "阮白", target: "顾砚", sheets, ext });
    expect(absent.present).toBe(false);
    expect(absent.reason).toContain("云桥");
    expect(resolveTargetPresence({ me: "阮白", target: "阮白", sheets, ext }).present).toBe(true);
    expect(resolveTargetPresence({ me: "阮白", target: "顾砚", sheets, ext, scenePresent: ["顾砚"], scenePlace: "揽月殿" }).present).toBe(true);
    expect(resolveTargetPresence({ me: "阮白", target: "顾砚", sheets, ext, scenePresent: [], scenePlace: "揽月殿" }).present).toBe(false);
    expect(resolvePresentNames({ me: "阮白", candidateNames: ["阮白", "顾砚"], sheets, ext })).toEqual(["阮白"]);
    const chk = canExecuteWorldAction({ verb: "attire", target: "顾砚" }, { me: "阮白", sheets, ext });
    expect(chk.allowed).toBe(false);
    expect(chk.code).toBe("ABSENT");
    expect(chk.reason).toContain("不在你身边");
  });

  it("关系前提：没被说服没到阈值前调教不可发起；说服并过线后放行；人称按人物卡性别", () => {
    const ext: any = { places: { current: "揽月殿" } };
    const low = { 阮白: {}, 顾砚: { status: { location: "揽月殿", gender: "male" }, relationState: seedRelationState({}) } };
    const blocked = canExecuteWorldAction({ verb: "train", target: "顾砚" }, { me: "阮白", sheets: low, ext });
    expect(blocked.allowed).toBe(false);
    expect(blocked.code).toBe("RELATION_GATE");
    expect(blocked.reason).toContain("他不会让你这样做");

    const goodState = seedRelationState({ existing: { axes: { affection: 82, trust: 80, desire: 40, fear: 12 }, persuaded: true, chat: [], history: [] } });
    const high = { 阮白: {}, 顾砚: { status: { location: "揽月殿", gender: "male" }, relationState: goodState } };
    const ok = canExecuteWorldAction({ verb: "train", target: "顾砚" }, { me: "阮白", sheets: high, ext });
    expect(ok.allowed).toBe(true);
    expect(pronounOfSheet(high.顾砚)).toBe("他");
    expect(pronounOfSheet({ gender: "female" })).toBe("她");
  });

  it("关系板文案按人物卡性别用他/她（不再把顾砚写成她）", () => {
    const sheets: any = { 顾砚: { gender: "male", relationState: seedRelationState({ existing: { axes: { affection: 82, trust: 69, desire: 10, fear: 6 }, persuaded: true, chat: [], history: [] } }) } };
    const board = buildRelationBoard({ sheets, present: ["顾砚"], me: "阮白" });
    expect(board).toContain("顾砚：");
    expect(board).toContain("他下一步大概会");
    expect(board).not.toMatch(/顾砚：[^\n]*她/);
  });

  it("攻击写关系后果：重伤推高恐惧、拉低信任与情动；事件按严重度分级", () => {
    const sever = attackRelationDelta({ kind: "sever" });
    expect(sever.severe).toBe(true);
    expect(sever.delta.fear).toBeGreaterThan(0);
    expect(sever.delta.trust).toBeLessThan(0);
    expect(sever.delta.affection).toBeLessThan(0);
    expect(sever.delta.desire).toBeLessThan(0);
    expect(attackRelationDelta({ kind: "other" }).severe).toBe(false);
    expect(attackEventKind({ kind: "sever" })).toBe("severe_wound");
    expect(attackEventKind({ kind: "break" })).toBe("severe_wound");
    expect(attackEventKind({ kind: "other" })).toBe("fight");
  });

  it("世界事件：turnId=null 待消费、刷新后仍从存档读、下一回合必进提示词、只标本回合开始前那一批", () => {
    const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
    let events = appendEvent([], {
      line: "阮白对顾砚砍下右臂。", kind: "severe_wound", who: ["阮白", "顾砚"], knownBy: ["阮白", "顾砚"], round: 10,
      weight: "notable", seed, turnId: null, source: "panel", action: "attack", target: "顾砚", outcome: "sever",
      reaction: { npcSay: "……", npcBody: "他踉跄。", mood: "惊怒" },
      effects: { wounds: ["砍下右臂"], relationChanged: { fear: 18, trust: -14 }, relationNote: "那一刀落下" }, at: Date.now(),
    });
    const roundtrip = normalizeNpcEvents(JSON.parse(JSON.stringify(events)));
    expect(roundtrip[0].turnId).toBeNull();
    expect(roundtrip[0].source).toBe("panel");
    expect(roundtrip[0].reaction?.npcBody).toContain("踉跄");
    expect(pendingEventsOf(roundtrip)).toHaveLength(1);
    const board = renderPendingEventsBoard(roundtrip);
    expect(board).toContain("面板行动已入世界事实");
    expect(board).toContain("砍下右臂");
    expect(board).toContain("畏惧"); // 关系变动字/回执行
    // 回合开始后、模型运行中玩家又砍了一手：只消费开始前那一批，新的一手留到下一回合
    const arriving = appendEvent(events, {
      line: "阮白又废了顾砚左腿。", kind: "severe_wound", who: ["阮白", "顾砚"], knownBy: ["阮白", "顾砚"], round: 10,
      weight: "notable", seed: seed + 1, turnId: null, source: "panel", action: "attack", target: "顾砚", outcome: "cripple", at: Date.now(),
    });
    const firstIds = pendingEventsOf(events).map((e) => e.id);
    const marked = markEventsConsumed(arriving, firstIds, 11);
    expect(marked.consumed).toEqual(firstIds);
    expect(marked.events.find((e) => e.id === firstIds[0])?.turnId).toBe(11);
    expect(pendingEventsOf(marked.events)).toHaveLength(1);
    expect(pendingEventsOf(marked.events)[0].line).toContain("左腿");
    // 下次再渲染：已消费的不再重复注入
    expect(renderPendingEventsBoard(marked.events)).not.toContain("右臂");
  });

  it("主正文回执懒初始化：没种过关系轴的 NPC 也能被 upsert 写入，不再整条被丢", () => {
    const applied = applyRelationReceipts({ 顾砚: { name: "顾砚" } }, [{ name: "顾砚", delta: { fear: 4, trust: -2 }, note: "他后退半步" }], { at: "2026-12-24T00:00:00.000Z" });
    expect(applied.applied).toHaveLength(1);
    const sheet = (applied.sheets as Record<string, any>).顾砚;
    expect(sheet.relationState.axes.fear).toBeGreaterThan(0);
    expect(applied.applied[0].changed.trust).toBe(-2);
    expect(sheet.relationState.lastScene).toContain("他后退");
  });

  it("主系统提示词真带上待消费面板事件板（模型必然读到）", () => {
    const board = "【面板行动已入世界事实——这是已发生的，不是可能发生的，写实带着】\n1. [sever_wound] 阮白对顾砚——砍下右手（关系已变：畏惧+18）";
    const prompt = buildGameSystemPrompt({
      bookName: "测试书", chapterTitle: "第一章", outline: null, existingContent: null,
      characters: [], worldLore: [], previousTurns: [], entities: [], items: [],
      currentRound: 11, totalWords: 0, maxWords: 3000, plotProgress: 0,
      pendingEventsBoard: board,
    } as any);
    expect(prompt).toContain("面板行动已入世界事实");
    expect(prompt).toContain("砍下右手");
    expect(prompt).toContain("畏惧+18");
  });

  it("接线：面板路由全部走 stateWriter、事件 turnId=null 待消费；AttirePanel 无 sessionStorage / 无记忆按钮；主引擎注入并标记消费", () => {
    const attack = read("src/app/api/game/world/attack/route.ts");
    expect(attack).toContain("canExecuteWorldAction");
    expect(attack).toContain("stateWriter.updateSheets");
    expect(attack).toContain("stateWriter.updateSession");
    expect(attack).toContain("attackRelationDelta");
    expect(attack).toContain("turnId: null");
    expect(attack).toContain("source: \"panel\"");
    expect(attack).toContain("pending: true");
    expect(attack).toContain("relationChanged");
    const fullbody = read("src/app/api/game/world/fullbody/route.ts");
    expect(fullbody).toContain("canExecuteWorldAction");
    expect(fullbody).toContain("stateWriter.updateSheets");
    expect(fullbody).toContain("stateWriter.updateSession");
    expect(fullbody).toContain("turnId: null");
    expect(fullbody).toContain("pending: true");
    const attire = read("src/app/api/game/world/attire/route.ts");
    expect(attire).toContain("canExecuteWorldAction");
    expect(attire).toContain("stateWriter.updateSheets");
    expect(attire).toContain("stateWriter.updateSession");
    expect(attire).toContain("attireRelationDelta");
    expect(attire).toContain("turnId: null");
    expect(attire).toContain("panelEvents");
    expect(attire).not.toContain("prisma.gameSession.update");
    expect(attire).not.toContain("prisma.gameSaga.update");
    expect(attire).not.toContain("prisma.gameState.update");
    const panel = read("src/components/game/saga/AttirePanel.tsx");
    expect(panel).not.toContain("sessionStorage");
    expect(panel).not.toContain("exportToStory");
    expect(panel).not.toContain("记忆</button>");
    expect(panel).toContain("nearBlocked");
    expect(panel).toContain("preconditions?.attack");
    expect(panel).toContain("待下一回合入正文");
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("pendingAtTurnStart");
    expect(engine).toContain("renderPendingEventsBoard");
    expect(engine).toContain("markEventsConsumed");
    expect(engine).toContain("eventsForFinalWrite");
    expect(engine).toContain("resolvePresentNames(");
    const prompts = read("src/core/game/game-prompts.ts");
    expect(prompts).toContain("ctx.pendingEventsBoard");
    const limb = read("src/components/game/saga/LimbFigure.tsx");
    expect(limb).toContain("poseTracks");
    expect(limb).toContain("!t.name.endsWith(\".scale\")");
  });
});
