/**
 * 赠银 · 钱的回声（v3.50.0）——「钱要花给人看」
 *
 * v3.49 的钱包与店铺只是数字进出的账本：花了钱，世界没有反应。
 * 这里补上归属层：玩家把钱递到某个具体的人手里（可附一句话），
 * 由 LLM 按她的身份 / 性格 / 本性倾向 / 与玩家的关系 / 衣着处境，当场决定收或不收，
 * 并给出第一人称的回话与身体反应。
 *
 * 纯函数：不碰数据库、不调模型（buildGiftPrompt 只拼提示词，调用在 route 里）。
 *  - giftTier(amount, scale)      金额档位（按世界物价系数换算）
 *  - parseGiftAmount(raw)         金额清洗（非负整数，0 = 无效）
 *  - buildGiftPrompt(input)       递钱这一幕的提示词
 *  - parseGiftReaction(raw)       解析模型 JSON（必须 npcSay 非空）
 *  - stockGiftReaction(tier, to)  LLM 失败时的保底反应（仍有戏，不死寂）
 *  - giftEventLine(...)           记进 npcEvents 的一句话
 *  - warmthLabel(n)               心软/好感的文字回执（不露裸分，给一句人话）
 */

import { ANCHOR_PRICE } from "./currency";
import { fillPromptTemplate, templateOf } from "./prompt-studio";

export type GiftTierId = "coin" | "favor" | "heavy" | "lavish";

export interface GiftTier {
  id: GiftTierId;
  label: string;
  /** 这一档在对方眼里大概是什么分量（提示词用） */
  hint: string;
}

export const GIFT_TIER_LABEL: Record<GiftTierId, string> = {
  coin: "零钱",
  favor: "一份人情",
  heavy: "重礼",
  lavish: "豪掷",
};

/** 档位门槛（未乘物价系数；按「一份人情 = 一顿吃食 ×2 / 一份劳务」的量级定） */
export const GIFT_TIER_THRESHOLDS: Array<{ id: GiftTierId; min: number }> = [
  { id: "coin", min: 0 },
  { id: "favor", min: ANCHOR_PRICE.service },       // 50
  { id: "heavy", min: ANCHOR_PRICE.cloth },          // 300
  { id: "lavish", min: ANCHOR_PRICE.weapon / 10 },   // 3000
];

const TIER_HINT: Record<GiftTierId, string> = {
  coin: "几枚零钱，够买碗热汤；不足以让人动容，也不算羞辱",
  favor: "一份不大不小的人情：够吃一顿好的，或买件寻常小物",
  heavy: "一份重礼：抵得上寻常人半月的进项，收下是要记情的",
  lavish: "一笔豪掷：够买半把好兵刃，出手的人要么阔绰要么另有所图",
};

/** 金额档位（scale 是世界物价系数 0.5–2.0；非法值按 1） */
export function giftTier(amount: number, scale: number = 1): GiftTier {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const a = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  let id: GiftTierId = "coin";
  for (const t of GIFT_TIER_THRESHOLDS) {
    if (a >= t.min * s) id = t.id;
  }
  return { id, label: GIFT_TIER_LABEL[id], hint: TIER_HINT[id] };
}

/** 金额清洗：只收正整数（向下取整），非法或非正一律 0（调用方据此报错） */
export function parseGiftAmount(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(String(raw ?? "").replace(/[^\d.-]/g, ""));
  if (!Number.isFinite(n)) return 0;
  const v = Math.trunc(n);
  if (v <= 0) return 0;
  return Math.min(v, 9_999_999);
}

export interface GiftReaction {
  npcSay: string;
  npcBody: string;
  mood: string;
  /** 收下了（true）还是推了回来（false） */
  accepted: boolean;
  /** 这一笔让她对你心软/动容了多少：-6..+8 */
  warmth: number;
}

export const GIFT_WARMTH_MIN = -6;
export const GIFT_WARMTH_MAX = 8;

export interface GiftPromptInput {
  me: string;
  target: string;
  amount: number;
  currency: string;
  tier: GiftTier;
  note?: string;
  /** 她的身份/性格/背景摘要 */
  persona?: string;
  /** 声望与本性行（见 reputeLine） */
  tendencyLine?: string;
  /** 关系阶/名分（如「道侣」「相识」） */
  bondLabel?: string;
  /** 她此刻身上的衣着（attireContextLine） */
  attireTarget?: string;
  /** 玩家此刻的衣着（递钱时对方看到的你） */
  attireMe?: string;
  round?: number;
  /** 提示词工坊里玩家改过的「赠银 · 钱的回声」系统提示词（可选） */
  systemOverride?: string;
}

/**
 * 递钱这一幕的提示词：你是 {target}，不是助手；此刻有人把钱递到你面前。
 * 收不收由你按自己的性子定——但无论收拒，都必须有活人的回话、身体反应与一个 mood。
 */
export function buildGiftPrompt(input: GiftPromptInput): { system: string; user: string } {
  const { me, target, amount, currency, tier } = input;
  const note = (input.note || "").trim();
  // v3.51.0：系统提示词来自「提示词工坊」模板（玩家可在右侧「提示词」界面改）；默认与旧版逐字一致
  const system = fillPromptTemplate(input.systemOverride?.trim() || templateOf("gift_reaction").defaultText, {
    me, target, amount, currency, note, tierLabel: tier.label, tierHint: tier.hint,
    persona: input.persona || "", tendencyLine: input.tendencyLine || "", bondLabel: input.bondLabel || "",
    attireTarget: input.attireTarget || "", attireMe: input.attireMe || "", round: input.round ?? 1,
  });

  const lines: string[] = [];
  lines.push(`【此刻】第 ${input.round ?? 1} 轮 · ${me} 把 ${amount} ${currency}递到${target}面前（${tier.label}：${tier.hint}）。`);
  const att: string[] = [];
  if (input.bondLabel) att.push(`你们的关系：${input.bondLabel}`);
  if (input.persona) att.push(`你的身份/性子：${input.persona}`);
  if (input.tendencyLine) att.push(`你的声望与本性：${input.tendencyLine}`);
  if (att.length) lines.push("【你是谁】" + att.join("｜"));
  if (input.attireTarget) lines.push("【你此刻的样子】" + input.attireTarget);
  if (input.attireMe) lines.push("【递钱的那个人此刻的样子】" + input.attireMe);
  lines.push(
    note
      ? `【对方递钱时说的话】「${note}」`
      : "【对方什么也没说，只是把钱推到你面前。】",
  );
  lines.push("现在写你的回应：先想清楚收不收（accepted），再说话。只输出 JSON。");
  return { system, user: lines.join("\n") };
}

/* ───────────── v3.67.0 · 统一赠送（赠银并入「赠送」动词） ───────────── */

const ITEM_GIFT_TEMPLATE = [
  "你正在扮演「{{target}}」，不是你自己的助手或旁白。这一场只写你自己（{{target}}）的第一人称反应，绝不替{{me}}说话或决定{{me}}的下一步。",
  "必须只输出一个 JSON 对象，不要 markdown 围栏、不要多余文字，字段：",
  '{"npcSay":"你此刻说的话（第一人称，必须非空）","npcBody":"你此刻的动作、神态、身体反应（第三人称写自己，一句）","mood":"你此刻的心情/态度（四到八个字）","accepted":true 或 false,"warmth":-6 到 8 的整数}',
  "规则：",
  "1. accepted 只能是你真的收下（true）或婉拒/推回（false）；不要一边说「不要」一边写 true。",
  "2. 收下还是推回，由你的身份、性格、本性倾向、与对方的关系、这份礼的分量与是不是投你所好共同决定；清高或不需要的人可以推回。",
  "3. 收下不等于倾心：warmth 只记这一下让你对他心软或动容的一点点变化。",
  "4. 对方递东西时说的话要当回事——按你的性子与当下关系接住它，可以打趣、可以拒、可以反将一军。",
  "5. 衣着、姿态、痕迹以给出的处境为准，不许凭空添衣裳、绳索、旁人。",
  "6. 绝不要写出任何模型、回合、数值、系统、提示词之类的词。",
].join("\n");

export interface PresentPromptInput {
  me: string;
  target: string;
  /** 垫在下面的灵石；只送物件时为 0 */
  amount?: number;
  /** 送出的物件名；只送钱时为空 */
  itemName?: string;
  currency: string;
  note?: string;
  persona?: string;
  tendencyLine?: string;
  bondLabel?: string;
  attireTarget?: string;
  attireMe?: string;
  round?: number;
  /** 提示词工坊里玩家改过的模板（赠银与赠物共用这一条） */
  systemOverride?: string;
}

/**
 * 统一赠送这一幕的提示词：对方递来的是物件、灵石，或两样一起，外带一句人话。
 * 收不收、怎么回，由 LLM 扮演的她定；钱货扣减与记录由规则层在收下之后才做。
 */
export function buildPresentPrompt(input: PresentPromptInput): { system: string; user: string } {
  const { me, target, currency } = input;
  const amount = Math.max(0, Math.trunc(Number(input.amount) || 0));
  const itemName = String(input.itemName || "").trim().slice(0, 60);
  const note = String(input.note || "").trim().slice(0, 120);
  const tier = amount > 0
    ? giftTier(amount, 1)
    : { id: "favor" as GiftTierId, label: "一份心意", hint: `一件「${itemName || "随身小物"}」，不算买卖，是一份心意` };
  const override = input.systemOverride?.trim();
  const tpl = override || (amount > 0 ? templateOf("gift_reaction").defaultText : ITEM_GIFT_TEMPLATE);
  let system = fillPromptTemplate(tpl, {
    me, target, amount: String(amount), currency, note,
    tierLabel: tier.label, tierHint: tier.hint,
    persona: input.persona || "", tendencyLine: input.tendencyLine || "", bondLabel: input.bondLabel || "",
    attireTarget: input.attireTarget || "", attireMe: input.attireMe || "", round: input.round ?? 1,
  });
  if (itemName && amount > 0) {
    // 物件和灵石是同一次递出的一整份：规则层按 accepted 一次性收/退，不能让模型演成「只收一样」。
    system += "\n\n【这一份怎么算】对方递来的是「物件和灵石」合成的一份心意：accepted=true 只表示你两样都收下；只要物件或灵石有一样不想收，就写 accepted=false，并说明两样都不收（不要把物件收下、把钱说成先放对方那儿，也不要只收钱退回物件）。";
  }
  const lines: string[] = [];
  const what: string[] = [];
  if (itemName) what.push(`「${itemName}」`);
  if (amount > 0) what.push(`${amount} ${currency}`);
  lines.push(`【此刻】第 ${input.round ?? 1} 轮 · ${me} 把 ${what.join("和") || "一份心意"}递到${target}面前（${tier.label}：${tier.hint}）。`);
  const att: string[] = [];
  if (input.bondLabel) att.push(`你们的关系：${input.bondLabel}`);
  if (input.persona) att.push(`你的身份/性子：${input.persona}`);
  if (input.tendencyLine) att.push(`你的声望与本性：${input.tendencyLine}`);
  if (att.length) lines.push("【你是谁】" + att.join("｜"));
  if (input.attireTarget) lines.push("【你此刻的样子】" + input.attireTarget);
  if (input.attireMe) lines.push("【递东西的那个人此刻的样子】" + input.attireMe);
  lines.push(
    note
      ? `【${me}递过去时说的话】「${note}」`
      : `【${me}什么也没说，只是把${what.join("和") || "心意"}递了过去。】`,
  );
  lines.push("现在写你的回应：先想清楚收不收（accepted），再说话、再做动作。只输出 JSON。");
  return { system, user: lines.join("\n") };
}

/** 送礼反应走模型失败时的保底：钱照收（不吞玩家东西）；件数/金额由调用方决定入账。 */
export function stockPresentReaction(tier: GiftTier, target: string, itemName?: string): GiftReaction {
  const item = String(itemName || "").trim();
  if (item) {
    return {
      npcSay: "这东西……是给我的？难为你还想着。",
      npcBody: `${target}接过「${item}」，在手里看了看，神色缓和了些。`,
      mood: "略有动容",
      accepted: true,
      warmth: 2,
    };
  }
  return stockGiftReaction(tier, target);
}

/** 从模型文本里抠出第一个 JSON 对象（宽容围栏与前后废话） */
function extractJson(raw: string): Record<string, unknown> | null {
  const text = String(raw || "");
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates: string[] = [];
  if (fenced?.[1]) candidates.push(fenced[1]);
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
  for (const c of candidates) {
    try {
      const o = JSON.parse(c.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, "$1"));
      if (o && typeof o === "object") return o as Record<string, unknown>;
    } catch { /* try next */ }
  }
  return null;
}

function clampWarmth(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(GIFT_WARMTH_MIN, Math.min(GIFT_WARMTH_MAX, Math.round(n)));
}

/** 解析模型给的反应；npcSay 为空或 JSON 不合法 → null（调用方走保底） */
export function parseGiftReaction(raw: string): GiftReaction | null {
  const j = extractJson(raw);
  if (!j) return null;
  const npcSay = String(j.npcSay ?? "").trim();
  if (!npcSay) return null;
  const accepted = j.accepted === true || j.accepted === "true";
  const mood = String(j.mood ?? "").trim() || (accepted ? "受宠若惊" : "不为所动");
  const npcBody = String(j.npcBody ?? "").trim() || (accepted ? "指尖在钱上顿了顿，还是收进袖里。" : "她把钱推了回去，没有多看一眼。");
  const rawWarmth = typeof j.warmth === "number" ? j.warmth : Number(j.warmth);
  const warmth = Number.isFinite(rawWarmth) ? clampWarmth(rawWarmth) : accepted ? 2 : 0;
  return { npcSay: npcSay.slice(0, 200), npcBody: npcBody.slice(0, 200), mood: mood.slice(0, 20), accepted, warmth };
}

/** LLM 失败时的保底：仍然收下（不吞玩家的钱也不给空回执），按档位给不同的话 */
export function stockGiftReaction(tier: GiftTier, target: string): GiftReaction {
  const base: Record<GiftTierId, { say: string; body: string; mood: string; warmth: number }> = {
    coin: {
      say: "……这点钱，你也拿得出手？罢了，我收下就是。",
      body: "她瞥了一眼那几枚零钱，挑了下眉，还是伸手拢了过去。",
      mood: "不咸不淡",
      warmth: 0,
    },
    favor: {
      say: "难为你还想着我。这钱我收下了。",
      body: `${target}把钱接过去，指尖在钱上停了一停，神色缓和了些。`,
      mood: "略有动容",
      warmth: 1,
    },
    heavy: {
      say: "这么重的一份礼……你这是要我记得你的好？行，我记下了。",
      body: "她低头看了片刻，才慢慢接了，抬眼时目光比方才认真了几分。",
      mood: "心头微动",
      warmth: 3,
    },
    lavish: {
      say: "……你出手倒是阔绰。这么厚的礼，我若说不动心，你也不信吧。",
      body: "她怔了怔，指腹摩挲着钱袋的边，呼吸轻轻乱了一拍。",
      mood: "被砸得发怔",
      warmth: 5,
    },
  };
  const b = base[tier.id];
  return { npcSay: b.say.slice(0, 200), npcBody: b.body.slice(0, 200), mood: b.mood, accepted: true, warmth: b.warmth };
}

/** 递钱这一幕的一句话（记进 npcEvents） */
export function giftEventLine(
  me: string,
  target: string,
  amount: number,
  currency: string,
  accepted: boolean,
  note?: string,
): string {
  const n = (note || "").trim();
  if (accepted) return `${me}赠${target} ${amount} ${currency}${n ? `（${n}）` : ""}`;
  return `${me}向${target}递出 ${amount} ${currency}${n ? `（${n}）` : ""}，被推了回来`;
}

/** warmth → 一句给玩家看的人话（不露裸分，按区间给档） */
export function warmthLine(warmth: number, accepted: boolean = true): string {
  const n = Number.isFinite(warmth) ? warmth : 0;
  if (!accepted && n > 0) {
    // v3.57.0：嘴上不收、心里却软了——不能一边「略有愠意」一边写「多了些心软」
    if (n >= 6) return "钱她到底没收，可那道心防像是被这一下敲开了一条缝。";
    if (n >= 3) return "她没要你的钱，却把这份心意记下了。";
    return "钱被推了回来，可她看你的眼神没那么硬了。";
  }
  if (n >= 6) return "她的心防像是被这一下敲开了一条缝。";
  if (n >= 3) return "她对你添了几分真切的好感。";
  if (n >= 1) return "她对你多了些心软。";
  if (n === 0) return "这笔钱没有改变她看你的眼光。";
  if (n >= -2) return "她对你多了几分审视。";
  return "这一下反倒让她对你起了戒心。";
}

/** 交易/打赏金额上限的展示用（防止一口气把全副身家推出去时没有确认） */
export function giftAmountWarn(amount: number, balance: number): string | null {
  if (!Number.isFinite(amount) || amount <= 0) return "先填一个数目。";
  if (amount > balance) return `钱不够：你只有 ${balance}，拿不出 ${amount}。`;
  if (balance > 0 && amount >= balance) return "这是你全部的钱——推出去就一文不剩了。";
  return null;
}
