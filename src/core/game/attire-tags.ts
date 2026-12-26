/**
 * 衣装标签与可见性判定（v3.94.0）
 *
 * 原则：
 *   - 严实穿在外袍/上衫/下裳底下的里衣与亵裤，外人看不见——只进「贴身自知」，绝不贴成「暴露 / 羞耻」；
 *   - 不再在 UI 上硬凑「暴露 -4 / 羞耻 -3」伪数值修正；
 *     只如实列出「外人一眼看到的」和「贴身仅自知的」，让 LLM 按人物身份和处境自然推演。
 */

export type AttireTag = "端庄" | "暴露" | "羞耻" | "顺从" | "挑衅" | "华贵";

export const ATTIRE_TAGS: AttireTag[] = ["端庄", "暴露", "羞耻", "顺从", "挑衅", "华贵"];

export const ATTIRE_TAG_NOTE: Record<AttireTag, string> = {
  端庄: "衣装端正得体",
  暴露: "衣料透薄或遮挡不足",
  羞耻: "贴身单薄或具拘束意味",
  顺从: "带有拘束或牵引痕迹",
  挑衅: "利落凌厉，不肯示弱",
  华贵: "衣料考究华美",
};

const RULES: Array<{ tag: AttireTag; words: string[] }> = [
  { tag: "端庄", words: ["袍", "氅", "披风", "斗篷", "长衫", "直裰", "官服", "礼服", "褙子", "披帛", "中衣", "儒衫"] },
  { tag: "华贵", words: ["锦", "绣", "缎", "绸", "貂", "狐裘", "华服", "凤冠", "玉带", "璎珞", "金丝", "鎏金", "珠翠", "披罗", "帝袍", "云履", "墨玉冠"] },
  { tag: "暴露", words: ["轻纱", "薄纱", "纱衣", "纱裙", "黑纱", "白纱", "透视", "抹胸", "肚兜", "低胸", "短裙", "短裤", "开衩", "裸"] },
  { tag: "羞耻", words: ["亵衣", "亵裤", "内衣", "内裤", "丁字", "肚兜", "囚衣"] },
  { tag: "顺从", words: ["绳", "链", "镣", "铐", "项圈", "颈环", "缚", "束缚", "拘束", "牵绳"] },
  { tag: "挑衅", words: ["劲装", "短打", "皮衣", "皮甲", "战裙", "红衣", "红裙", "艳", "紧身", "魔袍"] },
];

const INNER_SLOTS = new Set(["intimate", "underwear", "里衣", "内裤"]);
const SHEER_RE = /轻纱|薄纱|透明|透视|纱氅|黑纱|白纱/;

export function tagsOfGarment(name: string | null | undefined): AttireTag[] {
  const n = String(name || "").trim();
  if (!n) return [];
  const out: AttireTag[] = [];
  for (const r of RULES) {
    if (r.words.some((w) => n.includes(w))) out.push(r.tag);
  }
  return out;
}

type WornLike = { name?: unknown; state?: unknown };
type AttireLike = {
  worn?: Record<string, WornLike | undefined>;
  off?: Record<string, unknown>;
  restraints?: unknown[];
  insertables?: Array<{ name?: unknown; where?: unknown }>;
  marks?: Array<{ label?: unknown }>;
} | null | undefined;

export interface AttireGarment {
  slot: string;
  name: string;
  state: string;
  tags: AttireTag[];
}

export interface AttireVisibilityReport {
  /** 外人一眼看得见的穿戴 */
  visible: AttireGarment[];
  /** 藏在完整外层下面、仅当事人自知的贴身衣物 */
  hidden: AttireGarment[];
  /** 外显的缺失/半褪/透薄说明 */
  visibleNotices: string[];
  /** 仅自知的体内物 */
  secretItems: string[];
  /** 外显束缚与痕迹 */
  visibleMarks: string[];
}

/** 分清「外人一眼看到的」和「贴身仅自知的」 */
export function classifyAttireVisibility(attire: AttireLike): AttireVisibilityReport {
  const worn = attire && typeof attire === "object" && attire.worn && typeof attire.worn === "object" ? attire.worn : {};
  const visible: AttireGarment[] = [];
  const hidden: AttireGarment[] = [];
  const visibleNotices: string[] = [];
  const outer = worn.outer || worn["外袍"];
  const top = worn.top || worn["上衫"];
  const bottom = worn.bottom || worn["下裳"];
  const outerName = String(outer?.name || "").trim();
  const outerClosed = Boolean(outerName && String(outer?.state || "worn") === "worn" && !SHEER_RE.test(outerName));
  const topClosed = Boolean(top?.name && String(top?.state || "worn") === "worn" && !SHEER_RE.test(String(top.name)));
  const bottomClosed = Boolean(bottom?.name && String(bottom?.state || "worn") === "worn" && !SHEER_RE.test(String(bottom.name)));

  const upperCovered = outerClosed || topClosed;
  const lowerCovered = outerClosed || bottomClosed;

  for (const [slot, item] of Object.entries(worn)) {
    if (!item || typeof item !== "object") continue;
    const name = String(item.name || "").trim();
    const state = String(item.state || "worn");
    if (!name || state === "off") continue;
    const tags = tagsOfGarment(name);
    const entry: AttireGarment = { slot, name, state, tags };
    if (slot === "intimate" || slot === "里衣") {
      if (upperCovered) hidden.push(entry);
      else visible.push(entry);
    } else if (slot === "underwear" || slot === "内裤") {
      if (lowerCovered) hidden.push(entry);
      else visible.push(entry);
    } else {
      visible.push(entry);
      if (SHEER_RE.test(name)) visibleNotices.push(`${name}较薄，隐约可见内层`);
      if (state === "loose" || state === "half") visibleNotices.push(`${name}${state === "half" ? "半褪" : "松开"}`);
    }
  }

  if (!outerName && !top?.name) visibleNotices.push("上身未穿外衣");
  if (!outerName && !bottom?.name) visibleNotices.push("下身未穿下裳");

  const secretItems = Array.isArray(attire?.insertables)
    ? attire.insertables.map((x) => String(x?.name || "").trim()).filter(Boolean)
    : [];
  const visibleMarks: string[] = [];
  if (Array.isArray(attire?.restraints)) {
    for (const r of attire.restraints) {
      if (r) visibleMarks.push(String(r));
    }
  }
  if (Array.isArray(attire?.marks)) {
    for (const m of attire.marks) {
      const lb = String(m?.label || "").trim();
      if (lb) visibleMarks.push(lb);
    }
  }

  return { visible, hidden, visibleNotices, secretItems, visibleMarks };
}

/** 从 AttireState / {worn} 里读出此刻外显衣裳标签（严实遮挡下的里衣/亵裤不计入外显标签） */
export function attireTagsOf(attire: AttireLike): { tags: AttireTag[]; garments: AttireGarment[] } {
  const vis = classifyAttireVisibility(attire);
  const all = new Set<AttireTag>();
  for (const g of vis.visible) {
    if (INNER_SLOTS.has(g.slot)) {
      g.tags.forEach((t) => all.add(t));
    } else {
      g.tags.forEach((t) => all.add(t));
    }
  }
  return {
    tags: ATTIRE_TAGS.filter((t) => all.has(t)),
    garments: vis.visible,
  };
}

/** 兼容旧调用签名：已取消虚假交涉扣分，统一返回空修正（由 LLM 依据可见事实自然推演） */
export function attireAdjustments(_tags: AttireTag[]): Array<{ reason: string; value: number }> {
  return [];
}

/** 兼容旧调用签名：恒返回 0，绝不再硬扣「暴露 -4 / 羞耻 -3」 */
export function attireCheckModifier(_tags: AttireTag[]): number {
  return 0;
}
