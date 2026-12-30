import { describe, expect, it } from "vitest";
import { emptyLedger, normalizeLedger } from "./ledger";
import { noteNpcChapter } from "./storyline";
import { growLines } from "./grow";
import { applyHygieneOps, auditStorylines, mergeStorylines, promoteCandidate } from "./hygiene";
import { buildDirectorPaceInstruction, isLeisureAction, selectCausalForPrompt, selectLinesForPrompt } from "./context";
import { ensureAutoMain, renameLine, updateLineMeta } from "./storyline";
import type { NarrativeLedger, SagaCommitment, SagaStoryline } from "./types";

function mkLine(id: string, title: string, extra: Partial<SagaStoryline> = {}): SagaStoryline {
  return {
    id,
    type: "side",
    parentId: "sl_auto_main",
    title,
    description: "",
    status: "active",
    order: 1,
    sevenElements: {},
    events: [],
    createdRound: 1,
    updatedRound: 1,
    visibility: "open",
    origin: "auto",
    ...extra,
  };
}

describe("v3.96 · 故事线工作台准入闸门与防分裂", () => {
  it("路人/非核心 NPC 不再新建暗线；核心同名直接并入既有线", () => {
    const base = [mkLine("sl_auto_main", "眼前这条路", { type: "main", order: -1 }), mkLine("sl_moyuan", "墨渊")];
    const rPasser = noteNpcChapter(base, { name: "当铺老头", title: "算账", text: "他拨了拨算盘。", round: 2, isCore: false }, 2);
    expect(rPasser.added).toBe(false);
    expect(rPasser.storylines.some((s) => s.title.includes("当铺老头"))).toBe(false);

    const rSame = noteNpcChapter(base, { name: "墨渊", title: "议事", text: "他在殿中议事。", round: 3, isCore: true }, 3);
    expect(rSame.added).toBe(true);
    expect(rSame.storylines.filter((s) => s.title.includes("墨渊"))).toHaveLength(1);
    expect(rSame.storylines.find((s) => s.id === "sl_moyuan")!.events).toHaveLength(1);
  });

  it("growLines 过滤纯地点并支持候选模式（不直接污染正式列表、不硬填假要素）", () => {
    const base: SagaStoryline[] = [
      mkLine("sl_auto_main", "眼前这条路", {
        type: "main",
        order: -1,
        events: [
          { id: "e1", kind: "EVENT", tag: "", title: "云桥相遇", content: "青鸾在云桥等他", position: 1, round: 1, sourceRefs: [] },
          { id: "e2", kind: "EVENT", tag: "", title: "云桥争执", content: "青鸾又在云桥提旧事", position: 2, round: 2, sourceRefs: [] },
          { id: "e3", kind: "EVENT", tag: "", title: "云桥暗谈", content: "青鸾递出密信", position: 3, round: 3, sourceRefs: [] },
          { id: "e4", kind: "EVENT", tag: "", title: "青鸾密信", content: "信上写着北境异动", position: 4, round: 4, sourceRefs: [] },
        ],
      }),
    ];
    const r = growLines(base, {
      round: 4,
      style: "core",
      milestones: [],
      names: ["云桥", "药泉", "青鸾"],
      skipNames: new Set(["药泉"]),
      candidateMode: true,
    });
    expect(r.opened).toHaveLength(0);
    expect(r.newCandidates?.map((c) => c.title)).toEqual(["青鸾"]);
    expect(r.storylines[0].sevenElements).toEqual({});
  });
});

describe("v3.96 · 防烂尾体检与无损合并", () => {
  it("识别同人分裂、地点伪支线、路人暗线、空线与停滞线", () => {
    const ledger: NarrativeLedger = {
      ...emptyLedger(),
      storylines: [
        mkLine("sl_auto_main", "眼前这条路", { type: "main", order: -1 }),
        mkLine("sl_m1", "墨渊", { events: [{ id: "e1", kind: "EVENT", tag: "", title: "a", content: "b", position: 1, round: 1, sourceRefs: [] }] }),
        mkLine("sl_npc_墨渊", "墨渊那条路", { visibility: "hidden", origin: "npc", events: [{ id: "e2", kind: "EVENT", tag: "", title: "c", content: "d", position: 1, round: 2, sourceRefs: [] }] }),
        mkLine("sl_p1", "云桥", { origin: "auto", events: [{ id: "e3", kind: "EVENT", tag: "", title: "x", content: "y", position: 1, round: 1, sourceRefs: [] }] }),
        mkLine("sl_npc_路人", "路人那条路", { visibility: "hidden", origin: "npc", events: [{ id: "e4", kind: "EVENT", tag: "", title: "m", content: "n", position: 1, round: 1, sourceRefs: [] }] }),
        mkLine("sl_e1", "药泉", { events: [] }),
        mkLine("sl_st", "北境旧案", { origin: "player", lastAdvancedChapter: 1, events: [{ id: "e5", kind: "EVENT", tag: "", title: "q", content: "w", position: 1, round: 1, sourceRefs: [] }] }),
      ],
    };
    const sug = auditStorylines(ledger, { currentChapterIndex: 8, placeTitles: new Set(["云桥", "药泉"]) });
    const kinds = new Set(sug.map((s) => s.kind));
    expect(kinds.has("duplicate_npc")).toBe(true);
    expect(kinds.has("place_noise")).toBe(true);
    expect(kinds.has("passerby_hidden")).toBe(true);
    expect(kinds.has("empty_line")).toBe(true);
    expect(kinds.has("stalled")).toBe(true);

    const dup = sug.find((s) => s.kind === "duplicate_npc")!;
    const merged = mergeStorylines(
      ledger.storylines,
      [{ id: "c1", description: "墨渊欠的账", source: "player", priority: "high", status: "pending", ratio: 0, closureConditions: [], entityIds: [], statusHistory: [], plantedRound: 1, lineId: dup.lineId }],
      dup.lineId,
      dup.targetLineId!,
      5,
    );
    expect(merged.merged).toBe(true);
    expect(merged.storylines.find((s) => s.id === "sl_m1")!.events).toHaveLength(2);
    expect(merged.commitments[0].lineId).toBe("sl_m1");

    const applied = applyHygieneOps(ledger, [{ action: "delete", lineId: "sl_e1" }, { action: "archive", lineId: "sl_p1" }], 6);
    expect(applied.applied).toBe(2);
    expect(applied.ledger.storylines.find((s) => s.id === "sl_e1")).toBeUndefined();
    expect(applied.ledger.storylines.find((s) => s.id === "sl_p1")?.status).toBe("abandoned");
  });

  it("候选升格 + 账本白名单持久化新字段", () => {
    const ledger: NarrativeLedger = {
      ...emptyLedger(),
      candidates: [{ id: "cand_1", title: "血玉旧案", reason: "三百年前的谜团", cast: ["墨渊"], rounds: [1, 2], hits: 4, visibility: "open", createdRound: 2 }],
    };
    const p = promoteCandidate(ledger, "cand_1", 3);
    expect(p.created?.title).toBe("血玉旧案");
    expect(p.ledger.candidates).toHaveLength(0);
    const norm = normalizeLedger({
      ...p.ledger,
      storylines: p.ledger.storylines.map((s) => ({ ...s, priority: "pinned", arcStage: "rising", hook: "血玉为何裂开" })),
      commitments: [{ id: "cm1", description: "300年前封印", source: "player", priority: "high", status: "pending", ratio: 0, closureConditions: [], entityIds: [], statusHistory: [], plantedRound: 1, horizon: "long", echoRounds: [5] }],
    });
    expect(norm.storylines[0].priority).toBe("pinned");
    expect(norm.storylines[0].hook).toBe("血玉为何裂开");
    expect(norm.commitments[0].horizon).toBe("long");
    expect(norm.commitments[0].echoRounds).toEqual([5]);
  });
});

describe("v3.96 · 防失忆预算化注入路由器", () => {
  it("20 条线 + 15 条伏笔里，必带主线、置顶线、相关线、暗线与 300 年前超远期伏笔", () => {
    const lines: SagaStoryline[] = [
      mkLine("sl_auto_main", "眼前这条路", { type: "main", order: -1 }),
      ...Array.from({ length: 15 }, (_, i) => mkLine(`sl_s${i}`, `支线${i}`, { order: i, updatedRound: 100 - i })),
      mkLine("sl_pin", "血玉追凶", { priority: "pinned", hook: "300年前的封印", order: 99, updatedRound: 2 }),
      mkLine("sl_dormant", "已休眠旧事", { priority: "dormant", order: 100, updatedRound: 999 }),
      mkLine("sl_hid", "魔尊夺权", { visibility: "hidden", priority: "pinned", order: 101, cast: ["厉无殇"] }),
    ];
    const picked = selectLinesForPrompt(lines, { text: "他正走向厉无殇", maxTotal: 7 });
    const ids = picked.map((s) => s.id);
    expect(ids).toContain("sl_auto_main");
    expect(ids).toContain("sl_pin");
    expect(ids).toContain("sl_hid");
    expect(ids).not.toContain("sl_dormant");

    const commits: SagaCommitment[] = [
      { id: "cm_ancient", description: "三百年前师尊留下的残剑", source: "player", priority: "high", status: "pending", ratio: 0, closureConditions: [], entityIds: [], statusHistory: [], plantedRound: 1, horizon: "long" },
      ...Array.from({ length: 14 }, (_, i) => ({
        id: `cm_${i}`, description: `近期琐事${i}`, source: "ai" as const, priority: "low" as const, status: "pending" as const, ratio: 0, closureConditions: [], entityIds: [], statusHistory: [], plantedRound: 50 + i,
      })),
    ];
    const causalItems = commits.map((c) => ({
      id: c.id, commitmentId: c.id, hasSeed: false, type: "伏笔", status: "planted" as const, subject: c.description.slice(0, 4), description: c.description, plantedRound: c.plantedRound,
    }));
    const routed = selectCausalForPrompt(causalItems, commits, { text: "毫无相关词", maxOpen: 6 });
    expect(routed.some((i) => i.commitmentId === "cm_ancient")).toBe(true);
  });
});

describe("v3.96 · 改名 / 像样默认名 / 主线高权重拟合 / 闭环门禁 / 节奏适应", () => {
  it("默认主线不再叫眼前这条路或修仙之路；支持改名与结局方向", () => {
    const ensured = ensureAutoMain([], 1);
    expect(ensured.storylines[0].title).toBe("主线");

    const ren = renameLine(ensured.storylines, ensured.storylines[0].id, "残卷旧账", 2);
    expect(ren.changed).toBe(true);
    expect(ren.storylines[0].title).toBe("残卷旧账");

    const meta = updateLineMeta(ren.storylines, ren.storylines[0].id, { targetEnding: "彼此决裂", triggerHint: "真相揭开后", convergence: true }, 3);
    expect(meta.storylines[0].targetEnding).toBe("彼此决裂");
    expect(meta.storylines[0].triggerHint).toBe("真相揭开后");
    expect(meta.storylines[0].convergence).toBe(true);
  });

  it("玩家钓鱼休闲 → 顺应慢节奏；自建主线 → 循序渐进拟合不生硬转折；多线融合更慢蓄势", () => {
    expect(isLeisureAction("我今天不想管那些事，先去河边钓鱼休闲")).toBe(true);
    const mains = [mkLine("sl_custom_main", "旧约清算", { type: "main", origin: "player", targetEnding: "各自离散" })];
    const pWeave = buildDirectorPaceInstruction("weave", "我先去河边钓鱼喝茶", mains);
    expect(pWeave).toContain("多线融合");
    expect(pWeave).toContain("顺应这份慢节奏");
    expect(pWeave).toContain("也不要在下一章生硬转折");
    expect(pWeave).toContain("闭环门禁");

    const pSlow = buildDirectorPaceInstruction("slow", "继续修炼", []);
    expect(pSlow).toContain("慢节奏");
  });

  it("前置闭环未完成且本轮未提及时，后续线不硬抢推进槽位", () => {
    const lines: SagaStoryline[] = [
      mkLine("sl_auto_main", "修仙之路", { type: "main", order: -1 }),
      mkLine("sl_village", "五灵村旧密", { order: 1, updatedRound: 2, arcStage: "rising" }),
      mkLine("sl_locked", "魔渊决战", { order: 2, updatedRound: 99, prerequisiteLineId: "sl_village" }),
      mkLine("sl_free", "大帝遗韵", { order: 3, updatedRound: 10 }),
    ];
    const picked = selectLinesForPrompt(lines, { text: "他在茶馆听人闲聊", maxTotal: 3 });
    const ids = picked.map((s) => s.id);
    expect(ids).toContain("sl_village");
    expect(ids).toContain("sl_free");
    expect(ids).not.toContain("sl_locked");
  });
});
