/**
 * 探讨模式 → 游戏本：最近更新的兼容测试（2027-01-01）
 *
 * 用户口径：「确保游戏模式的探讨模式最新兼容了最近的更新探讨
 * （比如物品评级，境界，装备评级与加入，角色计入等，全方位测试）」。
 *
 * 钉四件事：
 *   ① 境界（realm）：探讨角色卡写了「境界：X」→ 随卡带进游戏本快照/角色表；
 *      没写不造；② 物品评级：探讨物品卡进世界书 category=item，原文（含品阶/评级）
 *      一字不丢，且不进角色表；③ 装备评级与加入：装备卡同样进世界书，不被当成人；
 *      ④ 角色计入：name/role 分开的新人物卡入册、称号/泛称/重复名被准入闸拦下。
 */
import { describe, it, expect } from "vitest";
import type { AdoptedItem } from "@/core/explore/types";
import { buildSagaPayload, inferCardStep, realmFromText } from "./world-setup";
import { looksLikePersonName } from "./character-admission";
import { parseAdoptCards } from "@/core/explore/adopt";
import { adoptedFromCard } from "@/core/explore/assets";
import { combatConstraint } from "./combat";

const card = (over: Partial<AdoptedItem> & Pick<AdoptedItem, "step" | "title" | "content">): AdoptedItem => ({
  id: `${over.step}-${over.title}-${Math.random().toString(36).slice(2, 6)}`,
  timestamp: 1,
  ...over,
});

describe("① 境界（realm）随探讨角色卡带进游戏本", () => {
  it("realmFromText：认「境界/修为/实力/官阶：X」，没写返回 undefined", () => {
    expect(realmFromText("境界：炼气三层")).toBe("炼气三层");
    expect(realmFromText("修为: 后天巅峰")).toBe("后天巅峰");
    expect(realmFromText("官阶：从六品")).toBe("从六品");
    expect(realmFromText("他很强")).toBeUndefined();
    expect(realmFromText("")).toBeUndefined();
  });

  it("角色卡写了境界 → payload.characters 带 realm", () => {
    const p = buildSagaPayload(
      [
        card({ step: "protagonist", title: "杂役·沈砚", content: "十七岁，青岚宗外门杂役。境界：炼气三层。", name: "沈砚", role: "外门杂役" }),
        card({ step: "plot_thread", title: "旧事", content: "三年前宗门大比，有人黑马夺魁" }),
        card({ step: "factions", title: "青岚宗", content: "东荒第一大宗" }),
      ],
      { title: "青云志" },
    );
    const shen = p.characters.find((c) => c.name === "沈砚");
    expect(shen).toBeTruthy();
    expect(shen!.realm).toBe("炼气三层");
  });

  it("没写境界的角色不造 realm 字段", () => {
    const p = buildSagaPayload(
      [card({ step: "protagonist", title: "掌柜·阿槐", content: "在铺子里长大的伙计", name: "阿槐", role: "伙计" })],
      { title: "药铺" },
    );
    expect(p.characters.length).toBeGreaterThan(0);
    expect(p.characters[0].realm).toBeUndefined();
  });
});

describe("② 物品评级：探讨物品卡进世界书 category=item，原文不丢", () => {
  const sword = card({
    step: "power_system",
    title: "玄铁剑",
    content: "品阶：上品。装备攻击+3；剑脊刻着一条旧刻痕，来历不明。",
    kind: "item",
  });

  it("lore 里有 category=item 的条目，品阶原文完整保留", () => {
    const p = buildSagaPayload([sword, card({ step: "opening", title: "开局", content: "雨夜药铺" })], { title: "剑录" });
    const l = p.lore.find((x) => x.title.includes("玄铁剑"));
    expect(l).toBeTruthy();
    expect(l!.category).toBe("item");
    expect(l!.content).toContain("品阶：上品");
    expect(l!.content).toContain("装备攻击+3");
    expect(l!.content).toContain("旧刻痕");
  });

  it("物品/装备卡不会进角色表（不会因为写着名字就被当成人）", () => {
    const p = buildSagaPayload(
      [sword, card({ step: "protagonist", title: "主角·林渡", content: "背剑的少年", name: "林渡", role: "少年" })],
      { title: "剑录" },
    );
    expect(p.characters.some((c) => c.name === "玄铁剑")).toBe(false);
  });
});

describe("③ 装备评级与加入：装备卡（kind=item + 装备关键词）同样走世界书", () => {
  it("装备卡归 item 类，不丢「装备」原文，且不占角色位", () => {
    const armor = card({
      step: "power_system",
      title: "玄武甲",
      content: "装备评级：乙级。防御+2，重量沉，遇火会烫手。",
      kind: "item",
    });
    const p = buildSagaPayload([armor], { title: "甲录" });
    const l = p.lore.find((x) => x.title.includes("玄武甲"));
    expect(l?.category).toBe("item");
    expect(l!.content).toContain("装备评级：乙级");
    expect(p.characters.some((c) => c.background.includes("玄武甲"))).toBe(false);
  });
});

describe("④ 角色计入：name/role 分开的新卡入册，称号/泛称/重复名被拦", () => {
  const base = [card({ step: "opening", title: "世界", content: "一个修士横行的世界" })];

  it("name + role 分开写的人物卡正常入册（名字不被当称号）", () => {
    const p = buildSagaPayload(
      [
        ...base,
        card({ step: "core_conflict", title: "漕帮帮主", content: "手握漕运命脉，与主角亦敌亦友", name: "陈九渊", role: "漕帮帮主", kind: "character" }),
      ],
      { title: "水乡" },
    );
    expect(p.characters.some((c) => c.name === "陈九渊")).toBe(true);
    expect(p.characters.find((c) => c.name === "陈九渊")!.role).toBe("漕帮帮主");
  });

  it("泛称/称号（店小二、将军）不进角色表", () => {
    expect(looksLikePersonName("店小二")).toBe(false);
    expect(looksLikePersonName("将军")).toBe(false);
    const p = buildSagaPayload(
      [
        ...base,
        card({ step: "factions", title: "店小二", content: "镇上酒肆的跑堂", kind: "character" }),
        card({ step: "factions", title: "将军", content: "镇守边关的武将", kind: "character" }),
      ],
      { title: "市井" },
    );
    expect(p.characters.some((c) => c.name === "店小二")).toBe(false);
    expect(p.characters.some((c) => c.name === "将军")).toBe(false);
  });

  it("同名重复只入册一次；世界卡（kind=world）即使正文提到人名也不入册", () => {
    const p = buildSagaPayload(
      [
        ...base,
        card({ step: "protagonist", title: "主角·苏砚", content: "主角", name: "苏砚", role: "少年" }),
        card({ step: "protagonist", title: "主角·苏砚", content: "重复卡", name: "苏砚", role: "少年" }),
        card({ step: "worldview", title: "旧闻", content: "有人说苏砚命硬", kind: "world" }),
      ],
      { title: "旧闻录" },
    );
    expect(p.characters.filter((c) => c.name === "苏砚").length).toBe(1);
    // 世界卡进 lore，不进角色
    expect(p.lore.some((l) => l.title.includes("旧闻"))).toBe(true);
  });
});

describe("⑤ 功法：探讨功法卡（kind=item 写的是功法）归世界书 technique 类", () => {
  it("功法卡进 lore 且 category=technique（不是 item），品阶原文不丢、不进角色表", () => {
    const gongfa = card({
      step: "power_system",
      title: "九转炼体诀",
      content: "功法评级：玄阶。品阶：上品。修炼后可淬骨炼体，出招附火。",
      kind: "item",
    });
    const p = buildSagaPayload([gongfa, card({ step: "protagonist", title: "主角·陆沉", content: "少年", name: "陆沉", role: "少年" })], {
      title: "炼体录",
    });
    const l = p.lore.find((x) => x.title.includes("九转炼体诀"));
    expect(l).toBeTruthy();
    expect(l!.category).toBe("technique");
    expect(l!.content).toContain("功法评级：玄阶");
    expect(p.characters.some((c) => c.name === "九转炼体诀")).toBe(false);
  });

  it("普通装备卡仍归 item（不被误判成功法）", () => {
    const sword = card({ step: "power_system", title: "玄铁剑", content: "品阶：上品。攻击+3。", kind: "item" });
    const p = buildSagaPayload([sword], { title: "剑录" });
    expect(p.lore.find((x) => x.title.includes("玄铁剑"))!.category).toBe("item");
  });
});

describe("⑥ 功法识别回归（盲审发现：装备描述里提一句剑法不能被误判成功法）", () => {
  it("装备描述里出现「剑法」字样仍归 item", () => {
    const swordCard = card({
      step: "power_system",
      title: "玄铁重剑",
      content: "品阶：上品。需配刚猛剑法方能挥动，装备攻击+5。",
      kind: "item",
    });
    const p = buildSagaPayload([swordCard], { title: "剑录" });
    expect(p.lore.find((x) => x.title.includes("玄铁重剑"))!.category).toBe("item");
  });

  it("标题是功法名（九阳神功/太虚剑意）即使 kind=item 或 AI 打了 category=item 也归 technique", () => {
    const p = buildSagaPayload(
      [
        card({ step: "power_system", title: "九阳神功", content: "内功心法，练成后寒暑不侵。", kind: "item" }),
        card({ step: "power_system", title: "太虚剑意", content: "剑意通神。", kind: "item", category: "item" }),
      ],
      { title: "武功志" },
    );
    expect(p.lore.find((x) => x.title.includes("九阳神功"))!.category).toBe("technique");
    expect(p.lore.find((x) => x.title.includes("太虚剑意"))!.category).toBe("technique");
  });

  it("世界卡若写的是功法（category 缺省）也归 technique（不再留空/进物品堆）", () => {
    const p = buildSagaPayload([card({ step: "power_system", title: "青元剑诀", content: "剑诀心法。", kind: "world" })], { title: "剑诀" });
    expect(p.lore.find((x) => x.title.includes("青元剑诀"))!.category).toBe("technique");
  });
});

describe("⑦ 本事/能力：LLM 在人物卡上给的 abilities 原样进角色表（2027-01-01 用户令）", () => {
  it("parseAdoptCards：读开标签的 abilities 属性（顿号拆分；无能力不造字段）", () => {
    const cards = parseAdoptCards(
      '<ADOPT title="厨神·阿亦" kind="character" name="阿亦" role="厨子" abilities="做饭特别好吃、百分百空手接白刃、生生不息的强运">二十三岁，街口小饭馆的厨子。出身平凡，却总能在要紧关头逢凶化吉。</ADOPT>\n' +
      '<ADOPT title="路人·老周" kind="character" name="老周" role="更夫">五十岁，打更守夜，没什么本事，胆子也小，只求平安过日子。</ADOPT>',
      "protagonist",
    );
    const a = cards.find((c) => c.name === "阿亦")!;
    expect(a.abilities).toEqual(["做饭特别好吃", "百分百空手接白刃", "生生不息的强运"]);
    expect(a.abilities).not.toContain("无");
    expect(cards.find((c) => c.name === "老周")!.abilities).toBeUndefined();
  });

  it("buildSagaPayload：人物卡带 abilities → payload.characters 原样带；没带不造", () => {
    const p = buildSagaPayload(
      [
        card({
          step: "protagonist", title: "厨神·阿亦", name: "阿亦", role: "厨子", kind: "character",
          content: "二十三岁，街口小饭馆的厨子。", abilities: ["做饭特别好吃", "百分百空手接白刃", "生生不息的强运"],
        }),
        card({ step: "factions", title: "更夫·老周", name: "老周", role: "更夫", kind: "character", content: "守夜人" }),
      ],
      { title: "市井" },
    );
    expect(p.characters.find((c) => c.name === "阿亦")!.abilities).toEqual(["做饭特别好吃", "百分百空手接白刃", "生生不息的强运"]);
    expect(p.characters.find((c) => c.name === "老周")!.abilities).toBeUndefined();
  });

  it("adoptedFromCard 收卡时 abilities 跟着卡走（否则建本前就丢）", () => {
    const [c] = parseAdoptCards(
      '<ADOPT title="厨神·阿亦" kind="character" name="阿亦" role="厨子" abilities="做饭特别好吃、生生不息的强运">二十三岁，街口小饭馆的厨子。</ADOPT>',
      "protagonist",
    );
    const item = adoptedFromCard(c);
    expect(item.abilities).toEqual(["做饭特别好吃", "生生不息的强运"]);
  });

  it("主角步骤里混进来的物品/功法卡不丢：kind=item 归 power_system，进 lore 归位", () => {
    const doodle = card({ step: "protagonist", title: "形意拳谱", content: "功法评级：黄阶。练成后出拳带整劲。", kind: "item" });
    const armlet = card({ step: "protagonist", title: "精钢护腕", content: "装备评级：丙级。防御+1。", kind: "item" });
    const p = buildSagaPayload(
      [
        card({ step: "protagonist", title: "选手·林越", name: "林越", role: "参赛者", kind: "character", content: "国运擂台新人。", abilities: ["百分百空手接白刃"] }),
        doodle,
        armlet,
      ],
      { title: "国运擂台" },
    );
    expect(inferCardStep(doodle)).toBe("power_system");
    expect(p.lore.find((l) => l.title.includes("形意拳谱"))?.category).toBe("technique");
    expect(p.lore.find((l) => l.title.includes("精钢护腕"))?.category).toBe("item");
  });

  it("不在建本侧用规则从正文猜能力：只有正文「能力：X」没有字段属性时不乱造", () => {
    const p = buildSagaPayload(
      [card({ step: "protagonist", title: "厨神·阿亦", name: "阿亦", role: "厨子", kind: "character", content: "二十三岁，能力：做饭特别好吃。" })],
      { title: "市井" },
    );
    expect(p.characters[0].abilities).toBeUndefined();
  });
});

describe("⑧ 多题材理论兼容：国运流 / 纯低武 / 现实都市", () => {
  it("国运流（自编境界 内劲/外劲）：境界原样带入；认不出的不硬锁战斗结果", () => {
    const p = buildSagaPayload(
      [
        card({ step: "protagonist", title: "选手·林越", name: "林越", role: "参赛者", kind: "character", content: "国运擂台新人，境界：内劲二重。", abilities: ["百分百空手接白刃"] }),
        card({ step: "factions", title: "教官·陈崖", name: "陈崖", role: "教官", kind: "character", content: "退役武者，境界：外劲大成。" }),
      ],
      { title: "国运擂台" },
    );
    expect(p.characters.find((c) => c.name === "林越")!.realm).toBe("内劲二重");
    expect(p.characters.find((c) => c.name === "陈崖")!.realm).toBe("外劲大成");
    expect(p.characters.find((c) => c.name === "林越")!.abilities).toEqual(["百分百空手接白刃"]);
    // 自编境界（认不出）→ combatConstraint 返回 null，一个字都不注入（不拿错表锁死叙事）
    expect(combatConstraint({ mine: "内劲二重", theirs: "外劲大成" })).toBeNull();
  });

  it("纯低武（后天/先天/凡人）：通用词能分档，认不出就放开", () => {
    expect(combatConstraint({ mine: "后天三重", theirs: "先天" })?.band).toBe("edge");
    expect(combatConstraint({ mine: "凡人", theirs: "先天" })?.band).toBe("crush");
    expect(combatConstraint({ mine: "练家子", theirs: "老师傅" })).toBeNull();
  });

  it("现实都市（大部分角色凡人/无境界）：没写境界不造字段，写了凡人原样带", () => {
    const p = buildSagaPayload(
      [
        card({ step: "protagonist", title: "职员·周舟", name: "周舟", role: "上班族", kind: "character", content: "普通白领，境界：凡人。", abilities: ["做饭特别好吃"] }),
        card({ step: "factions", title: "厨师长·范叔", name: "范叔", role: "厨师长", kind: "character", content: "后厨干了三十年，没写过境界。" }),
      ],
      { title: "都市烟火" },
    );
    expect(p.characters.find((c) => c.name === "周舟")!.realm).toBe("凡人");
    expect(p.characters.find((c) => c.name === "周舟")!.abilities).toEqual(["做饭特别好吃"]);
    expect(p.characters.find((c) => c.name === "范叔")!.realm).toBeUndefined();
    expect(combatConstraint({ mine: "凡人", theirs: "凡人" })?.band).toBe("even");
  });
});
