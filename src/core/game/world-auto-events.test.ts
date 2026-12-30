import { describe, expect, it } from "vitest";
import {
  MAX_ACTIVE_WORLD_EVENTS,
  WORLD_EVENT_BACKDROP_MAP,
  advanceWorldAutoEvents,
  buildGuardianCharacterCard,
  deriveTreasureTroubleHooks,
  evaluateTreasureSale,
  normalizeWorldAutoState,
  propagateTreasureIntel,
  recordTreasureClaim,
  resolveGuardianApproach,
  resolveWorldEventBackdrop,
  shouldPrefetchPlaceImage,
  type WorldAutoState,
} from "./world-auto-events";
import { isSilhouettePortrait } from "./appearance-profile";

describe("世界月度离线自演（包 3）", () => {
  it("每过 1 个游戏月（30 日）离线快演 1–2 件奇遇，全图活跃上限不超过 5 件", () => {
    let state: WorldAutoState = normalizeWorldAutoState(undefined);
    const step1 = advanceWorldAutoEvents(state, {
      clock: { day: 31, period: 0, clockVersion: 2 },
      existingPortraits: new Map(),
      factions: ["青岚宗", "黑风寨", "听雨楼"],
      rng: () => 0.25,
    });
    expect(step1.spawned.length).toBeGreaterThanOrEqual(1);
    expect(step1.spawned.length).toBeLessThanOrEqual(2);
    expect(step1.state.events.filter((e) => e.status === "active").length).toBeLessThanOrEqual(MAX_ACTIVE_WORLD_EVENTS);

    // 同一游戏月重复调用不二次刷事件
    const sameMonth = advanceWorldAutoEvents(step1.state, {
      clock: { day: 45, period: 3, clockVersion: 2 },
      existingPortraits: new Map(),
      factions: ["青岚宗", "黑风寨", "听雨楼"],
      rng: () => 0.1,
    });
    expect(sameMonth.spawned).toHaveLength(0);

    // 连续推进 6 个月，全图同时活跃事件始终 ≤ 5
    state = step1.state;
    for (let m = 2; m <= 7; m++) {
      const r = advanceWorldAutoEvents(state, {
        clock: { day: m * 30 + 1, period: 1, clockVersion: 2 },
        existingPortraits: new Map(),
        factions: ["青岚宗", "黑风寨", "听雨楼"],
        rng: () => (m % 2 === 0 ? 0.9 : 0.1),
      });
      state = r.state;
      expect(state.events.filter((e) => e.status === "active").length).toBeLessThanOrEqual(MAX_ACTIVE_WORLD_EVENTS);
    }
  });

  it("含无 Boss 顺手机密与多路强者僵持争宝；去晚自动结算为余波（谁带走宝物）", () => {
    const seeded = advanceWorldAutoEvents(normalizeWorldAutoState(undefined), {
      clock: { day: 31, period: 1, clockVersion: 2 },
      existingPortraits: new Map(),
      factions: ["太玄宗", "血刀门", "万宝阁"],
      forceKinds: ["simple_secret", "contested_realm"],
      rng: () => 0.4,
    });
    const secret = seeded.state.events.find((e) => e.kind === "simple_secret");
    const contested = seeded.state.events.find((e) => e.kind === "contested_realm");
    expect(secret).toBeTruthy();
    expect(secret!.guardian).toBeUndefined();
    expect(secret!.knownByPlayer).toBe(false); // 只有玩家打听到才知情
    expect(secret!.alertedFactions).toEqual([]); // 强者不知道

    expect(contested).toBeTruthy();
    expect(contested!.factions.length).toBeGreaterThanOrEqual(2);
    expect(contested!.guardian).toBeTruthy();
    expect(contested!.status).toBe("active");

    // 推进到过期月份：僵持秘境去晚了，自动结算为余波
    const later = advanceWorldAutoEvents(seeded.state, {
      clock: { day: 181, period: 1, clockVersion: 2 },
      existingPortraits: new Map(),
      factions: ["太玄宗", "血刀门", "万宝阁"],
      rng: () => 0.2,
    });
    const settled = later.state.events.find((e) => e.id === contested!.id)!;
    expect(settled.status).toBe("aftermath");
    expect(settled.aftermath?.winnerFaction).toBeTruthy();
    expect(settled.aftermath?.summary).toContain(settled.aftermath!.winnerFaction);
  });

  it("复用背景板映射且仅在开启自动生图+前往该区块+无自定义图时触发提前生图", () => {
    expect(WORLD_EVENT_BACKDROP_MAP.simple_secret).toMatch(/^\/(quest-scenes|dungeon-scenes)\/.+\.webp$/);
    expect(WORLD_EVENT_BACKDROP_MAP.contested_realm).toMatch(/^\/(quest-scenes|dungeon-scenes)\/.+\.webp$/);
    expect(resolveWorldEventBackdrop("ore_vein")).toMatch(/^\/(quest-scenes|dungeon-scenes)\/.+\.webp$/);

    expect(shouldPrefetchPlaceImage({ autoPlaceImage: false, enteringBlock: true, hasCustomImage: false })).toBe(false);
    expect(shouldPrefetchPlaceImage({ autoPlaceImage: true, enteringBlock: false, hasCustomImage: false })).toBe(false);
    expect(shouldPrefetchPlaceImage({ autoPlaceImage: true, enteringBlock: true, hasCustomImage: true })).toBe(false);
    expect(shouldPrefetchPlaceImage({ autoPlaceImage: true, enteringBlock: true, hasCustomImage: false })).toBe(true);
  });

  it("守关活角色卡复用包 1 分层外貌与防撞脸唯一锁，并支持说服/劝离/收编/开战", () => {
    const used = new Map<string, string>([["/portraits/ancient/spare-cold-swordsman.webp", "已有剑客"]]);
    const g1 = buildGuardianCharacterCard(
      {
        name: "顾沉舟",
        gender: "男",
        age: 34,
        role: "古冢守墓人",
        faction: "散修",
        requestedPortrait: "/portraits/ancient/spare-cold-swordsman.webp",
        appearanceText: "眉骨带疤，长发半束，肩背挺直",
        attireText: "玄色旧麻袍，腰悬青铜牌",
        background: "曾为宗门外门执事，守墓十余载。",
        artName: "断碑刀法",
        itemName: "青铜古钥",
      },
      used,
    );
    expect(g1.appearanceProfile?.summary).toContain("眉骨带疤");
    expect(g1.attireProfile?.summary).toContain("玄色旧麻袍");
    expect(g1.portrait).not.toBe("/portraits/ancient/spare-cold-swordsman.webp");
    if (!isSilhouettePortrait(g1.portrait)) {
      expect(used.get(g1.portrait)).toBe("顾沉舟");
    }

    const seeded = advanceWorldAutoEvents(normalizeWorldAutoState(undefined), {
      clock: { day: 31, period: 1, clockVersion: 2 },
      existingPortraits: new Map(),
      factions: ["天剑门", "百花谷"],
      forceKinds: ["contested_realm"],
      rng: () => 0.3,
    });
    const ev = seeded.state.events[0];
    expect(ev.guardian).toBeTruthy();

    const persuaded = resolveGuardianApproach(ev, "persuade", {
      playerName: "陆清",
      hasLeverage: true,
      reputation: 40,
    });
    expect(persuaded.ok).toBe(true);
    expect(persuaded.outcome).toBe("passed");
    expect(persuaded.event.guardian?.state).toBe("persuaded");

    const dismissed = resolveGuardianApproach(ev, "dismiss", {
      playerName: "陆清",
      hasLeverage: true,
    });
    expect(dismissed.ok).toBe(true);
    expect(dismissed.event.guardian?.state).toBe("left");

    const recruited = resolveGuardianApproach(ev, "recruit", {
      playerName: "陆清",
      hasLeverage: true,
      offer: "平分异宝",
    });
    expect(recruited.ok).toBe(true);
    expect(recruited.recruitedName).toBe(ev.guardian!.name);
    expect(recruited.event.guardian?.state).toBe("recruited");

    const fought = resolveGuardianApproach(ev, "fight", { playerName: "陆清" });
    expect(fought.ok).toBe(true);
    expect(fought.outcome).toBe("combat");
  });

  it("宝物纠葛（普通小铺拒收）与严格目击传播招祸（无目击零泄密，有目击传播后导出包 4 截杀挂钩）", () => {
    const seeded = advanceWorldAutoEvents(normalizeWorldAutoState(undefined), {
      clock: { day: 31, period: 1, clockVersion: 2 },
      existingPortraits: new Map(),
      factions: ["黑风楼", "青云宗"],
      forceKinds: ["relic_treasure"],
      rng: () => 0.5,
    });
    const ev = seeded.state.events[0];

    // 普通小铺收不起异宝
    const smallShop = evaluateTreasureSale(ev.treasure, "normal_shop");
    expect(smallShop.accepted).toBe(false);
    expect(smallShop.reason).toContain("收不起");

    // 识货富豪/拍卖行可收
    const richBuyer = evaluateTreasureSale(ev.treasure, "wealthy_collector");
    expect(richBuyer.accepted).toBe(true);
    expect(richBuyer.offer).toBeGreaterThan(0);

    // 情况 A：无目击者拿宝 → 绝不凭空招祸
    const silentClaim = recordTreasureClaim(ev, {
      holder: "陆清",
      witnesses: [],
      clock: { day: 32, period: 5, clockVersion: 2 },
    });
    const afterSilent = propagateTreasureIntel(silentClaim, {
      clock: { day: 60, period: 1, clockVersion: 2 },
      witnessFactions: { 围观客: "黑风楼" },
    });
    expect(afterSilent.alertedFactions).toEqual([]);
    expect(deriveTreasureTroubleHooks([afterSilent], { playerName: "陆清", clock: { day: 60, period: 1, clockVersion: 2 } })).toEqual([]);

    // 情况 B：被现场目击 → 传播链扩散后才招祸并导出标准包 4 截杀挂钩
    const witnessedClaim = recordTreasureClaim(ev, {
      holder: "陆清",
      witnesses: ["血影斥候"],
      clock: { day: 32, period: 2, clockVersion: 2 },
    });
    // 刚拿宝当日尚未扩散到势力高层
    expect(witnessedClaim.alertedFactions).toEqual([]);
    const propagated = propagateTreasureIntel(witnessedClaim, {
      clock: { day: 36, period: 2, clockVersion: 2 },
      witnessFactions: { 血影斥候: "黑风楼" },
    });
    expect(propagated.alertedFactions).toContain("黑风楼");
    const hooks = deriveTreasureTroubleHooks([propagated], {
      playerName: "陆清",
      clock: { day: 37, period: 5, clockVersion: 2 },
    });
    expect(hooks.length).toBeGreaterThan(0);
    const ambush = hooks.find((h) => h.kind === "ambush");
    expect(ambush).toBeTruthy();
    expect(ambush!.pack4Hook.trigger).toBe("treasure_ambush");
    expect(ambush!.pack4Hook.masked).toBe(true);
    expect(ambush!.pack4Hook.sourceWitnesses).toContain("血影斥候");
    expect(ambush!.pack4Hook.combatants.length).toBeGreaterThanOrEqual(2);
  });
});
