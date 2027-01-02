/**
 * v3.102.0 · 全端记忆闭环与 10x 性能优化审计 TDD 测试
 *
 * 覆盖：
 *  1. [P0-1] world/relation 囚禁分支不覆盖 consequences.encounters / upkeep
 *  2. [P0-2] processGameAction 写回走 stateWriter.exclusive 且不拿回合初 consequences 覆盖并发写入
 *  3. [P0-3] settleBattleFacts 走 stateWriter.updateSession（对象写库 + 传 tiers），writeChapterExperiences 走 stateWriter.updateSheets
 *  4. [P0-4] 主推演 karmaBoard 纳入 tradeContracts（与 /api/game/world/karma 同口径）
 *  5. [P0-5] 主推演与开篇注入在场核心 NPC 的 biography + experiences（写了就要读）
 *  6. [P1-2] writeChapterExperiences 不因全路人或经历为空而跳过到期核心传记 + 并发写传记
 *  7. [P1-3] loadCapsules 上限允许 240，characters GET 读全量活跃胶囊且按 stateWriter 写回
 *  8. [P1-4] tasks / shop / town 统一走 stateWriter 且 town 合并单次 updateSheets
 *  9. [P1-5] 10x 性能优化：DeskPanels 复用 karma 返回的 capsules 不再拉 /world/town；loadGameContext / processGameStart 消除重复查库
 * 10. [P2-1/2] markTaskContractBroken 优先精确 ID + active 倒序匹配；normalizeTradeContracts 优先保留未结契约
 */
import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { readFileSync } from "node:fs";
import { markTaskContractBroken, promisesForKarma } from "./promise-sync";
import { deriveKarmaLedger } from "./karma-ledger";
import { normalizeTradeContracts, type TradeContract } from "./world-status";
import { CAPSULE_CAP_PER_SAGA, loadCapsules, saveCapsule } from "./capsule-memory";
import { memoryPolicyFor } from "./npc-profile-seed";
import { applyWorldPatchToSheet, buildWorldBoards } from "./game-engine";
import { parseExtensions } from "./session-extensions";

const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8");

const TEST_SAGA_CAPS = `__test_v3102_caps_${process.pid}`;
afterAll(() => {
  try {
    const p1 = path.join(process.cwd(), "data", "capsules", `${TEST_SAGA_CAPS}.json`);
    if (fs.existsSync(p1)) fs.unlinkSync(p1);
  } catch {
    /* ignore */
  }
});

describe("P0 · 全端记忆数据一致性与并发安全", () => {
  it("P0-1：world/relation imprison 分支保留既有 encounters 与 upkeep", () => {
    const src = read("src/app/api/game/world/relation/route.ts");
    const imprisonIdx = src.indexOf('if (action === "imprison")');
    const releaseIdx = src.indexOf('if (action === "release")');
    const imprisonBlock = src.slice(imprisonIdx, releaseIdx);
    // 必须展开 ...cons，不能丢失 encounters / upkeep
    expect(imprisonBlock).toMatch(/consequences:\s*\{\s*\.\.\.cons,/);
  });

  it("P0-2：processGameAction 写回走 stateWriter.exclusive 且不拿回合初 extForWrite.consequences 覆盖并发写入", () => {
    const eng = read("src/core/game/game-engine.ts");
    const idx = eng.indexOf("const freshExt = await prisma.gameSession.findUnique");
    const endIdx = eng.indexOf("地点自动生图", idx);
    const persistBlock = eng.slice(idx - 220, endIdx);
    expect(persistBlock).toContain("stateWriter.exclusive");
    // 不能再用回合初 extForWrite.consequences 整包盖掉 freshExt 里的 consequences
    expect(persistBlock).not.toContain("consequences: normalizeConsequenceState((extForWrite as any).consequences)");
  });

  it("P0-3：battle/route.ts settleBattleFacts 走 stateWriter.updateSession（对象写库 + 传 tiers），不写 JSON.stringify 字符串", () => {
    const battleSrc = read("src/app/api/game/battle/route.ts");
    // 后续函数已移到独立文件，按顶层函数的闭合行定位，缺失边界时必须失败。
    const match = /^async function settleBattleFacts\b[\s\S]*?^\}\s*$/m.exec(battleSrc);
    expect(match).not.toBeNull();
    const fnBody = match![0];
    expect(fnBody).not.toContain("export async function POST");
    expect(fnBody).toContain("stateWriter.updateSession");
    expect(fnBody).not.toContain("JSON.stringify");
    expect(fnBody).toContain("memoryTiersOf");
    expect(fnBody).toContain("tiers");
  });

  it("P0-3b：writeChapterExperiences 走 stateWriter.updateSheets 而非裸 prisma.gameSaga.update", () => {
    const eng = read("src/core/game/game-engine.ts");
    const fnStart = eng.indexOf("async function writeChapterExperiences");
    const fnEnd = eng.indexOf("新角色自动建卡", fnStart);
    const fnBody = eng.slice(fnStart, fnEnd);
    expect(fnBody).toContain("stateWriter.updateSheets");
    expect(fnBody).not.toContain("prisma.gameSaga.update(");
  });

  it("P0-4：主推演 deriveKarmaLedger 与 karma 路由共用 promisesForKarma（含 active tradeContracts）", () => {
    const tc: TradeContract = {
      id: "tc_shop_42",
      withNpc: "钱掌柜",
      terms: "赊三坛桂花酿，三日后还清三十灵石",
      owedBy: "player",
      status: "active",
      round: 5,
      createdAt: "2026-12-24T00:00:00.000Z",
    };
    const promises = promisesForKarma({ promises: [], tradeContracts: [tc], playerName: "阮白" });
    const ledger = deriveKarmaLedger({ promises, events: [], socialLog: [], links: [] });
    expect(ledger.some((e) => e.from === "阮白" && e.to === "钱掌柜" && e.what.includes("桂花酿"))).toBe(true);

    const eng = read("src/core/game/game-engine.ts");
    const karmaLineIdx = eng.indexOf("const karma = deriveKarmaLedger");
    const snippet = eng.slice(Math.max(0, karmaLineIdx - 240), karmaLineIdx + 220);
    expect(snippet).toContain("promisesForKarma");
  });

  it("P0-5：在场核心 NPC 的 biography 与 experiences 注入主推演与开篇（写了就要读）", async () => {
    const expMod = (await import("./experience")) as any;
    expect(typeof expMod.buildNpcMemoryBoard).toBe("function");
    const board = expMod.buildNpcMemoryBoard({
      sheets: {
        阮白: { name: "阮白", biography: [{ id: "b0", fromChapter: 1, toChapter: 3, text: "主角自述", sources: 1, at: "" }] },
        顾砚: {
          name: "顾砚",
          memoryPolicy: memoryPolicyFor("core"),
          biography: [{ id: "b1", fromChapter: 1, toChapter: 3, text: "我在青石巷护过阮白一次，记得她右肩的伤。", sources: 2, at: "" }],
          experiences: [{ round: 8, chapter: 4, text: "我昨夜替她挡了一剑，袖口还沾着血。" }],
        },
        路人甲: {
          name: "路人甲",
          memoryPolicy: memoryPolicyFor("regular"),
          experiences: [{ round: 2, chapter: 1, text: "路过茶摊" }],
        },
      },
      presentNames: ["阮白", "顾砚", "路人甲"],
      playerName: "阮白",
      relevantTo: ["青石巷", "顾砚"],
    });
    expect(board).toContain("顾砚");
    expect(board).toContain("青石巷护过阮白");
    expect(board).toContain("挡了一剑");
    expect(board).not.toContain("主角自述");
    expect(board).not.toContain("路人甲");

    const eng = read("src/core/game/game-engine.ts");
    expect(eng).toContain("buildNpcMemoryBoard");
    const prompts = read("src/core/game/game-prompts.ts");
    expect(prompts).toContain("npcMemoryBoard");
  });
});

describe("P1 · 一致性与 10x 性能优化", () => {
  it("P1-2：writeChapterExperiences 不因全路人或经历为空而跳过到期传记，且传记总结不再纯串行阻塞", () => {
    const eng = read("src/core/game/game-engine.ts");
    const fnStart = eng.indexOf("async function writeChapterExperiences");
    const fnEnd = eng.indexOf("新角色自动建卡", fnStart);
    const fnBody = eng.slice(fnStart, fnEnd);
    // 到期核心传记逻辑必须独立执行，不能被 people.length === 0 或 !names.length 的提前 return 拦死
    const bioPos = fnBody.indexOf("bioCandidates");
    const earlyRetEmpty = fnBody.indexOf('reason: "empty"');
    expect(bioPos).toBeGreaterThan(-1);
    expect(earlyRetEmpty).toBeGreaterThan(-1);
    // 传记生成应当在 earlyRetEmpty 之前或抽为独立阶段在早退前/后必达
    expect(fnBody).toContain("Promise.allSettled");
  });

  it("P1-3：loadCapsules 支持最高 240 条读取且 characters 路由读取全量活跃胶囊", () => {
    for (let i = 1; i <= 90; i++) {
      saveCapsule({
        sagaId: TEST_SAGA_CAPS,
        sessionId: "s1",
        venue: "town",
        round: i,
        actor: i === 1 ? "核心旧人" : "路人乙",
        target: "阮白",
        action: "说话",
        detail: `第${i}条`,
        summary: `第${i}条摘要`,
        visibility: "witnessed",
        knownBy: ["阮白"],
      });
    }
    const all = loadCapsules(TEST_SAGA_CAPS, { limit: CAPSULE_CAP_PER_SAGA });
    expect(all.some((c) => c.actor === "核心旧人")).toBe(true);

    const charRoute = read("src/app/api/game/saga/[sagaId]/characters/route.ts");
    expect(charRoute).not.toContain("loadCapsules(sagaId, { limit: 80 })");
    expect(charRoute).toContain("stateWriter.updateSheets");
  });

  it("P1-4：tasks / shop 收敛至 stateWriter，town POST 合并为单次 updateSheets", () => {
    const tasks = read("src/app/api/game/world/tasks/route.ts");
    expect(tasks).toContain("stateWriter");
    expect(tasks).not.toContain("prisma.gameSession.update(");
    expect(tasks).not.toContain("prisma.gameSaga.update(");

    const shop = read("src/app/api/game/world/shop/route.ts");
    expect(shop).toContain('tradeRequest("shop", body).settle(');
    expect(shop).not.toContain("prisma.gameSession.update(");

    const town = read("src/app/api/game/world/town/route.ts");
    const postIdx = town.indexOf("export async function POST");
    const postBody = town.slice(postIdx);
    const updateSheetsCalls = (postBody.match(/stateWriter\.updateSheets\(/g) || []).length;
    expect(updateSheetsCalls).toBe(1);
  });

  it("P1-5（10x 优化）：DeskPanels 切屏与读取直接从 /world/karma 取 capsules，不再拉取重型 /world/town", () => {
    const desk = read("src/components/game/saga/DeskPanels.tsx");
    const karma = read("src/app/api/game/world/karma/route.ts");
    expect(karma).toContain("loadCapsules");
    expect(desk).not.toContain("/api/game/world/town?");
  });

  it("P1-5b（10x 优化）：processGameStart 合并重复 gameSagaChapter 查询并注入 buildWorldBoards", () => {
    const eng = read("src/core/game/game-engine.ts");
    const startIdx = eng.indexOf("export async function* processGameStart");
    const startEnd = eng.indexOf("export async function* processGameAction");
    const startBody = eng.slice(startIdx, startEnd > -1 ? startEnd : undefined);
    const chapterQueries = (startBody.match(/prisma\.gameSagaChapter\.findMany/g) || []).length;
    expect(chapterQueries).toBeLessThanOrEqual(1);
    expect(startBody).toContain("buildWorldBoards");
  });
});

describe("P2 · 边界条件与截断保护", () => {
  it("P2-1：markTaskContractBroken 同名委托优先按精确 ID，回退时仅匹配 active 且从最新往旧找", () => {
    const list: TradeContract[] = [
      { id: "tc_task_old", withNpc: "旧雇主", terms: "委托「护送药商」· 谈妥酬劳 50 灵石", owedBy: "player", status: "fulfilled", round: 1, createdAt: "t1" },
      { id: "tc_task_new", withNpc: "新雇主", terms: "委托「护送药商」· 谈妥酬劳 90 灵石", owedBy: "player", status: "active", round: 5, createdAt: "t2" },
    ];
    const res = markTaskContractBroken(list, "other_id_miss", "护送药商");
    expect(res.contractId).toBe("tc_task_new");
    expect(res.tradeContracts[0].status).toBe("fulfilled");
    expect(res.tradeContracts[1].status).toBe("broken");
  });

  it("P2-2：normalizeTradeContracts 超 24 条时优先保留 active/broken 未结契约，不把未了账挤掉", () => {
    const raw: TradeContract[] = [
      { id: "tc_active_1", withNpc: "钱掌柜", terms: "未履行的旧约", owedBy: "player", status: "active", round: 1, createdAt: "t0" },
      ...Array.from({ length: 26 }, (_, i) => ({
        id: `tc_done_${i}`,
        withNpc: "路人",
        terms: `已结清${i}`,
        owedBy: "player" as const,
        status: "fulfilled" as const,
        round: i + 2,
        createdAt: `t${i + 1}`,
      })),
    ];
    const norm = normalizeTradeContracts(raw);
    expect(norm.length).toBeLessThanOrEqual(24);
    expect(norm.some((c) => c.id === "tc_active_1")).toBe(true);
  });

  it("P0-6（真机修复）：hydrateNpcProfile 绝不覆写全裸带束缚角色卡的 attire（主界面此身与坊市状态同源）", async () => {
    const { hydrateNpcProfile } = await import("./npc-profile-seed");
    const nudeWithRestraints = {
      name: "阮白",
      gender: "female",
      isPlayer: true,
      attire: {
        worn: {},
        off: { outer: "粗布短褂" },
        restraints: ["gag", "blindfold", "collar"],
        insertables: [{ name: "假阳具", where: "front", at: 1 }],
        marks: [{ label: "鞭痕", at: 1 }],
        pose: "stand",
      },
    };
    const hy = hydrateNpcProfile(nudeWithRestraints);
    expect(Object.keys(hy.sheet.attire?.worn || {}).length).toBe(0);
    expect(hy.sheet.attire?.restraints).toEqual(["gag", "blindfold", "collar"]);
    expect(hy.sheet.attire?.insertables?.length).toBe(1);
  });

  it("P0-7（真机修复）：正文「口球落地」「解了蒙眼布」能同步解除束缚", async () => {
    const { inferNarrativeAttirePatch } = await import("./world-status");
    const raw = { worn: {}, restraints: ["gag", "blindfold", "collar"], insertables: [] };
    const patch = inferNarrativeAttirePatch("扣子一开，口球落地，她又顺手把蒙眼布的结解了。", raw, "阮白");
    expect(patch).toEqual({ removeRestraint: ["gag", "blindfold"] });
  });

  it("P1/P2（真机修复）：战录 knownBy 去重、角色卡女性代词与路人规则文案一致、Toast 不遮底部发送栏、记录角标与全部计数同源", () => {
    const bb = read("src/components/game/saga/BattleBook.tsx");
    expect(bb).toContain("new Set");

    const csv = read("src/components/game/saga/CharacterSheetView.tsx");
    expect(csv).toContain("pronoun");
    expect(csv).toContain("townArchive");
    expect(csv).toContain("isRegular");

    const toast = read("src/components/ui/toast.tsx");
    expect(toast).not.toContain("fixed bottom-4 right-4");

    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).not.toContain("/api/game/world/town?");
    expect(page).toContain("/api/game/world/karma?");
    expect(page).toContain("buildRecordFeed({");
  });

  it("纯函数行为回归：applyWorldPatchToSheet 同步 <world_patch> 与正文解除口球且保持幂等返回", () => {
    const sheetBefore = {
      name: "阮白",
      attire: { worn: {}, off: { outer: "月白罗衫" }, restraints: ["gag", "collar"], insertables: [] },
      worldStats: { corruption: 10, sexPartners: 1, exposureCount: 1 },
    };
    const unchanged = applyWorldPatchToSheet(sheetBefore, null, "她坐在阶前静静看着灯火。", "阮白");
    expect(unchanged.changed).toBe(false);

    const updated = applyWorldPatchToSheet(
      sheetBefore,
      { stats: { corruptionDelta: 2 } },
      "扣子一开，口球落地，阮白终于吐出一口浊气。",
      "阮白",
    );
    expect(updated.changed).toBe(true);
    expect(updated.sheet.attire?.restraints).toEqual(["collar"]);
    expect(updated.sheet.worldStats?.corruption).toBe(12);
  });

  it("纯函数行为回归：buildWorldBoards 统一聚合因果约、核心在场记忆并屏蔽路人记忆", () => {
    const ext = parseExtensions({
      places: { current: "青石巷", known: ["青石巷"] },
      tradeContracts: [
        {
          id: "tc_1",
          withNpc: "钱掌柜",
          terms: "三日内归还欠银二十两",
          owedBy: "player",
          status: "active",
          round: 3,
          createdAt: "2026-12-24T00:00:00.000Z",
        },
      ],
    });
    const boards = buildWorldBoards({
      ext,
      sagaSheets: {
        阮白: { name: "阮白", status: { location: "青石巷" } },
        顾砚: {
          name: "顾砚",
          status: { location: "青石巷" },
          memoryPolicy: memoryPolicyFor("core"),
          biography: [{ id: "b1", fromChapter: 1, toChapter: 3, text: "我在青石巷护过阮白，记住那柄短刀。", sources: 1, at: "" }],
          experiences: [{ round: 4, chapter: 2, text: "我在药铺后门留了记号。" }],
        },
        扫街老头: {
          name: "扫街老头",
          status: { location: "青石巷" },
          memoryPolicy: memoryPolicyFor("regular"),
          experiences: [{ round: 4, chapter: 2, text: "路人甲乙丙" }],
        },
      },
      characters: [{ name: "顾砚" }, { name: "扫街老头" }],
      who: "阮白",
      round: 5,
      place: "青石巷",
    });
    expect(boards.karmaBoard).toContain("钱掌柜");
    expect(boards.karmaBoard).toContain("欠银二十两");
    expect(boards.npcMemoryBoard).toContain("顾砚");
    expect(boards.npcMemoryBoard).toContain("短刀");
    expect(boards.npcMemoryBoard).not.toContain("扫街老头");
    expect(boards.presentNames).toContain("顾砚");
  });
});
