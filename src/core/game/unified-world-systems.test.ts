import { describe, expect, it } from "vitest";
import {
  RARITY_CAPS,
  checkSettingConsistency,
  deriveWorldTone,
  materializeCharacterPower,
  materializeFieldItem,
  materializeTreasureItem,
  validateArtSubstance,
  validateItemSubstance,
  validateRumorSubstance,
} from "./world-substance";
import { battleStats, effectOf } from "./study-loadout";
import { buildFighterProfile } from "./arena";
import { begin, step, type Context } from "./battle-exchange";
import { extractManualItems, defaultArtNameFromManual } from "./seclusion-cultivation";
import { planStudy, settleStudy } from "./study";
import {
  advanceWorldAutoEvents,
  advanceWorldAutoEventsWithModel,
  guardianToCharacterSheet,
  worldAutoEventToWorldEvent,
} from "./world-auto-events";
import { syncAutoEventAtPlace, useFieldItem, waitingGround } from "./field-wait";
import { effectText } from "./character-dossier";
import { buildUnifiedInventory } from "./unified-inventory";
import type { GameExtensions } from "./session-extensions";

describe("统一底座：世界基调、反死鱼、反开挂", () => {
  it("准确推导世界基调并拦截串戏词", () => {
    const wuxia = deriveWorldTone({ title: "北境镖局江湖录", sourceSnapshot: JSON.stringify({ synopsis: "江湖门派与刀客镖局恩怨" }) });
    expect(wuxia.tone).toBe("wuxia");
    expect(checkSettingConsistency("元婴老祖御剑飞行而来", wuxia.tone).ok).toBe(false);
    expect(checkSettingConsistency("敌手掏出手枪射击", wuxia.tone).ok).toBe(false);
    expect(checkSettingConsistency("宗师拔出玄铁长刀", wuxia.tone).ok).toBe(true);

    const modern = deriveWorldTone({ title: "江城迷案", sourceSnapshot: JSON.stringify({ synopsis: "现代都市警局地铁追踪" }) });
    expect(modern.tone).toBe("modern");
    expect(checkSettingConsistency("黑市出现金丹修士御剑", modern.tone, modern).ok).toBe(false);

    const hybrid = deriveWorldTone({ title: "灵气复苏都市录", sourceSnapshot: JSON.stringify({ synopsis: "现代都市灵气复苏修仙" }) });
    expect(hybrid.allowHybridXianxia).toBe(true);
    expect(checkSettingConsistency("高楼之上有筑基修士御剑", hybrid.tone, hybrid).ok).toBe(true);

    const xianxia = deriveWorldTone({ title: "青岚问道", sourceSnapshot: JSON.stringify({ synopsis: "宗门秘境与金丹修士" }) });
    expect(xianxia.tone).toBe("xianxia");
    expect(checkSettingConsistency("修士掏出步枪", xianxia.tone).ok).toBe(false);
  });

  it("反死鱼闸门：拦截垃圾水货与无戏肉传闻，放行有剧情价值的信物与秘宝", () => {
    expect(validateItemSubstance({ name: "一条死鱼", desc: "河边捞上来的臭鱼" }).ok).toBe(false);
    expect(validateItemSubstance({ name: "烂草鞋", desc: "破烂不堪的鞋子" }).ok).toBe(false);
    expect(validateItemSubstance({ name: "普通物件", desc: "没什么用" }).ok).toBe(false);
    // 不误杀日常剧情信物
    expect(validateItemSubstance({ name: "皱信封", desc: "封着欠薪名册与印泥的旧信封" }).ok).toBe(true);
    expect(validateItemSubstance({ name: "铜牌", desc: "渡口帮派核验身分的旧铜牌" }).ok).toBe(true);
    expect(validateItemSubstance({ name: "铜星盘", desc: "辨星寻航的测绘师旧星盘" }).ok).toBe(true);

    expect(validateRumorSubstance("去看发现是一条死鱼").ok).toBe(false);
    expect(validateRumorSubstance("今日城中风平浪静一切如常").ok).toBe(false);
    expect(validateRumorSubstance("古冢石阶裂开，两路强人堵在门前争宝").ok).toBe(true);
  });

  it("反开挂闸门：拒绝无敌秒杀词，装备属性严格封顶", () => {
    expect(validateArtSubstance({ name: "破空指", limit: "无限制" }).ok).toBe(false);
    expect(validateArtSubstance({ name: "灭世拳", desc: "一招必死秒杀一切", limit: "耗气" }).ok).toBe(false);
    expect(validateArtSubstance({ name: "寒霜剑诀", limit: "耗气颇重，遇烈火减半" }).ok).toBe(true);

    const legendWeapon = materializeFieldItem({
      name: "惊鸿绝世剑",
      desc: "传世神兵，锋芒逼人",
      owner: "李青",
      round: 2,
      rarity: "legend",
      kind: "weapon",
      fieldItemId: "fi-test-1",
    });
    expect(legendWeapon.slot).toBe("weapon");
    expect(legendWeapon.effect?.atk).toBeLessThanOrEqual(RARITY_CAPS.legend.atk);
    expect(legendWeapon.durability).toBe(100);
    expect(effectText(legendWeapon.effect)).toContain("攻击 +");
  });
});

describe("全套实装：裸卡兼容、神人实力、战斗用物、秘籍修炼", () => {
  it("裸卡保持精确基础值，实装高境神人与装备后真实拉开差距", () => {
    const bare = battleStats({});
    expect(bare.hp).toBe(100);
    expect(bare.qi).toBe(40);

    const sword = materializeFieldItem({
      name: "霜华玄铁剑",
      desc: "寒气凝刃，斩铁如泥",
      owner: "叶长歌",
      round: 1,
      kind: "weapon",
      rarity: "rare",
      fieldItemId: "fi-sword",
      equipped: true,
    });
    const armor = materializeFieldItem({
      name: "玄鳞宝甲",
      desc: "护心护脉的珍品软甲",
      owner: "叶长歌",
      round: 1,
      kind: "armor",
      rarity: "rare",
      fieldItemId: "fi-armor",
      equipped: true,
    });
    const hero: Record<string, any> = materializeCharacterPower(
      { name: "叶长歌", role: "护法剑修", faction: "青岚宗", location: "落石镇" },
      {
        realm: "元婴",
        arts: [{ name: "霜华剑诀", grade: "绝品", mastery: "化境", limit: "极寒耗气，连出三剑需调息" }],
        item: sword,
      },
    );

    const stats = battleStats(hero, [sword, armor]);
    expect(stats.hp).toBeGreaterThan(180);
    expect(stats.qi).toBeGreaterThan(80);
    expect(stats.atkBonus).toBeGreaterThan(0);
    expect(effectOf("霜华剑诀", hero).force).toBeGreaterThan(effectOf("霜华剑诀").force);

    const profile = buildFighterProfile("叶长歌", hero, { bag: [sword, armor] });
    expect(profile.attack).toBeGreaterThan(buildFighterProfile("路人", {}).attack);
    expect(profile.equipment).toContain("霜华玄铁剑");

    const inv = buildUnifiedInventory({ items: [sword, armor], owner: "叶长歌", attire: hero.attire });
    expect(inv.find((i) => i.name === "霜华玄铁剑")?.durability).toBe(80);
  });

  it("战中主动使用回血/攻伐/护体道具并扣库存与充能，禁直接吃秘籍", () => {
    const healPill = materializeFieldItem({
      name: "九转回春丹",
      desc: "外伤内伤皆可速缓的良药",
      owner: "阿青",
      round: 1,
      kind: "consumable",
      rarity: "fine",
    });
    const thunderSeal = materializeFieldItem({
      name: "破甲雷印",
      desc: "可震裂护体守势的古宝",
      owner: "阿青",
      round: 1,
      kind: "artifact",
      rarity: "rare",
    });
    const manual = materializeFieldItem({
      name: "太阴剑谱残卷",
      desc: "记载太阴剑诀的古卷",
      owner: "阿青",
      round: 1,
      kind: "manual",
      rarity: "legend",
      artName: "太阴剑诀",
      artLimit: "夜半威力倍增，白昼耗气加倍",
    });
    const ctx: Context = {
      me: "阿青",
      sagaId: "s1",
      sessionId: "sess1",
      round: 1,
      sheets: {
        阿青: { name: "阿青", realm: "筑基", location: "芦滩" },
        恶徒: { name: "恶徒", realm: "练气", location: "芦滩" },
      },
      items: [healPill, thunderSeal, manual],
      ext: { places: { current: "芦滩" }, clock: { day: 1, period: "午" } },
    };
    const b0 = begin(ctx, { left: ["阿青"], right: ["恶徒"], mode: "battle" });
    const enemy = b0.fighters.find((f) => f.name === "恶徒")!;
    const beforeHp = enemy.hp;

    // 禁战中吃秘籍
    expect(() => step(ctx, b0, { kind: "bag", op: "use", item: "太阴剑谱残卷", battleId: b0.id, revision: b0.revision })).toThrow(/研习/);

    // 使用攻伐法宝扣充能并造成真实伤害
    const startCharges = thunderSeal.usable!.charges!;
    const b1 = step(ctx, b0, { kind: "bag", op: "use", item: "破甲雷印", target: enemy.id, battleId: b0.id, revision: b0.revision });
    expect(thunderSeal.usable!.charges).toBe(startCharges - 1);
    expect(b1.fighters.find((f) => f.name === "恶徒")!.hp).toBeLessThan(beforeHp);

    // 同一拍不能连动两次行囊（防开挂）
    expect(() => step(ctx, b1, { kind: "bag", op: "use", item: "九转回春丹", battleId: b1.id, revision: b1.revision })).toThrow(/已动过行囊/);

    // 模拟进入下一拍后测丹药回血并扣数量
    b1.spent = {};
    b1.fighters[0].hp = Math.max(1, b1.fighters[0].hp - 25);
    const injuredHp = b1.fighters[0].hp;
    const b2 = step(ctx, b1, {
      kind: "bag",
      op: "use",
      item: "九转回春丹",
      battleId: b1.id,
      revision: b1.revision,
    });
    expect(healPill.quantity).toBe(0);
    expect(b2.fighters[0].hp).toBeGreaterThan(injuredHp);
  });

  it("夺得/获赠秘籍后可被洞府与 study.ts 识别并练成，写入限制", () => {
    const manual = materializeFieldItem({
      name: "寒溪孤本",
      desc: "溪湾石匣所得的剑法古本",
      owner: "阿青",
      round: 1,
      kind: "manual",
      artName: "寒溪剑意",
      artLimit: "出剑须借水意，旱地气耗倍增",
    });
    const list = extractManualItems([manual], "阿青");
    expect(list.length).toBe(1);
    expect(defaultArtNameFromManual(manual.name, manual)).toBe("寒溪剑意");

    const sheets: Record<string, any> = {
      阿青: { name: "阿青", status: { stamina: 80, spirit: 50 }, trainingState: { stamina: 80 } },
    };
    const sc = { me: "阿青", session: "s1", round: 2, place: "芦滩", sheets, items: [manual] };
    const plan = planStudy(sc, "研读《寒溪孤本》");
    expect(plan).not.toBeNull();
    expect(plan!.name).toBe("寒溪剑意");
    const res = settleStudy(sc, plan!, "阿青反复研读《寒溪孤本》。阿青演练寒溪剑意一遍。", "gained");
    expect(res?.outcome).toBe("practiced");
    expect(sheets.阿青.study.lessons[0].defect).toContain("旱地气耗倍增");
  });
});

describe("六大系统活水联动：世界大事 × 新地点 × 守关活人 × 宝物实装 × 信息差", () => {
  it("动态世界大事按基调生成且拒收水货/串戏，离线兜底同基调", async () => {
    const wuxia = deriveWorldTone({ title: "北境江湖", sourceSnapshot: JSON.stringify({ synopsis: "江湖门派与镖局" }) });
    // 模型吐垃圾死鱼 → 拒绝并回退同基调离线池
    const badRes = await advanceWorldAutoEventsWithModel(undefined, {
      clock: { day: 35, period: "辰" },
      title: "北境江湖",
      toneInfo: wuxia,
      factions: ["铁衣镖局", "黑风寨"],
      region: "雁门镇",
      ask: async () => JSON.stringify({
        kind: "simple_secret",
        title: "河边奇事",
        place: "泥塘",
        rumor: "去看发现是一条死鱼",
        detail: "真的只是一条死鱼",
        treasureName: "死鱼",
        treasureKind: "curio",
        treasureValue: 100,
      }),
    });
    expect(badRes.spawned.length).toBeGreaterThanOrEqual(1);
    expect(badRes.spawned[0].treasure.name).not.toContain("死鱼");
    expect(checkSettingConsistency(badRes.spawned[0].title + badRes.spawned[0].rumorLine, "wuxia").ok).toBe(true);
  });

  it("守关活人完整落卡并同步游历现场，宝物带唯一 ID 可实装，游历道具可用", () => {
    const evRes = advanceWorldAutoEvents(undefined, {
      clock: { day: 31, period: "巳" },
      factions: ["青岚宗", "黑风楼"],
      region: "落石镇",
      forceKinds: ["contested_realm"],
    });
    const ev = { ...evRes.spawned[0], knownByPlayer: true };
    const we = worldAutoEventToWorldEvent(ev, { round: 2, knownBy: ["阿青"] });
    expect(we.knownBy).toEqual(["阿青"]);
    expect(we.importance).toBe("major");

    const built = guardianToCharacterSheet(ev.guardian!, ev.place, 2);
    expect(built.sheet.powerPanel.arts.length).toBeGreaterThan(0);
    expect(built.sheet.study.lessons.length).toBeGreaterThan(0);
    expect(built.item?.fieldItemId).toContain("guardian-item:");

    const treasureItem = materializeTreasureItem(ev.treasure, "阿青", 2);
    expect(treasureItem.fieldItemId).toBe(`treasure:${ev.treasure.id}`);

    const ext: GameExtensions = {
      causality: [],
      declaredFacts: [],
      goals: [],
      clock: { day: 31, period: 2 },
      places: { current: ev.place, known: [ev.place], visits: {} },
      worldAutoEvents: { lastSimulatedMonth: 1, serial: 1, events: [ev] },
    };
    const world = { ext, sheets: {} as Record<string, any>, me: "阿青", items: [] as any[], round: 2 };
    expect(syncAutoEventAtPlace(world, ev.place)).toBe(true);
    expect(world.sheets[ev.guardian!.name]?.powerPanel).toBeTruthy();

    const pill = materializeFieldItem({ name: "清心丹", desc: "回气凝神", owner: "阿青", round: 2, kind: "consumable" });
    world.items.push(pill);
    const ground = waitingGround(ev.place, "落石镇", { intro: "风声鹤唳", art: "ruins", near: "石阶口", hidden: "暗道" });
    const log = { ledger: { storylines: [], worldCards: [], updatedRound: 2 } as any, relations: {}, prose: [] as string[] };
    const usedLine = useFieldItem(world, ground, log, "清心丹");
    expect(usedLine).toContain("清心丹");
    expect(world.items.find((i) => i.name === "清心丹")).toBeUndefined();
  });
});
