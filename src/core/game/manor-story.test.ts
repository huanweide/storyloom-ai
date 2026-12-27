import { describe, expect, it } from "vitest";
import { MANOR_CAST, MANOR_OPENING } from "./manor-cast";
import { guardManorRevision, MANOR_LINE_ID, manorRevisionInstruction, seedManorStory } from "./manor-story";
import { emptyLedger, readNarrative, writeEnvelope } from "./narrative/ledger";
import { applyLineRevision, buildLineRevisionPrompt, type LineRevisionPatch } from "./narrative/orchestrate";
import { playerSafeLedger } from "./narrative/visibility";

describe("裴府戏票暗线", () => {
  it("门口只记已发生的事，玩家视图不带暗线", () => {
    const ledger = seedManorStory(emptyLedger(), 2);
    expect(ledger.storylines[0]).toMatchObject({
      id: MANOR_LINE_ID, type: "side", cast: MANOR_CAST.map((c) => c.name),
      events: [{ content: MANOR_OPENING }], visibility: "hidden", status: "active",
    });
    expect(ledger.storylines[0].targetEnding).toBeUndefined();
    expect(ledger.storylines[0].beats).toBeUndefined();
    expect(playerSafeLedger(ledger).storylines).toEqual([]);
    expect(seedManorStory(ledger, 3)).toBe(ledger);
  });

  it("已知情报去重、存读后可供工作台续写，已收束的线不重开", () => {
    const clue = "戏园存根被撕去一角";
    const first = seedManorStory(emptyLedger(), 1);
    const next = seedManorStory(first, 2, [clue, " ", clue]);
    expect(first.storylines[0].events).toHaveLength(1);
    const loaded = readNarrative(writeEnvelope(null, [], next));
    const line = loaded.storylines[0];
    expect(line.events).toHaveLength(2);
    expect(buildLineRevisionPrompt({ line, instruction: "" }).prompt).toContain(clue);
    expect(seedManorStory(loaded, 3, [clue])).toBe(loaded);
    for (const status of ["completed", "abandoned"] as const) {
      const closed = { ...loaded, storylines: [{ ...line, status }] };
      expect(seedManorStory(closed, 4, ["一张新戏票"])).toBe(closed);
    }
  });

  it("自动补写可延展走向，不得公开秘密、编造史实、替玩家决定收场", () => {
    const line = seedManorStory(emptyLedger(), 1).storylines[0];
    const patch: LineRevisionPatch = {
      summary: "预测新走向", visibility: "open", targetEnding: "散场", type: "main",
      status: "completed", addEvents: [{ title: "已散场", content: "尚未发生" }],
      beats: [{ title: "若退票" }], hook: "谁会退票？",
    };
    const clean = guardManorRevision(line.id, "", patch);
    const revised = applyLineRevision([line], line.id, clean, 3).updated!;
    expect(revised).toMatchObject({
      type: "side", status: "active", visibility: "hidden", events: line.events,
      hook: line.hook, beats: patch.beats,
    });
    expect(revised.targetEnding).toBeUndefined();
    expect(guardManorRevision(line.id, "将这条线公开", patch)).toBe(patch);
    expect(guardManorRevision("sl_other", "", patch)).toBe(patch);
    expect(manorRevisionInstruction(line, "公开这条线")).toBe("公开这条线");
    expect(manorRevisionInstruction({ ...line, visibility: "open" }, "")).toBe("");
    expect(manorRevisionInstruction(line, "")).toContain(MANOR_CAST[0].goal);
  });
});
