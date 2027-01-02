/**
 * v3.79.1 · 粉偶衣层 ← 妆阁 attire.worn 的纯推导（core 层，不依赖 UI）。
 * 只有「穿着 / 松了松 / 半褪」算还挂着；state === "off" 或槽位空（无物）算脱掉。
 * 外披=甲胄|外袍；上衣=上衣|里衣；下裳=下装|内裤；鞋=鞋履；腿袜=腿袜。
 * 配饰：配饰槽有物则跟它；槽空且没脱过→展位默认饰套；脱过→空。
 */
import { lowerClear } from "@/core/game/doll-equipment";
import { lingeriePlanFromAttire, type DollLingeriePlan } from "./doll-lingerie";

export interface DollAttireWorn { itemId?:string; name?: string; state?: string }
export interface DollAttireLike {
  sockLayers?: DollAttireWorn[];
  memory?:import("./wear-memory").WearMemory;
  worn?: Partial<Record<string, DollAttireWorn | undefined>>;
  off?: Partial<Record<string, string | undefined>>;
  /** v3.105：人物卡上的痕迹（掌印/鞭痕…），3D 布偶据此在臀上显淡疤 */
  marks?: Array<{ label?: string; at?: number }>;
}
// 银链属于足饰，叠穿顺序由衣物实例的顺序决定。
export function outerSock(a?:DollAttireLike|null) {
  const base=a?.worn?.hosiery;
  if(!base?.name||base.state==="off")return undefined;
  const socks=[base,...a?.sockLayers??[]];
  return socks.filter(x=>x.name&&x.name!==CLOUD_SET.hosiery&&x.state!=="off").at(-1);
}
export type HosieryStyle = "none" | "stockings" | "socks";

/** v3.104.0：每层衣物当前的褪衣态（松 / 半褪 / 脱），供 3D 做「半脱」视觉（下沉 + 半透），不建模新衣服 */
export type PinkLayerState = "worn" | "loose" | "half" | "off";
export type PinkLayerKey = "puffer" | "cardigan" | "skirt" | "shoes" | "hosiery" | "accessory";
export type PinkLayerStates = Record<PinkLayerKey, PinkLayerState>;

// 以衣柜槽位和全名匹配，混搭时仅替换对应的网格。
export const CLOUD_SET = {
  outer: "云汐·流云广袖纱衣", top: "云汐·交领素绫衫", bottom: "云汐·玉结百褶长裙",
  intimate: "云汐·云纹挂颈肚兜", underwear: "云汐·系带白绫亵裤",
  shoes: "云汐·描金绣鞋", hosiery: "云汐·银链玉铃", accessory: "云汐·玉簪耳坠与玄金颈饰",
} as const;
export type XianxiaWear = Partial<Record<keyof typeof CLOUD_SET, PinkLayerState>>;
export const CLOUD_SLOTS = Object.keys(CLOUD_SET) as (keyof typeof CLOUD_SET)[];

export interface PinkShowcaseLayers {
  xianxia?: XianxiaWear;
  puffer: boolean;
  outerStyle?: "quilt" | "armor";
  cardigan: boolean;
  skirt: boolean;
  shoes: boolean;
  hosiery: boolean;
  /** 知识库可替换占位腿袜样式：none=赤足；stockings=黑丝（art_stockings）；socks=白短袜（art_socks） */
  hosieryStyle: HosieryStyle;
  choker: boolean;
  accessory: boolean;
  /** 手持兵刃名（空串=未持）：与衣柜 held 槽同源，3D 布偶据此挂武器 */
  heldWeapon: string;
  /** 各层最「褪」的状态（多槽合并取最松的一件）：worn 穿好 / loose 松了松 / half 半褪 / off 已脱 */
  layerStates: PinkLayerStates;
  /** v3.105：衣层染色提示（按衣物名里的颜色词推导，0xRRGGBB 或 null=保持原色），让换装看得出「换了件什么颜色」 */
  tints: DollLayerTint;
  /** v3.106：上衫(top)/下裳(bottom) 各自是否在穿与褪衣态（3D 衣层只画真正的上衣/下裳，内衣交给 lingerie 3D） */
  topOn: boolean;
  bottomOn: boolean;
  lowerOpen?: boolean;
  topState: PinkLayerState;
  bottomState: PinkLayerState;
  /** v3.106：情趣内衣 3D 计划（里衣/内裤款式、色、外层是否已褪开、自身半脱） */
  lingerie: DollLingeriePlan;
  nude: boolean;
  onCount: number;
  total: number;
}

export interface DollLayerTint {
  puffer: string | null;
  cardigan: string | null;
  skirt: string | null;
}

/** 名字里的颜色词 → 染色（先长词后单字，避免「玄青」被「青」抢走） */
const GARMENT_COLOR_WORDS: Array<[RegExp, string]> = [
  [/玄青|墨色|玄色|玄铁|乌|黑丝|黑布|玄/, "#3a3d47"],
  [/绯红|赤红|朱红|大红|红绫|红绸|赤焰|烈焰|绯|赤|朱|红|绛/, "#c04a52"],
  [/月白|素白|雪白|素色|白绫|白狐|白罗|素绢|素纱|素布|素/, "#ece7dd"],
  [/水色|青灰|青藤|青/, "#6d9a95"],
  [/靛|蓝/, "#5a76a8"],
  [/紫/, "#8462a2"],
  [/金丝|金步|鎏金|金|黄/, "#c9a257"],
  [/粉|桃/, "#e3a2ad"],
  [/翠|绿|碧/, "#6c9f73"],
  [/银/, "#b9c0c9"],
  [/烟罗|烟|灰/, "#9a9aa0"],
  [/麻|粗布/, "#a08d76"],
];

/** 从衣物名推一个染色色值（十六进制字符串）或 null */
export function garmentTintFromName(name?: string): string | null {
  const s = String(name || "").trim();
  if (!s) return null;
  for (const [re, hex] of GARMENT_COLOR_WORDS) if (re.test(s)) return hex;
  return null;
}

const LAYER_STATE_RANK: Record<PinkLayerState, number> = { worn: 0, loose: 1, half: 2, off: 3 };
const normLayerState = (s?: unknown): PinkLayerState => (s === "loose" || s === "half" || s === "off" ? s : "worn");
export function inferHosieryStyle(name?: string, on?: boolean): HosieryStyle {
  if (!on) return "none";
  const n = String(name || "");
  // v3.109.1：长袜/罗袜/绑腿先判为丝袜造型 —— 真实衣橱里「赤红罗袜」是长袜，「绑腿」也走丝袜造型；
  // 旧正则把 /罗袜/ 归进 socks，赤红罗袜会显示成白短袜。只有白绫袜/短袜/棉袜/蕾丝袜才走 socks。
  if (/针织|厚棉/.test(n)) return "socks";
  if (/连体袜|黑丝|白丝(?!绸)|长袜|丝袜|罗袜|绑腿|裤袜|网袜|渔网|紧身裤/i.test(n)) return "stockings";
  if (/白.*袜|短袜|棉袜|蕾丝袜|sock/i.test(n)) return "socks";
  return "stockings";
}
export const PINK_LAYER_OPTIONS: Array<{ id: "puffer" | "cardigan" | "skirt" | "accessory" | "shoes" | "hosiery"; label: string; cover: boolean }> = [
  { id: "puffer", label: "外披", cover: true },
  { id: "cardigan", label: "上衣", cover: true },
  { id: "skirt", label: "下裳", cover: true },
  { id: "accessory", label: "配饰", cover: false },
  { id: "shoes", label: "鞋", cover: true },
  { id: "hosiery", label: "腿袜", cover: true },
];

export function pinkLayersFromAttire(attire?: DollAttireLike | null, defaultAccessory=true): PinkShowcaseLayers {
  const base: PinkShowcaseLayers = {
    puffer: true, cardigan: true, skirt: true, shoes: true, hosiery: false, hosieryStyle: "none", choker: true, accessory: true, heldWeapon: "",
    layerStates: { puffer: "worn", cardigan: "worn", skirt: "worn", shoes: "worn", hosiery: "off", accessory: "worn" },
    tints: { puffer: null, cardigan: null, skirt: null },
    topOn: true, bottomOn: true, topState: "worn", bottomState: "worn",
    lingerie: { bra: null, panty: null },
    nude: false, onCount: 4, total: 5,
  };
  // 首次打开和旧空记录按全套显示。明确脱下的物品仍留在 off 中。
  if (!attire) return base;
  const pieces: XianxiaWear = {};
  for(const slot of CLOUD_SLOTS){
    const item=attire.worn?.[slot];
    if(item?.name===CLOUD_SET[slot] && item.state!=="off") pieces[slot]=normLayerState(item.state);
  }
  if(Object.keys(pieces).length) base.xianxia=pieces;
  const recorded = ["armor","outer","top","bottom","intimate","underwear","shoes","hosiery"]
    .some(slot => attire.worn?.[slot]?.name || attire.off?.[slot]);
  if (!recorded) {
    const accessory = attire.worn?.accessory ? attire.worn.accessory.state !== "off" : !attire.off?.accessory;
    return {...base, accessory, choker: accessory, layerStates: {...base.layerStates, accessory: accessory ? normLayerState(attire.worn?.accessory?.state) : "off"},
      heldWeapon: attire.worn?.held?.state === "off" ? "" : attire.worn?.held?.name || ""};
  }
  const active = (slot: string): boolean => {
    const w = attire.worn?.[slot];
    return !!w && !!w.name && w.state !== "off";
  };
  /** 一组槽位合并成一个衣层的状态：没有一件在穿 → off；否则取最松/最褪的那件 */
  const layerStateOf = (slots: string[]): PinkLayerState => {
    let state: PinkLayerState | null = null;
    for (const slot of slots) {
      if (!active(slot)) continue;
      const s = normLayerState(attire.worn?.[slot]?.state);
      if (!state || LAYER_STATE_RANK[s] > LAYER_STATE_RANK[state]) state = s;
    }
    return state ?? "off";
  };
  const puffer = active("armor") || active("outer");
  const cardigan = active("top") || active("intimate");
  const skirt = active("bottom") || active("underwear");
  const shoes = active("shoes");
  const hosiery = active("hosiery");
  const sock=outerSock(attire);
  if(hosiery&&attire.sockLayers?.some(w=>w.name===CLOUD_SET.hosiery&&w.state!=="off"))base.xianxia={...pieces,hosiery:"worn"};
  const hosieryStyle = inferHosieryStyle(sock?.name, !!sock);
  const accessory = attire.worn?.accessory ? active("accessory") : defaultAccessory && !attire.off?.accessory;
  const accessoryState: PinkLayerState = attire.worn?.accessory
    ? (active("accessory") ? normLayerState(attire.worn.accessory.state) : "off")
    : (accessory ? "worn" : "off");
  const heldWeapon = active("held") ? String(attire.worn?.held?.name || "") : "";
  const cover = [puffer, cardigan, skirt, shoes, hosiery];
  const onCount = cover.filter(Boolean).length;
  const nameOf = (slot: string): string | undefined => (active(slot) ? attire.worn?.[slot]?.name : undefined);
  const layerName = (a: string, b: string): string | undefined => nameOf(a) || nameOf(b);
  const tints: DollLayerTint = {
    puffer: garmentTintFromName(layerName("armor", "outer")),
    cardigan: garmentTintFromName(nameOf("top")),
    skirt: garmentTintFromName(nameOf("bottom")),
  };
  const topOn = active("top");
  const bottomOn = active("bottom");
  return {
    ...(base.xianxia ? {xianxia:pieces}:{}),
    outerStyle: active("armor") ? "armor" : "quilt",
    puffer, cardigan, skirt, shoes, hosiery, hosieryStyle, choker: accessory, accessory, heldWeapon,
    layerStates: {
      puffer: layerStateOf(["armor", "outer"]),
      cardigan: layerStateOf(["top", "intimate"]),
      skirt: layerStateOf(["bottom", "underwear"]),
      shoes: layerStateOf(["shoes"]),
      hosiery: layerStateOf(["hosiery"]),
      accessory: accessoryState,
    },
    tints,
    topOn, bottomOn, lowerOpen:lowerClear(attire),
    topState: layerStateOf(["top"]),
    bottomState: layerStateOf(["bottom"]),
    lingerie: lingeriePlanFromAttire(attire),
    nude: onCount === 0, onCount, total: cover.length,
  };
}

export function dollWearFromLayers(layers: PinkShowcaseLayers) {
  if (!layers.puffer && !layers.cardigan && !layers.skirt) return "undressed";
  return layers.puffer ? "full" : "unstrapped";
}
