import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildForeshadowSemanticAppendix, parseSemanticForeshadows } from "./semantic";
import { applySemanticPayoffs } from "./foreshadow";
import { emptyLedger, normalizeLedger } from "./ledger";
import { syncRound, toRoundSignals } from "./sync";
import type { SagaCommitment } from "./types";

function makeCommitment(overrides: Partial<SagaCommitment> = {}): SagaCommitment {
  return {
    id: "cm_1",
    description: "老铁匠临终托付的残缺黑玉，内藏师门旧怨与剑冢下落",
    source: "player",
    priority: "high",
    status: "pending",
    ratio: 0,
    closureConditions: ["黑玉"],
    entityIds: ["老铁匠"],
    statusHistory: [{ from: "none", to: "pending", trigger: "manual", round: 1, details: "埋下" }],
    plantedRound: 1,
    horizon: "long",
    ...overrides,
  };
}

describe("伏笔语义呼应 / 推进 / 回收（2026-12-24）", () => {
  it("无未收束伏笔时附录返回空串，零额外 token", () => {
    expect(buildForeshadowSemanticAppendix([])).toBe("");
    const text = buildForeshadowSemanticAppendix([{ id: "cm_1", description: "残缺黑玉的来历" }]);
    expect(text).toContain("cm_1");
    expect(text).toContain("FORESHADOW|伏笔ID|状态|正文原句");
  });

  it("解析 FORESHADOW 行：过 ID 白名单、原文证据与犹豫词三道闸", () => {
    const commitments = [makeCommitment()];
    const narrative = "他在灯下摩挲那块裂开的旧玉，想起当年师傅含泪没说完的半句话。眼看就要揭开真相了。";
    const raw = [
      "CHANGE|person|沈观澜|名号|沈观澜|陈九|他把刀埋了",
      "FORESHADOW|cm_1|echo|他在灯下摩挲那块裂开的旧玉，想起当年师傅含泪没说完的半句话",
      "FORESHADOW|cm_fake|fulfilled|他在灯下摩挲那块裂开的旧玉",
      "FORESHADOW|cm_1|fulfilled|眼看就要揭开真相了",
      "FORESHADOW|cm_1|fulfilled|这段话正文里根本没有出现过",
    ].join("\n");

    const res = parseSemanticForeshadows(raw, commitments, narrative);
    expect(res.signals).toHaveLength(1);
    expect(res.signals[0].id).toBe("cm_1");
    expect(res.signals[0].state).toBe("echo");
    expect(res.rejected.map((r) => r.reason)).toEqual(["unknown", "weak", "evidence"]);
  });

  it("同一 id 多行上报时取最高等级（fulfilled > partial > echo）", () => {
    const commitments = [makeCommitment()];
    const narrative = "他将黑玉嵌进石碑，师门旧怨与剑冢之谜终于大白于天下。";
    const raw = [
      "FORESHADOW|cm_1|echo|他将黑玉嵌进石碑",
      "FORESHADOW|cm_1|fulfilled|师门旧怨与剑冢之谜终于大白于天下",
    ].join("\n");
    const res = parseSemanticForeshadows(raw, commitments, narrative);
    expect(res.signals).toHaveLength(1);
    expect(res.signals[0].state).toBe("fulfilled");
  });

  it("applySemanticPayoffs：echo 只记呼应轮次不虚报回收；partial/fulfilled 正确流转且保留审计链", () => {
    const base = [makeCommitment({ id: "cm_echo" }), makeCommitment({ id: "cm_part" }), makeCommitment({ id: "cm_done" })];

    const r1 = applySemanticPayoffs(
      base,
      [
        { id: "cm_echo", state: "echo", evidence: "他摸了摸口袋里凉透的玉" },
        { id: "cm_part", state: "partial", evidence: "碑文只显出半行师门名讳" },
        { id: "cm_done", state: "fulfilled", evidence: "剑冢石门轰然开启，旧怨了结" },
      ],
      5,
      "正文",
    );

    const cEcho = r1.commitments.find((c) => c.id === "cm_echo")!;
    expect(cEcho.status).toBe("pending");
    expect(cEcho.echoRounds).toEqual([5]);
    expect(cEcho.recalledAtRound).toBe(5);
    expect(cEcho.statusHistory).toHaveLength(1);

    const cPart = r1.commitments.find((c) => c.id === "cm_part")!;
    expect(cPart.status).toBe("partially_fulfilled");
    expect(cPart.ratio).toBe(0.5);
    expect(cPart.detectedRound).toBe(5);
    expect(cPart.echoRounds).toEqual([5]);
    expect(cPart.statusHistory.at(-1)?.trigger).toBe("semantic");

    const cDone = r1.commitments.find((c) => c.id === "cm_done")!;
    expect(cDone.status).toBe("fulfilled");
    expect(cDone.ratio).toBe(1);
    expect(cDone.fulfilledRound).toBe(5);
    expect(cDone.echoRounds).toEqual([5]);
    expect(r1.recovered.map((c) => c.id)).toEqual(["cm_done"]);
  });

  it("铁律：排除埋设轮自身（防自埋自收），绝不降级已 fulfilled / voided", () => {
    const list = [
      makeCommitment({ id: "cm_same", plantedRound: 4 }),
      makeCommitment({ id: "cm_fulfilled", status: "fulfilled", ratio: 1, fulfilledRound: 2 }),
      makeCommitment({ id: "cm_voided", status: "voided", ratio: 0, voidedRound: 2 }),
    ];
    const res = applySemanticPayoffs(
      list,
      [
        { id: "cm_same", state: "fulfilled", evidence: "当场回收" },
        { id: "cm_fulfilled", state: "echo", evidence: "重提旧事" },
        { id: "cm_voided", state: "fulfilled", evidence: "尝试复活" },
      ],
      4,
      "正文",
    );
    expect(res.commitments.find((c) => c.id === "cm_same")!.status).toBe("pending");
    expect(res.commitments.find((c) => c.id === "cm_fulfilled")!.status).toBe("fulfilled");
    expect(res.commitments.find((c) => c.id === "cm_voided")!.status).toBe("voided");
    expect(res.recovered).toHaveLength(0);
  });

  it("经 normalizeLedger 与 syncRound 往返后 echoRounds / recalledAtRound 不丢失，且已回收伏笔不被重复弹浮体", () => {
    const base = { ...emptyLedger(), commitments: [makeCommitment({ id: "cm_roundtrip" })] };
    const applied = applySemanticPayoffs(
      base.commitments,
      [{ id: "cm_roundtrip", state: "fulfilled", evidence: "黑玉终于合二为一" }],
      6,
      "黑玉终于合二为一",
    );
    const sync = syncRound(
      { ...base, commitments: applied.commitments },
      toRoundSignals({
        round: 6,
        narrative: "黑玉终于合二为一",
        playerAction: "合玉",
        newEntities: [],
        gainedItemNames: [],
        titleNames: [],
        plantedSeeds: [],
        settledSeeds: [],
      }),
    );
    const roundTripped = normalizeLedger(sync.ledger);
    expect(roundTripped.commitments[0].status).toBe("fulfilled");
    expect(roundTripped.commitments[0].echoRounds).toEqual([6]);
    expect(roundTripped.commitments[0].recalledAtRound).toBe(6);
    expect(sync.discoveries.filter((d) => d.text.includes("伏笔回收"))).toHaveLength(0);
  });

  it("接线守卫：game-engine.ts 在同一趟 semanticPromise 内携带伏笔附录并在 syncRound 前落账", () => {
    const engine = readFileSync(join(__dirname, "../game-engine.ts"), "utf8");
    expect(engine).toContain("buildForeshadowSemanticAppendix(openCommitments)");
    expect(engine).toContain("parseSemanticForeshadows(raw, openCommitments, parsed.narrative)");
    expect(engine).toContain("applySemanticPayoffs(");
    expect(engine.indexOf("applySemanticPayoffs(")).toBeLessThan(engine.indexOf("syncRound(ledgerForSync,"));
  });

  it("回归守卫：ledger 超 40 条伏笔修剪时必保未收束与跨百年长线（绝不反切 slice(-cap)）", () => {
    const rawCommitments: SagaCommitment[] = [
      ...Array.from({ length: 42 }, (_, i) =>
        makeCommitment({
          id: `cm_done_${i}`,
          status: "fulfilled",
          ratio: 1,
          horizon: "near",
          plantedRound: i + 1,
          fulfilledRound: i + 2,
        }),
      ),
      makeCommitment({ id: "cm_open_ancient", status: "pending", ratio: 0, horizon: "long", plantedRound: 1 }),
      makeCommitment({ id: "cm_open_recent", status: "partially_fulfilled", ratio: 0.5, horizon: "arc", plantedRound: 30 }),
    ];
    const norm = normalizeLedger({ version: 1, storylines: [], commitments: rawCommitments, worldCards: [], chronicle: [], updatedRound: 50 });
    expect(norm.commitments).toHaveLength(40);
    expect(norm.commitments.some((c) => c.id === "cm_open_ancient")).toBe(true);
    expect(norm.commitments.some((c) => c.id === "cm_open_recent")).toBe(true);
    // 已完结只保留较新的 38 条（5..42）
    expect(norm.commitments.some((c) => c.id === "cm_done_0")).toBe(false);
    expect(norm.commitments.some((c) => c.id === "cm_done_41")).toBe(true);
  });
});
