import { describe, expect, it } from "vitest";
import { recordIntimacy } from "./brothel-intimacy";

const sheets = () => ({
  主角: { name: "主角", worldStats: { corruption: 10, sexPartners: 0, exposureCount: 0 } },
  柳眠: { name: "柳眠", worldStats: { corruption: 20, sexPartners: 0, exposureCount: 0 } },
});

describe("brothel-intimacy · 交合/亲密双向记账", () => {
  it("双向写每人 intimacyLog / totals；首次交合 sexPartners +1；不动原 sheets", () => {
    const src = sheets();
    const out = recordIntimacy(src, { player: "主角", npc: "柳眠", round: 12, day: 3, period: "夜", summary: "花厅留宿", corruptionDelta: 6, exposureDelta: 1 });
    expect(out.firstEncounter).toBe(true);
    expect(out.sheets["主角"].intimacyLog[0]).toMatchObject({ partner: "柳眠", count: 1, intimate: 1, lastRound: 12, lastDay: 3, lastPeriod: "夜", lastSummary: "花厅留宿" });
    expect(out.sheets["柳眠"].intimacyLog[0]).toMatchObject({ partner: "主角", count: 1, lastRound: 12 });
    expect(out.sheets["主角"].totals).toEqual({ intimacy: 1, encounters: 1, lastPartner: "柳眠", lastRound: 12 });
    expect(out.sheets["柳眠"].totals).toMatchObject({ intimacy: 1, encounters: 1, lastPartner: "主角", lastRound: 12 });
    // worldStats 只在 NPC 卡上加：sexPartners+1、corruption+6、exposure+1
    expect(out.sheets["柳眠"].worldStats).toMatchObject({ sexPartners: 1, corruption: 26, exposureCount: 1 });
    expect(out.sheets["主角"].worldStats.sexPartners).toBe(0);
    // 原对象未被改
    expect((src["柳眠"] as any).intimacyLog).toBeUndefined();
    expect(src["柳眠"].worldStats.sexPartners).toBe(0);
  });

  it("第二次与同一人：累加次数但 sexPartners 不再 +1", () => {
    const first = recordIntimacy(sheets(), { player: "主角", npc: "柳眠", round: 12, summary: "第一次" });
    const second = recordIntimacy(first.sheets, { player: "主角", npc: "柳眠", round: 14, summary: "第二次" });
    expect(second.firstEncounter).toBe(false);
    expect(second.sheets["主角"].intimacyLog[0].count).toBe(2);
    expect(second.sheets["柳眠"].intimacyLog[0].count).toBe(2);
    expect(second.sheets["柳眠"].worldStats.sexPartners).toBe(1);
    expect(second.sheets["主角"].totals.encounters).toBe(2);
    expect(second.playerTotals.encounters).toBe(2);
  });

  it("只到亲密未交合（intercourse:false）：只记亲密，不出交合次数，不加 sexPartners", () => {
    const out = recordIntimacy(sheets(), { player: "主角", npc: "柳眠", round: 9, summary: "只到前戏", intercourse: false });
    expect(out.sheets["主角"].intimacyLog[0]).toMatchObject({ partner: "柳眠", count: 0, intimate: 1 });
    expect(out.sheets["主角"].totals).toEqual({ intimacy: 1, encounters: 0, lastPartner: "柳眠", lastRound: 9 });
    expect(out.sheets["柳眠"].worldStats.sexPartners).toBe(0);
  });

  it("多对象、多回合都各记各的，日志按对象合并", () => {
    let cur: any = sheets();
    cur["白蘅"] = { name: "白蘅", worldStats: { corruption: 30, sexPartners: 0, exposureCount: 0 } };
    cur = recordIntimacy(cur, { player: "主角", npc: "柳眠", round: 1 }).sheets;
    cur = recordIntimacy(cur, { player: "主角", npc: "白蘅", round: 2 }).sheets;
    cur = recordIntimacy(cur, { player: "主角", npc: "柳眠", round: 3 }).sheets;
    expect(cur["主角"].intimacyLog).toEqual(expect.arrayContaining([
      expect.objectContaining({ partner: "柳眠", count: 2 }),
      expect.objectContaining({ partner: "白蘅", count: 1 }),
    ]));
    expect(cur["白蘅"].intimacyLog[0]).toMatchObject({ partner: "主角", count: 1, lastRound: 2 });
  });

  it("没有该 NPC 卡时不凭空造卡；同人不许记；空 sheets 也安全", () => {
    const out = recordIntimacy({ 主角: { name: "主角" } }, { player: "主角", npc: "陌生人", round: 1 });
    expect(out.sheets["陌生人"]).toBeUndefined();
    expect(out.entries.npcLog.partner).toBe("主角");
    expect(() => recordIntimacy(sheets(), { player: "主角", npc: "主角", round: 1 })).toThrow();
    const empty = recordIntimacy({}, { player: "甲", npc: "乙", round: 1 });
    expect(empty.sheets).toEqual({});
  });
});
