import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  FACE_MAX_BEATS,
  FACE_MOVES,
  buildFaceBeatPrompt,
  clampSoften,
  clampSoftenDelta,
  gateFor,
  initialSoften,
  normalizeFaceTalk,
  parseFaceAnswer,
  softenTier,
  softenTierIndex,
  verdictFor,
  viewGate,
  type FaceInteraction,
} from "./face-talk";

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

describe("v3.45.0 P1 · 当面交互 · 拉锯（FACE）", () => {
  it("初值：相识 20，知交 +20，道侣 +30，已有肌肤之亲再 +10，仇敌 −15，夹在 0–100", () => {
    expect(initialSoften({ stage: "acquaintance" })).toBe(20);
    expect(initialSoften({ stage: "close" })).toBe(40);
    expect(initialSoften({ stage: "vow" })).toBe(50);
    expect(initialSoften({ stage: "enemy" })).toBe(5);
    expect(initialSoften({ bondKind: "lover" })).toBe(50);
    expect(initialSoften({ bondKind: "spouse", alreadyIntimate: true })).toBe(60);
    expect(initialSoften({ bondKind: "master" })).toBe(35);
    expect(initialSoften({})).toBe(20);
  });

  it("松动度五档与档位序号", () => {
    expect(softenTier(0)).toBe("口硬心软");
    expect(softenTier(19)).toBe("口硬心软");
    expect(softenTier(20)).toBe("言辞松动");
    expect(softenTier(40)).toBe("半推半就");
    expect(softenTier(60)).toBe("心思活络");
    expect(softenTier(80)).toBe("快答应了");
    expect(softenTier(100)).toBe("快答应了");
    expect(softenTierIndex(0)).toBe(0);
    expect(softenTierIndex(100)).toBe(4);
  });

  it("门槛：交谈 0 / 挑逗 20 / 论道 25 / 双修 50 / 结缘 60 / 洞房 70 / 索要 45 + 价值档", () => {
    expect(gateFor("talk")).toBe(0);
    expect(gateFor("flirt")).toBe(20);
    expect(gateFor("discuss")).toBe(25);
    expect(gateFor("dual")).toBe(50);
    expect(gateFor("bond")).toBe(60);
    expect(gateFor("wedding")).toBe(70);
    expect(gateFor("ask")).toBe(45);
    expect(gateFor("ask", { itemTier: "ordinary" })).toBe(55);
    expect(gateFor("ask", { itemTier: "precious" })).toBe(70);
    expect(gateFor("ask", { itemTier: "rare" })).toBe(85);
  });

  it("夹取：松动 0–100，单拍增减 −25..+20", () => {
    expect(clampSoften(-4)).toBe(0);
    expect(clampSoften(130)).toBe(100);
    expect(clampSoften("43")).toBe(43);
    expect(clampSoften(NaN)).toBe(0);
    expect(clampSoftenDelta(99)).toBe(20);
    expect(clampSoftenDelta(-99)).toBe(-25);
    expect(clampSoftenDelta(undefined)).toBe(0);
  });

  it("裁定：应了且超门槛 20 → 大成功；应了 → 成功；翻脸 → 大失败；否则失败", () => {
    expect(verdictFor({ agree: true, softenAfter: 90, gate: 60 })).toBe("great");
    expect(verdictFor({ agree: true, softenAfter: 70, gate: 60 })).toBe("success");
    expect(verdictFor({ agree: false, softenAfter: 70, gate: 60 })).toBe("fail");
    expect(verdictFor({ agree: false, softenAfter: 10, gate: 60, crit: true })).toBe("critfail");
  });

  it("解析模型回执：剥围栏、夹取、三条建议、grants；坏数据返回 null", () => {
    const raw = "```json\n" + JSON.stringify({
      npcSay: "「去干啥？」",
      npcBody: "他身子一僵，没有躲开。",
      actOutcome: "done",
      softenDelta: 99,
      mood: "耳根发红",
      agree: false,
      verdict: "",
      grants: [],
      suggests: [
        { say: "给我吧", act: "靠得更近些", why: "再缠一句" },
        { say: "那你先摸摸我", act: "", why: "换个花样" },
        { say: "小气", act: "别过脸", why: "以退为进" },
        { say: "第四条不要", act: "", why: "" },
      ],
    }) + "\n```";
    const a = parseFaceAnswer(raw)!;
    expect(a).toBeTruthy();
    expect(a.npcSay).toContain("去干啥");
    expect(a.npcBody).toContain("没有躲开");
    expect(a.actOutcome).toBe("done");
    expect(a.softenDelta).toBe(20);
    expect(a.mood).toBe("耳根发红");
    expect(a.agree).toBe(false);
    expect(a.suggests).toHaveLength(3);
    expect(a.suggests[0]).toEqual({ say: "给我吧", act: "靠得更近些", why: "再缠一句" });
    expect(parseFaceAnswer("不是 JSON")).toBeNull();
    expect(parseFaceAnswer("{}")).toBeNull();
    const bad = parseFaceAnswer(JSON.stringify({ npcSay: "嗯", actOutcome: "??", softenDelta: "-8", agree: "true", suggests: "x" }));
    expect(bad!.actOutcome).toBe("none");
    expect(bad!.softenDelta).toBe(-8);
    expect(bad!.agree).toBe(false);
    expect(bad!.suggests).toHaveLength(0);
  });

  it("提示词：带对方、松动度、门槛、台词动作道具、历史、JSON 回执要求", () => {
    const pr = buildFaceBeatPrompt({
      me: "阮白",
      target: "顾砚",
      targetRole: "男主",
      targetBackground: "眉目清正，性子端方。",
      bondLabel: "相识",
      score: 12,
      stage: "acquaintance",
      soften: 10,
      say: "给我屠龙刀，老公",
      act: "抓住他的肉棒",
      item: "",
      move: "ask",
      moveLabel: "索要",
      gate: 70,
      round: 3,
      history: [],
    });
    for (const s of ["阮白", "顾砚", "给我屠龙刀，老公", "抓住他的肉棒", "索要", "口硬心软", "JSON", "agree", "suggests", "松动"]) {
      expect(pr.user + pr.system).toContain(s);
    }
    expect(pr.user).toContain("70");
  });

  it("normalizeFaceTalk：容错、拍数封顶、只留最近若干场", () => {
    const mk = (i: number, n = 0): FaceInteraction => ({
      id: `f${i}`, target: `人${i}`, round: i, startedAt: i, status: "open", soften: 30,
      beats: Array.from({ length: n }, (_, k) => ({
        n: k + 1, say: "话", npcSay: "回", npcBody: "", actOutcome: "none" as const, softenDelta: 1, softenAfter: 31, agree: false, at: k,
      })),
      at: i,
    });
    const list = normalizeFaceTalk([mk(1, 30), mk(2), { junk: true }, mk(3), mk(4), mk(5), mk(6)]);
    expect(list.length).toBeLessThanOrEqual(6);
    expect(list[0].beats.length).toBe(FACE_MAX_BEATS);
    expect(normalizeFaceTalk("nope")).toEqual([]);
    expect(FACE_MOVES.map((m) => m.id)).toEqual(["talk", "flirt", "ask", "gift", "trade", "discuss", "dual", "bond", "wedding"]);
  });

  it("viewGate：结缘看名分/洞房看夫妻，其余照门槛", () => {
    expect(viewGate({ move: "bond", bond: "lover", currentKind: "acquaintance" })).toBe(60);
    expect(viewGate({ move: "wedding", bond: undefined, currentKind: "lover" })).toBe(70);
    expect(viewGate({ move: "dual", bond: undefined, currentKind: "acquaintance" })).toBe(50);
  });
});

describe("v3.45.0 P1 · 接线（FACE 路由 / 面板）", () => {
  it("FACE 路由：读档 → 提示词 → completeText → parseFaceAnswer → 夹取 → 落账（faceTalk / items / cultivation / links / repute）", () => {
    const route = read("src/app/api/game/world/face/route.ts");
    for (const s of [
      "buildFaceBeatPrompt",
      "parseFaceAnswer",
      "completeText",
      "clampSoften",
      "applyDualRepute",
      "settleDetailedAction",
      "saveWorldChange(session, patch, {items})",
      "faceTalk",
      "clampSoftenDelta",
    ]) {
      expect(route).toContain(s);
    }
  });
  it("详细互动面板默认走当面谈（FaceTalkPanel），旧快捷结算仍可切回", () => {
    const di = read("src/components/game/saga/DetailedInteraction.tsx");
    expect(di).toContain("FaceTalkPanel");
    expect(di).toContain("panelMode");
    const ft = read("src/components/game/saga/FaceTalkPanel.tsx");
    for (const s of ["/api/game/world/face", "当面对", "送出这一拍", "收手", "data-soften", "ft-settle", "suggests"]) {
      expect(ft).toContain(s);
    }
  });
  it("只有「求一件事」的招数才结账（小动作接住了不算成）；回执口径要前后一致", () => {
    const route = read("src/app/api/game/world/face/route.ts");
    expect(route).toContain("const settleMove = moveId ===");
    expect(route).toContain('moveId === "ask" && ans.grants.length');
    expect(route).toMatch(/settleMove && ans\.understood===true && ans\.agree/);
    const pr = buildFaceBeatPrompt({
      me: "阮白", target: "顾砚", bondLabel: "夫妻", score: 10, soften: 30, say: "过来。", move: "flirt", moveLabel: "挑逗", gate: 20, round: 1, history: [],
    });
    expect(pr.system).toContain("4·补二");
    expect(pr.system).toContain("agree 仍为 false");
  });
});
