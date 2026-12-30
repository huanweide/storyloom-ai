import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { advanceJourney, checkVenueCoherence } from "./scene-coherence";
import { distillCapsuleLine, capsuleToNpcEvent } from "./capsule-memory";
import { ensureAllTownNpcs } from "./town-npc";
import { listDistrictBuildings } from "./district";

const ROOT = path.resolve(__dirname, "../../..");

describe("v3.88.0 · 沙盒 RPG 城镇、开源实拍背景、全员真卡与时空一致性", () => {
  it("远行防瞬移：去 10 万里外魔域须分 3 段赶路，未走完绝不 arrived", () => {
    const step1 = advanceJourney({
      estimate: { from: "揽月殿", to: "魔域", steps: 4, far: true, phrase: "去魔域是出远门，路上要走好几日" },
      existing: null,
      round: 6,
      leftPeople: ["神君"],
    });
    expect(step1.arrived).toBe(false);
    expect(step1.nextJourney?.remainingLegs).toBe(2);
    expect(step1.directive).toContain("神君");
    expect(step1.directive).toContain("绝不许在本轮就抵达");

    const step2 = advanceJourney({
      estimate: { from: "揽月殿", to: "魔域", steps: 4, far: true, phrase: "去魔域是出远门，路上要走好几日" },
      existing: step1.nextJourney,
      round: 7,
    });
    expect(step2.arrived).toBe(false);
    expect(step2.nextJourney?.remainingLegs).toBe(1);

    const step3 = advanceJourney({
      estimate: { from: "揽月殿", to: "魔域", steps: 4, far: true, phrase: "去魔域是出远门，路上要走好几日" },
      existing: step2.nextJourney,
      round: 8,
    });
    expect(step3.arrived).toBe(true);
    expect(step3.nextJourney).toBeNull();
  });

  it("剑斋独立掌柜陆青砚入驻城镇，绝不把主线男主墨渊/顾砚当店铺掌柜", () => {
    const res = ensureAllTownNpcs({});
    expect(res.createdNames).toContain("陆青砚");
    expect(res.createdNames).toContain("沈老三");
    expect(res.createdNames).toContain("周伯");
    expect(res.createdNames).not.toContain("墨渊");
    expect(res.createdNames).not.toContain("顾砚");
    expect(res.sheets["陆青砚"]?.townVenue).toBe("shop");
    expect(res.sheets["周伯"]?.townVenue).toBe("shop");
  });

  it("正与神君同场时进暗牢自调教：要求先离场衔接且默认封装推演", () => {
    const v = checkVenueCoherence({
      venue: "dungeon",
      actionKind: "self_private",
      currentPlace: "玄天神宫·揽月殿",
      presentNpcs: ["神君"],
      targetName: "阮白",
    });
    expect(v.requiresLeave).toBe(true);
    expect(v.recommendedMode).toBe("capsule");
    expect(v.notice).toContain("神君");
  });

  it("封装胶囊记忆：≤80 字客观第三人称，turnId=null，严格带 knownBy", () => {
    const summary = distillCapsuleLine({
      venue: "dungeon",
      actor: "樊斯瑞",
      target: "青鸾",
      action: "执行了藤条鞭打并立约禁止自慰",
      outcome: "留下鞭痕，她畏惧上升",
    });
    expect(summary.length).toBeLessThanOrEqual(80);
    expect(summary).toContain("樊斯瑞");
    expect(summary).toContain("青鸾");

    const ev = capsuleToNpcEvent({
      id: "t1",
      sagaId: "s1",
      sessionId: "ss1",
      venue: "dungeon",
      round: 6,
      actor: "樊斯瑞",
      target: "青鸾",
      action: "鞭打",
      detail: "完整场内过程",
      summary,
      visibility: "secret",
      knownBy: ["樊斯瑞", "青鸾"],
      at: "2026-12-24T08:00:00Z",
    });
    expect(ev.turnId).toBeNull();
    expect(ev.knownBy).toEqual(["樊斯瑞", "青鸾"]);
    expect(ev.line).toBe(summary);
  });

  it("全员真人 NPC 幂等建卡：不覆盖已有角色状态", () => {
    const existing = {
      沈老三: { name: "沈老三", bio: "玩家自定义过的小传", relationState: { axes: { affection: 88, trust: 77, desire: 0, fear: 0 } } },
    };
    const r = ensureAllTownNpcs(existing);
    expect(r.sheets["沈老三"].bio).toBe("玩家自定义过的小传");
    expect(r.sheets["陆九爷"]?.isTownNpc).toBe(true);
    expect(r.sheets["柳姨"]?.townVenue).toBe("erotic");
    expect(r.sheets["苏婉"]?.forSale).toBe(true);
    expect(r.sheets["厉行云"]?.arenaRank).toBe("D");
  });

  it("九处沿用地景 JPEG，夜访三处及公堂用独立 WebP", () => {
    const open = listDistrictBuildings().filter((b) => b.status === "open");
    expect(open.length).toBe(14);
    const palace=open.find(b=>b.id==="palace")!;
    expect(palace.name).toBe("皇城");
    expect(fs.existsSync(path.join(ROOT,"public",palace.bgUrl))).toBe(true);
    const night = open.filter(b=>["inn","manor","homes","justice"].includes(b.id));
    expect(new Set(night.map(b=>b.bgUrl)).size).toBe(4);
    for(const b of night){
      const file=fs.readFileSync(path.join(ROOT,"public",b.bgUrl));
      expect(file.length).toBeGreaterThan(100*1024);
      expect(file.subarray(0,4).toString()).toBe("RIFF");
      expect(file.subarray(8,12).toString()).toBe("WEBP");
    }
    const seen = new Set<string>();
    for (const b of open.filter(b=>!night.includes(b)&&b.id!=="palace")) {
      const fp = path.join(ROOT, "public", b.bgUrl.replace(/^\//, ""));
      expect(fs.existsSync(fp), fp).toBe(true);
      const buf = fs.readFileSync(fp);
      expect(buf.length).toBeGreaterThan(100 * 1024);
      expect(buf[0]).toBe(0xff);
      expect(buf[1]).toBe(0xd8);
      expect(buf[2]).toBe(0xff);
      seen.add(b.bgUrl);
    }
    expect(seen.size).toBe(5);
    expect(fs.existsSync(path.join(ROOT, "public/game/ward/CREDITS.md"))).toBe(true);
  });
});
