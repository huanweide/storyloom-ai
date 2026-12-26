/**
 * 经济层 · 会话账（v3.49.0，P5 货币与物价）——把 currency.ts / shop-core.ts 的纯函数
 * 接到存档、提示词与回执上。色色向的「特惠气运」（店长情愿给你全店一折/八折）走的也是
 * 这里的店铺账。
 *
 * 设计：
 *  - 一个会话一份 EconomyState：钱包（单主货币：灵石/银两…按世界设定认）+ 物价系数（0.5–2.0）+ 店铺账。
 *  - 初次进入发「盘缠」：STARTING_MONEY = 500 文（够吃几顿、买件换洗衣裳，买不起神兵）。
 *  - 引擎每轮把它写成提示词（economyBoard）：币名、余额、锚价表、当前物价系数、店铺清单。
 *  - 模型回执 MONEY|{...}（===钱财回执=== 段或内联）：只认主角名下变化，由 applyMoneyChanges 过账。
 */

import {
  ANCHOR_PRICE,
  anchorPriceOf,
  clampGeneratedPrice,
  detectCurrency,
  formatMoney,
  normalizePriceScale,
  normalizeWallet,
  parseMoneyReceipt,
  applyMoneyChanges,
  type MoneyChange,
  type MoneyState,
  type PriceKind,
} from "./currency";
import type { ShopState } from "./shop-core";

/** 开局盘缠（文） */
export const STARTING_MONEY = 500;

/**
 * v3.61.0 · 行商街：每位 NPC 掌柜自个儿的小账本。
 * 只记「与你有关的往来」：聊过几回、买过多少、上一轮讲了什么价；
 * 货架上的货与价格仍由 merchant.ts 按掌柜、轮次、物价系数现算，不把整张货架塞进存档。
 */
export interface MerchantShopMemory {
  /** 搭过几回话 */
  talks?: number;
  /** 累计买过多少件（熟客看它） */
  boughtTotal?: number;
  /** 累计花了多少 */
  spentTotal?: number;
  /** 本轮已买：{ round, items: { 货名: 件数 } }——跨轮自动补货 */
  roundBought?: { round: number; items: Record<string, number> };
  /** 掌柜应下的价：整间铺子按这个折扣，一直到 untilRound 这一轮结束 */
  deal?: { factor: number; untilRound: number } | null;
  /** 上一次讲价发生在哪一轮（一轮只应一次价，免得死缠） */
  lastHaggleRound?: number;
  /** 上一次搭话发生在哪一轮（当轮再聊只记小事，不重复涨情分） */
  lastTalkRound?: number;
  /** 掌柜上回最后一句话——下次推门还能接上 */
  lastLine?: string;
}

export interface MerchantBook {
  shops: Record<string, MerchantShopMemory>;
}

/** 把任意来源的行商账本收干净；不认识/不合法的字段一律丢掉 */
export function normalizeMerchantBook(raw: unknown): MerchantBook | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const src = (raw as Record<string, unknown>).shops;
  if (!src || typeof src !== "object" || Array.isArray(src)) return undefined;
  const shops: Record<string, MerchantShopMemory> = {};
  for (const [keeper, v] of Object.entries(src as Record<string, unknown>)) {
    if (!keeper || !v || typeof v !== "object") continue;
    const o = v as Record<string, unknown>;
    const m: MerchantShopMemory = {};
    const int = (x: unknown) => (Number.isFinite(Number(x)) ? Math.max(0, Math.trunc(Number(x))) : 0);
    if (o.talks !== undefined) m.talks = int(o.talks);
    if (o.boughtTotal !== undefined) m.boughtTotal = int(o.boughtTotal);
    if (o.spentTotal !== undefined) m.spentTotal = int(o.spentTotal);
    if (o.lastHaggleRound !== undefined) m.lastHaggleRound = int(o.lastHaggleRound);
    if (o.lastTalkRound !== undefined) m.lastTalkRound = int(o.lastTalkRound);
    if (typeof o.lastLine === "string" && o.lastLine.trim()) m.lastLine = o.lastLine.trim().slice(0, 220);
    const rb = o.roundBought as Record<string, unknown> | undefined;
    if (rb && typeof rb === "object" && Number.isFinite(Number(rb.round))) {
      const items: Record<string, number> = {};
      const rawItems = rb.items && typeof rb.items === "object" ? (rb.items as Record<string, unknown>) : {};
      for (const [name, q] of Object.entries(rawItems)) {
        const n = int(q);
        if (name && n > 0) items[name] = n;
      }
      m.roundBought = { round: Math.max(0, Math.trunc(Number(rb.round))), items };
    }
    const d = o.deal as Record<string, unknown> | null | undefined;
    if (d && typeof d === "object") {
      const factor = Number(d.factor);
      const until = Number(d.untilRound);
      if (Number.isFinite(factor) && factor > 0 && factor <= 1 && Number.isFinite(until)) {
        m.deal = { factor: Math.round(factor * 100) / 100, untilRound: Math.trunc(until) };
      }
    }
    shops[keeper] = m;
  }
  return { shops };
}

export interface EconomyState {
  wallet: MoneyState;
  /** 宏观物价系数 0.5–2.0（世界卡「货币与物价」可调） */
  priceScale: number;
  /** 店铺账（P6 行商店铺；键为店铺 id） */
  shops?: Record<string, ShopState>;
  /** v3.61.0：行商街上 NPC 掌柜的小账本（键为掌柜名） */
  merchant?: MerchantBook;
}

const PRICE_KIND_LABEL: Record<PriceKind, string> = {
  food: "吃食",
  cloth: "布衣",
  weapon: "兵刃",
  medicine: "丹药",
  book: "书册",
  service: "劳务（打赏/跑腿/听曲…）",
  custom: "杂项",
};

/** 把任何来源的原始经济状态归一（老档缺省 → 新发盘缠） */
export function normalizeEconomy(raw: unknown, worldText?: string): EconomyState {
  const text = String(worldText || "");
  let currency = detectCurrency(text);
  let amount = STARTING_MONEY;
  let priceScale = 1;
  const shops: Record<string, ShopState> = {};
  let merchant: MerchantBook | undefined;
  if (raw && typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    const w = normalizeWallet(o.wallet, currency);
    if (w && typeof w === "object") {
      currency = w.currency || currency;
      amount = typeof (o.wallet as any)?.amount === "number" ? w.amount : STARTING_MONEY;
    }
    priceScale = normalizePriceScale(o.priceScale);
    if (o.shops && typeof o.shops === "object" && !Array.isArray(o.shops)) {
      for (const [k, v] of Object.entries(o.shops as Record<string, unknown>)) {
        if (v && typeof v === "object") shops[k] = v as ShopState;
      }
    }
    merchant = normalizeMerchantBook(o.merchant);
  }
  return {
    wallet: { currency, amount },
    priceScale,
    ...(Object.keys(shops).length ? { shops } : {}),
    ...(merchant && Object.keys(merchant.shops).length ? { merchant } : {}),
  };
}

/** 解析并过账一条钱财回执（模型文本 → 钱包变化） */
export function settleMoneyReceipt(
  economy: EconomyState,
  rawText: string | null | undefined,
  ownerName: string = "主角",
): { economy: EconomyState; accepted: MoneyChange[]; rejected: Array<MoneyChange & { why: string }> } {
  let changes: MoneyChange[] | null = null;
  if (rawText) {
    const t = String(rawText).trim();
    // 引擎给的是已经抽出来的 JSON 原文（没有 MONEY| 前缀）；也兼容整段带前缀的文本
    if (t.startsWith("{")) {
      try {
        const j = JSON.parse(t);
        if (j && Array.isArray(j.changes)) changes = j.changes;
      } catch { /* 落到下面的逐行解析 */ }
    }
    if (!changes) changes = parseMoneyReceipt(String(rawText));
  }
  if (!changes || !changes.length) return { economy, accepted: [], rejected: [] };
  const res = applyMoneyChanges(economy.wallet, changes, ownerName);
  return { economy: { ...economy, wallet: res.next }, accepted: res.accepted, rejected: res.rejected };
}

/** 提示词里给模型看的「银钱与物价」段 */
export function buildEconomyBoard(economy: EconomyState, opts: { shopNames?: string[] } = {}): string {
  const cur = economy.wallet.currency || "灵石";
  const lines: string[] = [];
  lines.push("## 银钱与物价（v3.49.0 · 这一界的钱要当真）");
  lines.push(`- 主币：${cur}（最小单位「文」）；你的钱囊：${formatMoney(economy.wallet.amount, cur)}`);
  lines.push(`- 物价系数：×${economy.priceScale.toFixed(2)}（一界贵贱：缺省 1.00；清苦之地可低至 0.50，黑市横行的繁华处可高到 2.00）`);
  lines.push(
    "- 锚价（凡品一档，已乘物价系数）：" +
      (Object.keys(ANCHOR_PRICE) as PriceKind[])
        .map((k) => `${PRICE_KIND_LABEL[k]} ${Math.round(ANCHOR_PRICE[k] * economy.priceScale)}`)
        .join(" · "),
  );
  lines.push("- 用法：写买卖、打赏、索要、住店、送聘礼…都按这杆秤来；随口报的价由系统夹回锚价的 0.3–3 倍，别编出「一粒米换一座城」。");
  lines.push("- 钱不够就是买不起：不许写成已经付了钱却没付。");
  if (opts.shopNames && opts.shopNames.length) {
    lines.push(`- 你名下的行商店铺：${opts.shopNames.join("、")}（进货/定价/上架/退掉、典当与店长特惠都在「店」里看）。`);
  }
  lines.push("- 【钱财回执 · 这一轮真的动了钱才写】在选项之后另起一段写 ===钱财回执===，下一行一行：MONEY|{\"changes\":[{\"who\":\"主角\",\"delta\":-30,\"reason\":\"买了干粮\"}]}。delta 正数为进账、负数为花销；who 只写主角自己的名字才有用（别人掏钱只是叙事）。规矩：没动钱就整段省略。");
  return lines.join("\n");
}

export { ANCHOR_PRICE, anchorPriceOf, clampGeneratedPrice, detectCurrency, formatMoney, normalizePriceScale, normalizeWallet, parseMoneyReceipt, applyMoneyChanges };
export type { MoneyChange, MoneyState, PriceKind };
