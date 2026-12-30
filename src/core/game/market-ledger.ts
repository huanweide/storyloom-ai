/**
 * 市道 · 灵石物价与钱财内核（v3.62.0）
 *
 * 三条铁律：
 *  1. 开局锁卷：灵石单币、品级阶梯、类别基准、品相区间、渠道系数、铺风系数、行情上下限与事件表
 *     一经开局写入存档，玩家与 LLM 都不能改。玩家只能挣、花、当、偷、开店。
 *  2. 明面只动一个数：全街统一的行情 H（0.85–1.30，0.05 一档），每旬按公开事件表变一次。
 *     每次成交都有算式 B×H×C×K，买进向上取整、卖出向下取整；同一时点渠道方向永远一致。
 *  3. 暗处只防一种事：玩家财富在数日内暴涨。内置检测（不公开阈值）发现暴涨就把「市面温度」
 *     上调一档（最多三档）：行情 H 跟着抬、新到货的品相系数跟着高、全区域工钱指数同步涨。
 *     它只通过告示里已写明的三件事生效——行情、成色、工钱——从不悄悄改某一件货的价，
 *     也从不直接拿走玩家一文钱。玩家看到的数字始终能用告示上的算式复算。
 */

export type MarketPreset = "bountiful" | "normal" | "tight";

export const MARKET_PRESETS: Record<MarketPreset, { label: string; H: number; desc: string }> = {
  bountiful: { label: "丰岁清平", H: 0.9, desc: "物贱钱经花，手头宽裕些" },
  normal: { label: "平世常市", H: 1.0, desc: "基准世道，验收按这一档" },
  tight: { label: "紧市荒年", H: 1.15, desc: "物贵钱紧，开局面更硬" },
};

export type Grade = "mortal" | "low" | "mid" | "high" | "peak" | "immortal";

export const GRADES: Array<{ id: Grade; label: string; mult: number }> = [
  { id: "mortal", label: "凡品", mult: 0.25 },
  { id: "low", label: "下品", mult: 1 },
  { id: "mid", label: "中品", mult: 4 },
  { id: "high", label: "上品", mult: 16 },
  { id: "peak", label: "极品", mult: 64 },
  { id: "immortal", label: "仙品", mult: 256 },
];

export function gradeMult(grade: Grade): number {
  return GRADES.find((g) => g.id === grade)?.mult ?? 1;
}

export function gradeLabel(grade: Grade): string {
  return GRADES.find((g) => g.id === grade)?.label ?? "下品";
}

/** 各类别「下品 · 标准品相」的基准价 A（灵石）。仙品只作名义上限，寻常货架不进不售。 */
export type ItemCategory = "herb" | "pill" | "talisman" | "weapon" | "robe" | "manual";

export const CATEGORY_BASE: Record<ItemCategory, { label: string; unit: string; A: number }> = {
  herb: { label: "灵材·药草", unit: "份", A: 8 },
  pill: { label: "丹药", unit: "枚", A: 12 },
  talisman: { label: "符箓", unit: "张", A: 16 },
  weapon: { label: "法器·兵刃", unit: "件", A: 200 },
  robe: { label: "法衣·护具", unit: "件", A: 160 },
  manual: { label: "功法玉简·丹方", unit: "门", A: 120 },
};

/** 品相系数 T 的硬边界：同阶内可差，但不能越到上一阶。 */
export const QUALITY_MIN = 0.6;
export const QUALITY_MAX = 2.4;

export function clampQuality(t: number): number {
  if (!Number.isFinite(t)) return 1;
  return Math.min(QUALITY_MAX, Math.max(QUALITY_MIN, t));
}

/** 固有底价 B = round(A × G × T)。写入物品卡后不再变。 */
export function itemBaseValue(category: ItemCategory, grade: Grade, quality = 1): number {
  const A = CATEGORY_BASE[category]?.A ?? 1;
  return Math.max(1, Math.round(A * gradeMult(grade) * clampQuality(quality)));
}

/** 渠道系数。买进（玩家掏钱）只有 retail / wholesale 两种；其余是系统付给玩家。 */
export const CHANNEL_RATE = {
  retail: 1.0,
  recycle: 0.5,
  pawnAlive: 0.35,
  pawnDead: 0.4,
  fence: 0.3,
  wholesale: 0.6,
  shopRetail: 1.0,
} as const;

export type ChannelId = keyof typeof CHANNEL_RATE;

export const CHANNEL_LABEL: Record<ChannelId, string> = {
  retail: "坊市零售（你买）",
  recycle: "本行回收（你卖干净货）",
  pawnAlive: "当铺活当（拿现，可赎）",
  pawnDead: "当铺死当（断卖）",
  fence: "黑市销赃（只收赃物）",
  wholesale: "自家铺进货（批发）",
  shopRetail: "自家铺零售（客付）",
};

/** 玩家付钱的渠道（向上取整）；其余渠道是系统付给玩家（向下取整）。 */
export const PAY_CHANNELS: ChannelId[] = ["retail", "wholesale"];

export type ShopStyle = "thrift" | "fair" | "sharp";

export const SHOP_STYLES: Record<ShopStyle, { label: string; K: number }> = {
  thrift: { label: "薄利", K: 0.95 },
  fair: { label: "公道", K: 1 },
  sharp: { label: "精明", K: 1.08 },
};

export const H_MIN = 0.85;
export const H_MAX = 1.3;

/** 事件表公开：上旬世道 → 对 H 的修正。只认表里的键，其它一律忽略。 */
export const EVENT_RULES: Record<string, { label: string; delta: number }> = {
  "大熟": { label: "大熟、商路畅通、灵矿丰出", delta: -0.1 },
  "小丰": { label: "小丰、节庆余货充足", delta: -0.05 },
  "太平": { label: "太平常用", delta: 0 },
  "小灾": { label: "小灾、道路不畅、连日雨雪", delta: 0.05 },
  "大灾": { label: "大灾、歉收、妖潮临城", delta: 0.1 },
  "兵祸": { label: "兵祸、封城、商队断绝", delta: 0.15 },
};

/** 旬长（游戏日） */
export const XUN_DAYS = 10;
/** 破境物：单列稀缺阶梯，不走普通丹药表。B0 为平世基准价。 */
export const BREAKTHROUGH_ITEMS: Array<{ id: string; name: string; B0: number; note: string }> = [
  { id: "foundation", name: "筑基丹", B0: 1200, note: "练气→筑基；大药铺常缺，每旬至多 1–2 枚" },
  { id: "core", name: "结金丹", B0: 8000, note: "筑基→结丹；基本不摆架，只寄售、预定、拍卖" },
  { id: "infant", name: "化婴果", B0: 40000, note: "结丹→元婴；有价无市，只走秘境／大势力交换" },
];

export type MarketState = {
  started: boolean;
  preset: MarketPreset;
  /** 公开行情 */
  H: number;
  /** 暗处市面温度 0–3（不公开给玩家的字段名由接口层收起来） */
  level: number;
  lastTickDay: number;
  /** 暗处检测的财富锚点 */
  anchorWealth: number | null;
  anchorDay: number | null;
  lastEvents: string[];
  bulletin: string[];
};

export function clampH(h: number): number {
  if (!Number.isFinite(h)) return 1;
  return Math.min(H_MAX, Math.max(H_MIN, Math.round(h * 20) / 20));
}

export function createMarketState(preset: MarketPreset = "normal"): MarketState {
  const p = MARKET_PRESETS[preset] ? preset : "normal";
  return { started: false, preset: p, H: MARKET_PRESETS[p].H, level: 0, lastTickDay: 0, anchorWealth: null, anchorDay: null, lastEvents: [], bulletin: [] };
}

/** 开局选年景：只在还没开市时生效；开市后换年景无效（返回原 state）。 */
export function startMarket(state: MarketState, preset: MarketPreset): MarketState {
  if (state.started) return state;
  const p = MARKET_PRESETS[preset] ? preset : "normal";
  return { ...state, started: true, preset: p, H: MARKET_PRESETS[p].H, level: 0, bulletin: [`开市：${MARKET_PRESETS[p].label}，行情 ×${MARKET_PRESETS[p].H.toFixed(2)}`] };
}

/** 任意来源归一；认不出的字段一律回默认，老档没有 market 就是未开市。 */
export function normalizeMarketState(raw: unknown): MarketState {
  if (!raw || typeof raw !== "object") return createMarketState();
  const o = raw as Record<string, unknown>;
  const preset = (Object.keys(MARKET_PRESETS).includes(String(o.preset)) ? String(o.preset) : "normal") as MarketPreset;
  const base = createMarketState(preset);
  const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);
  return {
    started: !!o.started,
    preset,
    H: clampH(num(o.H, base.H)),
    level: Math.min(3, Math.max(0, Math.trunc(num(o.level, 0)))),
    lastTickDay: Math.max(0, Math.trunc(num(o.lastTickDay, 0))),
    anchorWealth: o.anchorWealth === null || o.anchorWealth === undefined ? null : Math.max(0, Math.trunc(num(o.anchorWealth, 0))),
    anchorDay: o.anchorDay === null || o.anchorDay === undefined ? null : Math.max(0, Math.trunc(num(o.anchorDay, 0))),
    lastEvents: Array.isArray(o.lastEvents) ? o.lastEvents.map(String).filter((e) => e in EVENT_RULES).slice(-6) : [],
    bulletin: Array.isArray(o.bulletin) ? o.bulletin.map(String).slice(-6) : [],
  };
}

/** 一行报价：买进向上取整，卖出向下取整。 */
export function quoteFor(base: number, H: number, channel: ChannelId, styleK = 1): number {
  const b = Math.max(0, Number(base) || 0);
  const raw = b * clampH(H) * CHANNEL_RATE[channel] * (Number.isFinite(styleK) ? styleK : 1);
  const n = PAY_CHANNELS.includes(channel) ? Math.ceil(raw) : Math.floor(raw);
  return Math.max(1, n);
}

export type QuoteRow = {
  channel: ChannelId;
  label: string;
  rate: number;
  price: number;
  note: string;
};

const CHANNEL_NOTES: Record<ChannelId, string> = {
  retail: "干净正货、明码标价、限库存",
  recycle: "本行认的类别、清白自有货，即刻到账",
  pawnAlive: "三旬内可赎，赎金＝当金＋一成利",
  pawnDead: "当场断卖，不能赎回",
  fence: "只收带赃物标记的货，不问来路",
  wholesale: "自家铺后屋进货（清白正货）",
  shopRetail: "自家铺前堂成交价，系统挂价，玩家不能改",
};

/** 同一时点、同一件货在各渠道的完整报价表。 */
export function quoteAll(base: number, H: number, styleK = 1): QuoteRow[] {
  return (Object.keys(CHANNEL_RATE) as ChannelId[]).map((channel) => ({
    channel,
    label: CHANNEL_LABEL[channel],
    rate: CHANNEL_RATE[channel],
    price: quoteFor(base, H, channel, channel === "fence" ? 1 : styleK),
    note: CHANNEL_NOTES[channel],
  }));
}

/** 活当：当金与赎金（当票锁定，不随之后行情变）。 */
export function pawnTicket(base: number, H: number, styleK = 1): { loan: number; fee: number; redeem: number } {
  const loan = quoteFor(base, H, "pawnAlive", styleK);
  const fee = Math.max(1, Math.ceil(loan * 0.1));
  return { loan, fee, redeem: loan + fee };
}

export function breakthroughPrice(B0: number, H: number): number {
  return Math.ceil(B0 * clampH(H));
}

/* ───────────────────────── 暗处：财富暴涨检测与市面温度 ───────────────────────── */

/** 不公开的阈值（只写在这里，不进玩家告示、不进提示词）。 */
export const SURGE_WINDOW_DAYS = 3;
export const SURGE_RATIO = 2.2;
export const SURGE_MIN_GAIN = 400;
export const SURGE_HARD_RATIO = 4;
export const SURGE_LEVEL_MAX = 3;

export type MarketTickInput = {
  day: number;
  wallet: number;
  /** 名下可流通财物的参考价合计（按牌价折算，不含赃物） */
  holdingsValue?: number;
  events?: string[];
};

export type MarketTickResult = {
  state: MarketState;
  changed: boolean;
  /** 给玩家看的市面消息（不含「检测」「隐藏」之类字眼） */
  notes: string[];
  HBefore: number;
  HAfter: number;
  /** 本次是否触发了市面升温（内部字段，接口不直接展示） */
  bloomed: boolean;
};

/** 名下可流通财物参考值：只认物品自带的 price / value / spiritStones 数字，不猜价。 */
export function holdingsValueOf(items: unknown): number {
  if (!Array.isArray(items)) return 0;
  let sum = 0;
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const o = it as Record<string, unknown>;
    const raw = Number(o.price ?? o.value ?? o.spiritStones);
    const unit = Number.isFinite(raw) ? raw : 0;
    const qraw = Number(o.qty ?? o.count ?? 1);
    const qty = Math.max(1, Math.trunc(Number.isFinite(qraw) ? qraw : 1));
    if (unit > 0) sum += unit * qty;
  }
  return Math.round(sum);
}

/** 用当日行情重估一件「物」的流通价：正规零售价。 */
export function itemRetailValue(category: ItemCategory, grade: Grade, quality: number, H: number): number {
  return quoteFor(itemBaseValue(category, grade, quality), H, "retail");
}

export type SurgeCheck = { surged: boolean; ratio: number; gain: number };

/** 纯函数：给定锚点财富与眼下财富，判断是否越过暴涨限度。 */
export function detectWealthSurge(anchorWealth: number | null, anchorDay: number | null, day: number, wealth: number): SurgeCheck {
  if (anchorWealth === null || anchorDay === null) return { surged: false, ratio: 1, gain: 0 };
  const gain = wealth - anchorWealth;
  const ratio = anchorWealth > 0 ? wealth / anchorWealth : wealth > 0 ? Infinity : 1;
  const days = day - anchorDay;
  if (days < 0) return { surged: false, ratio: 1, gain: 0 };
  const fast = days <= SURGE_WINDOW_DAYS && gain >= SURGE_MIN_GAIN && ratio >= SURGE_RATIO;
  const hard = gain >= SURGE_MIN_GAIN * 2 && ratio >= SURGE_HARD_RATIO;
  return { surged: fast || hard, ratio, gain };
}

/**
 * 每轮/每日调用：① 满一旬则按事件表更新 H；② 检测财富暴涨，若越过限度就把市面温度 +1
 *    （同时把 H 抬高 0.05、工钱指数与新品品相跟着抬），并重置财富锚点。
 * 它永远不修改玩家余额，也不单独改某一物品的价。
 */
export function tickMarket(state: MarketState, input: MarketTickInput): MarketTickResult {
  if (!state.started) return { state, changed: false, notes: [], HBefore: state.H, HAfter: state.H, bloomed: false };
  const day = Math.max(0, Math.trunc(input.day || 0));
  const wealth = Math.max(0, Math.round((Number(input.wallet) || 0) + (Number(input.holdingsValue) || 0)));
  let H = state.H;
  let level = state.level;
  let lastTickDay = state.lastTickDay;
  let anchorWealth = state.anchorWealth;
  let anchorDay = state.anchorDay;
  const notes: string[] = [];
  let bloomed = false;

  const newXun = state.lastTickDay === 0 || day - state.lastTickDay >= XUN_DAYS;
  if (newXun && day > state.lastTickDay) {
    const evs = (input.events || []).filter((e) => e in EVENT_RULES).slice(0, 4);
    const delta = evs.reduce((s, e) => s + EVENT_RULES[e].delta, 0);
    if (evs.length) {
      H = clampH(H + delta);
      notes.push(`本旬世道：${evs.map((e) => EVENT_RULES[e].label).join("；")}`);
    } else if (state.lastTickDay > 0) {
      notes.push("本旬风平浪静，行情未动。");
    }
    lastTickDay = day;
    if (!evs.length) H = clampH(H);
  }

  // 财富锚点丢失（老档）或换了一个更早的日子：重新记账，不追溯。
  if (anchorWealth === null || anchorDay === null || day < anchorDay) {
    anchorWealth = wealth;
    anchorDay = day;
  } else {
    const chk = detectWealthSurge(anchorWealth, anchorDay, day, wealth);
    if (chk.surged) {
      bloomed = true;
      if (level < SURGE_LEVEL_MAX) {
        level += 1;
        // 行情跟抬一档（仍在告示写明的 0.85–1.30 内）；工钱与品相由 level 推导，不需要另改价。
        H = clampH(H + 0.05);
        notes.push("街面忽然热闹起来：行市抬头，新到的货成色更好，各处雇工开的工钱也跟着涨了。");
      } else {
        notes.push("街面依旧热络，行市已经涨到顶，掌柜们都在挑客人了。");
      }
      anchorWealth = wealth;
      anchorDay = day;
    }
  }

  const next: MarketState = { ...state, H, level, lastTickDay, anchorWealth, anchorDay, lastEvents: (input.events || []).filter((e) => e in EVENT_RULES), bulletin: notes.length ? notes.slice(-6) : state.bulletin };
  const changed = next.H !== state.H || next.level !== state.level || next.lastTickDay !== state.lastTickDay;
  return { state: next, changed, notes, HBefore: state.H, HAfter: next.H, bloomed };
}

/* ───────────────────────── 工资与品相：跟着市面温度一起动 ───────────────────────── */

export const WAGE_BASES: Array<{ id: string; label: string; monthly: number }> = [
  { id: "hand", label: "外门杂役／药铺伙计", monthly: 200 },
  { id: "guard", label: "城内巡守", monthly: 280 },
  { id: "scribe", label: "熟练符师／炼丹助手", monthly: 280 },
  { id: "keeper", label: "小铺掌柜（扣租税前的月毛收）", monthly: 360 },
];

/** 工钱指数：行情 × 市面温度加成（每档 +12%）。全区域一视同仁，不是玩家专属。 */
export function wageIndex(state: Pick<MarketState, "H" | "level">): number {
  return Math.round(clampH(state.H) * (1 + 0.12 * Math.min(3, Math.max(0, state.level))) * 100) / 100;
}

export function monthlyWage(base: number, state: Pick<MarketState, "H" | "level">): number {
  return Math.round((base * wageIndex(state)) / 5) * 5;
}

export function dailyWage(base: number, state: Pick<MarketState, "H" | "level">): number {
  return Math.max(1, Math.round((base * wageIndex(state)) / 30));
}

/** 新到货品的品相系数：市面越热，货越好（同价档里给你更好的品相，而不是白送）。roll ∈ [0,1]。 */
export function rollItemQuality(state: Pick<MarketState, "level">, roll = 0.5): number {
  const r = Math.min(1, Math.max(0, roll));
  const lvl = Math.min(3, Math.max(0, state.level));
  const t = 0.85 + 0.28 * lvl + (r - 0.5) * 0.5;
  return Math.round(clampQuality(t) * 100) / 100;
}

/* ───────────────────────── 给玩家与提示词的文本 ───────────────────────── */

export const OPENING_PURSE = 120;

/** 开市告示：开局直接给玩家看。每一句都能在后来的回执里对上。 */
export function buildingNotice(preset: MarketPreset = "normal"): string[] {
  const p = MARKET_PRESETS[preset] || MARKET_PRESETS.normal;
  return [
    `【灵石市道 · 开市告示】今日年景：${p.label}（行情 ×${p.H.toFixed(2)}）`,
    "一、钱：全街只用灵石，按枚整数算。新入世盘缠 120 灵石。",
    "二、锚：一碗粗粮灵米粥或两个杂粮饼 1 灵石；一餐普通灵谷饭 2 灵石；大通铺一晚 1 灵石，单间一晚 4 灵石。",
    "　 杂役、药铺伙计月俸约 180–220 灵石；城内巡守、熟练符师约 240–320 灵石；出城猎妖十日净收约 100–240 灵石，但会受伤，也可能白跑。带聚灵阵的独院月租约 90 灵石。",
    "三、品级：凡品、下品、中品、上品、极品，每升一品约贵四倍；仙品不是寻常货架上的东西，有价无市。同一品里工艺、品相好些的贵些，最多差两倍多。",
    "四、市价：你买 = 底价 × 今日行情 × 渠道 × 铺风（向上取整）；卖得 = 同一算式向下取整。每次回执都写清算式。",
    "五、行情：每旬（十日）开市时变一次，只看坊市告示上的世道事件，在跌一成半到涨三成之间。若街面灵石忽然多起来，行市、新货成色与各处雇工的工钱会一起抬头——这是市面热了，不是谁改了你的价。谁也不能花钱改行情。",
    "六、渠道（同一天、同一件干净货、公道铺）：你买全价；卖回本行约五成；当铺活当拿约三成五（三旬内可赎，赎金多一成利，逾期绝当）；当铺死当约四成；黑市销赃只收来路不便见光的货，约三成。",
    "七、全街明码实价、不问价、不改价、不打折、不抹零。说「便宜点」换不来便宜，掌柜按自己的性子回你。",
    "八、破境之物另论：筑基丹约 1200 灵石、结金丹约 8000 灵石、化婴果四万灵石起，看谁有、谁急、有没有货；没有就是有价无市。",
  ];
}

export function priceLadderRows(): Array<{ category: string; unit: string; cells: string[] }> {
  return (Object.keys(CATEGORY_BASE) as ItemCategory[]).map((id) => {
    const c = CATEGORY_BASE[id];
    return { category: c.label, unit: c.unit, cells: GRADES.map((g) => String(Math.round(c.A * g.mult))) };
  });
}

/** 给主叙事/掌柜提示词的一段：只读事实，明确禁止改价。 */
export function buildMarketBoard(state: MarketState, wallet: number): string {
  const lines: string[] = [];
  lines.push("## 市道（灵石 · 只读事实）");
  if (!state.started) {
    lines.push("- 尚未开市：开局面板里请玩家选年景（丰岁清平／平世常市／紧市荒年），选定即锁卷。");
    return lines.join("\n");
  }
  lines.push(`- 你的钱囊：${Math.max(0, Math.trunc(wallet))} 灵石。`);
  lines.push(`- 今日行情：×${state.H.toFixed(2)}（${MARKET_PRESETS[state.preset].label}开局；每旬按世道事件变动，仍限 0.85–1.30）。`);
  const wi = wageIndex(state);
  lines.push(`- 工钱指数：${wi.toFixed(2)}——杂役月俸约 ${monthlyWage(200, state)} 灵石，巡守约 ${monthlyWage(280, state)}，铺子掌柜月毛收约 ${monthlyWage(360, state)}。`);
  lines.push(`- 新到货品相：多为 ${rollItemQuality(state, 0.25).toFixed(2)}–${rollItemQuality(state, 0.75).toFixed(2)} 档（市面越热，同价档里成色越好）。`);
  lines.push("- 铁律：牌价 = 底价×行情×渠道×铺风；玩家不能定价、不能砍价、不能设折扣；掌柜按性子可婉拒或岔开，但不得改数、不得承诺赊账。");
  if (state.bulletin.length) lines.push(`- 最近市面消息：${state.bulletin.slice(-3).join(" ")}`);
  return lines.join("\n");
}

// ─────────────────────────────────────────────────────────────
// v3.66.0 · 左转：市道回到幕后
// 玩家不选年景、不看行情倍率、不按「盘点」按钮；年景由世界种子在幕后定下，
// 每旬的起伏与财富暴涨检测由服务端随剧情推进自己跑。玩家只看见街面上的东西：
// 摊货的明码实价、招工短笺、街口闲话。
// ─────────────────────────────────────────────────────────────

/** 幕后年景：由世界种子稳定决定，玩家看不见也改不了。 */
export function hiddenPresetFor(seed: string): MarketPreset {
  let h = 0;
  const s = String(seed || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const r = (h % 100) / 100;
  if (r < 0.28) return "bountiful";
  if (r < 0.82) return "normal";
  return "tight";
}

/** 幕后代开：未开市就按种子定下年景；已经开市的旧存档原样沿用。 */
export function autoOpenMarket(state: MarketState, seed: string): MarketState {
  if (state.started) return state;
  const preset = hiddenPresetFor(seed);
  return startMarket(createMarketState(preset), preset);
}

export type StreetTag = { name: string; unit: string; grade: string; price: number; line: string };
export type StreetJob = { id: string; title: string; pay: number; line: string; intent: string };
export type StreetScene = {
  started: boolean;
  day: number;
  wallet: number;
  currency: string;
  walletLine: string;
  tags: StreetTag[];
  jobs: StreetJob[];
  gossip: string[];
};

const STREET_GOODS: Array<{ name: string; category: ItemCategory; grade: Grade; unit: string }> = [
  { name: "止血草", category: "herb", grade: "mortal", unit: "份" },
  { name: "灵谷米", category: "herb", grade: "low", unit: "份" },
  { name: "回春散", category: "pill", grade: "low", unit: "枚" },
  { name: "聚气丹", category: "pill", grade: "mid", unit: "枚" },
  { name: "青黛符", category: "talisman", grade: "low", unit: "张" },
  { name: "桃木剑", category: "weapon", grade: "mortal", unit: "件" },
  { name: "流云靴", category: "robe", grade: "mortal", unit: "件" },
  { name: "引气诀玉简", category: "manual", grade: "low", unit: "门" },
];

/**
 * 街面玩家视图：只给具体货名、品级、单价和看得见的人话。
 * 不包含 H / 年景 / 工钱指数 / 成色系数 / 市面温度 / 档位 —— 那些是幕后的事。
 */
export function marketStreetScene(
  state: MarketState,
  input: { wallet: number; currency: string; walletLine: string; day: number },
): StreetScene {
  const H = clampH(state.H);
  const sellerLine =
    H <= 0.94 ? "年成好，价松了些。" : H >= 1.07 ? "近来进货不易，就这个数。" : "明码标价，不还价。";
  const tags: StreetTag[] = STREET_GOODS.map((g) => ({
    name: g.name,
    unit: g.unit,
    grade: gradeLabel(g.grade),
    price: quoteFor(itemBaseValue(g.category, g.grade, 1), H, "retail"),
    line: sellerLine,
  }));

  const halfDay = Math.max(1, Math.round(dailyWage(200, state) / 2));
  const oneDay = Math.max(1, dailyWage(200, state));
  const guardDay = Math.max(1, dailyWage(280, state));
  const jobs: StreetJob[] =
    state.level >= 3
      ? []
      : [
          { id: "dock", title: "码头卸灵谷 · 半日", pay: halfDay, line: "城南码头缺两个有力气的，卸完当场结钱。", intent: "我去城南码头问问卸灵谷的短工：怎么算钱、找谁领。" },
          { id: "apothecary", title: "药铺拣药 · 一日", pay: oneDay, line: "回春堂要人把新到的药材分拣上架，管一顿午饭。", intent: "我去回春堂问问拣药的短工，今天还缺不缺人。" },
          { id: "guard_scribe", title: "卫所抄牌 · 一日", pay: guardDay, line: "巡守卫所要人抄一夜符牌，认字的优先。", intent: "我去巡守卫所问问抄符牌的短工，报酬几何、要抄多久。" },
        ];

  const talk =
    H <= 0.94
      ? ["卖米的阿婆说今年年成好，灵谷压了些价。", "街上人多买了几样，米行伙计笑得合不拢嘴。"]
      : H >= 1.07
        ? ["米行门口排起了队，伙计说近日拿货贵。", "巷口有人低声念叨：手头的钱越来越不经花了。"]
        : ["茶摊上有人说，近来的价跟开春差不多。", "布庄伙计在门口晒太阳：这阵子生意不咸不淡。"];
  // 告示里的开市注记带年景名与行情倍率（那是幕后账簿的话），不往街口闲话里送；
  // 只把真正会发生的事（街面忽然热闹起来／世道消息）当闲话讲。
  const heard = state.bulletin.filter(
    (n) => !n.includes("开市：") && !n.includes("×") && !n.includes("风平浪静") && !n.includes("涨到顶"),
  );
  const gossip = [...talk, ...heard.slice(-2)];

  return {
    started: state.started,
    day: Math.max(0, Math.trunc(input.day)),
    wallet: input.wallet,
    currency: input.currency,
    walletLine: input.walletLine,
    tags,
    jobs,
    gossip,
  };
}
