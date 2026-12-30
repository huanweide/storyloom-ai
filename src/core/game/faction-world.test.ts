/**
 * v3.42.0 · 世界卡 × 势力融合：世界卡是信息（设定层面的格局），人物卡是当下；互补、不互相覆盖。
 * 断言用的一套世界卡摘录自真实试玩本的 sourceSnapshot（白兔炉鼎：九霄修仙界），人物卡 faction 字段照真实档。
 */
import { describe, it, expect } from "vitest";
import {
  deriveWorldCardFactions,
  factionAliases,
  factionWorldDossier,
  fuseFactionInfos,
  worldCardFactionNames,
  worldCategoryLabel,
} from "./faction-world";
import { buildFactionCardView } from "./faction-lore";

const snapshot = {
  bookName: "白兔炉鼎：神君们为我征伐",
  synopsis: "九霄修仙界，弱肉强食……",
  geoChain: ["九霄修仙界", "玄天神宫", "寝殿"],
  lore: [
    { title: "九霄修仙界", category: "geography", keys: ["九霄", "修仙界", "境界"], content: "九霄修仙界：宗门林立、魔道横行，弱肉强食是铁律。" },
    { title: "玄天神宫", category: "geography", keys: ["神宫", "玄天神宫", "揽月殿", "寝殿"], content: "悬浮于东荒云端之上的神宫，神君墨渊的道场。九重殿宇、白玉阶梯、云海环绕，凡人不可近。宫中规矩森严。" },
    { title: "魔域·万骨渊", category: "geography", keys: ["魔域", "万骨渊", "魔尊"], content: "九霄极西的魔域，终年血月笼罩。万骨渊是魔尊厉无殇的修罗殿所在。" },
    { title: "太阴炉鼎体质", category: "custom", keys: ["炉鼎", "太阴炉鼎", "体质"], content: "千年难遇的天生炉鼎：元阴醇厚如月华。" },
    { title: "神宫规矩·炉鼎归属", category: "custom", keys: ["规矩", "下人", "神宫规矩"], content: "玄天神宫铁律：炉鼎为神君私有；低阶下人与外院人等不得染指，违者重罚。" },
    { title: "太阴真经", category: "custom", keys: ["太阴真经", "藏经阁", "修炼"], content: "传说中太阴一脉的修炼法门，藏在玄天神宫藏经阁第九层。" },
  ],
  characters: [
    { name: "阮白", role: "主角", background: "二十岁，凡间药铺孤女。天生『太阴炉鼎』体质。", relations: ["被神君墨渊收为侍妾炉鼎，受其庇护也受其禁锢"] },
    { name: "墨渊", role: "男主", background: "玄天神宫之主，九霄唯一的神君，万载寿元。", relations: ["阮白的主人/包养者", "与魔尊厉无殇是宿敌"] },
    { name: "厉无殇", role: "男主", background: "二十七岁模样，魔域之主、魔尊。邪肆霸道。闯进玄天神宫要人，扬言『这样的炉鼎只配在我的修罗殿里』。", relations: ["与神君墨渊争锋；欲夺阮白"] },
    { name: "谢长歌", role: "男主", background: "二十八岁，天山剑阁剑尊，正道剑修第一人。清冷端方。", relations: ["正道领袖；与魔尊为敌"] },
    { name: "顾砚", role: "男主", background: "二十二岁，青阳宗少主，少年天骄、温润如玉。", relations: ["阮白的旧识；青阳宗少主"] },
    { name: "花无瑕", role: "男主", background: "二十四岁，青丘狐族少主，妖冶风流、笑里藏刀。", relations: ["妖界势力；觊觎阮白"] },
    { name: "青鸾", role: "配角", background: "二十岁，神宫大侍女，神君心腹，忠心耿耿。", relations: ["神宫侍女；阮白的护卫"] },
    { name: "周伯", role: "配角", background: "五十岁，玄天神宫外院管事，修为低微、阴鸷刻薄。", relations: ["神宫外院管事；畏惧神君"] },
  ],
};

describe("势力称呼（别名）", () => {
  it("全名保留；四字以上加截尾两字的简称；短名不硬造", () => {
    expect(factionAliases("玄天神宫")).toEqual(["玄天神宫", "神宫"]);
    expect(factionAliases("天山剑阁")).toEqual(["天山剑阁", "剑阁"]);
    expect(factionAliases("青丘狐族")).toEqual(["青丘狐族", "狐族"]);
    expect(factionAliases("魔域")).toEqual(["魔域"]);
    expect(factionAliases("青阳宗")).toEqual(["青阳宗"]);
    expect(factionAliases("")).toEqual([]);
  });
});

describe("世界卡读势力名", () => {
  it("从设定条目标题与人物正文里读出五股势力；修仙界、体质、功法、规矩不算势力", () => {
    expect(worldCardFactionNames(snapshot)).toEqual(["玄天神宫", "魔域", "天山剑阁", "青阳宗", "青丘狐族"]);
  });
  it("坏数据不炸：null / 字符串 / 空对象都读出空名单", () => {
    expect(worldCardFactionNames(null)).toEqual([]);
    expect(worldCardFactionNames("坏了")).toEqual([]);
    expect(worldCardFactionNames({})).toEqual([]);
  });
  it("库里 sourceSnapshot 是 JSON 字符串时也认（试玩本真机就是字符串存的）", () => {
    expect(worldCardFactionNames(JSON.stringify(snapshot))).toEqual(["玄天神宫", "魔域", "天山剑阁", "青阳宗", "青丘狐族"]);
    expect(factionWorldDossier("玄天神宫", JSON.stringify(snapshot)).entries.map((e) => e.title)).toEqual(["玄天神宫", "神宫规矩·炉鼎归属", "太阴真经"]);
  });
  it("设定分类有中文标签；不认识的原样截短", () => {
    expect(worldCategoryLabel("geography")).toBe("地理 · 舆图");
    expect(worldCategoryLabel("custom")).toBe("设定 · 秘闻");
    expect(worldCategoryLabel("weird-cat")).toBe("weird-cat");
    expect(worldCategoryLabel("")).toBe("设定");
  });
});

describe("只从世界卡读格局", () => {
  const world = deriveWorldCardFactions(snapshot);
  const by = (n: string) => world.find((f) => f.name === n)!;

  it("玄天神宫：主事人是墨渊，门里写明的是墨渊、青鸾、周伯——闯进神宫要人的厉无殇不算门里人", () => {
    expect(by("玄天神宫").leaders).toEqual(["墨渊"]);
    expect(by("玄天神宫").members).toEqual(["墨渊", "青鸾", "周伯"]);
  });
  it("天山剑阁：谢长歌是剑尊（主事人）；魔域：厉无殇；少主不算主事", () => {
    expect(by("天山剑阁").leaders).toEqual(["谢长歌"]);
    expect(by("天山剑阁").members).toEqual(["谢长歌"]);
    expect(by("魔域").leaders).toEqual(["厉无殇"]);
    expect(by("青阳宗").members).toEqual(["顾砚"]);
    expect(by("青阳宗").leaders).toEqual([]);
    expect(by("青丘狐族").members).toEqual(["花无瑕"]);
    expect(by("青丘狐族").leaders).toEqual([]);
  });
});

describe("融合：世界卡给格局，人物卡补当下", () => {
  const sheetFactions = [
    { name: "玄天神宫", members: ["墨渊", "青鸾", "周伯"], leaders: [] as string[] },
    { name: "天山剑阁", members: ["老剑主", "矮胖少年"], leaders: ["老剑主"] },
    { name: "魔域", members: ["厉无殇"], leaders: [] as string[] },
    { name: "青阳宗", members: ["顾砚"], leaders: [] as string[] },
    { name: "青丘狐族", members: ["花无瑕"], leaders: [] as string[] },
    { name: "落霞谷", members: ["某人"], leaders: [] as string[] },
  ];
  const fused = fuseFactionInfos(sheetFactions, snapshot);
  const by = (n: string) => fused.find((f) => f.name === n)!;

  it("世界卡里写明的势力排前面，只在人物卡里有的势力原样保留", () => {
    expect(fused.map((f) => f.name)).toEqual(["玄天神宫", "魔域", "天山剑阁", "青阳宗", "青丘狐族", "落霞谷"]);
  });
  it("人物卡写着「无门无派」的谢长歌被世界卡补回天山剑阁，并排在主事人第一位；人物卡里的老剑主、矮胖少年也都还在", () => {
    expect(by("天山剑阁").leaders[0]).toBe("谢长歌");
    expect(by("天山剑阁").leaders).toContain("老剑主");
    expect(by("天山剑阁").members).toEqual(expect.arrayContaining(["谢长歌", "老剑主", "矮胖少年"]));
  });
  it("人物卡上没写主事人的玄天神宫，由世界卡补上首领墨渊；成员不重复、外人不混进来", () => {
    expect(by("玄天神宫").leaders).toEqual(["墨渊"]);
    expect(by("玄天神宫").members).toEqual(["墨渊", "青鸾", "周伯"]);
    expect(by("玄天神宫").members).not.toContain("厉无殇");
  });
  it("没有世界卡或世界卡为空时，人物卡派生的势力照常返回（原行为不变）", () => {
    expect(fuseFactionInfos(sheetFactions, null).map((f) => f.name)).toEqual(sheetFactions.map((f) => f.name));
    expect(fuseFactionInfos(undefined, snapshot).length).toBe(5);
  });
});

describe("世界卡档案：条目、山门、点到的人", () => {
  it("玄天神宫：相关设定三条（山门 / 门规 / 秘闻各归其位），主事人墨渊，世界卡点到墨渊、厉无殇、青鸾、周伯", () => {
    const d = factionWorldDossier("玄天神宫", snapshot);
    expect(d.aliases).toEqual(["玄天神宫", "神宫"]);
    expect(d.leader).toBe("墨渊");
    expect(d.entries.map((e) => e.title)).toEqual(["玄天神宫", "神宫规矩·炉鼎归属", "太阴真经"]);
    expect(d.entries.map((e) => e.role)).toEqual(["seat", "rule", "lore"]);
    expect(d.entries[0].categoryLabel).toBe("地理 · 舆图");
    expect(d.entries[1].categoryLabel).toBe("设定 · 秘闻");
    expect(d.brief).toContain("悬浮于东荒云端之上");
    // 「神宫规矩·炉鼎归属」是门规，不是地名——玄天神宫不该被安上一个「炉鼎归属」的所在
    expect(d.seat).toBeUndefined();
    expect(d.figures.map((f) => f.name)).toEqual(["墨渊", "厉无殇", "青鸾", "周伯"]);
    expect(d.figures.find((f) => f.name === "墨渊")!.isLeader).toBe(true);
    expect(d.figures.find((f) => f.name === "墨渊")!.note).toContain("玄天神宫之主");
    expect(d.figures.find((f) => f.name === "厉无殇")!.isLeader).toBe(false);
  });
  it("魔域：只有万骨渊那一条地理，seat 取 · 后面的万骨渊，首领厉无殇", () => {
    const d = factionWorldDossier("魔域", snapshot);
    expect(d.entries.map((e) => e.title)).toEqual(["魔域·万骨渊"]);
    expect(d.seat).toBe("万骨渊");
    expect(d.leader).toBe("厉无殇");
    expect(d.figures.map((f) => f.name)).toEqual(["厉无殇"]);
  });
  it("天山剑阁在世界卡里没有独立条目，但人物正文点到了剑尊谢长歌——仍能给出主事人与那一眼", () => {
    const d = factionWorldDossier("天山剑阁", snapshot);
    expect(d.entries).toEqual([]);
    expect(d.brief).toBe("");
    expect(d.leader).toBe("谢长歌");
    expect(d.figures).toHaveLength(1);
    expect(d.figures[0].note).toContain("天山剑阁剑尊");
  });
  it("世界卡里没有的势力（如落霞谷）返回空档案，不硬编", () => {
    const d = factionWorldDossier("落霞谷", snapshot);
    expect(d.entries).toEqual([]);
    expect(d.figures).toEqual([]);
    expect(d.leader).toBe("");
  });
});

describe("势力卡视图（v3.42.0）：首领以世界卡为准、门中人带角色卡摘要", () => {
  const fused = fuseFactionInfos(
    [{ name: "天山剑阁", members: ["老剑主", "矮胖少年"], leaders: ["老剑主"] }],
    snapshot
  );
  const tj = fused.find((f) => f.name === "天山剑阁")!;
  const sheets: Record<string, any> = {
    谢长歌: { title: "剑尊", role: "男主", faction: "无门无派", background: "二十八岁，天山剑阁剑尊，正道剑修第一人。" },
    老剑主: { title: "老剑主", role: "天山剑阁前任阁主", faction: "天山剑阁", background: "天山剑阁前任阁主，先天巅峰。", currentStatus: "dead" },
  };
  const view = buildFactionCardView({
    info: tj,
    lore: [],
    mine: [],
    playerName: "阮白",
    knownNames: ["阮白", "老剑主"],
    world: factionWorldDossier("天山剑阁", snapshot),
    sheets,
  });

  it("首领：门里没改过任，就认世界卡写明的谢长歌，而不是人物卡正则先碰到的老剑主", () => {
    expect(view.leader).toBe("谢长歌");
    expect(view.rank).toBeUndefined();
  });
  it("门中人每人一张角色卡摘要：有卡的带头衔/身份/所属/简介；认不认得看相识账；已故的标出来；没卡的也保留条目", () => {
    const xie = view.memberCards.find((m) => m.name === "谢长歌")!;
    expect(xie.title).toBe("剑尊");
    expect(xie.role).toBe("男主");
    expect(xie.background).toContain("天山剑阁剑尊");
    expect(xie.hasSheet).toBe(true);
    expect(xie.known).toBe(false);
    expect(xie.isMainLeader).toBe(true);
    expect(xie.worldNote).toContain("天山剑阁剑尊");

    const old = view.memberCards.find((m) => m.name === "老剑主")!;
    expect(old.known).toBe(true);
    expect(old.alive).toBe(false);
    expect(old.isLeader).toBe(true);
    expect(old.isMainLeader).toBe(false);

    const chubby = view.memberCards.find((m) => m.name === "矮胖少年")!;
    expect(chubby.hasSheet).toBe(false);
    expect(chubby.background).toBe("");
    expect(chubby.isMainLeader).toBe(false);
  });
  it("世界卡档案原样挂在 view.world 上；不传 world/sheets 时也不炸（老调用方兼容）", () => {
    expect(view.world?.entries.length).toBe(0);
    expect(view.world?.leader).toBe("谢长歌");
    const bare = buildFactionCardView({ info: tj, lore: [], mine: [], playerName: "阮白" });
    expect(bare.world).toBeNull();
    expect(bare.memberCards.map((m) => m.name)).toEqual(tj.members);
    expect(bare.memberCards.every((m) => !m.hasSheet)).toBe(true);
  });
});
