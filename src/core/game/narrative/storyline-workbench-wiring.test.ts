/**
 * 故事线工作台 · 新体系接线守卫（2026-12-25）
 *
 * 确认：
 *   1. sync.ts 不再跑词频 growLines 乱开垃圾线/候选线；
 *   2. 路由与工作台已接入自然语言改线（reviseLine）与 AI 自动编审（autoOrchestrate）；
 *   3. 工作台保持极简「线」视图，彻底移除硬编码举例词与繁琐策划配置表。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeStoryline } from "./ledger";
import { DEFAULT_WORLD_SETTINGS, normalizeWorldSettings } from "../npc-line";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("世界设置与账本字段兼容", () => {
  it("lineStyle 默认 core，脏值兜底且不冲掉其他开关", () => {
    expect(DEFAULT_WORLD_SETTINGS.lineStyle).toBe("core");
    expect(normalizeWorldSettings(null).lineStyle).toBe("core");
    expect(normalizeWorldSettings({ lineStyle: "乱写" }).lineStyle).toBe("core");
    expect(normalizeWorldSettings({ lineStyle: "weave" }).lineStyle).toBe("weave");
    expect(normalizeWorldSettings({ allLive: false, lineStyle: "slow" })).toMatchObject({
      allLive: false,
      lineStyle: "slow",
      chapterTitleStyle: "classic",
    });
  });

  it("cast / beats 正常保留，老存档缺省不造空字段", () => {
    const s = normalizeStoryline({
      id: "sl_1",
      title: "旧约风波",
      cast: ["人物甲", "", "人物甲"],
      beats: [{ title: "线索初现" }, { title: "" }, { title: "暗流逼近", content: "多方试探" }],
      events: [],
    })!;
    expect(s.cast).toEqual(["人物甲"]);
    expect(s.beats?.map((b) => b.title)).toEqual(["线索初现", "暗流逼近"]);
    expect(s.beats?.[1].content).toBe("多方试探");

    const old = normalizeStoryline({ id: "sl_2", title: "旧线", events: [] })!;
    expect(old.cast).toBeUndefined();
    expect(old.beats).toBeUndefined();
  });
});

describe("LLM 驱动闭环接线", () => {
  it("sync.ts 已停用词频 growLines 自动乱开线", () => {
    const sync = read("src/core/game/narrative/sync.ts");
    expect(sync).not.toContain("growLines(");
    expect(sync).not.toContain("ensureAutoMain(");
  });

  it("API 已接入 reviseLine、autoOrchestrate 与无空占位 createLine", () => {
    const route = read("src/app/api/game/saga/[sagaId]/narrative/route.ts");
    expect(route).toContain('case "reviseLine"');
    expect(route).toContain('case "autoOrchestrate"');
    expect(route).toContain("createLineWithoutPlaceholder(");
    expect(route).toContain("isBannedLineTitle");
  });

  it("game-engine.ts 章末异步触发编审，且不再允许 noteNpcChapter 随意新建暗线", () => {
    const engine = read("src/core/game/game-engine.ts");
    // 2026-12-26：两处章末触发（自动分节 / 无上限阶段）先把 sagaId 落到局部常量再传（闭包里 session 可能已被重赋值）
    expect(engine).toContain("const endedSagaId = session.sagaId;");
    expect(engine).toContain("await runStorylineOrchestrator(endedSagaId).catch((e) => {");
    expect(engine).toContain("const curSagaId = session.sagaId;");
    expect(engine).toContain("await runStorylineOrchestrator(curSagaId).catch((e) => {");
    expect(engine).toContain("allowCreate: false");
  });
});

describe("工作台 UI 极简与零奇怪举例文案", () => {
  const wb = read("src/components/game/saga/StoryWorkbench.tsx");
  const np = read("src/components/game/saga/NarrativePanels.tsx");
  const wh = read("src/components/game/saga/WorldHistoryPanel.tsx");

  it("保留核心能力：自动全书总览 / AI 重新梳理 / 针对性 AI 丰满 / 实心+虚线真线视图 / 折叠微调区", () => {
    expect(wb).toContain("这本书至今发生了什么");
    expect(wb).toContain("AI 重新梳理全书");
    expect(wb).toContain("AI 丰满本线");
    expect(wb).toContain('action: "autoOrchestrate"');
    expect(wb).toContain('action: "reviseLine"');
    expect(wb).toContain("autoTriggeredRef");
    expect(wb).toContain("故事线脉络");
    expect(wb).toContain("预测走向 · 不锁死");
    expect(wb).toContain("手动微调");
    expect(wb).toContain("doneOpen");
  });

  it("不包含硬编码举例词或旧设置面板杂项", () => {
    for (const bad of [
      "修仙之路",
      "跨百年",
      "神秘黑玉",
      "大帝遗韵",
      "家破人亡",
      "主角流离失所",
      "五灵村",
      "血玉",
      "盐铁改制",
      "京城皇权争夺",
      "三百年前天门关闭",
    ]) {
      expect(wb).not.toContain(bad);
      expect(np).not.toContain(bad);
      expect(wh).not.toContain(bad);
    }
    expect(wb).not.toContain("nv-wb-style");
  });

  it("提示词仍把涉事人物与未来脉络干净注入正文", () => {
    const ctx = read("src/core/game/narrative/context.ts");
    expect(ctx).toContain("涉及人物：");
    expect(ctx).toContain("发展脉络（还没发生，只作走向参考，可以偏离；不要据此提前写结局）");
  });
});
