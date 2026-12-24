/**
 * v3.81.0 · 整体功能联动正文的回归门。
 * 真实调用提示词构建器：伤口/衣着、关系此刻都要进入最终 system prompt；
 * 只有伤/束缚/姿态/痕迹、没有衣装记录的卡也不能被在场过滤丢掉。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildGameSystemPrompt } from "./game-prompts";
import { buildAttireContext, defaultAttire } from "./attire";
import { applyAttack, methodOf } from "./body-attack";
import { buildRelationBoard, parseRelationReceipt, applyRelationReceipts } from "./relation-narrative";
import { defaultRelationState } from "./relation-state";

const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), "utf8");

describe("v3.81.0 · 功能状态联动正文", () => {
  it("断肢伤口 + 关系此刻真的进入 buildGameSystemPrompt 最终文本", () => {
    const hit = applyAttack(defaultAttire(), { partId: "rightArm", method: methodOf("sever")!, now: 1 });
    expect(hit.ok).toBe(true);
    if (!hit.ok) return;
    const attireBoard = buildAttireContext({ present: [{ name: "顾砚", attire: hit.attire }] });
    const rel = defaultRelationState();
    rel.axes = { affection: 41, trust: 33, desire: 22, fear: 57 };
    rel.imprisoned = true;
    rel.imprisonPlace = "静室";
    const relationBoard = buildRelationBoard({ sheets: { 顾砚: { relationState: rel } }, present: ["顾砚", "阮白"], me: "阮白" });
    const prompt = buildGameSystemPrompt({
      bookName: "联动验证", chapterTitle: "第10轮", characters: [], worldLore: [], previousTurns: [], entities: [], items: [],
      currentRound: 10, totalWords: 1000, maxWords: 2000, plotProgress: 50, attireBoard, relationBoard,
    } as any);
    expect(prompt).toContain("【此刻身上的衣着】");
    expect(prompt).toContain("伤：砍下右臂（写实带着，别当没发生）");
    expect(prompt).toContain("【关系此刻");
    expect(prompt).toContain("畏惧 57");
    expect(prompt).toContain("被囚禁");
    expect(prompt).toContain("===关系回执===");
  });

  it("关系回执从正文剥离并落账，下一轮 buildRelationBoard 读得到", () => {
    const rel = defaultRelationState();
    const raw = '正文继续。\n\n===关系回执===\nRELATION|{"changes":[{"name":"顾砚","affection":2,"trust":1,"note":"听见了实话"}]}';
    const rawLine = raw.split("RELATION|")[1].split("\n")[0];
    const receipts = parseRelationReceipt('RELATION|' + rawLine, ["顾砚"]);
    expect(receipts).toHaveLength(1);
    const applied = applyRelationReceipts({ 顾砚: { relationState: rel } }, receipts, { kind: "narrative", at: "2026-12-24T00:00:00.000Z" });
    expect(applied.applied).toHaveLength(1);
    const board = buildRelationBoard({ sheets: applied.sheets, present: ["顾砚"], me: "阮白" });
    expect(board).toContain(`好感 ${rel.axes.affection + 2}`);
    expect(board).toContain("听见了实话");
  });

  it("引擎两处在场过滤：只带伤/束缚/痕迹/姿态的卡也会进正文", () => {
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("(a.wounds || []).length > 0 || (a.restraints || []).length > 0 || (a.marks || []).length > 0");
    expect(engine).toContain("(r.attire.wounds || []).length > 0 || (r.attire.restraints || []).length > 0 || (r.attire.marks || []).length > 0");
    expect(engine).toContain("ctx.attireBoard = buildAttireContext({ present: attireRows });");
  });
});
