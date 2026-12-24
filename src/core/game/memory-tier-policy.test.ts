/**
 * P1 + P4 · 三层记忆闭环与分级成本（v3.92.0）
 *
 * 验收：
 *  ① 城镇胶囊能进入 buildExperiencePrompt（当章自述的原料）
 *  ② 胶囊落盘超出分级上限时不硬删，按角色写进 `_archive` 摘要
 *  ③ 模拟 10 个路人 + 3 个核心角色收束一章，LLM 提示词只含 3 个核心角色
 *  ④ 路人多章复现自动升级 core 并补齐档案，旧数据不删除
 *  ⑤ 角色卡「记忆」页有长期传记展示（接线）
 */
import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { readFileSync } from "node:fs";
import { buildExperiencePrompt } from "./experience";
import {
  classifyNpcTier,
  memoryPolicyFor,
  memoryTiersOf,
  registerNpcAppearance,
  resolveMemoryTier,
} from "./npc-profile-seed";
import { loadCapsuleArchive, loadCapsules, readCapsuleDoc, saveCapsule } from "./capsule-memory";

const SAGA_ID = `__test_memory_tier_${process.pid}`;
afterAll(() => {
  try {
    const fp = path.join(process.cwd(), "data", "capsules", `${SAGA_ID}.json`);
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
  } catch {
    /* 测试清理失败不影响结论 */
  }
});

const coreNames = ["钱掌柜", "刘掌柜", "柳先生"];
const regularNames = Array.from({ length: 10 }, (_, i) => `路人${i + 1}`);

function regularSheet(i: number) {
  return {
    name: regularNames[i],
    role: "过路行人",
    seenChapters: [2],
    chapterCount: 1,
    memoryPolicy: memoryPolicyFor("regular"),
    // 旧数据：路人以前写过的经历/胶囊，升级时绝不能删
    experiences: [{ chapter: 2, round: 2, text: "旧经历还在" }],
    townMemories: [{ id: `old-${i}`, venue: "town", round: 1, summary: "旧的城镇胶囊" }],
  };
}
function coreSheet(name: string, i: number) {
  return {
    name,
    role: "铺子掌柜",
    chapterCount: 2,
    seenChapters: [1, 2],
    memoryPolicy: memoryPolicyFor("core"),
    experiences: [{ chapter: 1, round: 3, text: `我是${name}，这是旧自述` }],
  };
}

describe("P1 胶囊 → 章末自述提示词", () => {
  it("当章城镇/商铺胶囊按角色并入原料，出现在 LLM 提示词里", () => {
    const prompt = buildExperiencePrompt({
      chapterIndex: 2,
      chapterTitle: "雨夜赊酒",
      content: "雨打铺檐，你和掌柜说定了赊账的期限。",
      people: [
        {
          name: "钱掌柜",
          persona: "临街酒铺掌柜；谨慎、认钱不认人",
          seen: ["你把手按在柜台上，报出三日还清的价码。"],
          capsules: ["铺子：在铺子里谈妥，赊三坛桂花酿，三日内还清十二文。"],
        },
      ],
    });
    expect(prompt).toContain("赊三坛桂花酿");
    expect(prompt).toContain("三日内还清十二文");
    expect(prompt).toContain("钱掌柜");
  });

  it("没有 capsules 原料时不凭空造出场所片段", () => {
    const prompt = buildExperiencePrompt({
      chapterIndex: 2,
      chapterTitle: "雨夜赊酒",
      content: "正文",
      people: [{ name: "钱掌柜", persona: "掌柜", seen: ["看到了一幕"] }],
    });
    expect(prompt).not.toContain("亲历的片段");
  });
});

describe("P1 胶囊落盘：超上限不硬删，按角色归档", () => {
  const tiers = { 钱掌柜: "core" as const, 路人甲: "regular" as const };
  const mk = (i: number, actor: string, target: string) => ({
    sagaId: SAGA_ID,
    sessionId: "sess-1",
    venue: "shop" as const,
    round: i,
    actor,
    target,
    action: "谈妥了买卖",
    detail: "细节".repeat(40),
    summary: `第${i}条：${actor}与${target}谈妥了一笔买卖。`,
    visibility: "witnessed" as const,
    knownBy: [actor, target],
    at: new Date(2026, 11, 1, 0, i).toISOString(),
  });

  it("core 只留最近 16 条活跃胶囊，更早的写进 _archive 摘要（合并条目、不丢数据）", () => {
    for (let i = 1; i <= 20; i++) saveCapsule(mk(i, "阿福", "钱掌柜"), { tiers });
    const active = readCapsuleDoc(SAGA_ID).capsules.filter((c) => c.target === "钱掌柜");
    expect(active).toHaveLength(16);
    expect(active[0].round).toBe(5);
    expect(active[active.length - 1].round).toBe(20);
    const archive = loadCapsuleArchive(SAGA_ID, "钱掌柜")["钱掌柜"] || [];
    expect(archive.length).toBeGreaterThanOrEqual(1);
    const text = archive.map((e) => e.summary).join("；");
    expect(text).toContain("第1条");
    expect(text).toContain("第4条");
    expect(archive.reduce((n, e) => n + e.count, 0)).toBeGreaterThanOrEqual(4);
    // 读回活跃胶囊仍是新的在前
    const list = loadCapsules(SAGA_ID, { limit: 80 }).filter((c) => c.target === "钱掌柜");
    expect(list[0].round).toBe(20);
    expect(list).toHaveLength(16);
  });

  it("regular 只留最近 3 条胶囊，其余也进归档而非静默截断", () => {
    for (let i = 1; i <= 5; i++) saveCapsule(mk(i, "阿福", "路人甲"), { tiers });
    const active = readCapsuleDoc(SAGA_ID).capsules.filter((c) => c.target === "路人甲");
    expect(active).toHaveLength(3);
    expect(active.map((c) => c.round)).toEqual([3, 4, 5]);
    const archive = loadCapsuleArchive(SAGA_ID)["路人甲"] || [];
    expect(archive.length).toBeGreaterThanOrEqual(1);
    expect(archive.map((e) => e.summary).join("；")).toContain("第1条");
  });
});

describe("P4 分级记忆成本：10 个路人 + 3 个核心只喂 3 个核心给 LLM", () => {
  it("模拟收束一章：提示词只含 3 个核心角色，10 个路人不进提示词也不调自述", () => {
    const sheets: Record<string, any> = {};
    regularNames.forEach((n, i) => (sheets[n] = regularSheet(i)));
    coreNames.forEach((n, i) => (sheets[n] = coreSheet(n, i)));

    // 所有 13 人本章都在场：都收到了本章 witnessed / 胶囊
    const witnessed = [...regularNames, ...coreNames].map((n) => ({ round: 3, at: "铺子", text: `${n}看见那一幕`, chapterId: "ch-2" }));
    for (const n of [...regularNames, ...coreNames]) (sheets[n] as any).witnessed = [witnessed.find((w) => w.text.startsWith(n))];

    const people: Array<{ name: string; persona: string; seen: string[]; capsules: string[] }> = [];
    const upgradedRegulars: string[] = [];
    for (const [name, sheet] of Object.entries(sheets)) {
      const reg = registerNpcAppearance(sheet, 2);
      if (reg.tier !== "core") {
        upgradedRegulars.push(name);
        continue; // 路人：不调 LLM
      }
      people.push({
        name,
        persona: String(reg.sheet.role || "人"),
        seen: sheet.witnessed.map((w: any) => w.text),
        capsules: [`铺子：${name}在本章铺子里谈了一笔买卖。`],
      });
    }

    expect(upgradedRegulars.sort()).toEqual([...regularNames].sort());
    expect(people.map((p) => p.name).sort()).toEqual([...coreNames].sort());

    const prompt = buildExperiencePrompt({
      chapterIndex: 2,
      chapterTitle: "铺子里的账",
      content: "这一章大家在铺子里各有盘算。",
      people: people.slice(0, 6),
    });
    for (const n of coreNames) expect(prompt).toContain(n);
    for (const n of regularNames) expect(prompt).not.toContain(n);
    // 核心的胶囊原料仍在提示词里
    expect(prompt).toContain("在本章铺子里谈了一笔买卖");
    // 13 人只能送 3 个给 LLM → 提示词只分核心写
    expect(people).toHaveLength(3);
  });

  it("路人多章复现：第二次出现自动升级 core 并补齐档案，旧经历/旧胶囊不删", () => {
    const first = regularSheet(0);
    expect(classifyNpcTier(first)).toBe("regular");
    expect(resolveMemoryTier(first)).toBe("regular");

    // 同一章重复登记：仍只是路人
    const r1 = registerNpcAppearance(first, 2);
    expect(r1.tier).toBe("regular");
    expect(r1.upgraded).toBe(false);

    // 下一章（第 3 章）再次出现 → 升级 core，补齐档案
    const r2 = registerNpcAppearance(r1.sheet, 3);
    expect(r2.tier).toBe("core");
    expect(r2.upgraded).toBe(true);
    expect(r2.sheet.memoryPolicy.tier).toBe("core");
    expect(r2.sheet.memoryPolicy.capsuleKeep).toBe(16);
    expect(r2.sheet.seenChapters).toEqual([2, 3]);
    expect(r2.sheet.chapterCount).toBe(2);
    // 旧数据完整保留
    expect(r2.sheet.experiences).toEqual(first.experiences);
    expect(r2.sheet.townMemories).toEqual(first.townMemories);
    // 档案被补齐（不再只有名字和角色）
    const attireField = (r2.sheet as Record<string, unknown>).attire;
    expect(Array.isArray(attireField) || typeof attireField === "object").toBe(true);
    expect(r2.sheet.name).toBe(first.name);
    // 新档策略：core 16 / regular 3 / 每 3 章压缩 / 传记 20 条
    expect(memoryPolicyFor("core")).toMatchObject({ tier: "core", capsuleKeep: 16, compressEveryChapters: 3, biographyMaxEntries: 20 });
    expect(memoryPolicyFor("regular")).toMatchObject({ tier: "regular", capsuleKeep: 3, compressEveryChapters: 0, biographyMaxEntries: 0 });
  });

  it("memoryTiersOf：给胶囊写入方的等级表排除玩家本人，没有策略的卡按规则推", () => {
    const map = memoryTiersOf(
      {
        钱掌柜: coreSheet("钱掌柜", 0),
        路人9: regularSheet(9),
        阿福: { name: "阿福", isPlayer: true, chapterCount: 9 },
      },
      "阿福",
    );
    expect(map["钱掌柜"]).toBe("core");
    expect(map["路人9"]).toBe("regular");
    expect(map["阿福"]).toBeUndefined();
  });
});

describe("P1/P4 接线（防止逻辑写了但没接上）", () => {
  const read = (...p: string[]) => readFileSyncSafe(joinRepo(...p));
  it("game-engine：章末自述读当章胶囊、按 core 分流、regular 不调 LLM；玩家也带胶囊", () => {
    const engine = read("src", "core", "game", "game-engine.ts");
    expect(engine).toContain("readCapsuleDoc(chapter.sagaId)");
    expect(engine).toContain("registerNpcAppearance(sheet, chapter.index)");
    expect(engine).toContain('if (reg.tier !== "core") {');
    expect(engine).toContain("sawRegular = true;");
    expect(engine).toContain("{ capsules: caps }");
    expect(engine).toContain("...(pCaps.length ? { capsules: pCaps } : {}),");
    // 早退前会落库升级水位
    expect(engine).toContain("await persistTierUpgrades();");
  });
  it("角色卡记忆页有第三栏「长期传记」，并显示覆盖章数/故事日", () => {
    const view = read("src", "components", "game", "saga", "CharacterSheetView.tsx");
    expect(view).toContain('title="长期传记"');
    expect(view).toContain("sheet.biography");
    expect(view).toContain("故事日");
  });
  it("胶囊写入方把 tiers 传给 saveCapsule（镇上/商铺/擂台/暗牢）", () => {
    for (const rel of [
      ["src", "app", "api", "game", "world", "town", "route.ts"],
      ["src", "app", "api", "game", "world", "town-market", "route.ts"],
      ["src", "app", "api", "game", "world", "arena", "route.ts"],
      ["src", "app", "api", "game", "world", "dungeon", "route.ts"],
    ]) {
      const src = read(...rel);
      expect(src).toContain("tiers:");
      expect(src).toContain("memoryTiersOf(");
    }
  });
});

function joinRepo(...parts: string[]) {
  return [__dirname, "..", "..", "..", ...parts].join("/").replace(/\\/g, "/");
}
function readFileSyncSafe(fp: string) {
  return readFileSync(fp, "utf8");
}
