import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  attireContinuitySnapshot,
  defaultAttire,
  parseAttireReaction,
  parseReactionContinuation,
  type AttireReaction,
  type AttireState,
} from "./attire";
import { applyFullbody } from "./fullbody";
import { mergeReactionContinuation } from "./reaction-continuity";
import { attireRelationDelta, seedRelationState } from "./relation-state";
import { appendEvent, normalizeNpcEvents, renderPendingEventsBoard } from "./world-memory";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function stateWithAll(): AttireState {
  return {
    ...defaultAttire(),
    pose: "lie",
    restraints: ["wrist", "spreader"],
    marks: [{ label: "掌印", at: 1 }],
    insertables: [{ name: "玉塞", where: "rear", at: 1 }],
    wounds: [{ id: "w1", part: "rightHand", partLabel: "右手", method: "砍下", kind: "sever", at: 1 }],
  };
}

describe("v3.83 调教状态延续：任何后续动作都不丢已有状态", () => {
  it("全身动作只改本次目标，不丢伤势/体内物/姿态/束缚/痕迹", () => {
    const before = stateWithAll();
    const bound = applyFullbody(before, "bind-rope", undefined, 2);
    expect(bound.ok).toBe(true);
    expect(bound.attire.wounds?.[0]?.id).toBe("w1");
    expect(bound.attire.insertables?.[0]?.name).toBe("玉塞");
    expect(bound.attire.pose).toBe("lie");
    expect(bound.attire.restraints).toEqual(expect.arrayContaining(["wrist", "spreader", "rope"]));
    const posed = applyFullbody(bound.attire, "pose-bend", undefined, 3);
    expect(posed.attire.pose).toBe("bend");
    expect(posed.attire.wounds?.[0]?.method).toBe("砍下");
    expect(posed.attire.insertables?.[0]?.name).toBe("玉塞");
    const released = applyFullbody(posed.attire, "release", undefined, 4);
    expect(released.attire.wounds?.length).toBe(1);
    expect(released.attire.insertables?.[0]?.name).toBe("玉塞");
  });

  it("塞入/取出有真实关系回声（不是无后果）", () => {
    const base = seedRelationState({});
    const jailed = { ...base, imprisoned: true };
    const allowed = { ...base, persuaded: true, axes: { ...base.axes, affection: 80, trust: 70 } };
    const insJail = attireRelationDelta(jailed, { action: "insert", where: "rear" });
    expect(insJail.delta.fear).toBeGreaterThan(0);
    expect(insJail.delta.desire).toBeGreaterThan(0);
    expect(insJail.note).not.toBe("");
    const insWarm = attireRelationDelta(allowed, { action: "insert", where: "front" });
    expect(insWarm.delta.desire).toBeGreaterThan(0);
    expect(insWarm.note).not.toBe("");
    const outJail = attireRelationDelta(jailed, { action: "pullout", where: "rear" });
    expect(Object.keys(outJail.delta).length).toBeGreaterThan(0);
    expect(outJail.note).not.toBe("");
  });

  it("事件 effects 带住持续状态快照（体内物/分腿器/姿态/痕迹）", () => {
    const snap = attireContinuitySnapshot(stateWithAll());
    expect(snap.insertables?.[0]).toContain("玉塞");
    expect(snap.restraints).toEqual(expect.arrayContaining(["架着分腿器"]));
    expect(snap.pose).toBe("lie");
    // 2026-12-26：v3.110.0 痕迹分级 + 部位：快照改存 markDetails 的完整文本（部位 + 分级）
    expect(snap.marks?.[0]).toBe("屁股掌印（轻）");
  });
});

describe("v3.83 一次写不完分多次：前因后果与续写段", () => {
  it("解析 beats / more / cause / effect，支持纯续写段", () => {
    const r = parseAttireReaction(JSON.stringify({
      npcSay: "唔……",
      npcBody: "肩头一缩",
      mood: "羞恼",
      cause: "你伸手碰她腰侧",
      effect: "她绷紧身子，眼里多了戒备",
      beats: ["前因：你的指尖落在她腰侧。", "经过：她猛地一颤，咬住唇。", "后果：她瞪着你，却退不开。"],
      more: true,
    }));
    expect(r?.beats?.length).toBe(3);
    expect(r?.cause).toContain("腰侧");
    expect(r?.effect).toContain("戒备");
    expect(r?.more).toBe(true);
    const next = parseReactionContinuation('{"beats":["余波：她缓了半晌才松开手。"],"more":false}');
    expect(next?.beats.length).toBe(1);
    const merged = mergeReactionContinuation(r as AttireReaction, next!);
    expect(merged.beats?.length).toBe(4);
    expect(merged.more).toBeUndefined();
  });

  it("事件板把多段、前因、后果、体内持续物都注入下一主回合", () => {
    const evs = appendEvent([], {
      line: "阮白对青鸾将「玉塞」塞入后穴，架上分腿器。",
      kind: "deed",
      who: ["阮白", "青鸾"],
      round: 10,
      weight: "notable",
      seed: 383,
      turnId: null,
      source: "panel",
      action: "fullbody",
      target: "青鸾",
      outcome: "bind-spreader",
      reaction: {
        npcSay: "……", npcBody: "她绷紧了身子。", mood: "羞愤",
        beats: ["前因：玉塞送进去时她还没反应过来。", "经过：分腿器卡上，双腿被撑开。", "后果：她羞得别过脸，却合不上腿。"],
        cause: "被塞物并架上分腿器", effect: "合不拢腿，身体持续被撑开", more: false,
      },
      effects: {
        ...attireContinuitySnapshot(stateWithAll()),
        relationChanged: { fear: 3, desire: 2 },
        relationNote: "她绷紧了身子。",
      },
      at: 1,
    });
    const normalized = normalizeNpcEvents(evs);
    expect(normalized[0].reaction?.beats?.length).toBe(3);
    expect(normalized[0].reaction?.cause).toContain("分腿器");
    expect(normalized[0].effects?.insertables?.[0]).toContain("玉塞");
    const board = renderPendingEventsBoard(normalized);
    expect(board).toContain("连续推演：");
    expect(board).toContain("前因：");
    expect(board).toContain("后果：");
    expect(board).toContain("体内仍有：");
    expect(board).toContain("此刻束缚：");
    expect(board).toContain("此刻姿态：");
  });

  it("接线：路由续写、衣柜保留右栏、待消费事件可点触发推演", () => {
    const fb = read("src/app/api/game/world/fullbody/route.ts");
    const at = read("src/app/api/game/world/attire/route.ts");
    expect(fb).toContain("continueReactionSegments");
    expect(fb).toContain("maxTokens: 700");
    expect(at).toContain("continueReactionSegments");
    expect(at).toContain("maxTokens: 520");
    expect(read("src/core/game/prompt-studio.ts")).toContain("一次写不完就分多次");
    const panel = read("src/components/game/saga/AttirePanel.tsx");
    expect(panel).toContain("at-body-wardrobe");
    expect(panel).toContain("让正文接着推演");
    expect(panel).toContain("onAct?: (text: string) => void");
    // 2026-12-26：v3.104 换装推演要带 commitOutfit，InteractionHub 不再把 onAct 原样转传，而是转成带选项的调用
    expect(read("src/components/game/saga/InteractionHub.tsx")).toContain("return onAct(text, { commitOutfit: true });");
    expect(read("src/app/globals.css")).toContain(".at-body.at-body-wardrobe");
  });
});
