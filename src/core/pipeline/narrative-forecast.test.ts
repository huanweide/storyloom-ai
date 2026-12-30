import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FORECAST_DEFAULT_BRANCHES,
  FORECAST_DEFAULT_HORIZON,
  FORECAST_MAX_BRANCHES,
  FORECAST_MAX_HORIZON,
  assignBranchIds,
  buildForecastSystemPrompt,
  buildForecastUserPrompt,
  clampBranchCount,
  clampHorizon,
  computeForecastFingerprint,
  isForecastStale,
  parseForecastResponse,
  renderForecastBranchPlanMarkdown,
  renderForecastComparisonMarkdown,
  type ForecastModelBranch,
  type NarrativeForecastData,
} from "./narrative-forecast";

const branch = (over: Partial<ForecastModelBranch> = {}): ForecastModelBranch => ({
  title: "玉佩换命",
  premise: "主角把半块玉佩交给掌柜",
  beats: [{ chapter: 3, summary: "掌柜认出玉佩，态度骤变" }],
  characterDecisions: [{ character: "掌柜", decision: "收下玉佩并说出半个名字" }],
  projectedChanges: { characters: ["掌柜立场松动"], relationships: [], world: [], hooks: ["玉佩来历"] },
  risks: [{ kind: "canon_conflict", description: "与第一章掌柜不认玉的说法冲突" }],
  uncertainties: ["掌柜是否真的知道下落"],
  intentRationale: "用一件旧物撬开封锁",
  ...over,
});

const forecast = (over: Partial<NarrativeForecastData> = {}): NarrativeForecastData => ({
  version: 1,
  forecastId: "fc-1",
  projectId: "p-1",
  nodeId: null,
  createdAt: "2026-12-19T00:00:00.000Z",
  divergence: "若当夜把玉佩交出去",
  horizon: 5,
  baseChapter: 2,
  contextFingerprint: "fp-a",
  status: "active",
  branches: assignBranchIds([branch(), branch({ title: "按兵不动" })]),
  ...over,
});

describe("剧情推演：参数与解析", () => {
  it("分支数/展望章数默认值与钳制", () => {
    expect(clampBranchCount(undefined)).toBe(FORECAST_DEFAULT_BRANCHES);
    expect(clampBranchCount("x")).toBe(FORECAST_DEFAULT_BRANCHES);
    expect(clampBranchCount(0)).toBe(1);
    expect(clampBranchCount(-3)).toBe(1);
    expect(clampBranchCount(99)).toBe(FORECAST_MAX_BRANCHES);
    expect(clampBranchCount(2.9)).toBe(2);
    expect(clampHorizon(undefined)).toBe(FORECAST_DEFAULT_HORIZON);
    expect(clampHorizon(0)).toBe(1);
    expect(clampHorizon(99)).toBe(FORECAST_MAX_HORIZON);
  });

  it("解析纯 JSON 输出；无效分支被丢弃", () => {
    const out = parseForecastResponse(
      JSON.stringify({ branches: [branch(), { title: "没有节拍", premise: "x", beats: [] }, "garbage"] }),
    );
    expect(out).not.toBeNull();
    expect(out!.length).toBe(1);
    expect(out![0]!.title).toBe("玉佩换命");
    expect(out![0]!.beats[0]!.chapter).toBe(3);
  });

  it("容忍 ```json 围栏与前后废话", () => {
    const text = "好的，这是推演：\n```json\n" + JSON.stringify({ branches: [branch()] }) + "\n```\n希望有帮助";
    const out = parseForecastResponse(text);
    expect(out?.length).toBe(1);
    const chatter = "前言 " + JSON.stringify({ branches: [branch()] }) + " 后记";
    expect(parseForecastResponse(chatter)?.length).toBe(1);
  });

  it("直接是数组也行；空/非法输出返回 null 不抛", () => {
    expect(parseForecastResponse(JSON.stringify([branch()]))?.length).toBe(1);
    expect(parseForecastResponse("")).toBeNull();
    expect(parseForecastResponse("这不是 JSON")).toBeNull();
    expect(parseForecastResponse(JSON.stringify({ branches: [] }))).toBeNull();
    expect(parseForecastResponse(JSON.stringify({ branches: [{ title: "缺前提" }] }))).toBeNull();
  });

  it("缺省字段补空；节拍缺 summary/章号非法被丢；风险 kind 缺省 general", () => {
    const out = parseForecastResponse(
      JSON.stringify({
        branches: [
          {
            title: "只有标题与前提",
            premise: "前提",
            beats: [{ chapter: 3, summary: "有效节拍" }, { chapter: 0, summary: "章号非法" }, { chapter: 4, summary: "" }],
            risks: [{ description: "无 kind 的风险" }, { kind: "ooc", description: "" }, "bad"],
            projectedChanges: { characters: "不是数组" },
          },
        ],
      }),
    );
    expect(out).not.toBeNull();
    const b = out![0]!;
    expect(b.beats).toEqual([{ chapter: 3, summary: "有效节拍" }]);
    expect(b.risks).toEqual([{ kind: "general", description: "无 kind 的风险" }]);
    expect(b.projectedChanges).toEqual({ characters: [], relationships: [], world: [], hooks: [] });
    expect(b.characterDecisions).toEqual([]);
    expect(b.uncertainties).toEqual([]);
    expect(b.intentRationale).toBe("");
  });

  it("branchId 由系统确定性编号，忽略模型自带的 id", () => {
    const raw = parseForecastResponse(
      JSON.stringify({ branches: [{ ...branch(), branchId: "branch-9" }, { ...branch(), branchId: "branch-1" }] }),
    )!;
    const ids = assignBranchIds(raw).map((b) => b.branchId);
    expect(ids).toEqual(["branch-1", "branch-2"]);
  });
});

describe("剧情推演：正典指纹与过期", () => {
  const snap = () => ({
    baseChapter: 2,
    chapters: [
      { id: "n1", updatedAt: "2026-12-19T00:00:00.000Z", wordCount: 1000 },
      { id: "n2", updatedAt: new Date("2026-12-19T01:00:00.000Z"), wordCount: 1200 },
    ],
  });

  it("同一份正典指纹稳定（章节顺序无关、Date 与字符串等价）", () => {
    const a = computeForecastFingerprint(snap());
    const b = computeForecastFingerprint({ ...snap(), chapters: [...snap().chapters].reverse() });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("多写一章 / 改一章 / 字数变化，指纹都会变", () => {
    const base = computeForecastFingerprint(snap());
    const more = computeForecastFingerprint({ ...snap(), baseChapter: 3, chapters: [...snap().chapters, { id: "n3", updatedAt: "2026-12-19T02:00:00.000Z", wordCount: 800 }] });
    const edited = computeForecastFingerprint({ ...snap(), chapters: [{ ...snap().chapters[0]!, updatedAt: "2026-12-19T09:00:00.000Z" }, snap().chapters[1]!] });
    const reworded = computeForecastFingerprint({ ...snap(), chapters: [{ ...snap().chapters[0]!, wordCount: 1111 }, snap().chapters[1]!] });
    expect(more).not.toBe(base);
    expect(edited).not.toBe(base);
    expect(reworded).not.toBe(base);
  });

  it("过期判定：指纹一致且 active 才有效；指纹不同或被标 stale 都算过期", () => {
    expect(isForecastStale(forecast(), "fp-a")).toBe(false);
    expect(isForecastStale(forecast(), "fp-b")).toBe(true);
    expect(isForecastStale(forecast({ status: "stale" }), "fp-a")).toBe(true);
  });
});

describe("剧情推演：渲染与提示词", () => {
  it("对比文档带「非正史」声明、分支标题、节拍、角色抉择、风险与预计变化", () => {
    const md = renderForecastComparisonMarkdown(forecast());
    expect(md).toContain("非正史规划材料，不会改动正文或权威状态");
    expect(md).toContain("## branch-1 · 玉佩换命");
    expect(md).toContain("## branch-2 · 按兵不动");
    expect(md).toContain("第 3 章：掌柜认出玉佩，态度骤变");
    expect(md).toContain("掌柜：收下玉佩并说出半个名字");
    expect(md).toContain("[canon_conflict] 与第一章掌柜不认玉的说法冲突");
    expect(md).toContain("人物：掌柜立场松动");
    expect(md).toContain("伏笔：玉佩来历");
    expect(md).toContain("不确定");
    expect(md).toContain("状态：有效");
  });

  it("过期推演的对比文档写明已过期", () => {
    expect(renderForecastComparisonMarkdown(forecast({ status: "stale" }))).toContain("已过期（正典有变，需要重推）");
  });

  it("分支计划：找不到分支返回 null；有效时带不改正典页脚；过期时可强制警告", () => {
    expect(renderForecastBranchPlanMarkdown(forecast(), "branch-9")).toBeNull();
    const ok = renderForecastBranchPlanMarkdown(forecast(), "branch-1")!;
    expect(ok).toContain("# 分支计划：玉佩换命（branch-1）");
    expect(ok).toContain("本计划不改变正典");
    expect(ok).not.toContain("已过期");
    const stale = renderForecastBranchPlanMarkdown(forecast(), "branch-1", { stale: true })!;
    expect(stale).toContain("这份推演已过期");
  });

  it("提示词：从基准章之后起算、给足分支数与章号区间、要求只输出 JSON", () => {
    const sys = buildForecastSystemPrompt();
    expect(sys).toContain("非正史");
    expect(sys).toContain("JSON");

    const user = buildForecastUserPrompt({ contextMarkdown: "正典正文", divergence: "把玉佩交出去", branchCount: 2, horizon: 4, baseChapter: 6 });
    expect(user).toContain("正典正文");
    expect(user).toContain("把玉佩交出去");
    expect(user).toContain("恰好 2 个候选分支");
    expect(user).toContain("第 7 章到第 10 章");
    expect(user).toContain("必须在 7–10 之间");
  });
});

describe("剧情推演：非正史铁律（源码接线）", () => {
  const root = process.cwd();
  const service = readFileSync(join(root, "src/core/pipeline/forecast-service.ts"), "utf8");
  const route = readFileSync(join(root, "src/app/api/forecast/route.ts"), "utf8");

  it("生成只写推演表，不写正文/事实/伏笔/节拍/摘要", () => {
    expect(service).toContain("prisma.narrativeForecast.create");
    for (const forbidden of [
      "prisma.storyNode.update",
      "prisma.storyNode.create",
      "prisma.storyNode.delete",
      "prisma.consistencyFact",
      "prisma.pendingCommitment",
      "prisma.storyBeat",
      "prisma.chapterSummary",
      "prisma.storyline",
      "prisma.foreshadowing",
    ]) {
      expect(service.includes(forbidden)).toBe(false);
    }
  });

  it("接口同时给出读与写，并区分输入错误与模型输出错误", () => {
    expect(route).toContain("export async function GET");
    expect(route).toContain("export async function POST");
    expect(route).toContain("ForecastInputError");
    expect(route).toContain("ForecastOutputError");
    expect(route).toContain("listNarrativeForecasts");
    expect(route).toContain("generateNarrativeForecast");
  });
});
