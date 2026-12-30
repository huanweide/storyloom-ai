/**
 * 行商街 · NPC 掌柜与他们的铺子（v3.61.0）—— 纯函数、无 IO、无 React。
 *
 * 玩家从「钱囊 · 行商」里推门进街：每位相识的 NPC 守着一间自己的铺子，
 * 同一套题里不同的掌柜卖不同的货、喊不同的价、用各自的性子待客。
 *
 * 这一层的边界：
 *   · 掌柜、铺名、招牌、货架、余货、折后价全部由「姓名 + 轮次 + 物价系数 + 小账本」现算，
 *     不把整张货架塞进存档；账本只记往来（聊过几回、买过多少、应过什么价、上回说了什么）。
 *   · 钱只走 economy 的 applyMoneyChanges（在路由里过账）；这里只算价与结果。
 *   · 没有 LLM 也能玩：提示词与保底台词都在这里，模型只是把同一事实演得更有个人味。
 */
import type { MerchantShopMemory } from "./economy";

export type MerchantTheme = "herb" | "food" | "cloth" | "arms" | "adorn" | "tea" | "curio" | "books";

export interface MerchantGoodDef {
  name: string;
  kind: string;
  /** 未乘物价系数与掌柜加价的基价 */
  base: number;
  note: string;
  unit: string;
}

export interface MerchantGoodView {
  name: string;
  kind: string;
  note: string;
  unit: string;
  /** 眼下实价（含掌柜应下的折扣） */
  price: number;
  /** 有折扣时才给：让价前的标价 */
  listPrice?: number;
  stock: number;
  baseStock: number;
}

export interface MerchantDeal {
  factor: number;
  untilRound: number;
}

export interface MerchantShopView {
  id: string;
  keeper: string;
  keeperTitle: string;
  shopName: string;
  theme: MerchantTheme;
  themeLabel: string;
  glyph: string;
  tagline: string;
  greeting: string;
  /** 上回离开时掌柜说的最后一句话 */
  lastLine: string;
  bondLabel: string;
  bondScore: number;
  stranger: boolean;
  regular: boolean;
  /** 本轮是否已经同这位掌柜讲过价（一轮只应一次） */
  haggled: boolean;
  goods: MerchantGoodView[];
  deal: MerchantDeal | null;
  talks: number;
  boughtTotal: number;
  boughtToday: number;
  spentTotal: number;
}

export interface MerchantCandidate {
  name: string;
  title?: string;
  /** 可读的关系口径：道侣 / 相识 / 熟稔 …（没有就留空） */
  label?: string;
  score?: number;
  affinity?: number;
}

export interface MerchantReaction {
  npcSay: string;
  npcBody: string;
  mood: string;
}

interface ThemeDef {
  label: string;
  glyph: string;
  names: string[];
  taglines: string[];
  greetings: string[];
  talk: string[];
  goods: MerchantGoodDef[];
}

/** 行商街上最多摆几间铺子（多了街就挤，先把这几位掌柜的性子写足） */
export const MERCHANT_MAX_SHOPS = 6;
/** 掌柜的加价：基价 × 物价系数 × 1.6（一界贵贱与铺子门面都算进去了） */
export const MERCHANT_MARKUP = 1.6;
/** 聊/买带来的熟客门槛 */
export const MERCHANT_REGULAR_AT = 3;

const THEMES: Record<MerchantTheme, ThemeDef> = {
  herb: {
    label: "药铺", glyph: "药",
    names: ["回春堂", "百草庐", "青囊药铺"],
    taglines: [
      "半开的药屉一排排，苦香里混着一丝蜜甜。",
      "新采的草药还带着山雾，掌柜在柜台后慢慢碾药。",
      "小秤、铜臼、包药的黄纸，都摆得整整齐齐。",
    ],
    greetings: ["客官随意看，柜上的药都是今年新晒的，不掺陈货。", "进来坐——是抓药，还是问个方子？"],
    talk: [
      "客官气色看着还行，就是眼底带点倦——夜里别熬太迟。",
      "这年头肯认认真真抓药的人少了，你是识货的。",
      "药这东西不比旁的，急不得，也贪不得便宜。",
    ],
    goods: [
      { name: "止血草", kind: "药材", base: 12, note: "金疮止血，山民常备", unit: "把" },
      { name: "凝露草", kind: "药材", base: 18, note: "晨露未散时采下，清火润肺", unit: "把" },
      { name: "茯苓片", kind: "药材", base: 16, note: "切得薄如纸，安神健脾", unit: "包" },
      { name: "清心莲", kind: "药材", base: 24, note: "苦中回甘，最宜心烦气躁时", unit: "朵" },
      { name: "陈皮", kind: "药材", base: 10, note: "陈了三年的老皮，理气", unit: "包" },
      { name: "人参须", kind: "药材", base: 45, note: "须细而韧，吊得住一口气", unit: "钱" },
    ],
  },
  food: {
    label: "食肆", glyph: "食",
    names: ["十里香", "灶下春", "巷口小灶"],
    taglines: [
      "蒸笼一掀，白汽裹着面香扑了满脸。",
      "油锅滋滋作响，案板上还撒着新切的葱花。",
      "几张矮桌擦得发亮，长凳上留着日头晒过的暖意。",
    ],
    greetings: ["来啦？刚出锅的，趁热尝尝！", "客官里边坐——甜的咸的都有，先看看吃点什么。"],
    talk: [
      "人是铁饭是钢，天大的事也得先吃饱了再说。",
      "我这手艺不敢说顶好，可吃过的人没有不回头的。",
      "瞧你走得急，带两张饼路上垫垫？",
    ],
    goods: [
      { name: "粗面饼", kind: "干粮", base: 3, note: "烤得焦黄，实在管饱", unit: "张" },
      { name: "芝麻烧饼", kind: "干粮", base: 5, note: "层层起酥，芝麻簌簌落", unit: "个" },
      { name: "酱肉干", kind: "干粮", base: 9, note: "咸香有嚼劲，行路人的好搭子", unit: "包" },
      { name: "桂花糕", kind: "干粮", base: 6, note: "软糯清甜，带一缕秋桂香", unit: "块" },
      { name: "灵谷米", kind: "干粮", base: 8, note: "颗粒饱满，煮粥最养人", unit: "升" },
      { name: "山楂糕", kind: "干粮", base: 7, note: "酸里透甜，解腻开胃", unit: "条" },
    ],
  },
  cloth: {
    label: "布庄", glyph: "布",
    names: ["云裳布庄", "素锦坊", "织霞轩"],
    taglines: [
      "一匹匹布从架上垂下来，像把四时的颜色都裁了一段。",
      "尺子、剪子、粉线团搁在案头，空气里是新布的浆香。",
      "日光穿过细纱，在地上落了一层温柔的白。",
    ],
    greetings: ["慢慢看，料子摸过才知好坏。", "是给自己裁，还是送人？说个用途，我替你挑。"],
    talk: [
      "这块料子衬你。不是我夸口，穿出去回头率低不了。",
      "做衣裳啊，三分靠料，七分靠裁。",
      "新到的月白细纱就剩这些了，识货的来得都早。",
    ],
    goods: [
      { name: "粗麻布", kind: "布匹", base: 8, note: "结实耐造，寻常人家首选", unit: "匹" },
      { name: "青棉布", kind: "布匹", base: 12, note: "染得匀净，贴肤柔软", unit: "匹" },
      { name: "素绫", kind: "布匹", base: 24, note: "素净如水，裁裙裁衫都相宜", unit: "匹" },
      { name: "月白细纱", kind: "布匹", base: 28, note: "薄而透气，月光似的白", unit: "匹" },
      { name: "靛蓝染布", kind: "布匹", base: 15, note: "蓝得沉静，越洗越有味道", unit: "匹" },
      { name: "云纹锦", kind: "布匹", base: 42, note: "暗纹如云，压得住贵气", unit: "匹" },
    ],
  },
  arms: {
    label: "兵刃", glyph: "兵",
    names: ["青石剑铺", "精铁庐", "听锋阁"],
    taglines: [
      "墙上的刀剑排成一线，刃口映着门外天光。",
      "炉火虽歇，屋里还留着淬火之后的铁腥气。",
      "剑架、皮鞘与磨刀石，件件都带着被手摩挲过的光。",
    ],
    greetings: ["看货可以上手，别空挥。", "兵器不欺人——你待它几分，它上阵就还你几分。"],
    talk: [
      "好兵刃不在花哨，在于趁手。",
      "瞧你虎口这层茧，是用过家伙的人。",
      "我这儿的物件都有来历，你问，我便讲。",
    ],
    goods: [
      { name: "精铁匕首", kind: "兵刃", base: 30, note: "短而利，藏袖不显", unit: "把" },
      { name: "桃木剑", kind: "兵刃", base: 28, note: "木纹里带着一点清气", unit: "柄" },
      { name: "猎户短弓", kind: "兵刃", base: 55, note: "弓臂韧，拉满时有低鸣", unit: "张" },
      { name: "青钢长剑", kind: "兵刃", base: 75, note: "剑身如秋水，入手微沉", unit: "柄" },
      { name: "柳叶飞刀", kind: "兵刃", base: 40, note: "薄如柳叶，出手无声", unit: "囊" },
      { name: "铁头长枪", kind: "兵刃", base: 90, note: "枪头淬火，寻常兵刃碰不得", unit: "杆" },
    ],
  },
  adorn: {
    label: "首饰", glyph: "饰",
    names: ["琳琅阁", "点翠斋", "拾光小铺"],
    taglines: [
      "绒布上摆着簪、钗、镯、佩，烛火一照，满室细碎的光。",
      "小铜镜映着珠光，空气里有淡淡的脂粉香。",
      "每一件都被仔细擦过，摆在最衬它的位置。",
    ],
    greetings: ["随便戴，不买也无妨——好看的东西就该多看看。", "是给自己添妆，还是挑件送人？"],
    talk: [
      "首饰这东西，贵不贵在其次，合不合适最要紧。",
      "你眼光不差，一眼就挑中了最衬肤色那件。",
      "来我这儿的人，多半不是缺首饰，是缺个高兴。",
    ],
    goods: [
      { name: "桃木簪", kind: "饰品", base: 15, note: "雕作小花，素日可簪", unit: "支" },
      { name: "银丁香", kind: "饰品", base: 22, note: "小巧一对，走路轻响", unit: "对" },
      { name: "青玉镯", kind: "饰品", base: 48, note: "玉色温润，衬腕子白", unit: "只" },
      { name: "白玉佩", kind: "饰品", base: 70, note: "质细无裂，系腰间压得住场", unit: "枚" },
      { name: "银流苏簪", kind: "饰品", base: 55, note: "流苏垂鬓，一转头就晃", unit: "支" },
      { name: "朱砂手串", kind: "饰品", base: 32, note: "红得醒目，取个安神的意思", unit: "串" },
    ],
  },
  tea: {
    label: "茶寮", glyph: "茶",
    names: ["清风茶寮", "半日闲", "老槐树茶摊"],
    taglines: [
      "长嘴铜壶坐在红泥小炉上，水汽咕嘟咕嘟顶着壶盖。",
      "竹桌竹椅，粗瓷碗里浮着几片舒展的茶叶。",
      "檐下挂着块旧布招，一个大大的「茶」字被风吹得轻轻晃。",
    ],
    greetings: ["坐，茶刚沏上。", "走累了吧？先喝碗粗茶润润喉。"],
    talk: [
      "茶要趁热，话要趁兴。",
      "这条街上谁家进了什么货、谁家掌柜什么脾气，我多少都听说些。",
      "甜茶苦茶我都卖，就看你今日想尝哪一味。",
    ],
    goods: [
      { name: "大碗茶", kind: "干粮", base: 4, note: "粗瓷碗装，解渴最实在", unit: "碗" },
      { name: "雨前茶", kind: "干粮", base: 12, note: "芽尖带露，回甘绵长", unit: "包" },
      { name: "桂花酿", kind: "干粮", base: 18, note: "小坛封泥，甜香里藏着三分酒意", unit: "坛" },
      { name: "陈皮梅", kind: "干粮", base: 6, note: "咸甜生津，配茶正好", unit: "碟" },
      { name: "松子糖", kind: "干粮", base: 8, note: "一口酥甜，松子香足", unit: "包" },
      { name: "云片糕", kind: "干粮", base: 10, note: "薄如云片，入口即化", unit: "盒" },
    ],
  },
  curio: {
    label: "杂货", glyph: "杂",
    names: ["万事屋", "百宝杂货铺", "旧物铺子"],
    taglines: [
      "从房梁垂下的篮到柜台角落的匣，什么稀奇古怪的都有。",
      "铜器、竹器、旧书、油纸伞堆得满满当当，偏又乱中有序。",
      "柜台后挂着一排黄铜钥匙，每把开哪只匣子只有掌柜清楚。",
    ],
    greetings: ["要什么慢慢寻，寻不着就问一声。", "本店东西杂，可样样都用得上。"],
    talk: [
      "别小看这些旧物件，到了用得着的时候，比新的还顶事。",
      "我这铺子货最全，缺什么尽管开口。",
      "识货的人少，懂行的更少——你倒有些眼力。",
    ],
    goods: [
      { name: "旧铜镜", kind: "杂货", base: 26, note: "镜背生绿锈，照人倒清楚", unit: "面" },
      { name: "旧罗盘", kind: "杂货", base: 34, note: "指针还灵，准不准看缘分", unit: "只" },
      { name: "铜油灯", kind: "杂货", base: 12, note: "灯罩擦得亮，照亮半间屋", unit: "盏" },
      { name: "火折子", kind: "杂货", base: 4, note: "一吹就着，走夜路必备", unit: "支" },
      { name: "麻绳", kind: "杂货", base: 3, note: "粗麻搓的，结实", unit: "盘" },
      { name: "油纸伞", kind: "杂货", base: 16, note: "桐油刷了三遍，挡得住细雨", unit: "把" },
      { name: "半旧书匣", kind: "杂货", base: 30, note: "不知原主是谁，锁扣倒还完好", unit: "只" },
    ],
  },
  books: {
    label: "书肆", glyph: "书",
    names: ["墨香斋", "听雨书肆", "抄经小筑"],
    taglines: [
      "书架顶到房梁，旧纸与松烟墨的气味沉甸甸地压下来。",
      "书案上摊着半卷未收的残册，朱批还没干透。",
      "线装书一摞摞码着，书脊上的字被翻得发了白。",
    ],
    greetings: ["看书不急着买，翻旧了算我的。", "是寻书，还是淘些孤本残卷？"],
    talk: [
      "书这东西好啊，花几个钱，买回去的是旁人一辈子的见识。",
      "有的书明面上是字，翻开才知道里头藏着别的东西。",
      "这几页残卷我也不知出处，你若有眼力，兴许能认出。",
    ],
    goods: [
      { name: "旧诗集", kind: "书册", base: 18, note: "纸页泛黄，上有前人批注", unit: "册" },
      { name: "手抄剑谱", kind: "书册", base: 36, note: "字迹潦草，招式却画得认真", unit: "册" },
      { name: "名帖拓本", kind: "书册", base: 14, note: "拓得工整，可临可藏", unit: "卷" },
      { name: "山川志", kind: "书册", base: 26, note: "记着不少古地名与旧道", unit: "册" },
      { name: "空白册页", kind: "书册", base: 9, note: "纸白如雪，等你落笔", unit: "本" },
      { name: "松烟墨锭", kind: "书册", base: 12, note: "磨开有清淡松香", unit: "锭" },
    ],
  },
};

export const MERCHANT_THEMES: MerchantTheme[] = ["herb", "food", "cloth", "arms", "adorn", "tea", "curio", "books"];

/** 字符哈希（FNV-1a，无依赖、跨端一致） */
export function merchantHash(s: string): number {
  let h = 0x811c9dc5 >>> 0;
  const src = String(s ?? "");
  for (let i = 0; i < src.length; i += 1) {
    h ^= src.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** 0–1 的稳定小数（同一个名字 + 同一轮永远得到同一个结果） */
export function merchantHash01(s: string): number {
  return merchantHash(s) / 4294967296;
}

/** 主角身旁那些有头有脸、有铺子的人：照着名字与人物卡里的身份认铺子 */
const KEEPER_THEME: Record<string, MerchantTheme> = {
  "顾砚": "arms", "青鸾": "cloth", "花无瑕": "adorn", "厉无殇": "arms", "周伯": "tea",
  "当铺老头": "curio", "柳记妇人": "herb", "送药人": "herb", "矮胖少年": "food",
  "墨渊": "books", "谢长歌": "books", "扫阁老者": "curio", "老剑主": "arms",
  "周管事": "books", "柳记东家": "herb",
};

const KEEPER_SHOP_NAME: Record<string, string> = {
  "顾砚": "青砚剑斋", "青鸾": "青鸾绣坊", "花无瑕": "无瑕花铺", "厉无殇": "无殇铁铺",
  "周伯": "周伯茶摊", "当铺老头": "当古斋", "柳记妇人": "柳记药铺", "送药人": "柳记小药担",
  "矮胖少年": "矮脚虎零嘴摊", "墨渊": "墨渊书肆", "谢长歌": "长歌旧书肆",
  "扫阁老者": "扫阁旧物铺", "老剑主": "老剑主的兵刃摊", "周管事": "周管事旧档斋",
};

const KEEPER_BONUS: Record<string, number> = {
  "当铺老头": 60, "柳记妇人": 62, "送药人": 52, "周伯": 48, "青鸾": 46, "顾砚": 50,
  "花无瑕": 42, "厉无殇": 40, "矮胖少年": 38, "墨渊": 37, "谢长歌": 32, "扫阁老者": 34,
  "老剑主": 32, "周管事": 31, "柳记东家": 40,
};

/** 从名字/身份里认这间铺子该卖什么：先看已知的人物，再看关键词，最后按名字定一个不变的铺子 */
export function inferMerchantTheme(keeper: string, title?: string): MerchantTheme {
  const name = String(keeper || "").trim();
  if (KEEPER_THEME[name]) return KEEPER_THEME[name];
  const text = `${name} ${String(title || "")}`;
  if (/当铺|当古|朝奉|典当|旧货/.test(text)) return "curio";
  if (/药|丹|医|送药|柳记|本草/.test(text)) return "herb";
  if (/茶|酒馆|茶寮|茶摊/.test(text)) return "tea";
  if (/花|珠|钗|簪|胭脂|香粉/.test(text)) return "adorn";
  if (/剑|刀|兵|铁|枪|弓|武|战/.test(text)) return "arms";
  if (/书|墨|册|诗|画|经|卷/.test(text)) return "books";
  if (/布|衣|纱|绸|裳|绣|裁|锦/.test(text)) return "cloth";
  if (/厨|食|面|饼|糕|零嘴|糖|少年|胖/.test(text)) return "food";
  const h = merchantHash(name);
  return MERCHANT_THEMES[h % MERCHANT_THEMES.length];
}

/** 铺名：认得的人给一块定做的招牌，生名字按主题配后缀（太长就取前两字） */
export function merchantShopName(keeper: string, theme: MerchantTheme): string {
  const name = String(keeper || "").trim() || "无名";
  if (KEEPER_SHOP_NAME[name]) return KEEPER_SHOP_NAME[name];
  const def = THEMES[theme];
  const h = merchantHash(`${name}|${theme}`);
  // 复姓/四字以上的名字，招牌只取前两字，免得木牌挂不下
  const short = name.length <= 3 ? name : name.slice(0, 2);
  if (h % 3 === 0) return `${short}${def.label === "药铺" ? "药庐" : def.label === "食肆" ? "食摊" : def.label === "布庄" ? "布坊" : def.label === "兵刃" ? "兵刃铺" : def.label === "首饰" ? "首饰摊" : def.label === "茶寮" ? "茶摊" : def.label === "杂货" ? "杂货铺" : "书摊"}`;
  return def.names[h % def.names.length];
}

export function merchantTitleOf(keeper: string, sheet?: Record<string, unknown> | null, snapshot?: Record<string, unknown> | null): string {
  const raw = [sheet?.title, sheet?.role, snapshot?.title, snapshot?.identity]
    .map((x) => String(x ?? "").trim())
    .find((x) => x.length > 0);
  return (raw || "掌柜").slice(0, 18);
}

/** 给候选掌柜排个座次：铺子气质 + 是否已在世上露过面 + 交情；再保证一条街上的营生不重样 */
export function merchantPriority(c: MerchantCandidate): number {
  const name = String(c.name || "").trim();
  const title = String(c.title || "");
  const theme = inferMerchantTheme(name, title);
  let p = KEEPER_BONUS[name] || 0;
  if (/掌柜|东家|老板|当铺|柳记|送药/.test(`${name} ${title}`)) p += 14;
  if (/药|丹|茶|布|绣|剑|刀|书|墨|花|杂货/.test(`${name} ${title}`)) p += 6;
  if (/少年|妇人|伯|爷|婆|姑娘|管事/.test(`${name} ${title}`)) p += 4;
  const score = Number(c.score);
  if (Number.isFinite(score)) p += Math.min(14, Math.max(0, score));
  const aff = Number(c.affinity);
  if (Number.isFinite(aff) && aff > 0) p += Math.min(6, aff);
  // 同一个人在不同人物表里重复出现时，主题分不变；这里只加一点点名字本身的稳定扰动
  p += (merchantHash(`${name}|${theme}`) % 100) / 1000;
  return p;
}

/**
 * 从相识的人里挑出这条街上的掌柜：最多 6 间，先把各营生的头牌摆出来，
 * 再按座次补齐——所以不同世界、不同人物表里长出来的街不一样，但有铺子的人总在。
 */
export function pickMerchants(candidates: MerchantCandidate[], max = MERCHANT_MAX_SHOPS): MerchantCandidate[] {
  const seen = new Set<string>();
  const list = candidates
    .filter((c) => {
      const n = String(c?.name || "").trim();
      if (!n || seen.has(n)) return false;
      seen.add(n);
      return true;
    })
    .map((c, idx) => {
      const theme = inferMerchantTheme(c.name, c.title);
      return { c: { ...c, name: String(c.name).trim() }, theme, score: merchantPriority(c), idx };
    })
    .sort((a, b) => b.score - a.score || a.idx - b.idx);

  const picked: typeof list = [];
  const usedThemes = new Set<MerchantTheme>();
  for (const item of list) {
    if (picked.length >= max) break;
    if (usedThemes.has(item.theme)) continue;
    picked.push(item);
    usedThemes.add(item.theme);
  }
  for (const item of list) {
    if (picked.length >= max) break;
    if (picked.some((p) => p.c.name === item.c.name)) continue;
    picked.push(item);
  }
  return picked.sort((a, b) => b.score - a.score || a.idx - b.idx).map((p) => p.c);
}

/** 掌柜的基味招呼语（没有存过 lastLine 时用） */
function greetingOf(theme: MerchantTheme, keeper: string, mem: MerchantShopMemory, round: number, regular: boolean, dealActive: boolean): string {
  if (dealActive) return "刚应下的价还算数，进来挑吧。";
  if (regular) return "熟客来了——柜上给你留着好东西呢。";
  const bought = Number(mem.boughtTotal) || 0;
  if (bought > 0) return "上回的货可还合用？进来坐，新到的也在柜上了。";
  const arr = THEMES[theme].greetings;
  return arr[merchantHash(`${keeper}|hi|${Math.trunc(round) || 1}`) % arr.length];
}

export function buildMerchantShop(c: MerchantCandidate, memory: MerchantShopMemory | undefined, roundRaw: number, priceScaleRaw: number): MerchantShopView {
  const keeper = String(c.name || "").trim();
  const theme = inferMerchantTheme(keeper, c.title);
  const def = THEMES[theme];
  const r = Math.max(1, Math.trunc(Number(roundRaw)) || 1);
  const scale = Number.isFinite(Number(priceScaleRaw)) ? Math.min(2, Math.max(0.5, Number(priceScaleRaw))) : 1;
  const mem: MerchantShopMemory = memory && typeof memory === "object" ? memory : {};
  const title = String(c.title || "").trim() || (theme === "tea" ? "茶摊掌柜" : theme === "herb" ? "药铺掌柜" : def.label + "掌柜");

  // 五样货：每家铺子从自家六样里轮着挑，卖完这一轮下一轮再补
  const pool = def.goods;
  const start = merchantHash(`${keeper}|goods`) % pool.length;
  const picked: MerchantGoodDef[] = [];
  for (let i = 0; i < Math.min(5, pool.length); i += 1) picked.push(pool[(start + i) % pool.length]);

  const dealActive: MerchantDeal | null =
    mem.deal && Number(mem.deal.factor) > 0 && Number(mem.deal.factor) <= 1 && Number(mem.deal.untilRound) >= r
      ? { factor: Math.round(Number(mem.deal.factor) * 100) / 100, untilRound: Math.trunc(Number(mem.deal.untilRound)) }
      : null;
  const boughtMap = mem.roundBought && mem.roundBought.round === r ? mem.roundBought.items || {} : {};

  const goods: MerchantGoodView[] = picked.map((g) => {
    const list = Math.max(1, Math.round(g.base * scale * MERCHANT_MARKUP));
    const price = dealActive ? Math.max(1, Math.round(list * dealActive.factor)) : list;
    const baseStock = 2 + (merchantHash(`${keeper}|${g.name}`) % 4);
    const already = Math.max(0, Math.trunc(Number(boughtMap[g.name]) || 0));
    return {
      name: g.name,
      kind: g.kind,
      note: g.note,
      unit: g.unit,
      price,
      ...(dealActive && price < list ? { listPrice: list } : {}),
      stock: Math.max(0, baseStock - already),
      baseStock,
    };
  });

  const talks = Math.max(0, Math.trunc(Number(mem.talks) || 0));
  const boughtTotal = Math.max(0, Math.trunc(Number(mem.boughtTotal) || 0));
  const spentTotal = Math.max(0, Math.trunc(Number(mem.spentTotal) || 0));
  const boughtToday = goods.reduce((sum, g) => sum + Math.max(0, g.baseStock - g.stock), 0);
  const regular = boughtTotal >= MERCHANT_REGULAR_AT;
  const label = String(c.label || "").trim() || "相识";
  const stranger = label === "未识";
  const tagline = def.taglines[merchantHash(`${keeper}|tag`) % def.taglines.length];

  return {
    id: keeper,
    keeper,
    keeperTitle: title,
    shopName: merchantShopName(keeper, theme),
    theme,
    themeLabel: def.label,
    glyph: def.glyph,
    tagline,
    greeting: greetingOf(theme, keeper, mem, r, regular, !!dealActive),
    lastLine: String(mem.lastLine || ""),
    bondLabel: label,
    bondScore: Number(c.score) || 0,
    stranger,
    regular,
    haggled: mem.lastHaggleRound === r,
    goods,
    deal: dealActive,
    talks,
    boughtTotal,
    boughtToday,
    spentTotal,
  };
}

export function buildMerchantStreet(
  candidates: MerchantCandidate[],
  book: { shops: Record<string, MerchantShopMemory> } | undefined,
  round: number,
  priceScale: number,
): MerchantShopView[] {
  const picked = pickMerchants(candidates);
  return picked.map((c) => buildMerchantShop(c, book?.shops?.[c.name], round, priceScale));
}

/** 货架上的实价（把折扣乘进去，最少 1） */
export function merchantFinalPrice(listPrice: number, deal: MerchantDeal | null | undefined): number {
  const base = Math.max(1, Math.round(Number(listPrice) || 0));
  if (!deal) return base;
  return Math.max(1, Math.round(base * Math.min(1, Math.max(0.05, Number(deal.factor) || 1))));
}

/** 折扣的中文说法：0.8 → 八折，0.9 → 九折；少见的折扣（如 0.75）用「7.5 折」 */
export function merchantDiscountWord(factor: number | null | undefined): string {
  const f = Number(factor);
  if (!Number.isFinite(f) || f >= 1 || f <= 0) return "";
  if (Math.abs(f - 0.8) < 0.001) return "八折";
  if (Math.abs(f - 0.9) < 0.001) return "九折";
  if (Math.abs(f - 0.7) < 0.001) return "七折";
  const n = Math.round(f * 100) / 10;
  return `${n} 折`;
}

export interface HaggleInput {
  keeper: string;
  round: number;
  score?: number;
  affinity?: number;
  talks?: number;
  boughtTotal?: number;
  /** 0–1，留给测试注入；不给就按 掌柜 + 轮次 + 往来 稳定掷 */
  roll?: number;
}

export interface HaggleVerdict {
  granted: boolean;
  /** 成了才有：0.8 / 0.9；没成是 1 */
  factor: number;
  chance: number;
  /** 给掌柜与玩家看的档位：不松口 / 抹零九折 / 让利八折 */
  tier: "no" | "small" | "big";
  roll: number;
}

/**
 * 讲价：看交情、眼缘与是不是熟客。
 * 交情深、买得多的客人一开口，掌柜愿意让到八折；交情浅的也许只肯抹个零头。
 * 一轮只应一次价（在路由层拦）；成了整间铺子让到下一轮，没成也不伤和气。
 */
export function haggleVerdict(input: HaggleInput): HaggleVerdict {
  const keeper = String(input.keeper || "");
  const round = Math.max(1, Math.trunc(Number(input.round)) || 1);
  const score = Math.max(-50, Math.min(100, Number(input.score) || 0));
  const affinity = Number(input.affinity) || 0;
  const talks = Math.max(0, Math.trunc(Number(input.talks) || 0));
  const bought = Math.max(0, Math.trunc(Number(input.boughtTotal) || 0));

  let chance = 0.28;
  // 深交的人（道侣、夫妻、誓约之交）开口，多半是愿意的——不把熟客演成铁公鸡
  if (score >= 40) chance += 0.37;
  else if (score >= 15) chance += 0.20;
  else if (score > 0) chance += 0.06;
  else if (score <= -15) chance -= 0.12;
  if (affinity >= 6) chance += 0.12;
  else if (affinity >= 2) chance += 0.06;
  else if (affinity <= -4) chance -= 0.08;
  chance += Math.min(0.15, talks * 0.04 + bought * 0.03);
  chance = Math.max(0.08, Math.min(0.92, chance));

  // 骰子只看「谁 + 哪一轮」：聊得越多、买得越多，下一次同骰子下注时押中的面越大——
  // 不会出现「多聊两句反而把原本能成的价聊黄了」的怪事。
  const roll = Number.isFinite(Number(input.roll))
    ? Math.min(0.999999, Math.max(0, Number(input.roll)))
    : merchantHash01(`mn-haggle-v1|${keeper}|${round}`);
  const granted = roll < chance;
  const big = score >= 25 || affinity >= 3 || bought >= MERCHANT_REGULAR_AT;
  const factor = granted ? (big ? 0.8 : 0.9) : 1;
  const tier: HaggleVerdict["tier"] = granted ? (big ? "big" : "small") : "no";
  return { granted, factor, chance: Math.round(chance * 1000) / 1000, tier, roll };
}

const BODY_VARIANTS = [
  "指尖在柜面上轻轻一叩，眼神里带着打量与几分了然。",
  "手上的活计顿了顿，侧过脸来，嘴角有一点若有若无的笑。",
  "把袖口往上拢了拢，不紧不慢地抬起眼看过来。",
];

export function stockMerchantTalk(shop: MerchantShopView): MerchantReaction {
  const def = THEMES[shop.theme];
  const salt = shop.talks + merchantHash(shop.keeper);
  const say = def.talk[Math.abs(salt) % def.talk.length];
  const body = BODY_VARIANTS[merchantHash(`${shop.keeper}|body`) % BODY_VARIANTS.length];
  return { npcSay: `「${say}」`, npcBody: body, mood: shop.regular ? "熟稔随意" : "和气待客" };
}

export function stockMerchantHaggle(shop: MerchantShopView, verdict: HaggleVerdict): MerchantReaction {
  const name = shop.keeper;
  if (!verdict.granted) {
    return {
      npcSay: "「小本买卖，利薄得像纸。你要是常来照顾，下回再说不迟。」",
      npcBody: `${name}把头摇了摇，手却把柜台上的茶壶往你这边推了推。`,
      mood: "笑里藏精",
    };
  }
  if (verdict.tier === "big") {
    return {
      npcSay: "「……行，看在你我这份交情上，让你到八折。可别到处声张——过了下一轮，我可不认了。」",
      npcBody: `${name}嘴上抱怨着亏本，手里却已经把算盘珠子拨到一边，眼里分明是笑的。`,
      mood: "无奈偏宠",
    };
  }
  return {
    npcSay: "「罢了罢了，零头给你抹了，九折。下回可得多照顾我几桩生意。」",
    npcBody: `${name}轻轻啧了一声，提笔在价签上划去旧数，写小的那几笔倒很利落。`,
    mood: "半推半就",
  };
}

export function stockMerchantBuy(shop: MerchantShopView, item: string, qty: number, total: number, currency: string): MerchantReaction {
  const cur = currency || "灵石";
  const n = Math.max(1, Math.trunc(Number(qty) || 1));
  const unit = shop.goods.find((g) => g.name === item)?.unit || "件";
  if (shop.deal) {
    return {
      npcSay: `「${item}」${n}${unit}，折后一共 ${total} ${cur}——我应下的话算数，拿好。`,
      npcBody: `${shop.keeper}利落地把东西用纸包好，递过来时指尖在柜面上轻轻一叩。`,
      mood: "一言九鼎",
    };
  }
  if (shop.regular) {
    return {
      npcSay: `「${item}」${n}${unit}，收你 ${total} ${cur}。又照顾我生意——下回还来啊。`,
      npcBody: `${shop.keeper}眉眼松开，顺手往纸包里多塞了一小撮，又若无其事地合上。`,
      mood: "眉眼带笑",
    };
  }
  return {
    npcSay: `「${item}」${n}${unit}，共 ${total} ${cur}。银货两讫，您拿好。`,
    npcBody: `${shop.keeper}把东西麻利地包好，推到你面前，顺手把银钱拢进柜里。`,
    mood: "做成买卖",
  };
}

/** 把模型回的任意文本收成 { npcSay, npcBody, mood }；收不出对白就返回 null 让调用方走保底 */
export function parseMerchantReaction(raw: unknown): MerchantReaction | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    const o = JSON.parse(text.slice(a, b + 1)) as Record<string, unknown>;
    const clean = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
    const say = clean(o.npcSay ?? o.say, 300);
    if (!say) return null;
    const body = clean(o.npcBody ?? o.body ?? o.action, 240);
    const mood = clean(o.mood ?? o.feeling, 12) || "神色如常";
    return { npcSay: say, npcBody: body, mood };
  } catch {
    return null;
  }
}

export interface MerchantPromptInput {
  mode: "talk" | "haggle" | "buy";
  me: string;
  keeper: string;
  shopName: string;
  themeLabel: string;
  tagline: string;
  personaLine?: string;
  playerLine?: string;
  relationNote?: string;
  historyLine?: string;
  stranger?: boolean;
  goodsLine: string;
  memoryLine: string;
  dealLine?: string;
  factLine: string;
}

/**
 * 掌柜当场反应的提示词：钱、折扣、成交都已定死，模型只负责把「这个人」演出来。
 * 先认人（你是谁、对方是谁、什么交情、有什么旧事），再谈买卖，禁止把熟客演成生人。
 */
export function buildMerchantPrompt(input: MerchantPromptInput): { system: string; user: string } {
  const { me, keeper, shopName, themeLabel } = input;
  const system = [
    `你是${keeper}，在「${shopName}」当掌柜，做的是${themeLabel}营生。你不只是个卖货的：你有自己的性子、经历、算计与待人分寸，不是对谁都一样殷勤的店小二。`,
    input.personaLine ? `【你是谁】${input.personaLine}` : "",
    `用第一人称演${keeper}本人在铺子里的一刻：npcSay 是当着${me}说出口的话（一到两句，带称呼、口吻与烟火气）；npcBody 是一句神态、动作或柜台上的小动作；mood 是两到四个字的情绪或神态词。`,
    "【铁律一】下面【事实】里的价钱、折扣、成交与否都已经发生：不能改口、不能反悔、不能替对方付钱，也不能把没成交写成成交。",
    input.stranger
      ? `【铁律二】你与${me}素未谋面：称呼要客气而疏离（「客官」「这位客人」），别自来熟、别叫出对方的名字当熟人。但开门做生意不无故逐客，话里带一点掌柜的试探与分寸。`
      : `【铁律二】你认得${me}是谁：称呼、语气、肯不肯松口都要按你们真实的身份、交情与旧事来，不许写成素不相识，也不许对谁都一个口气。`,
    "【铁律三】只演你自己，不替对方说话、做决定或描写对方的心思；不提模型、提示词、回合、系统、面板、数值。",
    '只输出一个 JSON 对象，形如 {"npcSay":"…","npcBody":"…","mood":"…"}，不要代码块、不要解释、不要别的字段。',
  ].filter(Boolean).join("\n");

  const user = [
    `【${me}是谁】${input.playerLine || `${me}：一位走进铺子的客人。`}`,
    `【你与${me}】${input.relationNote || "相识"}`,
    input.historyLine || "",
    `【你的铺子】「${shopName}」（${themeLabel}）。${input.tagline}`,
    `【今日柜上】${input.goodsLine}`,
    `【熟客账】${input.memoryLine}`,
    input.dealLine || "",
    `【事实】${input.factLine}`,
    "按你的性子与此刻的交情，给出你的反应。",
  ].filter(Boolean).join("\n");

  return { system, user };
}
