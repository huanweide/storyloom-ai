/**
 * 古风雅称词库（v3.103.0）—— 让正文、动词、状态、UI 长在同一套古风语义里。
 *
 * 核心不是掉书袋，而是把「身体—动作—状态—关系」收进同一套典雅词：
 * 底层字段（affection/trust/desire/fear、attire.marks、body-zones 的 key）一律不动，
 * 只在展示层与提示词层按 ExplicitLevel 换皮，三档同源、不割裂。
 *
 * 分层：
 *  - soft     含蓄档：雅称（玉门 / 玉茎 / 后庭 / 玉足 / 酥胸 …）—— 默认
 *  - sensual  撩人档：雅称 + 情态细节（花唇含露 / 玉茎怒张 …）
 *  - explicit 直白档：玩家显式开启成人直白档时才用原词，本库不新增露骨描写
 *
 * 男女皆典雅化：男器与女器各有雅称，后庭共用「玉关 / 后庭」，不因性别而粗鄙。
 */

export type ExplicitLevel = "soft" | "sensual" | "explicit";

/** 部位 key → 三档雅称标签（female / male 分开；缺省等同 female） */
export interface ZoneLexEntry {
  soft: string;
  sensual: string;
  explicit: string;
}

export const ZONE_LEXICON: Record<string, { female: ZoneLexEntry; male?: ZoneLexEntry }> = {
  lip: { female: { soft: "樱唇", sensual: "樱唇", explicit: "唇" } },
  ear: { female: { soft: "耳", sensual: "耳", explicit: "耳" } },
  neck: { female: { soft: "玉颈", sensual: "玉颈", explicit: "颈" } },
  chest: { female: { soft: "酥胸", sensual: "雪峰", explicit: "胸" }, male: { soft: "胸膛", sensual: "胸膺", explicit: "胸" } },
  waist: { female: { soft: "柳腰", sensual: "纤腰", explicit: "腰" } },
  belly: { female: { soft: "小腹", sensual: "柔腹", explicit: "腹" } },
  butt: { female: { soft: "玉臀", sensual: "雪臀", explicit: "臀" }, male: { soft: "臀", sensual: "后丘", explicit: "臀" } },
  thigh: { female: { soft: "玉腿", sensual: "雪股", explicit: "腿" }, male: { soft: "腿", sensual: "腿", explicit: "腿" } },
  thigh_inner: { female: { soft: "腿心", sensual: "雪股内侧", explicit: "大腿内侧" } },
  thigh_back: { female: { soft: "腿弯", sensual: "股后", explicit: "大腿后侧" } },
  foot: { female: { soft: "玉足", sensual: "莲足", explicit: "足" }, male: { soft: "足", sensual: "足", explicit: "足" } },
  ankle: { female: { soft: "足踝", sensual: "踝骨", explicit: "脚踝" } },
  knee: { female: { soft: "膝弯", sensual: "膝头", explicit: "膝" } },
  shin: { female: { soft: "小腿", sensual: "胫", explicit: "小腿" } },
  hair: { female: { soft: "发丝", sensual: "青丝", explicit: "头发" } },
  face: { female: { soft: "脸颊", sensual: "香腮", explicit: "脸" } },
  shoulder: { female: { soft: "香肩", sensual: "香肩", explicit: "肩" } },
  arm: { female: { soft: "手臂", sensual: "玉臂", explicit: "手臂" } },
  hand: { female: { soft: "柔荑", sensual: "玉手", explicit: "手" } },
  back: { female: { soft: "后背", sensual: "玉背", explicit: "背" } },
  lowerback: { female: { soft: "后腰", sensual: "腰窝", explicit: "后腰" } },
  // 私密处：女器 / 男器 / 共用后庭，全部典雅化
  vagina: { female: { soft: "玉门", sensual: "花径", explicit: "小穴" } },
  penis: { female: { soft: "玉茎", sensual: "玉柱", explicit: "阳物" }, male: { soft: "玉茎", sensual: "玉柱", explicit: "阳物" } },
  anus: {
    female: { soft: "后庭", sensual: "玉关", explicit: "屁眼" },
    male: { soft: "后庭", sensual: "玉关", explicit: "屁眼" },
  },
};

/** 四轴展示名（底层字段不动，只换展示与提示词措辞） */
export const AXIS_LEXICON = {
  affection: { soft: "情分", sensual: "眷意", explicit: "好感" },
  trust: { soft: "信服", sensual: "托付", explicit: "信任" },
  desire: { soft: "情动", sensual: "春心", explicit: "情欲" },
  fear: { soft: "畏怯", sensual: "忌惮", explicit: "畏惧" },
} as const;

/** 状态标签古风化 */
export const STATUS_LEXICON: Record<string, string> = {
  imprisoned: "禁于静室",
  persuaded: "亲口应下",
  branded: "已烙印",
  marks: "留痕",
  restraints: "缚束",
  witnessed: "风声走漏",
  pendingEventsBoard: "暗室所记",
};

/** 直白词 → 含蓄雅称（按 gender 区分女器 / 男器 / 共用） */
const TERM_MAP: Array<{ re: RegExp; to: string; gender?: "female" | "male" }> = [
  // 女器 → 玉门 / 花径（男体不适用，另由性别修正改指后庭）
  { re: /小穴|阴道|蜜穴|花穴|阴户|骚穴|嫩穴|淫穴|小逼|屄/g, to: "玉门", gender: "female" },
  { re: /阴唇|花唇/g, to: "花唇", gender: "female" },
  { re: /阴蒂/g, to: "花珠", gender: "female" },
  // 男器 → 玉茎 / 玉柱
  { re: /阳物|肉棒|鸡巴|屌|命根子|大肉棒/g, to: "玉茎", gender: "male" },
  { re: /龟头|马眼/g, to: "玉冠", gender: "male" },
  // 后庭（男女共用）→ 后庭 / 玉关
  { re: /屁眼|肛门|菊门/g, to: "后庭" },
  // 通用身体部位的雅称
  { re: /大腿内侧/g, to: "腿心" },
  { re: /脚踝/g, to: "足踝" },
  { re: /脚心/g, to: "足心" },
  { re: /脚趾/g, to: "足趾" },
  { re: /膝盖/g, to: "膝头" },
  { re: /大腿/g, to: "玉腿" },
  { re: /乳头|乳尖/g, to: "花蒂" },
  { re: /胸部/g, to: "酥胸" },
  { re: /臀部/g, to: "玉臀" },
  { re: /腰肢/g, to: "柳腰" },
  { re: /皮肤|肌肤/g, to: "玉肌" },
  // 动作雅化（名词层，不新增露骨描写）
  { re: /揉弄/g, to: "揉抚" },
  { re: /塞入/g, to: "探入" },
];

export function zoneLabelLex(key: string, gender: "female" | "male" = "female", level: ExplicitLevel = "soft"): string {
  const e = ZONE_LEXICON[String(key || "")];
  if (!e) return String(key || "");
  const chosen = (gender === "male" && e.male ? e.male : e.female) || e.female;
  return chosen[level] || chosen.soft;
}

/** 把一段展示/意图文案里的直白词替换为古风雅称（含蓄档；explicit 档原样返回） */
export function elegantize(text: string, gender: "female" | "male" | null = null, level: ExplicitLevel = "soft"): string {
  if (level === "explicit") return String(text ?? "");
  let out = String(text ?? "");
  for (const item of TERM_MAP) {
    if (item.gender && gender && item.gender !== gender) continue;
    // 未指定性别时只替换男女共用的雅称，避免把男器词误套到女体
    if (item.gender && !gender) continue;
    out = out.replace(item.re, item.to);
  }
  return out;
}

export function axisLabelLex(axis: keyof typeof AXIS_LEXICON, level: ExplicitLevel = "soft"): string {
  return AXIS_LEXICON[axis]?.[level] || AXIS_LEXICON[axis].soft;
}
