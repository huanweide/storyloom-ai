/**
 * W6 · 章节流水线五份记录 单测（mock prisma）
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    chapterPipelineRecord: { upsert: vi.fn(), findUnique: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import {
  buildChapterIntent,
  buildChapterObservation,
  decideRevision,
  saveChapterRecordPart,
  getChapterPipelineRecord,
} from "./chapter-records";

const upsert = prisma.chapterPipelineRecord.upsert as any;
const findUnique = prisma.chapterPipelineRecord.findUnique as any;

beforeEach(() => {
  vi.clearAllMocks();
  upsert.mockImplementation(async ({ create }: any) => ({ id: "rec1", chapter: create.chapter }));
});

describe("W6 · buildChapterIntent", () => {
  it("去空去重保序；标题缺省为「第N章」；targetWords 仅正数才带", () => {
    const intent = buildChapterIntent({
      chapter: 3.7,
      title: "  ",
      mustKeep: ["  玉佩仍在主角手上 ", "玉佩仍在主角手上", "", "苏绾不知道身世"],
      mustAvoid: "不能死人；不能提到现代词\n不能死人",
      goals: ["找到玉佩", "找到玉佩", "试探苏绾"],
      targetWords: 2400.8,
    });
    expect(intent).toEqual({
      chapter: 3,
      title: "第3章",
      mustKeep: ["玉佩仍在主角手上", "苏绾不知道身世"],
      mustAvoid: ["不能死人", "不能提到现代词"],
      goals: ["找到玉佩", "试探苏绾"],
      targetWords: 2400,
    });
    expect(buildChapterIntent({ chapter: 0, targetWords: -10 })).toMatchObject({ chapter: 1, title: "第1章", mustKeep: [], mustAvoid: [], goals: [] });
    expect(buildChapterIntent({ chapter: 0, targetWords: -10 }).targetWords).toBeUndefined();
  });
});

describe("W6 · buildChapterObservation + decideRevision", () => {
  it("passed 未给时：有 error → 未通过；只有 warn/info → 通过；去重与默认值", () => {
    const a = buildChapterObservation({
      issues: [
        { type: "ooc", severity: "error", message: "苏绾不该知道玉佩的下落" },
        { type: "ooc", severity: "error", message: "苏绾不该知道玉佩的下落" },
        { message: "节奏略拖" }, // 默认 type=logic, severity=warn
        { type: "lore", severity: "info", message: "   " }, // 空消息丢弃
      ],
    });
    expect(a.passed).toBe(false);
    expect(a.issues).toHaveLength(2);
    expect(a.issues[1]).toEqual({ type: "logic", severity: "warn", message: "节奏略拖" });

    const b = buildChapterObservation({ issues: [{ type: "style", severity: "warn", message: "比喻偏多" }] });
    expect(b.passed).toBe(true); // 只有 warn → 通过
    expect(buildChapterObservation({ issues: [], passed: false }).passed).toBe(false); // 显式传入优先
  });

  it("decideRevision：通过→不修订；未通过→修订一次（instruction 用 error 优先列出）；已修订过（1 轮）→不再修订", () => {
    const passed = decideRevision({ passed: true, issues: [] });
    expect(passed.shouldRevise).toBe(false);

    const obs = buildChapterObservation({
      issues: [
        { type: "logic", severity: "warn", message: "转场略突兀" },
        { type: "ooc", severity: "error", message: "苏绾说了她不可能知道的秘密" },
      ],
    });
    const r = decideRevision(obs);
    expect(r.shouldRevise).toBe(true);
    expect(r.reason).toContain("1 个错误");
    expect(r.instruction).toContain("苏绾说了她不可能知道的秘密");
    expect(r.instruction.indexOf("苏绾")).toBeLessThan(r.instruction.indexOf("转场")); // error 排在 warn 前

    const again = decideRevision(obs, { alreadyAttempted: 1 });
    expect(again.shouldRevise).toBe(false);
    expect(again.reason).toContain("最大修订轮数");

    const noText = decideRevision({ passed: false, issues: [] });
    expect(noText.shouldRevise).toBe(true);
    expect(noText.instruction).toContain("审校意见");
  });
});

describe("W6 · 落库", () => {
  it("saveChapterRecordPart：按 (projectId, chapter) upsert，只写对应列", async () => {
    const r = await saveChapterRecordPart({ projectId: "p1", chapter: 2, nodeId: "n2" }, "intent", { goals: ["x"] });
    expect(r).toEqual({ id: "rec1", chapter: 2 });
    const arg = upsert.mock.calls[0][0];
    expect(arg.where).toEqual({ projectId_chapter: { projectId: "p1", chapter: 2 } });
    expect(arg.create).toEqual({ projectId: "p1", chapter: 2, nodeId: "n2", intent: { goals: ["x"] } });
    expect(arg.update).toEqual({ intent: { goals: ["x"] }, nodeId: "n2" });
  });

  it("分别保存 observation 与 settledDelta：互不覆盖（upsert 的 update 只含本列）", async () => {
    await saveChapterRecordPart({ projectId: "p1", chapter: 2 }, "observation", { passed: false, issues: [] });
    await saveChapterRecordPart({ projectId: "p1", chapter: 2 }, "settledDelta", { facts: [] });
    expect(upsert.mock.calls[0][0].update).toEqual({ observation: { passed: false, issues: [] } });
    expect(upsert.mock.calls[1][0].update).toEqual({ settledDelta: { facts: [] } });
  });

  it("未知种类抛错；getChapterPipelineRecord 用唯一键查（章节号取整下限 1）", async () => {
    await expect(saveChapterRecordPart({ projectId: "p1", chapter: 1 }, "bogus" as any, {})).rejects.toThrow(/未知的章节记录种类/);
    findUnique.mockResolvedValue({ id: "rec1" });
    await getChapterPipelineRecord("p1", 0.4);
    expect(findUnique).toHaveBeenCalledWith({ where: { projectId_chapter: { projectId: "p1", chapter: 1 } } });
  });
});
