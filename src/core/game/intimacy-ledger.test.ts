import { describe, expect, it } from "vitest";
import type { IntimacyRecord } from "./intimacy-memory";
import { buildIntimacyLedger, ledgerLine, ledgerOf, ledgerSummary, recordHasIntercourse, totalEncounters } from "./intimacy-ledger";

function rec(partial: Partial<IntimacyRecord> & { round: number; partners: string[] }): IntimacyRecord {
  return {
    id: `r${partial.round}`,
    round: partial.round,
    partners: partial.partners,
    acts: partial.acts ?? ["vaginal"],
    positions: partial.positions ?? [],
    protection: partial.protection ?? "unknown",
    climax: partial.climax ?? false,
    pregnancyRisk: partial.pregnancyRisk ?? "none",
    summary: partial.summary ?? "",
    at: partial.at ?? partial.round * 1000,
    ...(partial.exposure ? { exposure: partial.exposure } : {}),
  };
}

describe("intimacy-ledger", () => {
  it("交合判定：只有 vaginal/anal/group/dual 算交合，前戏与口交不算", () => {
    expect(recordHasIntercourse({ acts: ["vaginal"] })).toBe(true);
    expect(recordHasIntercourse({ acts: ["anal"] })).toBe(true);
    expect(recordHasIntercourse({ acts: ["group"] })).toBe(true);
    expect(recordHasIntercourse({ acts: ["dual"] })).toBe(true);
    expect(recordHasIntercourse({ acts: ["kiss", "foreplay", "oral"] })).toBe(false);
    expect(recordHasIntercourse({ acts: [] })).toBe(false);
    expect(recordHasIntercourse(null)).toBe(false);
  });

  it("按人物累计交合次数与最近一次记录", () => {
    const ledger = buildIntimacyLedger([
      rec({ round: 3, partners: ["柳眠"], acts: ["foreplay", "vaginal"], summary: "第一次", climax: true }),
      rec({ round: 5, partners: ["柳眠"], acts: ["kiss", "oral"], summary: "只到嘴边" }),
      rec({ round: 7, partners: ["柳眠", "白蘅"], acts: ["vaginal", "group"], summary: "三人夜里", exposure: "secret" }),
      rec({ round: 9, partners: ["白蘅"], acts: ["anal"], summary: "后院" }),
    ]);
    expect(ledger["柳眠"].intimateTimes).toBe(3);
    expect(ledger["柳眠"].encounters).toBe(2);
    expect(ledger["柳眠"].lastRound).toBe(7);
    expect(ledger["柳眠"].lastSummary).toBe("三人夜里");
    expect(ledger["柳眠"].climaxCount).toBe(1);
    expect(ledger["白蘅"].encounters).toBe(2);
    expect(ledger["白蘅"].lastRound).toBe(9);
    expect(ledger["白蘅"].acts).toEqual(expect.arrayContaining(["vaginal", "group", "anal"]));
    expect(totalEncounters(ledger)).toBe(4);
  });

  it("没有交合只有亲密时，也记人但不记交合次数", () => {
    const ledger = buildIntimacyLedger([rec({ round: 1, partners: ["谢折枝"], acts: ["kiss", "oral"], summary: "只是陪茶" })]);
    expect(ledger["谢折枝"].encounters).toBe(0);
    expect(ledger["谢折枝"].intimateTimes).toBe(1);
    expect(totalEncounters(ledger)).toBe(0);
    expect(ledgerLine(ledger["谢折枝"])).toBe("谢折枝·亲密1次（最近第1轮：只是陪茶）");
  });

  it("脏数据/空值不炸", () => {
    expect(buildIntimacyLedger(null)).toEqual({});
    expect(buildIntimacyLedger("x")).toEqual({});
    expect(buildIntimacyLedger([null, 1, {}, { round: 1, partners: [] }])).toEqual({});
    expect(ledgerOf(null, "柳眠")).toBeNull();
    expect(ledgerSummary({})).toBe("");
  });

  it("文案与排序：交合次数多的在前，超过上限加省略号", () => {
    const ledger = buildIntimacyLedger([
      rec({ round: 1, partners: ["白蘅"], summary: "一次" }),
      rec({ round: 2, partners: ["柳眠"], summary: "甲" }),
      rec({ round: 3, partners: ["柳眠"], summary: "乙" }),
      rec({ round: 4, partners: ["小满"], summary: "丙" }),
    ]);
    // 同次数时，最近发生的排前（小满第4轮 > 白蘅第1轮）
    expect(ledgerSummary(ledger)).toBe("柳眠×2、小满×1、白蘅×1");
    expect(ledgerSummary(ledger, 2)).toBe("柳眠×2、小满×1…");
    expect(ledgerLine(ledger["柳眠"])).toBe("柳眠×2次交合（最近第3轮：乙）");
    expect(ledgerOf(ledger, "柳眠")?.encounters).toBe(2);
  });

  it("群交同一条记录内同一个人只计一次", () => {
    const ledger = buildIntimacyLedger([rec({ round: 2, partners: ["柳眠", "柳眠", " 柳眠 "], acts: ["group"], summary: "群" })]);
    expect(ledger["柳眠"].intimateTimes).toBe(1);
    expect(ledger["柳眠"].encounters).toBe(1);
  });
});
