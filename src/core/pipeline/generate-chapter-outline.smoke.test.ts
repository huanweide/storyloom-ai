// P1-8 冒烟测试：generateChapterOutline 两条主路径（mock loadOutlineData + completeText + prisma）
import { describe, it, expect, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadOutlineData: vi.fn(),
  extractPrevContext: vi.fn(() => ""),
  extractNextContext: vi.fn(() => ""),
  buildCharacterList: vi.fn(() => ""),
  prepareOutlineDirective: vi.fn(async () => ""),
  formatSummaries: vi.fn(() => ""),
  formatStorylines: vi.fn(() => ""),
  extractLastChapterHook: vi.fn(() => ""),
  filterActiveStorylines: vi.fn((s: any[]) => s),
  formatDigest: vi.fn(() => ""),
  formatStage: vi.fn(() => ""),
  completeText: vi.fn(),
  createLLMClient: vi.fn(),
  getEffectiveConfig: vi.fn(async () => ({ architectModel: "test-model", writerModel: "test-model" })),
  prisma: { storyNode: { update: vi.fn().mockResolvedValue({}) } },
}));

vi.mock("@/core/pipeline/outline-context", () => ({
  loadOutlineData: mocks.loadOutlineData,
  extractPrevContext: mocks.extractPrevContext,
  extractNextContext: mocks.extractNextContext,
  buildCharacterList: mocks.buildCharacterList,
  prepareOutlineDirective: mocks.prepareOutlineDirective,
  formatSummaries: mocks.formatSummaries,
  formatStorylines: mocks.formatStorylines,
  extractLastChapterHook: mocks.extractLastChapterHook,
  filterActiveStorylines: mocks.filterActiveStorylines,
}));
vi.mock("@/core/pipeline", () => ({ formatDigest: mocks.formatDigest, formatStage: mocks.formatStage }));
vi.mock("@/core/llm/client", () => ({
  completeText: mocks.completeText,
  createLLMClient: mocks.createLLMClient,
  getEffectiveConfig: mocks.getEffectiveConfig,
}));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));

import { generateChapterOutline, OutlineError, extractOutlineText } from "./generate-chapter-outline";

const LOAD_OK = {
  project: { name: "测试之书", genre: ["玄幻"], synopsis: "总纲", authorNote: "" },
  node: { id: "n1", title: "第一章", status: "draft", outline: "", deletedAt: undefined },
  allNodes: [{ id: "n1", title: "第一章" }],
  characters: [{ id: "c1", name: "林风", role: "protagonist", aliases: [], personality: {}, relationships: [] }],
  summaries: [],
  storylines: [],
  timelineDigest: "",
  storylineDigest: "",
  narrativeStage: null,
};

describe("generateChapterOutline 冒烟（P1-8）", () => {
  it("项目/章节不存在 → 抛 OutlineError('notFound')", async () => {
    mocks.loadOutlineData.mockResolvedValue({ project: null, node: null, allNodes: [], characters: [] });
    await expect(generateChapterOutline({ projectId: "p1", nodeId: "n1" })).rejects.toBeInstanceOf(OutlineError);
  });

  it("正常：AI 选角 + 章纲生成 + 写库", async () => {
    mocks.loadOutlineData.mockResolvedValue(LOAD_OK);
    mocks.completeText
      .mockResolvedValueOnce(JSON.stringify({ selected: ["林风"], reasoning: "主角必出" }))
      .mockResolvedValueOnce("本章章纲：林风踏入禁地，遭遇守护兽，历经苦战终获传承。");
    const r = await generateChapterOutline({ projectId: "p1", nodeId: "n1" });
    expect(r.outline).toContain("林风");
    expect(r.selectedCharacters.some((c: any) => c.name === "林风")).toBe(true);
    expect(mocks.prisma.storyNode.update).toHaveBeenCalledTimes(1);
  });

  it("json:true 下模型输出 JSON 信封 → extractOutlineText 提取「章纲」字段（2026-11-08 批量写作实测回归）", async () => {
    const envelope = JSON.stringify({
      role: "assistant",
      content: "信封 content 版章纲，长度必须超过十个字才合格。",
      章纲: "「章纲」字段版章纲，长度必须超过十个字才合格。",
    });
    expect(extractOutlineText(envelope)).toContain("「章纲」字段版章纲");
  });

  it("extractOutlineText：仅 content 字段时取 content；纯文本原样返回", () => {
    const contentOnly = JSON.stringify({ role: "assistant", content: "这是 content 里的章纲，长度超过十个字。" });
    expect(extractOutlineText(contentOnly)).toContain("content 里的章纲");
    const plain = "纯文本章纲：林风踏入禁地，遭遇守护兽。";
    expect(extractOutlineText(plain)).toBe(plain);
  });

  it("extractOutlineText：JSON 无有效字段 / 空输入 → 原样返回", () => {
    const noField = JSON.stringify({ selected: ["林风"], reasoning: "选角输出混入" });
    expect(extractOutlineText(noField)).toBe(noField);
    expect(extractOutlineText("")).toBe("");
  });

  it("章纲提示词含 起承转合/线A/线B/章末钩子 结构要求，返回 hints 与界面同源", async () => {
    mocks.loadOutlineData.mockResolvedValue(LOAD_OK);
    mocks.completeText
      .mockResolvedValueOnce(JSON.stringify({ selected: ["林风"], reasoning: "主角必出" }))
      .mockResolvedValueOnce("【起】林风夜闯禁地。\n【承】遭遇守护兽。\n【转】血脉觉醒。\n【合】获得传承。\n【章末钩子】石壁后传来脚步声。");
    const r = await generateChapterOutline({ projectId: "p1", nodeId: "n1" });
    expect(r.hints.map((h) => h.label)).toEqual(["起承转合", "线A", "线B", "章末钩子"]);
    // 第二次 completeText 调用即章纲生成（第一次是选角）
    const [sys] = mocks.completeText.mock.calls[1];
    expect(sys).toContain("起承转合");
    expect(sys).toContain("线A");
    expect(sys).toContain("线B");
    expect(sys).toContain("章末钩子");
    expect(sys).toContain("【起】【承】【转】【合】");
  });

  it("流式起草（hooks.onToken）：逐段回调 onToken，最终 outline 为拼接文本", async () => {
    mocks.loadOutlineData.mockResolvedValue(LOAD_OK);
    mocks.completeText.mockResolvedValueOnce(JSON.stringify({ selected: ["林风"], reasoning: "主角必出" }));
    mocks.createLLMClient.mockReturnValue({
      chatStream: async function* () {
        yield { type: "token", content: "【起】林风夜闯禁地。" };
        yield { type: "token", content: "\n【章末钩子】脚步声逼近。" };
        yield { type: "done", content: "" };
      },
    });
    const seen: string[] = [];
    const r = await generateChapterOutline(
      { projectId: "p1", nodeId: "n1" },
      { onToken: (c) => seen.push(c) },
    );
    expect(seen.join("")).toBe("【起】林风夜闯禁地。\n【章末钩子】脚步声逼近。");
    expect(r.outline).toContain("【起】林风夜闯禁地。");
    expect(r.outline).toContain("章末钩子");
    expect(mocks.prisma.storyNode.update).toHaveBeenCalled();
  });
});

describe("persist 开关（盲审发现：取消草稿不该改写已存旧章纲）", () => {
  it("hooks.persist=false（流式起草草稿）不写库", async () => {
    mocks.loadOutlineData.mockResolvedValue(LOAD_OK);
    mocks.completeText.mockResolvedValueOnce(JSON.stringify({ selected: ["林风"], reasoning: "主角必出" }));
    mocks.createLLMClient.mockReturnValue({
      chatStream: async function* () {
        yield { type: "token", content: "【起】草稿章纲内容足够长。" };
        yield { type: "done", content: "" };
      },
    });
    mocks.prisma.storyNode.update.mockClear();
    const r = await generateChapterOutline({ projectId: "p1", nodeId: "n1" }, { onToken: () => {}, persist: false });
    expect(r.outline).toContain("草稿章纲");
    expect(mocks.prisma.storyNode.update).not.toHaveBeenCalled();
  });
});
