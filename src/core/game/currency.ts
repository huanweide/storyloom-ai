/**
 * 钱囊 · 一界一币 —— 修仙游历里的买卖要有一本靠得住的账。纯函数、无 IO。
 *
 * 世界卡决定这一界认哪种钱：灵石、银两、铜钱……一个世界只设一种主币，
 * 钱包只记「币名 + 文数」。最小单位统称「文」，余额永远是非负整数。
 *
 * 物价分三层算：
 *   1) 锚价表：凡俗吃食便宜，神兵利器昂贵，给模型一个稳定的常识底价；
 *   2) 品级与物价系数：同一类货色，品级越高越贵；一界整体贵贱用宏观系数微调；
 *   3) 生成价缰绳：模型随口报的价夹回锚价的 0.3–3 倍，防止一粒米卖出一座城。
 *
 * 结算不交给模型直接改账本：模型只在文末附一行 MONEY|{...} 当「账房回执」，
 * 由 parseMoneyReceipt 验明，再交 applyMoneyChanges 逐笔过账。只有主角本人的
 * 收支能进钱包；钱不够就整笔拒绝，绝不透支。
 */

/** 单一主货币余额：币名 + 最小单位「文」的非负整数数量 */
export interface MoneyState {
  currency: string;
  amount: number;
}

/** 锚价覆盖的货类：吃食、布衣、兵刃、丹药、书册、劳务与杂项 */
export type PriceKind = "food" | "cloth" | "weapon" | "medicine" | "book" | "service" | "custom";

/** 一档凡品、系数为 1 时的底价（单位：文） */
export const ANCHOR_PRICE: Record<PriceKind, number> = {
  food: 30,
  cloth: 300,
  weapon: 30000,
  medicine: 80,
  book: 200,
  service: 50,
  custom: 100,
};

/** 可识别的币名；越靠前，在世界卡里越优先被认作这一界的主币 */
export const CURRENCY_NAMES: string[] = ["灵石", "银两", "铜钱", "金币", "银子", "金镑"];

/** 单笔模型回执允许报出的收支上限（绝对值） */
const DELTA_LIMIT = 999_999;
/** JS 能精确表示的最大非负整数余额 */
const MAX_AMOUNT = Number.MAX_SAFE_INTEGER;
const MONEY_MARKER = "MONEY|";

/** 只把有限数字或非空数字字符串当成数值；布尔、空白、对象等一律视为非法 */
function numberOf(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** 去掉币名、人名、理由两端的空白；空串与纯空白没有意义 */
function cleanText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * 余额归一：可解析的数值四舍五入到整数，负数与非法值落到 0，
 * 过大数值封顶在 JS 安全整数，避免钱包里出现 1e+21 这类失真的数目。
 */
function normalizeAmount(raw: unknown): number {
  const value = numberOf(raw);
  if (value === null) return 0;
  return Math.min(MAX_AMOUNT, Math.max(0, Math.round(value)));
}

/**
 * 从世界卡 / 设定文本里认主币：按 CURRENCY_NAMES 的顺序逐个找，先命中者优先。
 * 例如同时写了「灵石」与「银两」，认灵石；全无踪迹时回退到修仙界的通用币「灵石」。
 */
export function detectCurrency(text: string): string {
  if (typeof text !== "string") return "灵石";
  for (const name of CURRENCY_NAMES) {
    if (text.includes(name)) return name;
  }
  return "灵石";
}

/**
 * 世界卡「货币与物价」宏观系数：缺省或非法值回退 1；
 * 合法数值夹在 0.5–2.0，保留两位小数。
 * 数字字符串也接受，方便直接吃世界卡里未经类型整理的字段。
 */
export function normalizePriceScale(raw: unknown): number {
  const value = numberOf(raw);
  if (value === null) return 1;
  const clamped = Math.min(2, Math.max(0.5, value));
  return Math.round(clamped * 100) / 100;
}

/**
 * 把老档或模型给的未知钱包整理成标准形状。
 *
 * 没有钱包（undefined / null / 非对象）时，以传入的 currency 为币名、余额为 0；
 * 老档里已有钱包则保留其币名（缺失或空白时才回退），amount 归一到非负整数。
 * 同时兼容把旧版纯数字余额直接放在 raw 里的情形。
 */
export function normalizeWallet(raw: unknown, currency?: string): MoneyState {
  const fallbackCurrency = cleanText(currency) ?? "灵石";

  if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
    const wallet = raw as Record<string, unknown>;
    return {
      currency: cleanText(wallet.currency) ?? fallbackCurrency,
      amount: normalizeAmount(wallet.amount),
    };
  }

  const bareAmount = typeof raw === "number" || typeof raw === "string" ? numberOf(raw) : null;
  return {
    currency: fallbackCurrency,
    amount: bareAmount === null ? 0 : normalizeAmount(bareAmount),
  };
}

/** 品级系数前的归一：缺省、非法值回到 1；合法数值夹在 1–5 品 */
function normalizeTier(tier: number | undefined): number {
  if (typeof tier !== "number" || !Number.isFinite(tier)) return 1;
  return Math.min(5, Math.max(1, tier));
}

/**
 * 某类货色在指定品级、物价系数下的锚价（单位：文）。
 *
 *   锚价 × (1 + 0.5 × (tier - 1)) × 物价系数
 *
 * tier 默认 1，夹在 1–5：每升一品加五成；一次炼到 5 品即三倍底价。
 * 物价系数先走 normalizePriceScale，缺省或非法回退 1；最后四舍五入，最少 1 文。
 */
export function anchorPriceOf(kind: PriceKind, tier: number = 1, scale: number = 1): number {
  const base = ANCHOR_PRICE[kind] ?? ANCHOR_PRICE.custom;
  const tierFactor = 1 + 0.5 * (normalizeTier(tier) - 1);
  const raw = base * tierFactor * normalizePriceScale(scale);
  return Math.max(1, Math.round(raw));
}

/**
 * 给模型生成的物价套缰绳：以 anchorPriceOf 算出的锚价为基准，
 * 只允许落在 0.3–3 倍之间；低于下限抬到下限，高于上限压到上限。
 * NaN、Infinity、非 number 等非法报价直接回退锚价；最终四舍五入取整。
 */
export function clampGeneratedPrice(price: number, kind: PriceKind, tier?: number, scale?: number): number {
  const anchor = anchorPriceOf(kind, tier, scale);
  if (typeof price !== "number" || !Number.isFinite(price)) return anchor;
  const low = anchor * 0.3;
  const high = anchor * 3;
  return Math.max(1, Math.round(Math.min(high, Math.max(low, price))));
}

/** 把余额排成「金额 + 空格 + 单位」；显式给币名就按币名，否则用最小单位「文」 */
export function formatMoney(amount: number, currency?: string): string {
  const unit = cleanText(currency) ?? "文";
  return `${normalizeAmount(amount)} ${unit}`;
}

/** 一笔收支：who 为记账对象，delta 为带符号整数（正入负出），reason 为可读由头 */
export interface MoneyChange {
  who: string;
  delta: number;
  reason?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 从 MONEY| 之后取出一个配平的 JSON 对象文本。
 * 逐字符跟踪字符串与转义，顺便容错同一行里 JSON 前后的闲话或收尾围栏；
 * 只取第一个完整对象，不把尾随废话塞给 JSON.parse。
 */
function extractJsonObject(line: string, markerAt: number): string | null {
  const payload = line.slice(markerAt + MONEY_MARKER.length);
  const start = payload.indexOf("{");
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < payload.length; i++) {
    const ch = payload[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) return payload.slice(start, i + 1);
    }
  }
  return null;
}

/**
 * 从模型文本里找最后一行 `MONEY|{...}`，解析成收支清单。
 *
 * 容错 markdown 代码围栏、空行、CRLF 以及回执前后的废话。
 * 回执必须是对象且带 changes 数组；其中每一项都必须有非空 who、整数 delta
 * （-999999..999999，可为 0）与可选的字符串 reason。任何一处不合格都返回 null，
 * 不做半数入账——账房宁可退回整张回执，也不留半笔糊涂账。
 * 合法的空 changes 返回 []；文本里根本没有回执也返回 null。
 */
export function parseMoneyReceipt(raw: string): MoneyChange[] | null {
  if (typeof raw !== "string" || raw === "") return null;
  const lines = raw.split(/\r\n|\n|\r/);
  let markerLine: string | null = null;
  let markerAt = -1;

  // 自底向上找第一条带 MONEY| 的行，就是模型最后给出的回执。
  for (let i = lines.length - 1; i >= 0; i--) {
    const at = lines[i].lastIndexOf(MONEY_MARKER);
    if (at >= 0) {
      markerLine = lines[i];
      markerAt = at;
      break;
    }
  }
  if (markerLine === null) return null;

  const jsonText = extractJsonObject(markerLine, markerAt);
  if (jsonText === null) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return null;
  }

  if (!isRecord(parsed) || !Array.isArray(parsed.changes)) return null;

  const changes: MoneyChange[] = [];
  for (const item of parsed.changes) {
    if (!isRecord(item)) return null;

    const who = cleanText(item.who);
    if (who === null) return null;

    const delta = item.delta;
    if (
      typeof delta !== "number" ||
      !Number.isInteger(delta) ||
      delta < -DELTA_LIMIT ||
      delta > DELTA_LIMIT
    ) {
      return null;
    }

    let reason: string | undefined;
    if (Object.prototype.hasOwnProperty.call(item, "reason")) {
      if (typeof item.reason !== "string") return null;
      reason = cleanText(item.reason) ?? undefined;
    }

    const change: MoneyChange = { who, delta: delta === 0 ? 0 : delta };
    if (reason !== undefined) change.reason = reason;
    changes.push(change);
  }
  return changes;
}

/**
 * 把一张收支清单逐笔过账到主角的钱包。
 *
 *   · 只有 who === ownerName（默认「主角」）的条目会被考虑；其他人的收支直接忽略，
 *     既不入 accepted 也不入 rejected，钱包不因旁人的买卖变动。
 *   · delta 必须是 JS 安全整数，否则拒绝，why 为「金额必须为整数」。
 *   · 支出超过当前余额时整笔拒绝，why 为「余额不足」；绝不透支，后面的收入照常记。
 *   · 入账后若超过安全整数上限也整笔拒绝（why 为「余额超出上限」），避免余额失真。
 *   · accepted 按原顺序返回，余额每步都是非负整数；原 state 与 changes 不会被修改。
 */
export function applyMoneyChanges(
  state: MoneyState,
  changes: MoneyChange[],
  ownerName: string = "主角",
): {
  next: MoneyState;
  accepted: MoneyChange[];
  rejected: Array<MoneyChange & { why: string }>;
} {
  const currency = cleanText(state?.currency) ?? "灵石";
  let balance = normalizeAmount(state?.amount);
  const accepted: MoneyChange[] = [];
  const rejected: Array<MoneyChange & { why: string }> = [];

  for (const change of Array.isArray(changes) ? changes : []) {
    if (!isRecord(change)) continue;
    if (change.who !== ownerName) continue;

    const delta = change.delta;
    if (typeof delta !== "number" || !Number.isSafeInteger(delta)) {
      rejected.push({ ...change, why: "金额必须为整数" });
      continue;
    }

    if (delta < 0) {
      if (balance < -delta) {
        rejected.push({ ...change, why: "余额不足" });
        continue;
      }
      balance += delta;
    } else {
      if (delta > MAX_AMOUNT - balance) {
        rejected.push({ ...change, why: "余额超出上限" });
        continue;
      }
      balance += delta;
    }

    // 把 JSON 中可能出现的 -0 规范成 0，其余条目保持原样。
    accepted.push(delta === 0 ? { ...change, delta: 0 } : change as MoneyChange);
  }

  return {
    next: { currency, amount: balance },
    accepted,
    rejected,
  };
}
