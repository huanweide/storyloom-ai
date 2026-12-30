/**
 * 衣橱 · 藏衣（v3.48.0）—— 储藏癖 / 收集癖的落点。纯函数、无 IO。
 *
 * 斯瑞：「储藏癖和类似于我觉得可以有衣柜」
 *
 * 衣柜里有什么：
 *   · 全库 WARDROBE_LIBRARY（58 件，分十槽、四等品级）永远都摆在橱窗里——
 *     得手的亮着、能换上身；没得手的压暗、标着「未得」，勾着你想去把它扒下来、买下来、讨过来。
 *   · 「得手」从哪来：
 *       1) 自带：每个主角随身都有的那几件（STARTER_WARDROBE）
 *       2) 行囊里得来的：从别人身上扒下来的（attireSpoil 真进背包）、别人送的、故事里得的
 *          —— 只要名字对得上衣橱里的某一件，就算进了你的衣橱（行囊里的也算，不重复藏一份）
 *       3) 此刻穿在身上的、或脱下来记在 off 里的
 *   · 已上身：曾穿过一次的（wornHistory），图鉴上打「已上身」印——收藏的乐趣在「我都穿过」。
 *
 * 为什么不算件数而是按名字：一件就是一件；有数量（quantity）也不重复计——收藏不是囤货。
 */

import {
  ATTIRE_SLOT_IDS,
  WARDROBE_KIND_LABEL,
  WARDROBE_LIBRARY,
  slotLabel,
  type AttireSlot,
  type AttireState,
  type WardrobeItem,
  type WardrobeKind,
} from "./attire";

export type WardrobeRarity = "common" | "fine" | "rare" | "legend";

export const WARDROBE_RARITY_LABEL: Record<WardrobeRarity, string> = {
  common: "凡品",
  fine: "良品",
  rare: "珍品",
  legend: "绝品",
};

export const WARDROBE_RARITY_ORDER: WardrobeRarity[] = ["common", "fine", "rare", "legend"];

const LEGEND_NAMES = new Set<string>(["龙鳞宝甲", "赤焰鳞甲", "金丝云锦大氅", "烈焰绯袍", "金步摇", "赤红罗袜"]);
const RARE_NAMES = new Set<string>([
  "银丝锁子甲", "青藤藤甲", "白骨战甲", "素纱护心镜", "白狐裘", "开衩长裙",
  "绯红抹胸上衫", "薄纱罩衫", "薄纱里衣", "薄纱亵裤", "系带亵衣", "黑丝长袜",
  "云纹锦靴", "拂尘", "折扇", "颈圈金铃", "面纱", "披帛",
]);

/** 品级：按名与类目定——绝品/珍品点名；寝衣·礼服·劲装·甲胄·兵刃算良品；其余凡品 */
export function wardrobeRarityOf(item: Pick<WardrobeItem, "name" | "kind">): WardrobeRarity {
  if (LEGEND_NAMES.has(item.name)) return "legend";
  if (RARE_NAMES.has(item.name)) return "rare";
  const k: WardrobeKind = item.kind;
  if (k === "nightwear" || k === "formal" || k === "martial" || k === "armor" || k === "weapon") return "fine";
  return "common";
}

/** 自带衣物：主角随身就有的那些寻常衣裳（其余要自己去得） */
export const STARTER_WARDROBE: string[] = [
  "素色外袍", "玄青长袍", "月白束袖上衣", "水色小袄", "同色下裙", "同色长裤",
  "素色短裙", "素布里衣", "素绢抹胸", "素白亵裤", "白绫袜", "绣鞋", "黑布靴", "破旧麻衣",
  // v3.106.0：情趣内衣随身（渔网连体 / 蕾丝胸罩 / 丁字裤 / 系带 / 薄纱）——上身即可在半褪外层时露出
  "墨黑渔网连体衣", "玄青蕾丝胸罩", "绯红蕾丝胸罩", "墨黑蕾丝丁字裤", "绯红丁字裤", "玄青丁字裤", "薄纱三角裤",
];

const STARTER_SET = new Set<string>(STARTER_WARDROBE);
const LIBRARY_BY_NAME = new Map<string, WardrobeItem>(WARDROBE_LIBRARY.map((w) => [w.name, w]));
const KNOWN_WARDROBE_NAMES = new Set<string>(WARDROBE_LIBRARY.map((w) => w.name));

/**
 * 衣装小志（非成人向）：每件的材质 / 工艺 / 形制 / 来历 / 场合。
 * 由阿里云 deepseek-v4.1-flash-1214（adawd provider）撰写——它只做非色情的世界观文案；
 * 玩法侧的露骨设定与推演交回主 agent（千惠）。
 */
export const WARDROBE_LORE: Record<string, string> = {
  "玄铁软甲": "玄铁百炼后锤作鱼鳞小片，以皮绳编缀成甲，边关夜战时覆于袍内。",
  "银丝锁子甲": "银丝绕环相扣成锁子甲，环隙以细铜丝加固，轻便坚韧，宜于夜袭。",
  "赤焰鳞甲": "赤铜混入丹砂锻成鳞片，叠缀如焰，甲缘烙火纹，南疆战阵所遗。",
  "青藤藤甲": "南岭老藤浸油晒干，编作藤甲，以桐漆涂面，渡水涉林时刀箭难侵。",
  "龙鳞宝甲": "传说以蛟龙蜕鳞嵌于玄金甲胎，片上刻避水符，掌门继位大典所服。",
  "素纱护心镜": "素纱衬底上嵌寒铁圆镜，外覆银丝网，江湖行走时常佩于襟前。",
  "白骨战甲": "上古凶兽遗骨磨作甲片，银钉衔合，骨纹森然，荒原古冢所出。",
  "素色外袍": "本色细麻织成宽袖外袍，领缘滚青边，讲经论道时外罩，简净无华。",
  "月白罗衫": "月白轻罗裁成对襟衫，袖口绣银线流云，上巳踏青时着，风起如烟。",
  "玄青长袍": "玄青细绸缝成长袍，襟边暗绣云雷纹，宗门大典或夜宴时着。",
  "烈焰绯袍": "绯红绡纱染以朱砂，袍摆绣金焰纹，战功庆宴时着，行走间如霞光铺地。",
  "金丝云锦大氅": "金陵云锦织入金丝，裁作阔袖大氅，领缀貂毛，寒冬赴宴时披。",
  "夜行紧身衣": "玄色细棉纳成夜行短衣，袖口裤脚皆以布带束紧，便于檐上潜行。",
  "白狐裘": "北地白狐冬毛鞣制成裘，领缘镶银狐尾，雪夜围炉或巡山时披。",
  "破旧麻衣": "粗麻织成的旧袍，肘处补以数块深色布，乞丐与苦行散修常着。",
  "薄纱罩衫": "轻容纱裁成的宽袖罩衫，下摆缀银铃，蚕月花朝时罩于罗裙外。",
  "月白束袖上衣": "月白细棉裁成束袖上衣，袖口收以盘扣，习剑时着，利落不碍剑势。",
  "水色小袄": "水色绵绸絮以薄棉，缝作短袄，襟边绣白蘋纹，早春山行时着。",
  "短打劲装": "青灰细麻裁作短打劲装，腰束革带，袖口密缝，行走江湖或护镖时着。",
  "绯红抹胸上衫": "绯色绡纱裁成的抹胸上衫，缘饰金线缠枝，宴饮时外罩广袖纱衣。",
  "银纹战袍": "玄色战袍以银线绣出云纹，肩部缀薄铜片，演武场较技时所着。",
  "露腰短衫": "短幅细葛裁成的小衫，下摆缀青穗，盛夏临溪纳凉时着，轻软宜暑。",
  "同色下裙": "与上衣同色的细罗长裙，裙摆压以暗花褶，成套而着，行止相衬。",
  "同色长裤": "与上衣同色的细棉长裤，裤线以暗针收直，成套而着，便于行走山道。",
  "劲装长裤": "玄青细麻裁成的长裤，膝处加缝一层厚布，习武奔行时耐磨耐扯。",
  "开衩长裙": "烟罗长裙两侧开衩，衩缘滚银线，骑乘或登阶时着，行步自如。",
  "素色短裙": "素色细麻裁成的及膝短裙，裙缘绣一圈青草纹，采药时着，轻便利落。",
  "薄纱长裤": "素纱裁成的宽腿长裤，裤脚缀细珠，夏日水榭纳凉时着，薄而不透。",
  "素布里衣": "本色细棉布缝成的里衣，领缘滚青布，行旅时着于袍内，耐洗耐磨。",
  "素绢抹胸": "素绢缝成的抹胸，边沿滚以月白细绫，习舞时内着，轻软不滞。",
  "红绫肚兜": "朱红绫罗裁作菱角形肚兜，绣并蒂莲纹，端阳佩于里衣之内。",
  "薄纱里衣": "素纱裁成的里衣，针脚细密如蚁，罩于外袍之内，暑日取其轻凉。",
  "束胸绷带": "细白棉布裁作长带，边缘密针锁住，习武时束衣，稳妥不散。",
  "玄青蕾丝胸罩": "玄青细绢裁作罩杯，缘缀镂空缠枝花边，肩带以丝绦织成，内衬软绵，宴饮盛装时贴身而着。",
  "绯红蕾丝胸罩": "绯红细绢裁作罩杯，沿口缀镂空花边，衬以轻薄纱里，节庆盛装时内着，衬得肤色莹润。",
  "墨黑渔网连体衣": "玄色细绳结作菱格网衣，挂颈收腰，胸前三点以细环扣合，舞姬登台献艺时内着。",
  "素白亵裤": "素白细棉布缝成的亵裤，裤脚以暗线收边，居家安寝时着，柔软无饰。",
  "红绸亵裤": "朱红软绸裁成的亵裤，腰头系以丝绦，婚仪时藏于妆奁底层。",
  "薄纱亵裤": "轻容薄纱缝成的亵裤，边沿缀以细珠，暑夜安寝时替换，轻软宜夏。",
  "系带亵衣": "素绫裁成的系带亵衣，襟侧缀双股丝绦，旅宿时便于换洗，朴素耐用。",
  "墨黑蕾丝丁字裤": "玄青细绢裁作窄腰，后幅收成细带，前片缀镂空蕾丝，节宴盛装时内着。",
  "绯红丁字裤": "绯红细绫裁作贴腰小片，侧缀活结细带，缘滚金线，舞乐献艺时内着。",
  "玄青丁字裤": "玄青素绢裁成窄幅，后以一根细绳收束，缘边密针锁边，素净合身，旅宿换洗时着。",
  "薄纱三角裤": "轻容薄纱裁作三角小片，腰缘缀细珠，针脚细密，暑夜沐浴后替换，轻软宜夏。",
  "白绫袜": "素白细绫缝成的短袜，袜口绣一圈回纹，配云履或布鞋，行礼仪时着。",
  "黑丝长袜": "墨色丝线密织成长袜，袜筒以细带系稳，配短靴，冬夜巡行时着。",
  "赤红罗袜": "赤红轻罗缝成的长袜，袜底纳以棉线，婚宴或节庆时着，喜色盈盈。",
  "绑腿": "青布裁作长条，层层缠束，以细带系牢，长途行军时着，步履轻捷。",
  "绣鞋": "软缎制成翘头绣鞋，鞋面绣并蒂海棠，鞋底纳千层布，出阁时着。",
  "黑布靴": "玄色厚布纳成千层底短靴，靴筒滚皮边，赶路或值夜时着，结实耐穿。",
  "云纹锦靴": "云锦裁成高筒靴，靴面绣流云纹，靴口滚银边，赴宴时着，行步生辉。",
  "马靴": "硬牛皮裁成高筒马靴，靴底钉铁掌，靴筒缀铜扣，骑射远行时着，坚实耐泥。",
  "木屐": "老樟木刨成底板，上系麻绳带，底钉铜齿，雨后庭院漫步时着，清脆有声。",
  "玉镯": "和田白玉琢磨成圆镯，镯身刻细密回纹，久佩则温润生光，常作宗门贺礼。",
  "金步摇": "赤金打成花枝簪首，垂数串细珠流苏，步履间轻摇，盛装赴宴时簪于发髻。",
  "颈圈金铃": "赤金打作莲瓣颈圈，圈上悬三枚小铃，刻有镇魂符，巫祝祭典时佩。",
  "面纱": "素白轻纱裁成方幅，四角缀银珠，风沙中覆面遮尘，行旅常备。",
  "披帛": "轻容纱裁成数尺长帛，染作晚霞色，边缘缀金粉，迎风飘举，赴仙会时披。",
  "护腕": "熟牛皮裁成一对护腕，内衬软绵，外缀铜钉，习剑时缚于袖外，可挡刀锋。",
  "铁剑": "百炼精铁反复折叠锻成剑身，开刃如秋水，剑格铸松纹，修士出山常佩。",
  "折扇": "湘妃竹削成扇骨，糊以素绢，扇面绘远山孤舟，夏日论道时轻摇。",
  "拂尘": "白尾马尾扎作尘尾，柄用老藤雕云纹，缀白玉环，道门讲经时随身携带。",
  "匕首": "陨铁淬火锻成短刃，柄缠鲛皮，鞘嵌螺钿，行旅防身之用，藏于袖中。",
  "长枪": "白蜡杆作枪身，枪头以精钢锻成，缨络染赤，演武场上纵马试枪。",
  "灯笼": "细竹篾扎成六角灯骨，糊以油纸，内置烛台，中元夜提灯引路。",
};

/** 整套穿搭的收藏目标（集齐 = 全部得手）——衣橱里的「套集」玩法 */
export interface WardrobeSet {
  id: string;
  name: string;
  title: string;
  items: string[];
  line: string;
}

export const WARDROBE_SETS: WardrobeSet[] = [
  {
    id: "night",
    name: "朔风夜行",
    title: "夜关客",
    items: [
      "玄铁软甲",
      "夜行紧身衣",
      "黑布靴",
      "面纱",
      "匕首",
      "护腕"
    ],
    line: "玄铁映月，面纱遮尘，边关烽烟里来去无声，专为夜巡斥候所制。"
  },
  {
    id: "wander",
    name: "江湖载酒",
    title: "游侠儿",
    items: [
      "短打劲装",
      "劲装长裤",
      "黑布靴",
      "护腕",
      "折扇",
      "铁剑"
    ],
    line: "短打利落，折扇藏雅，一柄铁剑走遍山河，是江湖客最自在的行装。"
  },
  {
    id: "snow",
    name: "雪夜访梅",
    title: "踏雪客",
    items: [
      "白狐裘",
      "玄青长袍",
      "云纹锦靴",
      "玉镯",
      "灯笼"
    ],
    line: "白狐裘暖，提灯踏雪去访故人，玄青长袍与月色相映，清雅如画。"
  },
  {
    id: "rite",
    name: "云阙朝仪",
    title: "执礼使",
    items: [
      "烈焰绯袍",
      "金丝云锦大氅",
      "云纹锦靴",
      "金步摇",
      "玉镯",
      "拂尘"
    ],
    line: "绯袍映金，步摇生辉，拂尘轻扬间尽显宗门威仪，为大殿盛典所备。"
  },
  {
    id: "idle",
    name: "闲庭素影",
    title: "素心人",
    items: [
      "月白罗衫",
      "薄纱罩衫",
      "同色下裙",
      "绣鞋",
      "玉镯",
      "披帛"
    ],
    line: "月白罗衫配薄纱罩衫，裙色相谐，玉镯轻响，是闺中闲日最清浅的衣裳。"
  },
  {
    id: "herb",
    name: "采药山行",
    title: "采薇客",
    items: [
      "月白束袖上衣",
      "素色短裙",
      "绑腿",
      "木屐",
      "匕首"
    ],
    line: "束袖短裙便于攀山，绑腿木屐踏露而行，携一柄匕首采药林泉间。"
  }
];

/** 一套衣裳此刻的收集进度 */
export interface WardrobeSetStatus {
  id: string;
  name: string;
  title: string;
  line: string;
  items: Array<{ name: string; owned: boolean }>;
  owned: number;
  total: number;
  complete: boolean;
}

/** 行囊里的一件东西算不算「衣裳」：名字对得上衣橱库即可（story 里得来的别名衣物不算，除非带衣物类目） */
export function isWardrobeClothing(name: string): boolean {
  return KNOWN_WARDROBE_NAMES.has(String(name || "").trim());
}

/** 行囊里有没有这件衣（用于给得手来源标「行囊」/「自带」） */
export interface WardrobeBagItem {
  name: string;
  source?: string;
  quantity?: number;
}

export interface WardrobeEntryView {
  id: string;
  name: string;
  slot: AttireSlot;
  slotLabel: string;
  kind: WardrobeKind;
  kindLabel: string;
  rarity: WardrobeRarity;
  rarityLabel: string;
  note: string;
  /** 衣装小志（材质/工艺/来历/场合；非成人向文案） */
  lore: string;
  /** 你手里有（能穿上身） */
  owned: boolean;
  /** 得手来源：自带 / 行囊 / 身上 / 空 */
  source: "starter" | "bag" | "worn" | "none";
  /** 那件东西从哪来（行囊里的 source 字段，如「从顾砚身上扒下」） */
  sourceNote?: string;
  /** 此刻穿在身上（该槽位） */
  worn: boolean;
  wornState?: string;
  /** 曾经上过身 */
  everWorn: boolean;
  /** 是否为玩家自定义新增衣服 */
  custom?: boolean;
  /** 单件衣服图版本号（有值表示已绘制或刷新缓存） */
  imageVersion?: number;
  /** 单件衣服图地址（存在时由路由补齐） */
  imageUrl?: string;
}

/** 玩家自定义新增的衣服（保存在 characterSheets[me].customWardrobe，零迁移跨章持久） */
export interface CustomGarment {
  id: string;
  name: string;
  slot: AttireSlot;
  kind: WardrobeKind;
  note: string;
  lore?: string;
  imageVersion?: number;
  createdAt: number;
}

const VALID_KINDS = new Set<string>(Object.keys(WARDROBE_KIND_LABEL));
const VALID_SLOTS_SET = new Set<string>(ATTIRE_SLOT_IDS);

export function normalizeCustomWardrobe(raw: unknown): CustomGarment[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomGarment[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const name = String(o.name || "").trim().slice(0, 24);
    const slot = String(o.slot || "").trim() as AttireSlot;
    if (!name || !VALID_SLOTS_SET.has(slot) || seen.has(name)) continue;
    seen.add(name);
    const kindRaw = String(o.kind || "cloth").trim();
    const kind = (VALID_KINDS.has(kindRaw) ? kindRaw : "cloth") as WardrobeKind;
    const id = String(o.id || "").trim().slice(0, 64) || `custom_${slot}_${out.length}`;
    const note = String(o.note || "自制衣裳").trim().slice(0, 120);
    const lore = String(o.lore || "").trim().slice(0, 240);
    const imageVersion = Math.max(0, Math.trunc(Number(o.imageVersion) || 0));
    out.push({
      id,
      name,
      slot,
      kind,
      note,
      ...(lore ? { lore } : {}),
      ...(imageVersion > 0 ? { imageVersion } : {}),
      createdAt: Number(o.createdAt) || Date.now(),
    });
    if (out.length >= 80) break;
  }
  return out;
}

export function upsertCustomGarment(
  existing: unknown,
  input: { name: string; slot: AttireSlot; kind?: WardrobeKind; note?: string; lore?: string; imageVersion?: number },
): { list: CustomGarment[]; item: CustomGarment } {
  const list = normalizeCustomWardrobe(existing);
  const name = String(input.name || "").trim().slice(0, 24);
  if (!name) throw new Error("请输入衣服名称");
  const slot = VALID_SLOTS_SET.has(input.slot) ? input.slot : "outer";
  const kind = (VALID_KINDS.has(String(input.kind || "")) ? input.kind : "cloth") as WardrobeKind;
  const note = String(input.note || "").trim().slice(0, 120) || "自定义添置的衣裳";
  const lore = String(input.lore || "").trim().slice(0, 240);
  const idx = list.findIndex((x) => x.name === name);
  if (idx >= 0) {
    const updated: CustomGarment = {
      ...list[idx],
      slot,
      kind,
      note,
      ...(lore ? { lore } : {}),
      ...(typeof input.imageVersion === "number" ? { imageVersion: Math.max(0, Math.trunc(input.imageVersion)) } : {}),
    };
    const next = list.slice();
    next[idx] = updated;
    return { list: next, item: updated };
  }
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  const item: CustomGarment = {
    id: `custom_${slot}_${(h >>> 0).toString(36)}`,
    name,
    slot,
    kind,
    note,
    ...(lore ? { lore } : {}),
    ...(typeof input.imageVersion === "number" && input.imageVersion > 0 ? { imageVersion: Math.trunc(input.imageVersion) } : {}),
    createdAt: Date.now(),
  };
  return { list: [item, ...list].slice(0, 80), item };
}

/** 把自定义衣服并入藏衣阁视图并重算统计 */
export function mergeCustomIntoWardrobeView(
  view: WardrobeView,
  customRaw: unknown,
  attire?: AttireState,
): WardrobeView {
  const custom = normalizeCustomWardrobe(customRaw);
  if (!custom.length) return view;
  const existingNames = new Set(view.items.map((i) => i.name));
  const wornByName = new Map<string, string>();
  for (const slot of ATTIRE_SLOT_IDS) {
    const w = attire?.worn?.[slot];
    if (w && w.state !== "off") wornByName.set(w.name, w.state);
  }
  const extra: WardrobeEntryView[] = [];
  for (const c of custom) {
    if (existingNames.has(c.name)) continue;
    const rarity = wardrobeRarityOf({ name: c.name, kind: c.kind });
    const wornState = wornByName.get(c.name);
    extra.push({
      id: c.id,
      name: c.name,
      slot: c.slot,
      slotLabel: SLOT_LABEL_OF[c.slot] || c.slot,
      kind: c.kind,
      kindLabel: WARDROBE_KIND_LABEL[c.kind] || c.kind,
      rarity,
      rarityLabel: WARDROBE_RARITY_LABEL[rarity],
      note: c.note,
      lore: c.lore || "",
      owned: true,
      source: wornState ? "worn" : "bag",
      sourceNote: "自定义添置",
      worn: Boolean(wornState && wornState !== "off"),
      ...(wornState ? { wornState } : {}),
      everWorn: true,
      custom: true,
      ...(c.imageVersion ? { imageVersion: c.imageVersion } : {}),
    });
  }
  if (!extra.length) return view;
  const items = [...extra, ...view.items];
  const rarity: Record<WardrobeRarity, { total: number; owned: number }> = {
    common: { ...view.rarity.common },
    fine: { ...view.rarity.fine },
    rare: { ...view.rarity.rare },
    legend: { ...view.rarity.legend },
  };
  const kindMap = new Map(view.byKind.map((k) => [k.kind, { ...k }]));
  for (const it of extra) {
    rarity[it.rarity].total++;
    rarity[it.rarity].owned++;
    const cur = kindMap.get(it.kind) || { kind: it.kind, label: it.kindLabel, total: 0, owned: 0 };
    cur.total++;
    cur.owned++;
    kindMap.set(it.kind, cur);
  }
  const total = items.length;
  const ownedCount = items.filter((i) => i.owned).length;
  const wornCount = items.filter((i) => i.worn).length;
  const everWornCount = items.filter((i) => i.everWorn).length;
  const pct = total ? Math.round((ownedCount / total) * 100) : 0;
  return {
    ...view,
    total,
    ownedCount,
    wornCount,
    everWornCount,
    pct,
    rarity,
    byKind: Array.from(kindMap.values()),
    items,
    summaryLine: `藏衣 ${ownedCount} / ${total} 件 · 已上身 ${everWornCount} 件`,
  };
}

/** 单件衣服静物插画提示词（无角色卡照片时的兜底，无人物、无文字，暖纸古风风格） */
export function composeGarmentImagePrompt(input: {
  name: string;
  slot?: string;
  kind?: string;
  note?: string;
  lore?: string;
}): string {
  const sLabel = input.slot ? slotLabel(input.slot) : "衣裳";
  const kLabel = input.kind && VALID_KINDS.has(input.kind) ? WARDROBE_KIND_LABEL[input.kind as WardrobeKind] : "";
  return [
    `一件独立的古风${sLabel}静物展示图：「${input.name}」`,
    kLabel ? `（${kLabel}）` : "",
    input.note ? `。形制特征：${input.note}` : "",
    input.lore ? `。材质来历：${input.lore}` : "",
    "。居中平铺或悬挂在素雅暖米宣纸背景上，细节清晰，织物纹理真实，柔和自然光，无人物，无模特脸，无文字，无水印，游戏道具图标精绘插画。",
  ]
    .join("")
    .slice(0, 320);
}

/** 基于角色卡本人照片的「本人上身试穿」图生图提示词 */
export function composeGarmentOnPersonPrompt(input: {
  personName: string;
  gender?: string;
  garmentName: string;
  slot?: string;
  kind?: string;
  note?: string;
  lore?: string;
}): string {
  const sLabel = input.slot ? slotLabel(input.slot) : "衣裳";
  const kLabel = input.kind && VALID_KINDS.has(input.kind) ? WARDROBE_KIND_LABEL[input.kind as WardrobeKind] : "";
  const isFemale = /女|female|^f$/i.test(String(input.gender || ""));
  const pron = isFemale ? "她" : "他";
  return [
    `严格以参考图中的人物「${input.personName}」为本人，完全保持同一张脸、五官、发型发色、年龄感、身材比例与画风，绝不换脸。`,
    `让${pron}穿戴这件${sLabel}「${input.garmentName}」${kLabel ? `（${kLabel}）` : ""}`,
    input.note ? `，衣物特征：${input.note}` : "",
    input.lore ? `，材质工艺：${input.lore}` : "",
    "。从头到脚或膝上中景清晰展示这件衣裳的上身效果，布料垂坠褶皱与光影自然统一，素雅暖纸古风背景，无文字，无水印。",
  ]
    .join("")
    .slice(0, 380);
}

export interface WardrobeKindSummary {
  kind: WardrobeKind;
  label: string;
  total: number;
  owned: number;
}

export interface WardrobeView {
  total: number;
  ownedCount: number;
  wornCount: number;
  everWornCount: number;
  pct: number;
  rarity: Record<WardrobeRarity, { total: number; owned: number }>;
  byKind: WardrobeKindSummary[];
  items: WardrobeEntryView[];
  /** 套集收集进度（集齐 = 这套全得手） */
  sets: WardrobeSetStatus[];
  /** 「藏衣 N / total 件 · 已上身 M 件」 */
  summaryLine: string;
}

export interface WardrobeInput {
  /** 行囊里属于我的东西（名字+来源） */
  bag?: WardrobeBagItem[];
  /** 此刻的衣装（worn/off 里的都算得手） */
  attire?: AttireState;
  /** 曾经上过身的（名字）；缺省按此刻穿着算 */
  everWorn?: string[];
  /** 明确得手过、收进衣橱的名字（存在人物卡的 wardrobeOwned 上——换下的衣裳不会变回「未得」） */
  ownedNames?: string[];
}

const SLOT_LABEL_OF: Record<string, string> = Object.fromEntries(ATTIRE_SLOT_IDS.map((s) => [s, slotLabel(s)]));

export function buildWardrobeView(input: WardrobeInput): WardrobeView {
  const bag = (input.bag || []).filter((b) => b && typeof b.name === "string" && b.name.trim());
  const bagByName = new Map<string, WardrobeBagItem>();
  for (const b of bag) {
    const n = b.name.trim();
    if (!bagByName.has(n)) bagByName.set(n, b);
  }
  const wornByName = new Map<string, string>();
  for (const slot of ATTIRE_SLOT_IDS) {
    const w = input.attire?.worn?.[slot];
    if (w && w.state !== "off") wornByName.set(w.name, w.state);
  }
  for (const slot of ATTIRE_SLOT_IDS) {
    const n = input.attire?.off?.[slot];
    if (n) wornByName.set(n, "off");
  }
  const everSet = new Set<string>((input.everWorn || []).map((s) => String(s || "").trim()).filter(Boolean));
  for (const n of Array.from(wornByName.keys())) everSet.add(n);
  const ownedSet = new Set<string>(
    (input.ownedNames || []).map((s) => String(s || "").trim()).filter((n) => KNOWN_WARDROBE_NAMES.has(n)),
  );

  const items: WardrobeEntryView[] = [];
  for (const lib of WARDROBE_LIBRARY) {
    const inBag = bagByName.get(lib.name);
    const wornState = wornByName.get(lib.name);
    const starter = STARTER_SET.has(lib.name);
    const owned = starter || !!inBag || !!wornState || ownedSet.has(lib.name);
    let source: WardrobeEntryView["source"] = "none";
    if (wornState) source = "worn";
    else if (starter) source = "starter";
    else if (inBag) source = "bag";
    else if (ownedSet.has(lib.name)) source = "bag";
    const rarity = wardrobeRarityOf(lib);
    items.push({
      id: lib.id,
      name: lib.name,
      slot: lib.slot,
      slotLabel: SLOT_LABEL_OF[lib.slot] || lib.slot,
      kind: lib.kind,
      kindLabel: WARDROBE_KIND_LABEL[lib.kind] || lib.kind,
      rarity,
      rarityLabel: WARDROBE_RARITY_LABEL[rarity],
      note: lib.note,
      lore: WARDROBE_LORE[lib.name] || "",
      owned,
      source,
      ...(inBag?.source ? { sourceNote: String(inBag.source) } : !inBag && ownedSet.has(lib.name) ? { sourceNote: "已收进衣橱" } : {}),
      worn: !!wornState && wornState !== "off",
      ...(wornState ? { wornState } : {}),
      everWorn: everSet.has(lib.name),
    });
  }

  // 排序：穿着的在前 → 得手的 → 未得的；同组按槽位顺序、品级高到低
  const slotIndex = new Map<string, number>(ATTIRE_SLOT_IDS.map((s, i) => [s, i]));
  const rarIndex = new Map<string, number>(WARDROBE_RARITY_ORDER.map((r, i) => [r, i]));
  items.sort((a, b) => {
    const wa = a.worn ? 0 : 1;
    const wb = b.worn ? 0 : 1;
    if (wa !== wb) return wa - wb;
    const oa = a.owned ? 0 : 1;
    const ob = b.owned ? 0 : 1;
    if (oa !== ob) return oa - ob;
    const sa = slotIndex.get(a.slot) ?? 99;
    const sb = slotIndex.get(b.slot) ?? 99;
    if (sa !== sb) return sa - sb;
    return (rarIndex.get(b.rarity) ?? 0) - (rarIndex.get(a.rarity) ?? 0);
  });

  const rarity: Record<WardrobeRarity, { total: number; owned: number }> = {
    common: { total: 0, owned: 0 }, fine: { total: 0, owned: 0 }, rare: { total: 0, owned: 0 }, legend: { total: 0, owned: 0 },
  };
  const kindMap = new Map<WardrobeKind, { kind: WardrobeKind; label: string; total: number; owned: number }>();
  for (const it of items) {
    rarity[it.rarity].total++;
    if (it.owned) rarity[it.rarity].owned++;
    if (!kindMap.has(it.kind)) kindMap.set(it.kind, { kind: it.kind, label: it.kindLabel, total: 0, owned: 0 });
    const k = kindMap.get(it.kind)!;
    k.total++;
    if (it.owned) k.owned++;
  }

  const total = items.length;
  const ownedCount = items.filter((i) => i.owned).length;
  const wornCount = items.filter((i) => i.worn).length;
  const everWornCount = items.filter((i) => i.everWorn).length;
  const pct = total ? Math.round((ownedCount / total) * 100) : 0;
  const ownedNameSet = new Set(items.filter((i) => i.owned).map((i) => i.name));
  const sets: WardrobeSetStatus[] = WARDROBE_SETS.map((set) => {
    const its = set.items.map((n) => ({ name: n, owned: ownedNameSet.has(n) }));
    const own = its.filter((x) => x.owned).length;
    return { id: set.id, name: set.name, title: set.title, line: set.line, items: its, owned: own, total: its.length, complete: own === its.length };
  });

  return {
    total,
    ownedCount,
    wornCount,
    everWornCount,
    pct,
    rarity,
    byKind: Array.from(kindMap.values()),
    items,
    sets,
    summaryLine: `藏衣 ${ownedCount} / ${total} 件 · 已上身 ${everWornCount} 件`,
  };
}

/**
 * 把新得手的衣裳并进「衣橱收藏」名单（纯，去重、只收衣柜库里的名字）。
 * 换下玄铁软甲再换上银丝锁子甲——两件都在名单里，前者不会因此变回「未得」。
 */
export function mergeWardrobeOwned(existing: unknown, added: string[]): string[] {
  const out: string[] = [];
  const push = (raw: unknown) => {
    const n = String(raw || "").trim();
    if (n && KNOWN_WARDROBE_NAMES.has(n) && !out.includes(n)) out.push(n);
  };
  if (Array.isArray(existing)) for (const x of existing) push(x);
  for (const x of added || []) push(x);
  return out;
}

/** 图鉴里未得手的那件的引诱语（给 UI 的 tooltip） */
export function wardrobeMissingHint(v: WardrobeEntryView): string {
  const parts = [`「${v.name}」你还没有。`];
  if (v.rarity === "legend") parts.push("绝品，天下少见——");
  else if (v.rarity === "rare") parts.push("珍品——");
  parts.push("去故事里寻一件，或看谁身上穿着：扒下来就是你的。");
  return parts.join("");
}
