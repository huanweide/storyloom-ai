/**
 * 起承转合节拍层单测（2027-01-01）
 *
 * 钉四件事：
 *   1. 四拍比例 = 起20/承35/转30/合15（自编写知识库方法的核心数字）；
 *   2. parseBeatSheet 容错：字段别名、中文键、缺拍、非 JSON 一律不抛；
 *   3. formatBeatSheet 产出可直接注入写作指令的文本块（顺序/比例/内容都在）；
 *   4. buildBeatSheetPrompts 把「章纲 + 作者指令 + 上一章尾」都喂给节拍师。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  BEAT_SHEET_RATIOS,
  BEAT_SHEET_GUIDE,
  parseBeatSheet,
  formatBeatSheet,
  buildBeatSheetPrompts,
} from "./beat-sheet";

describe("起承转合 · 知识库方法比例", () => {
  it("四拍比例之和为 100%，且起承转合顺序固定", () => {
    const sum = Object.values(BEAT_SHEET_RATIOS).reduce((s, v) => s + v, 0);
    expect(sum).toBeCloseTo(1, 5);
    expect(BEAT_SHEET_GUIDE.map((g) => g.label)).toEqual(["起", "承", "转", "合"]);
    expect(BEAT_SHEET_GUIDE[0].label).toBe("起");
    expect(BEAT_SHEET_GUIDE[0].ratio).toBeCloseTo(0.2, 5);
    expect(BEAT_SHEET_GUIDE[1].ratio).toBeCloseTo(0.35, 5);
    expect(BEAT_SHEET_GUIDE[2].ratio).toBeCloseTo(0.3, 5);
    expect(BEAT_SHEET_GUIDE[3].ratio).toBeCloseTo(0.15, 5);
  });
});

describe("parseBeatSheet —— 模型输出容错", () => {
  it("标准 JSON 四拍全收", () => {
    const b = parseBeatSheet(JSON.stringify({
      qi: "雨夜药铺开门，掌柜给死人抓药",
      cheng: "药童发现药方多了一味没人认得的药",
      zhuan: "死人坐起来了，要的正是这味药",
      he: "掌柜把药方烧了，灰烬里浮出一行字",
    }));
    expect(b).toBeTruthy();
    expect(b!.qi).toContain("药铺");
    expect(b!.zhuan).toContain("死人坐起来");
    expect(b!.he).toContain("灰烬");
  });

  it("中文键「起承转合」同样认", () => {
    const b = parseBeatSheet(JSON.stringify({
      起: "开场", 承: "推进", 转: "反转", 合: "收束",
    }));
    expect(b).toEqual({ qi: "开场", cheng: "推进", zhuan: "反转", he: "收束" });
  });

  it("缺拍也收（有任意一拍即成），不整条废掉", () => {
    const b = parseBeatSheet(JSON.stringify({ qi: "只有起", he: "和合" }));
    expect(b).toBeTruthy();
    expect(b!.qi).toBe("只有起");
    expect(b!.cheng).toBe("");
    expect(b!.he).toBe("和合");
  });

  it("非 JSON / 空串 / 空对象 / 数组 → null，不抛错", () => {
    expect(parseBeatSheet("")).toBeNull();
    expect(parseBeatSheet("   ")).toBeNull();
    expect(parseBeatSheet("这不是 JSON")).toBeNull();
    expect(parseBeatSheet("{}")).toBeNull();
    expect(parseBeatSheet("[1,2,3]")).toBeNull();
    expect(parseBeatSheet(JSON.stringify({ qi: "   ", cheng: "" }))).toBeNull();
  });

  it("附带 json 代码块围栏也能解析（sanitize）", () => {
    const raw = "```json\n" + JSON.stringify({ qi: "甲", cheng: "乙" }) + "\n```";
    const b = parseBeatSheet(raw);
    expect(b?.qi).toBe("甲");
  });
});

describe("formatBeatSheet —— 注入写作指令的文本块", () => {
  const beats = {
    qi: "药铺闷热，雨打檐铃",
    cheng: "药童发现多了一味药",
    zhuan: "死人睁眼",
    he: "药方成灰，浮字留悬念",
  };

  it("四拍按起承转合顺序列出，带比例与每拍指引", () => {
    const text = formatBeatSheet(beats);
    expect(text).toContain("起承转合");
    const iQi = text.indexOf("**起**");
    const iCheng = text.indexOf("**承**");
    const iZhuan = text.indexOf("**转**");
    const iHe = text.indexOf("**合**");
    expect(iQi).toBeGreaterThanOrEqual(0);
    expect(iCheng).toBeGreaterThan(iQi);
    expect(iZhuan).toBeGreaterThan(iCheng);
    expect(iHe).toBeGreaterThan(iZhuan);
    expect(text).toContain("20%");
    expect(text).toContain("35%");
    expect(text).toContain("30%");
    expect(text).toContain("15%");
    expect(text).toContain("死人睁眼");
  });

  it("缺拍不出空行，全空返回空串", () => {
    const partial = formatBeatSheet({ qi: "只有起", cheng: "", zhuan: "", he: "" });
    expect(partial).toContain("**起**");
    expect(partial).not.toContain("**承**");
    expect(formatBeatSheet({ qi: "", cheng: "", zhuan: "", he: "" })).toBe("");
  });
});

describe("buildBeatSheetPrompts —— 节拍师提示词", () => {
  it("章纲、作者指令、上一章尾都进 user；system 带四拍定义与 JSON 要求", () => {
    const { system, user } = buildBeatSheetPrompts({
      outline: "第3章：雨夜，药铺来了一位不速之客",
      authorNote: "节奏慢一点，多写环境",
      prevTail: "……他把门闩插上。",
    });
    expect(user).toContain("第3章：雨夜，药铺来了一位不速之客");
    expect(user).toContain("节奏慢一点");
    expect(user).toContain("他把门闩插上");
    expect(system).toContain("起");
    expect(system).toContain("承");
    expect(system).toContain("转");
    expect(system).toContain("合");
    expect(system).toContain("JSON");
    expect(system).toContain("20%");
  });

  it("空章纲也能构造（由调用方决定要不要调）", () => {
    const { user } = buildBeatSheetPrompts({ outline: "" });
    expect(user).toContain("（无）");
  });
});

describe("接线守卫：章纲 → 起承转合 → 扩写 已接进 runWriteGeneration", () => {
  it("write-generation 导入并调用 planBeatSheet，把节拍文本拼进写作指令", () => {
    const src = readFileSync(resolve(process.cwd(), "src/core/write-generation.ts"), "utf8");
    expect(src).toContain('from "@/core/pipeline/beat-sheet"');
    expect(src).toContain("planBeatSheet({");
    expect(src).toContain("if (beat?.text) writingInstruction");
    // 注入点在 writingInstruction 的【本节大纲】拼接之后（先有章纲，再展开节拍）
    const iOutline = src.indexOf("【本节大纲】");
    const iBeat = src.indexOf("planBeatSheet({");
    expect(iOutline).toBeGreaterThan(0);
    expect(iBeat).toBeGreaterThan(iOutline);
  });
});
