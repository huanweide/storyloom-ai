/**
 * black-market-shop.ts —— 黑市开店经营循环 + 城镇全品类衣铺（纯函数核心）
 *
 * 设计要点：
 *   1. 进货选货：玩家输入进货意向提示词 → 生成带背景故事/卖点的货源批次 → 下单后延迟 1–3 轮到货；
 *   2. 动态防通胀定价：结合锚价、稀缺度、世界物价系数与玩家当前总现金动态上浮溢价，提供两套可对比公式；
 *   3. 自主定价与行情反馈：薄利多销 vs 高价赌客，实时返回成交难易度与预期概率；
 *   4. 随身兜售（NPC 理性决策）：综合需求匹配 + 好感信任 + 报价合理度 + 话术，支持成交/讨价还价/拒绝；
 *   5. 货架寄售自动成交：随时间推进/正文推演结算，货款实时进入统一物品栏的货币物品并产生回执与伏笔。
 */

import type { GameItem } from "./types";

export type EconomyFormulaId = "conservative" | "balanced";

export interface EconomyFormulaSpec {
  id: EconomyFormulaId;
  label: string;
  /** 现金超过此阈值后开始计算防通胀溢价 */
  wealthThreshold: number;
  /** 每翻倍超过阈值的现金，进货溢价系数 */
  wealthSurgeRate: number;
  /** 进货溢价上限倍数 */
  maxSurge: number;
  /** 单轮货架最大自动成交件数 */
  maxSalesPerRound: number;
  /** 高价溢价衰减陡峭度（越大越难高价卖出） */
  pricePenaltyExp: number;
}

export const ECONOMY_FORMULAS: Record<EconomyFormulaId, EconomyFormulaSpec> = {
  conservative: {
    id: "conservative",
    label: "保守防通胀",
    wealthThreshold: 1200,
    wealthSurgeRate: 0.22,
    maxSurge: 2.4,
    maxSalesPerRound: 2,
    pricePenaltyExp: 2.3,
  },
  balanced: {
    id: "balanced",
    label: "平衡经营",
    wealthThreshold: 2500,
    wealthSurgeRate: 0.14,
    maxSurge: 1.9,
    maxSalesPerRound: 3,
    pricePenaltyExp: 1.8,
  },
};

export type BlackRarity = "common" | "fine" | "rare" | "legend";

const RARITY_MULT: Record<BlackRarity, number> = {
  common: 1,
  fine: 1.65,
  rare: 2.8,
  legend: 4.5,
};

const RARITY_DELAY: Record<BlackRarity, number> = {
  common: 1,
  fine: 1,
  rare: 2,
  legend: 3,
};

export interface ImportBatchItem {
  id: string;
  name: string;
  category: "clothing" | "tool" | "goods" | "consumable";
  rarity: BlackRarity;
  baseCost: number;
  quotedCost: number;
  marketValue: number;
  qty: number;
  delayRounds: number;
  backstory: string;
  sellingPoint: string;
  tags: string[];
}

export interface InTransitOrder {
  orderId: string;
  item: ImportBatchItem;
  orderedRound: number;
  arriveRound: number;
  paidAmount: number;
}

export interface ShelfListing {
  id: string;
  cityRelicId?: string;
  name: string;
  category: "clothing" | "tool" | "goods" | "consumable";
  rarity: BlackRarity;
  askPrice: number;
  marketValue: number;
  qty: number;
  listedRound: number;
  appeal: number; // 0..100
  note?: string;
}

export interface SaleReceipt {
  id: string;
  cityRelicId?: string;
  shelfId?: string;
  round: number;
  itemName: string;
  qty: number;
  soldPrice: number;
  buyerType: string;
  note: string;
  hook?: string;
}

export interface BlackMarketShopState {
  formula: EconomyFormulaId;
  reputation: number; // 0..100 黑市摊主声望
  totalRevenue: number;
  totalSpent: number;
  candidates: ImportBatchItem[];
  inTransit: InTransitOrder[];
  shelf: ShelfListing[];
  receipts: SaleReceipt[];
  lastSettledRound: number;
}

export function normalizeBlackMarketShop(raw: unknown): BlackMarketShopState {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const formula: EconomyFormulaId = o.formula === "conservative" ? "conservative" : "balanced";
  return {
    formula,
    reputation: Math.max(0, Math.min(100, Math.round(Number(o.reputation) || 12))),
    totalRevenue: Math.max(0, Math.round(Number(o.totalRevenue) || 0)),
    totalSpent: Math.max(0, Math.round(Number(o.totalSpent) || 0)),
    candidates: Array.isArray(o.candidates) ? o.candidates : [],
    inTransit: Array.isArray(o.inTransit) ? o.inTransit : [],
    shelf: Array.isArray(o.shelf) ? o.shelf : [],
    receipts: Array.isArray(o.receipts) ? o.receipts.slice(-40) : [],
    lastSettledRound: Math.max(0, Math.round(Number(o.lastSettledRound) || 0)),
  };
}

/** 动态防通胀进货估价（控制经济曲线防止玩家过早钱多到花不完） */
export function quoteImportPrice(input: {
  baseCost: number;
  rarity: BlackRarity;
  priceScale?: number;
  playerCash?: number;
  formula?: EconomyFormulaId;
}): { quotedCost: number; marketValue: number; surgeMultiplier: number } {
  const spec = ECONOMY_FORMULAS[input.formula || "balanced"];
  const scale = Math.max(0.5, Math.min(2, Number(input.priceScale) || 1));
  const rm = RARITY_MULT[input.rarity] || 1;
  const cash = Math.max(0, Number(input.playerCash) || 0);
  const ratio = cash > spec.wealthThreshold ? Math.log2(cash / spec.wealthThreshold + 1) : 0;
  const surge = Math.min(spec.maxSurge, 1 + ratio * spec.wealthSurgeRate);
  const base = Math.max(10, Math.round(input.baseCost * rm * scale));
  const quotedCost = Math.max(10, Math.round(base * surge));
  const marketValue = Math.max(quotedCost + 5, Math.round(base * (1.28 + (input.rarity === "legend" ? 0.28 : 0.14))));
  return { quotedCost, marketValue, surgeMultiplier: Math.round(surge * 100) / 100 };
}

/** 自主定价与行情反馈 */
export function estimateSaleChance(
  askPrice: number,
  marketValue: number,
  reputation = 12,
): { chance: number; tier: "easy" | "fair" | "risky" | "hard"; label: string; suggestedRange: [number, number] } {
  const mv = Math.max(1, Number(marketValue) || 100);
  const ask = Math.max(1, Number(askPrice) || mv);
  const ratio = ask / mv;
  const repBonus = Math.min(0.22, Math.max(0, reputation) * 0.0022);
  let raw = 0.52;
  if (ratio <= 0.85) raw = 0.86 + (0.85 - ratio) * 0.35;
  else if (ratio <= 1.1) raw = 0.62 + (1.1 - ratio) * 0.96;
  else if (ratio <= 1.45) raw = 0.28 + (1.45 - ratio) * 0.97;
  else raw = Math.max(0.04, 0.28 - (ratio - 1.45) * 0.45);
  const chance = Math.max(0.03, Math.min(0.95, Math.round((raw + repBonus) * 100) / 100));
  const tier = chance >= 0.72 ? "easy" : chance >= 0.48 ? "fair" : chance >= 0.24 ? "risky" : "hard";
  const label =
    tier === "easy" ? "薄利易售" : tier === "fair" ? "行情公道" : tier === "risky" ? "高价赌客" : "曲高和寡";
  return {
    chance,
    tier,
    label,
    suggestedRange: [Math.max(1, Math.round(mv * 0.82)), Math.max(2, Math.round(mv * 1.18))],
  };
}

/** 根据玩家进货意向提示词生成货源选项（支持 LLM 覆盖；此处为确定性回退生成器） */
export function generateSupplierBatch(input: {
  intent: string;
  round: number;
  priceScale?: number;
  playerCash?: number;
  formula?: EconomyFormulaId;
  seed?: number;
}): ImportBatchItem[] {
  const prompt = String(input.intent || "奇珍异宝与闺房器具").trim();
  const s = Math.abs(Math.floor(input.seed ?? Date.now()));
  const pool: Array<{
    name: string;
    category: ImportBatchItem["category"];
    rarity: BlackRarity;
    baseCost: number;
    backstory: string;
    sellingPoint: string;
    tags: string[];
  }> = [
    {
      name: "月影绯纱裙",
      category: "clothing",
      rarity: "fine",
      baseCost: 110,
      backstory: "江南绣娘连夜赶制的孤品，走私客怕官府查税低价出手。",
      sellingPoint: "月下泛淡绯光，极具风月吸引度。",
      tags: ["女装", "轻纱"],
    },
    {
      name: "玄墨暗纹锦袍",
      category: "clothing",
      rarity: "fine",
      baseCost: 120,
      backstory: "昔年世家公子变卖旧箱所得，暗纹里夹着防风银线。",
      sellingPoint: "男女皆可改裁，气场冷峻。",
      tags: ["男装", "锦袍"],
    },
    {
      name: "温润玉雕假阳具",
      category: "tool",
      rarity: "rare",
      baseCost: 140,
      backstory: "南疆密坊以暖玉精雕而成，暗流里一直抢手。",
      sellingPoint: "触感温凉平滑，可直接在衣柜佩戴。",
      tags: ["器具", "稀有"],
    },
    {
      name: "鎏金丝绒眼罩",
      category: "tool",
      rarity: "common",
      baseCost: 55,
      backstory: "京城暗馆淘汰的批货，缝线精致几乎全新。",
      sellingPoint: "感官遮蔽，适合搭配项圈套卖。",
      tags: ["器具", "感官"],
    },
    {
      name: "赤狐绒里亵衣",
      category: "clothing",
      rarity: "rare",
      baseCost: 130,
      backstory: "北境行商带入关的御寒贴身衣，贴肤极软。",
      sellingPoint: "冬夜奇货，富商宅院常高价求购。",
      tags: ["内衣", "孤品"],
    },
    {
      name: "九转迷香丸",
      category: "consumable",
      rarity: "legend",
      baseCost: 220,
      backstory: "散修遗府流出的古方丹丸，药效温和持久。",
      sellingPoint: "黑市压箱硬通货，极易招来神秘买家。",
      tags: ["禁忌", "消耗"],
    },
  ];

  // 根据提示词关键词偏好排序，再挑 4 批
  const scored = pool.map((p, i) => {
    let hit = 0;
    if (/女|裙|纱|亵|内衣/.test(prompt) && /女|纱|内衣/.test(p.tags.join(""))) hit += 3;
    if (/男|袍|劲装/.test(prompt) && /男|锦袍/.test(p.tags.join(""))) hit += 3;
    if (/器具|阳具|眼罩|塞|调教|项圈|口球/.test(prompt) && p.category === "tool") hit += 4;
    if (/丹|药|香|消耗/.test(prompt) && p.category === "consumable") hit += 4;
    const jitter = ((s + i * 31) % 10) / 10;
    return { p, score: hit + jitter };
  });
  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, 4).map(({ p }, idx) => {
    const q = quoteImportPrice({
      baseCost: p.baseCost,
      rarity: p.rarity,
      priceScale: input.priceScale,
      playerCash: input.playerCash,
      formula: input.formula,
    });
    return {
      id: `imp_${input.round}_${idx}_${s % 9999}`,
      name: p.name,
      category: p.category,
      rarity: p.rarity,
      baseCost: p.baseCost,
      quotedCost: q.quotedCost,
      marketValue: q.marketValue,
      qty: p.rarity === "legend" ? 1 : p.rarity === "rare" ? 1 : 2,
      delayRounds: RARITY_DELAY[p.rarity] || 1,
      backstory: p.backstory,
      sellingPoint: `${p.sellingPoint}${prompt ? `（切合意向：${prompt.slice(0, 18)}）` : ""}`,
      tags: p.tags,
    };
  });
}

/** 推进在途货单：到期的货自动转入统一物品栏 */
export function advanceInTransitOrders(input: {
  shop: BlackMarketShopState;
  items: GameItem[];
  owner: string;
  currentRound: number;
}): { shop: BlackMarketShopState; items: GameItem[]; arrived: ImportBatchItem[] } {
  const still: InTransitOrder[] = [];
  const arrived: ImportBatchItem[] = [];
  let nextItems = [...(input.items || [])];

  for (const order of input.shop.inTransit) {
    if (order.arriveRound <= input.currentRound) {
      arrived.push(order.item);
      const existingIdx = nextItems.findIndex(
        (it) => it && (it.owner || "主角") === input.owner && it.name === order.item.name,
      );
      if (existingIdx >= 0) {
        nextItems[existingIdx] = {
          ...nextItems[existingIdx],
          quantity: (Number(nextItems[existingIdx].quantity) || 0) + order.item.qty,
        };
      } else {
        nextItems.push({
          name: order.item.name,
          quantity: order.item.qty,
          category: order.item.category,
          owner: input.owner,
          source: `黑市进货（第 ${input.currentRound} 轮到货）`,
          acquiredRound: input.currentRound,
          description: `${order.item.backstory} ${order.item.sellingPoint}`.trim(),
          price: order.item.marketValue,
          custom: true,
        });
      }
    } else {
      still.push(order);
    }
  }

  return {
    shop: { ...input.shop, inTransit: still },
    items: nextItems,
    arrived,
  };
}

/** 随身兜售（NPC 理性决策）：绝不无脑必买 */
export function evaluateNpcPitch(input: {
  itemName: string;
  category: string;
  askPrice: number;
  marketValue: number;
  npcPersona: string;
  trust: number; // -100..100
  pitchText?: string;
}): { decision: "buy" | "haggle" | "refuse"; counterPrice?: number; reason: string } {
  const mv = Math.max(1, Number(input.marketValue) || 100);
  const ask = Math.max(1, Number(input.askPrice) || mv);
  const ratio = ask / mv;
  const persona = String(input.npcPersona || "");
  const pitch = String(input.pitchText || "").trim();

  // 人设契合度
  let fit = 0.45;
  if (/衣|裙|袍|纱|内衣|簪|饰/.test(input.itemName) && /小姐|千金|娘子|伶人|公子|爱美|华服|风雅/.test(persona)) fit += 0.3;
  if (/器具|塞|阳具|眼罩|项圈|口球/.test(input.itemName) && /风流|好色|幽阁|暗|豪奢|狎玩/.test(persona)) fit += 0.32;
  if (/丹|药|散|香/.test(input.itemName) && /医|修|练|武|江湖|客栈|杀手/.test(persona)) fit += 0.3;
  if (/清冷|清修|刻板|端庄/.test(persona) && input.category === "tool") fit -= 0.35;

  const trustBonus = Math.max(-0.2, Math.min(0.25, input.trust / 250));
  const pitchBonus = pitch.length >= 10 ? 0.12 : pitch.length >= 4 ? 0.05 : 0;
  const score = fit + trustBonus + pitchBonus - Math.max(0, ratio - 1.0) * 0.85 + Math.max(0, 1.0 - ratio) * 0.35;

  if (ratio > 1.75 || score < 0.25) {
    return { decision: "refuse", reason: ratio > 1.75 ? "漫天要价，对方冷笑拒买" : "与对方身份需求不符，兴致寥寥" };
  }
  if (score >= 0.62 && ratio <= 1.25) {
    return { decision: "buy", reason: "正中对方心意，报价也还公道，爽快成交" };
  }
  const counterPrice = Math.max(1, Math.round(mv * Math.min(0.96, Math.max(0.68, 0.92 + trustBonus * 0.4))));
  return {
    decision: "haggle",
    counterPrice,
    reason: `对方颇为心动，但嫌报价偏高，愿出 ${counterPrice}`,
  };
}

/** 货架寄售结算（推演/时间推进时触发）：按「吸引力 × 定价合理度 × 声望传闻」结算成交 */
export function settleConsignmentRound(input: {
  shop: BlackMarketShopState;
  currentRound: number;
  rollFn?: () => number;
}): { shop: BlackMarketShopState; revenue: number; receipts: SaleReceipt[] } {
  const spec = ECONOMY_FORMULAS[input.shop.formula];
  const roll = input.rollFn || Math.random;
  const nextShelf: ShelfListing[] = [];
  const receipts: SaleReceipt[] = [];
  let revenue = 0;
  let soldCount = 0;

  const BUYERS = ["蒙面豪客", "夜行女修", "老主顾回头客", "酒楼管事", "神秘暗探"];
  const HOOKS = [
    "临走留下一句「下月还有同类孤品，先给我留着」。",
    "付钱时袖口滑出一枚陌生宗门铜牌，似乎另有来历。",
    "似对你的名号早有耳闻，临走压低声问能否代寻失物。",
    "",
  ];

  for (const item of input.shop.shelf) {
    if (soldCount >= spec.maxSalesPerRound || item.qty <= 0) {
      if (item.qty > 0) nextShelf.push(item);
      continue;
    }
    const { chance } = estimateSaleChance(item.askPrice, item.marketValue, input.shop.reputation);
    const appealFactor = 0.7 + (Math.max(0, Math.min(100, item.appeal)) / 100) * 0.5;
    const finalChance = Math.min(0.95, chance * appealFactor);
    if (roll() < finalChance) {
      const buyer = BUYERS[Math.floor(roll() * BUYERS.length) % BUYERS.length];
      const hook = HOOKS[Math.floor(roll() * HOOKS.length) % HOOKS.length];
      const rec: SaleReceipt = {
        ...(item.cityRelicId ? { cityRelicId: item.cityRelicId, shelfId: item.id } : {}),
        id: `rec_${input.currentRound}_${soldCount}_${Date.now() % 9999}`,
        round: input.currentRound,
        itemName: item.name,
        qty: 1,
        soldPrice: item.askPrice,
        buyerType: buyer,
        note: `${buyer}以 ${item.askPrice} 买走「${item.name}」`,
        ...(hook ? { hook } : {}),
      };
      receipts.push(rec);
      revenue += item.askPrice;
      soldCount += 1;
      const left = item.qty - 1;
      if (left > 0) nextShelf.push({ ...item, qty: left });
    } else {
      nextShelf.push(item);
    }
  }

  return {
    shop: {
      ...input.shop,
      shelf: nextShelf,
      reputation: Math.min(100, input.shop.reputation + receipts.length * 2),
      totalRevenue: input.shop.totalRevenue + revenue,
      receipts: [...input.shop.receipts, ...receipts].slice(-40),
      lastSettledRound: input.currentRound,
    },
    revenue,
    receipts,
  };
}

/** 城镇全品类衣铺货架（男女装、内衣/内裤、饰品、器具全覆盖） */
export interface ClothShopGood {
  id: string;
  name: string;
  subCategory: "男装" | "女装" | "内衣/内裤" | "饰品" | "器具";
  slot: string;
  price: number;
  rarity: BlackRarity;
  note: string;
}

export const CLOTH_SHOP_CATALOG: ReadonlyArray<ClothShopGood> = Object.freeze([
  { id: "cs_m1", name: "玄青劲装", subCategory: "男装", slot: "outer", price: 160, rarity: "common", note: "利落收腰，方便走动与交手" },
  { id: "cs_m2", name: "月白锦袍", subCategory: "男装", slot: "outer", price: 320, rarity: "fine", note: "温润雅致，世家公子常服" },
  { id: "cs_m3", name: "暗金披风", subCategory: "男装", slot: "armor", price: 460, rarity: "rare", note: "冷冽挺括，夜行防风" },
  { id: "cs_f1", name: "烟霞广袖裙", subCategory: "女装", slot: "bottom", price: 240, rarity: "fine", note: "轻盈流霞，步步生姿" },
  { id: "cs_f2", name: "素纱罩衣", subCategory: "女装", slot: "outer", price: 180, rarity: "common", note: "若隐若现，薄透清凉" },
  { id: "cs_f3", name: "绯红长衫", subCategory: "女装", slot: "top", price: 290, rarity: "fine", note: "艳而不俗，贴合身段" },
  { id: "cs_u1", name: "绯丝抹胸", subCategory: "内衣/内裤", slot: "intimate", price: 95, rarity: "common", note: "柔软贴身，带子系于颈后" },
  { id: "cs_u2", name: "玄色蕾丝亵裤", subCategory: "内衣/内裤", slot: "underwear", price: 110, rarity: "fine", note: "细腻镂空，轻薄透气" },
  { id: "cs_u3", name: "细棉中衣", subCategory: "内衣/内裤", slot: "intimate", price: 75, rarity: "common", note: "男女通用贴身寝衣" },
  { id: "cs_u4", name: "月白亵裤", subCategory: "内衣/内裤", slot: "underwear", price: 68, rarity: "common", note: "男女皆宜，素净耐穿" },
  { id: "cs_a1", name: "羊脂玉簪", subCategory: "饰品", slot: "accessory", price: 190, rarity: "fine", note: "束发雅饰，清凉温润" },
  { id: "cs_a2", name: "银流苏耳坠", subCategory: "饰品", slot: "accessory", price: 140, rarity: "common", note: "随步轻晃，衬托颈线" },
  { id: "cs_a3", name: "玄铁腰佩", subCategory: "饰品", slot: "accessory", price: 210, rarity: "fine", note: "沉稳大气，男子佩之尤佳" },
  { id: "cs_t1", name: "丝绒眼罩", subCategory: "器具", slot: "accessory", price: 85, rarity: "common", note: "遮蔽双眼，强化触听" },
  { id: "cs_t2", name: "软皮口球", subCategory: "器具", slot: "accessory", price: 120, rarity: "common", note: "贴合唇齿，难以吐字" },
  { id: "cs_t3", name: "绯红项圈", subCategory: "器具", slot: "accessory", price: 135, rarity: "fine", note: "贴合颈项，暗含从属" },
  { id: "cs_t4", name: "假阳具", subCategory: "器具", slot: "held", price: 210, rarity: "rare", note: "温润仿真，可于衣柜直接佩戴" },
]);

export function rollClothShopStock(seed = Date.now()): ClothShopGood[] {
  const s = Math.abs(Math.floor(seed));
  const byCat = new Map<string, ClothShopGood[]>();
  for (const g of CLOTH_SHOP_CATALOG) {
    const arr = byCat.get(g.subCategory) || [];
    arr.push(g);
    byCat.set(g.subCategory, arr);
  }
  const picked: ClothShopGood[] = [];
  for (const arr of byCat.values()) {
    const rot = s % arr.length;
    picked.push(...arr.slice(rot), ...arr.slice(0, rot));
  }
  return picked;
}

export function recommendClothGoods(pref: string): ClothShopGood[] {
  const p = String(pref || "").trim();
  if (!p) return [...CLOTH_SHOP_CATALOG];
  const scored = CLOTH_SHOP_CATALOG.map((g, idx) => {
    let sc = 0;
    const text = `${g.name} ${g.subCategory} ${g.note}`;
    for (const token of p.split(/[\s,，、/]+/).filter(Boolean)) {
      if (text.includes(token)) sc += 5;
    }
    if (/男/.test(p) && g.subCategory === "男装") sc += 4;
    if (/女/.test(p) && g.subCategory === "女装") sc += 4;
    if (/内衣|内裤|贴身|亵/.test(p) && g.subCategory === "内衣/内裤") sc += 5;
    if (/饰品|玉|簪|耳/.test(p) && g.subCategory === "饰品") sc += 5;
    if (/器具|眼罩|口球|项圈|阳具|塞/.test(p) && g.subCategory === "器具") sc += 5;
    return { g, sc, idx };
  });
  scored.sort((a, b) => b.sc - a.sc || a.idx - b.idx);
  return scored.slice(0, 6).map((x) => x.g);
}
