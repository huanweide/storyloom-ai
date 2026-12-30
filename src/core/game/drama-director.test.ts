import { describe, expect, it } from "vitest";
import { planDramaSeed, planWorldEventDrama } from "./drama-director";
import { deriveWorldTone, checkSettingConsistency } from "./world-substance";
import { generateEpisode, extractMotifFromPrompt } from "./field-generation";
import { applyEpisode, waitingGround } from "./field-wait";
import { returningCandidates, recordMotif, storiesOf } from "./field-stories";
import type { GameExtensions } from "./session-extensions";

describe("戏剧导演引擎：高随机、反重复、双模式、故人返场", () => {
  const wuxia = deriveWorldTone({ title: "青霜江湖", sourceSnapshot: JSON.stringify({ synopsis: "武林门派与镖局恩怨" }) });

  it("冷启动触发平地起高楼，有活跃线触发顺势借局势，有故人可触发故人归来", () => {
    const build = planDramaSeed({
      toneInfo: wuxia,
      activeThreadCount: 0,
      knownEventCount: 0,
      knownLeadCount: 0,
      rng: () => 0.1,
    });
    expect(build.mode).toBe("build_tower");
    expect(build.promptDirective).toContain("平地起高楼");

    const ride = planDramaSeed({
      toneInfo: wuxia,
      activeThreadCount: 2,
      knownEventCount: 1,
      knownLeadCount: 1,
      rng: () => 0.5,
    });
    expect(ride.mode).toBe("ride_momentum");
    expect(ride.promptDirective).toContain("顺势借局势");

    const ret = planDramaSeed({
      toneInfo: wuxia,
      activeThreadCount: 0,
      knownEventCount: 1,
      knownLeadCount: 0,
      returningCast: [{ name: "沈晚舟", role: "弃门剑客", place: "北镇", inPlace: false, lastMemory: "曾与玩家共饮青梅酒" }],
      rng: () => 0.1,
    });
    expect(ret.mode).toBe("familiar_return");
    expect(ret.featuredReturnee?.name).toBe("沈晚舟");
    expect(ret.promptDirective).toContain("严禁凭空瞬移");
  });

  it("连续 6 次抽签零重复原型与奇局，5 种世界基调均无串戏词", () => {
    const recent: string[] = [];
    const archs = new Set<string>();
    const sparks = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const p = planDramaSeed({
        toneInfo: wuxia,
        activeThreadCount: 0,
        knownEventCount: 0,
        knownLeadCount: 0,
        recentMotifs: recent,
        rng: () => 0,
      });
      expect(archs.has(p.archetype.id)).toBe(false);
      expect(sparks.has(p.spark.id)).toBe(false);
      archs.add(p.archetype.id);
      sparks.add(p.spark.id);
      recent.push(p.motifKey);
    }

    const tones = [
      deriveWorldTone({ title: "青岚问道", sourceSnapshot: "修仙宗门金丹" }),
      deriveWorldTone({ title: "北境刀锋", sourceSnapshot: "武侠江湖门派" }),
      deriveWorldTone({ title: "锦衣暗局", sourceSnapshot: "朝堂官场权谋" }),
      deriveWorldTone({ title: "星塔秘闻", sourceSnapshot: "魔法师圣殿骑士" }),
      deriveWorldTone({ title: "江城档案", sourceSnapshot: "现代都市警局" }),
    ];
    for (const t of tones) {
      const we = planWorldEventDrama({ toneInfo: t, rng: () => 0.3 });
      expect(checkSettingConsistency(we.archetype.toneRoles[t.tone], t.tone, t).ok).toBe(true);
    }
  });

  it("拦截照抄知名原著人名（如令狐冲/郭靖）并触发自动纠错", async () => {
    let calls = 0;
    const ep = await generateEpisode(
      JSON.stringify({ 戏剧导演: { 母题编号: "build_tower:sweeping_sage:entrust_secret" } }),
      "阿青",
      async () => {
        calls++;
        const name = calls === 1 ? "令狐冲" : "顾青崖";
        return JSON.stringify({
          title: "孤客寄信",
          focus: name,
          cast: [name],
          line: `${name}倚在石栏边饮了一口浊酒，把半截断玉压在阿青面前。`,
          hook: "断玉牵连哪一桩旧案",
          ongoing: false,
          people: [{
            name, role: "游方剑客", age: 29, gender: "男",
            look: "眉目疏朗，衣袖微旧", personality: "豪爽带三分桀骜",
            background: "早年离宗远游，行事不拘成法", memory: "曾在渡口替人挡下一刀",
            goal: "寻故人还信", skill: "流云断水剑", limit: "出招极快，但遇重兵硬撼易震伤虎口",
            item: "松涛剑谱残卷", use: "师门早年遗失的剑法手稿", wear: "青布长衫",
            itemKind: "manual", itemRarity: "rare",
          }],
        });
      },
      wuxia,
    );
    expect(calls).toBe(2);
    expect(ep.focus).toBe("顾青崖");
    expect(extractMotifFromPrompt(JSON.stringify({ 戏剧导演: { 母题编号: "build_tower:sweeping_sage:entrust_secret" } }))).toBe("build_tower:sweeping_sage:entrust_secret");
  });
});

describe("角色永不废弃：全进故事线工作台、完结可聊可约喝酒、异地故人自然返场", () => {
  it("一次性完结随机剧情仍正式入故事线工作台，角色留档且可继续互动返场，死者不可返场", () => {
    const ext: GameExtensions = {
      causality: [], declaredFacts: [], goals: [],
      clock: { day: 1, period: 1 },
      places: { current: "芦滩", known: ["芦滩", "北镇"], visits: { 芦滩: 1, 北镇: 1 } },
    };
    const w = { ext, sheets: {} as Record<string, any>, me: "阿青", items: [] as any[], round: 1 };
    const s = waitingGround("芦滩", "落石镇", { intro: "芦苇晚风", art: "river", near: "渡口茶棚", hidden: "旧栈道" });
    const log = { ledger: { storylines: [], worldCards: [], updatedRound: 1 } as any, relations: {} as Record<string, any>, prose: [] as string[] };

    // 1. 一次性剧情（ongoing: false）
    applyEpisode(w, s, { place: "芦滩", region: "落石镇", operation: "wait", chapter: 1 }, {
      title: "醉客赠剑",
      focus: "沈晚舟",
      cast: ["沈晚舟"],
      line: "沈晚舟笑着把一壶青梅酒推给阿青，又聊起城里新冒头的铁衣盟。",
      hook: "铁衣盟暗中广邀好手",
      ongoing: false,
      people: [{
        name: "沈晚舟", role: "弃门女侠", age: 26, gender: "女",
        look: "马尾利落，眼尾带笑", personality: "飒爽爱酒，恩怨分明",
        background: "曾为大派弟子，看穿虚伪后潇洒出走", memory: "曾在北镇独自斩退三名劫匪",
        goal: "遍访江湖新秀", skill: "晚潮剑法", limit: "需借酒兴与步法周旋，久战气短",
        item: "晚潮剑谱残卷", use: "自悟剑法手稿", wear: "月白劲装",
        itemKind: "manual", itemRarity: "rare",
      }],
      mentions: [], allies: [], enemies: [], mortal: [], orders: [],
    }, log, new Set(), "build_tower:fallen_saintess:wager_heart");

    // 必须正式进入故事线工作台，标为 completed/resolved
    expect(log.ledger.storylines.length).toBe(1);
    expect(log.ledger.storylines[0].title).toBe("醉客赠剑");
    expect(log.ledger.storylines[0].status).toBe("completed");
    expect(log.ledger.storylines[0].cast).toContain("沈晚舟");
    // 必须留档正式角色卡、关系、经历、母题记录、亲见珍物传闻
    expect(w.sheets["沈晚舟"]?.importance).toBe("core");
    expect(w.sheets["沈晚舟"]?.powerPanel?.arts?.length).toBeGreaterThan(0);
    expect(log.relations["沈晚舟"]?.level).toBe(10);
    expect(w.ext.itemRumors?.some((r) => r.name === "晚潮剑谱残卷")).toBe(true);
    expect(storiesOf(w.ext).motifs).toContain("build_tower:fallen_saintess:wager_heart");

    // 2. 模拟她暂时去了北镇，之后在芦滩触发等待返场
    w.sheets["沈晚舟"].location = "北镇";
    w.sheets["沈晚舟"].status = { location: "北镇" };
    const candidates = returningCandidates(w, "芦滩");
    expect(candidates.some((c) => c.name === "沈晚舟" && c.inPlace === false)).toBe(true);

    applyEpisode(w, s, { place: "芦滩", region: "落石镇", operation: "wait", chapter: 1 }, {
      title: "故人提酒归来",
      focus: "沈晚舟",
      cast: ["沈晚舟"],
      line: "沈晚舟收到铁衣盟开会的消息，连夜从北镇赶来芦滩，提着两坛陈酿邀阿青共饮并同去会会新生势力。",
      hook: "同行会见铁衣盟",
      ongoing: true,
      people: [], mentions: [], allies: [], enemies: [], mortal: [], orders: [],
    }, log, new Set(), "familiar_return:twin_rivals:forced_truce");

    expect(w.sheets["沈晚舟"].location).toBe("芦滩");
    expect(w.sheets["沈晚舟"].experiences.length).toBeGreaterThanOrEqual(2);
    expect(log.ledger.storylines.length).toBe(2);

    // 3. 日常约酒聊天仍可升温关系
    applyEpisode(w, s, { place: "芦滩", region: "落石镇", operation: "say", chapter: 1, target: "沈晚舟", text: "走，陪我喝一壶酒再会铁衣盟。" }, {
      title: "灯下共饮",
      focus: "沈晚舟",
      cast: ["沈晚舟"],
      line: "沈晚舟爽朗大笑，与阿青碰杯畅谈铁衣盟几位新起之秀的底细。",
      ongoing: false,
      people: [], mentions: [], allies: [], enemies: [], mortal: [], orders: [],
    }, log, new Set());
    expect(log.relations["沈晚舟"].level).toBe(13);

    // 4. 死者绝不可进入返场池
    w.sheets["沈晚舟"].dead = true;
    expect(returningCandidates(w, "芦滩")).toEqual([]);
  });

  it("recordMotif 去重并限制长度", () => {
    const ext: GameExtensions = { causality: [], declaredFacts: [], goals: [] };
    const st = storiesOf(ext);
    for (let i = 0; i < 16; i++) recordMotif(st, `m:${i}`);
    recordMotif(st, "m:15");
    expect(st.motifs!.length).toBe(12);
    expect(st.motifs!.at(-1)).toBe("m:15");
  });
});
