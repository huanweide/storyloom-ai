/**
 * 衣装标签（v3.80.0 · 跑团桌面）
 *
 * 换装不是皮肤：一件衣裳写在桌上，是可以被检定官读到的一行规则。
 * 从衣裳的名字里认标签（不新增字段、不动老档），再把标签折成检定修正：
 *   华贵 ↑ 先声夺人 ／ 端庄 ↑ 让人愿意多听 ／ 挑衅 ↑ 气势不让人
 *   暴露 ↓ 正经交涉先打折扣 ／ 羞耻 ↓ 心神难安 ／ 顺从 ↑ 支配气场更足
 * 全部是确定性纯函数，可单测；检定官与桌面读的是同一份结论。
 */

export type AttireTag = "端庄" | "暴露" | "羞耻" | "顺从" | "挑衅" | "华贵";

export const ATTIRE_TAGS: AttireTag[] = ["端庄", "暴露", "羞耻", "顺从", "挑衅", "华贵"];

/** 每个标签在桌面上的一句人话 */
export const ATTIRE_TAG_NOTE: Record<AttireTag, string> = {
  端庄: "衣装端正，她愿意听你把话说完",
  暴露: "衣料遮不住什么，正经话先打了折扣",
  羞耻: "贴身单薄，她心里发窘、定不下神",
  顺从: "衣着带着驯顺的意味，气势上先低了一头",
  挑衅: "一身不肯示弱的打扮，叫人不敢轻慢",
  华贵: "衣料华贵，站在人前先声夺人",
};

const RULES: Array<{ tag: AttireTag; words: string[] }> = [
  { tag: "端庄", words: ["袍", "氅", "披风", "斗篷", "长衫", "直裰", "官服", "礼服", "褙子", "披帛", "中衣", "儒衫"] },
  { tag: "华贵", words: ["锦", "绣", "缎", "绸", "貂", "狐裘", "华服", "凤冠", "玉带", "璎珞", "金丝", "鎏金", "珠翠", "披罗"] },
  { tag: "暴露", words: ["轻纱", "薄纱", "纱衣", "纱裙", "黑纱", "白纱", "露", "抹胸", "肚兜", "低胸", "短裙", "短裤", "开衩", "透视", "裸"] },
  { tag: "羞耻", words: ["亵衣", "亵裤", "内衣", "内裤", "丁字", "肚兜", "贴身", "囚衣"] },
  { tag: "顺从", words: ["绳", "链", "镣", "铐", "项圈", "颈环", "缚", "束缚", "拘束", "牵绳"] },
  { tag: "挑衅", words: ["劲装", "短打", "皮衣", "皮甲", "战裙", "红衣", "红裙", "艳", "紧身"] },
];

/** 一件衣裳叫什么 → 它读起来像什么标签（不认识的名字返回空数组，不乱贴） */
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
type AttireLike = { worn?: Record<string, WornLike | undefined>; off?: Record<string, unknown> } | null | undefined;

export interface AttireGarment {
  slot: string;
  name: string;
  tags: AttireTag[];
}

/** 从 AttireState / {worn} 里读出「此刻穿在身上」的每件衣裳与标签（脱下的不计） */
export function attireTagsOf(attire: AttireLike): { tags: AttireTag[]; garments: AttireGarment[] } {
  const worn = attire && typeof attire === "object" && attire.worn && typeof attire.worn === "object" ? attire.worn : {};
  const garments: AttireGarment[] = [];
  const all = new Set<AttireTag>();
  for (const [slot, item] of Object.entries(worn)) {
    if (!item || typeof item !== "object") continue;
    const name = String(item.name || "").trim();
    const state = String(item.state || "worn");
    if (!name || state === "off") continue;
    const tags = tagsOfGarment(name);
    tags.forEach((t) => all.add(t));
    garments.push({ slot, name, tags });
  }
  return { tags: ATTIRE_TAGS.filter((t) => all.has(t)), garments };
}

/** 标签折成检定修正：每条修正都写明理由与数值；合计收在 ±10 内 */
export function attireAdjustments(tags: AttireTag[]): Array<{ reason: string; value: number }> {
  const five: Partial<Record<AttireTag, { reason: string; value: number }>> = {
    华贵: { reason: "衣装华贵，先声夺人", value: 6 },
    端庄: { reason: "衣装端庄，她愿意多听两句", value: 4 },
    挑衅: { reason: "衣装挑衅，气势上不肯示弱", value: 4 },
    顺从: { reason: "衣装驯顺，气势上先低了一头", value: 3 },
    暴露: { reason: "衣着太露，正经交涉先打了折扣", value: -4 },
    羞耻: { reason: "衣料单薄，她心神难安", value: -3 },
  };
  const set = new Set(tags);
  const out: Array<{ reason: string; value: number }> = [];
  for (const t of ATTIRE_TAGS) {
    if (!set.has(t)) continue;
    const hit = five[t];
    if (hit) out.push({ reason: hit.reason, value: hit.value });
  }
  return out;
}

/** 合计修正（±10 封顶）。没有标签、或正负相抵为 0 时返回 0。 */
export function attireCheckModifier(tags: AttireTag[]): number {
  const sum = attireAdjustments(tags).reduce((s, a) => s + a.value, 0);
  return Math.max(-10, Math.min(10, sum));
}
