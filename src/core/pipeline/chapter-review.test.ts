import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import {
  buildEvidenceBoundObservation,
  evidenceStatsLine,
  normalizeEvidenceText,
  verifyEvidenceQuote,
} from "./chapter-review";
import {
  buildLengthReport,
  clampTargetWords,
  countChapterWords,
  evaluateChapterLength,
  lengthPolicyFor,
} from "./length-governance";
import { decideRevision } from "./chapter-records";

const CHAPTER =
  "苏绾把油灯挑亮，压低声音道：「城南旧案不是意外，当年经手的人还活着。」\n" +
  "掌柜的手一抖，酒盏磕在柜台上，滚出半寸。";

describe("W13 字数治理", () => {
  it("目标钳制与区间：默认 3000；下限 0.8×、上限 1.25×", () => {
    expect(clampTargetWords(undefined)).toBe(3000);
    expect(clampTargetWords(0)).toBe(3000);
    expect(clampTargetWords(50)).toBe(200);
    expect(clampTargetWords(999999)).toBe(20000);
    expect(lengthPolicyFor(3000)).toEqual({ target: 3000, min: 2400, max: 3750 });
    expect(lengthPolicyFor(1000)).toEqual({ target: 1000, min: 800, max: 1250 });
  });

  it("字数口径：去掉空白后计字符", () => {
    expect(countChapterWords("风停了。\n\n他又走了一步。")).toBe(11);
    expect(countChapterWords("")).toBe(0);
    expect(countChapterWords(null)).toBe(0);
  });

  it("evaluateChapterLength：偏短 / 区间内 / 偏长 三态与差数", () => {
    const short = evaluateChapterLength("一".repeat(500), 1000);
    expect(short.policy).toEqual({ target: 1000, min: 800, max: 1250 });
    expect(short.words).toBe(500);
    expect(short.verdict).toBe("short");
    expect(short.delta).toBe(-500);
    expect(short.advice).toContain("不自动扩写");

    const ok = evaluateChapterLength("一".repeat(1000), 1000);
    expect(ok.verdict).toBe("ok");
    expect(ok.advice).toBe("在目标区间内。");

    const long = evaluateChapterLength("一".repeat(1500), 1000);
    expect(long.verdict).toBe("long");
    expect(long.delta).toBe(500);
    expect(long.advice).toContain("不自动删减");
  });

  it("buildLengthReport：三段字数账——未修订时 postReviseWords 为 null；修订后三段各记各的", () => {
    const writer = "一".repeat(1000);
    const revised = "一".repeat(1100);
    const noRevise = buildLengthReport({ writerText: writer, postReviseText: null, finalText: writer, targetWords: 1200 });
    expect(noRevise.writerWords).toBe(1000);
    expect(noRevise.postReviseWords).toBeNull();
    expect(noRevise.finalWords).toBe(1000);
    expect(noRevise.verdict).toBe("ok"); // 下限 960

    const withRevise = buildLengthReport({ writerText: writer, postReviseText: revised, finalText: revised, targetWords: 1200 });
    expect(withRevise.writerWords).toBe(1000);
    expect(withRevise.postReviseWords).toBe(1100);
    expect(withRevise.finalWords).toBe(1100);
    expect(withRevise.verdict).toBe("ok");
  });
});

describe("W13 证据化审稿", () => {
  it("normalizeEvidenceText 忽略引号/空白/标点差异", () => {
    expect(normalizeEvidenceText("「城南旧案，不是意外！」")).toBe("城南旧案不是意外");
    expect(normalizeEvidenceText(" 城南 旧案\n不是意外 ")).toBe("城南旧案不是意外");
  });

  it("verifyEvidenceQuote：正文里找得到→verified；找不到→stale；没引文/太短→missing", () => {
    expect(verifyEvidenceQuote("「城南旧案不是意外，当年经手的人还活着」", CHAPTER).state).toBe("verified");
    expect(verifyEvidenceQuote("……当年经手的人还活着……", CHAPTER).state).toBe("verified");
    expect(verifyEvidenceQuote("苏绾一剑刺穿了掌柜的喉咙", CHAPTER).state).toBe("stale");
    expect(verifyEvidenceQuote("", CHAPTER).state).toBe("missing");
    expect(verifyEvidenceQuote("旧案", CHAPTER).state).toBe("missing");
  });

  it("buildEvidenceBoundObservation：逐条标注证据状态并统计；只有核实过的 error 才让审校不通过", () => {
    const obs = buildEvidenceBoundObservation({
      chapterText: CHAPTER,
      issues: [
        { type: "ooc", severity: "critical", description: "苏绾不该知道旧案", location: "苏绾把油灯挑亮" },
        { type: "logic_flaw", severity: "major", description: "引文已不在正文", location: "掌柜拔刀砍向苏绾" },
        { type: "pacing", severity: "minor", description: "这段有点拖" },
      ],
    });
    expect(obs.issues).toHaveLength(3);
    expect(obs.issues[0]).toMatchObject({ type: "ooc", severity: "error", evidenceVerified: true, evidenceState: "verified" });
    expect(obs.issues[1]).toMatchObject({ severity: "warn", evidenceVerified: false, evidenceState: "stale" });
    expect(obs.issues[2]).toMatchObject({ severity: "info", evidenceVerified: false, evidenceState: "missing" });
    expect(obs.evidenceStats).toEqual({ verified: 1, missing: 1, stale: 1 });
    // 核实过的 error → 不通过
    expect(obs.passed).toBe(false);
    expect(evidenceStatsLine(obs)).toContain("引文核实 1 条");
  });

  it("error 的引文对不上正文（过期发现）→ 不据此判不通过、不据此修订", () => {
    const obs = buildEvidenceBoundObservation({
      chapterText: CHAPTER,
      issues: [{ type: "logic_flaw", severity: "critical", description: "掌柜已经死了却又出现", location: "掌柜的尸首早已凉透" }],
    });
    expect(obs.passed).toBe(true);
    expect(obs.issues[0].evidenceState).toBe("stale");
    const decision = decideRevision({ ...obs, passed: false });
    expect(decision.shouldRevise).toBe(false);
    expect(decision.reason).toContain("缺少可核实的原文引文");
  });

  it("有核实过的 error → 仍会决定修订一次，且 instruction 带上问题", () => {
    const obs = buildEvidenceBoundObservation({
      chapterText: CHAPTER,
      issues: [
        { type: "continuity_error", severity: "critical", description: "酒盏位置前后矛盾", location: "酒盏磕在柜台上" },
        { type: "logic_flaw", severity: "critical", description: "过期发现", location: "根本不存在的一句话" },
      ],
    });
    expect(obs.passed).toBe(false);
    const decision = decideRevision(obs);
    expect(decision.shouldRevise).toBe(true);
    expect(decision.instruction).toContain("酒盏位置前后矛盾");
    expect(decision.instruction).not.toContain("过期发现");
  });

  it("审校没给任何问题 → 照常按通过处理", () => {
    const obs = buildEvidenceBoundObservation({ chapterText: CHAPTER, issues: [] });
    expect(obs.passed).toBe(true);
    expect(obs.issues).toEqual([]);
    expect(evidenceStatsLine(obs)).toBe("审校没有提出问题");
  });
});
