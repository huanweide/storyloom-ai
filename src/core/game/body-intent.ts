/**
 * 身体互动 → 推演意图（v3.31.0）
 *
 * 玩家在「互动页」点部位、写提示词、选背包物品后，这里把几样东西合成一段交给游戏引擎的文字。
 * 三条铁律（来自用户 2026-12-19 的要求）：
 *   ① 玩家写下的任何提示词都只是「推演建议 / 意图」，不是既定事实，也不是要逐字照搬的台词；
 *   ② 提示词短，模型可以按意图补全细节、衔接上下文、优化逻辑，但不得改变对象与核心意图；
 *   ③ 判定失败 / 受阻 / 大失败，失败的只是「这一步」，意图保留，下一轮还可以继续。
 * 另有一条性别逻辑修正：男角色没有「小穴」，写成「小穴」的会被改指为屁眼。
 */

export type IntentGender = "female" | "male";

/** 从角色卡的 gender 字段读出性别；读不出来就是「未确认」（不显示素材）。 */
export function normalizeBodyGender(raw: unknown): IntentGender | null {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s) return null;
  if (/^(女|女性|女生|姑娘|female|f|woman|girl)$/.test(s)) return "female";
  if (/^(男|男性|男生|男子|male|m|man|boy)$/.test(s)) return "male";
  return null;
}

export function bodyGenderLabel(g: IntentGender | null | undefined): string {
  return g === "female" ? "女" : g === "male" ? "男" : "性别待确认";
}

/** 男角色：把女性专有的说法改指为后庭一带，避免出现「男的玉门」。雅称与直白词都认。 */
const MALE_TEXT_FIX: Array<[RegExp, string]> = [
  [/小穴|玉门|花径|桃源|阴道|蜜穴|花穴|阴户|骚穴|嫩穴|淫穴|阴唇|花唇|阴蒂|花珠/g, "后庭"],
  [/小逼|屄/g, "后庭"],
];

export function adaptBodyTextForGender(text: string, gender: IntentGender | null | undefined): string {
  const raw = String(text ?? "");
  if (gender !== "male") return raw;
  let out = raw;
  for (const [re, rep] of MALE_TEXT_FIX) out = out.replace(re, rep);
  return out;
}

export function adaptZoneLabelForGender(label: string, gender: IntentGender | null | undefined): string {
  const l = String(label ?? "").trim();
  if (gender === "male" && /^(小穴|玉门|花径|桃源|阴道|蜜穴|花穴|阴户)$/.test(l)) return "后庭";
  return l;
}

export interface BodyIntentInput {
  /** 主角名（我） */
  actorName?: string;
  /** 互动对象（可以就是主角自己） */
  targetName?: string;
  isSelf?: boolean;
  /** 选中的部位中文名（如「腿」「小穴」） */
  zoneLabel?: string;
  /** 部位给出的那一句示范（可能已经含对象名） */
  zoneText?: string;
  /** 玩家自己写的提示词（短句即可） */
  customText?: string;
  /** 使用背包里的哪件物品 */
  itemName?: string;
  /** 对象的性别（用来修正逻辑，如男角色→屁眼） */
  gender?: IntentGender | null;
  /** 此刻所在位置（实时） */
  placeLabel?: string;
  /** 此刻时间（可选，如「第3日·午」） */
  timeLabel?: string;
}

/**
 * 合成交给引擎的「推演意图」。没有任何动作（部位、物品、提示词都没有）时返回 null。
 */
export function buildBodyIntent(input: BodyIntentInput): string | null {
  const actor = String(input.actorName ?? "").trim() || "我";
  const target = String(input.targetName ?? "").trim();
  if (!target) return null;
  const gender = input.gender ?? null;
  const item = String(input.itemName ?? "").trim();
  const rawCustom = String(input.customText ?? "").trim();
  const custom = adaptBodyTextForGender(rawCustom, gender);
  const label = adaptZoneLabelForGender(String(input.zoneLabel ?? "").trim(), gender);
  const hint = adaptBodyTextForGender(String(input.zoneText ?? "").trim(), gender);
  const isSelf = !!input.isSelf || target === actor;
  const possessive = isSelf ? "自己的" : `${target}的`;

  // 动作意图：玩家亲手写的优先；没写就用部位示范句；再没有就用部位 + 物品拼一句。
  let action = custom || hint;
  if (!action && label && item) action = `用${item}碰${possessive}${label}`;
  if (!action && label) action = `碰${possessive}${label}`;
  if (!action && item) action = `用${item}${isSelf ? "取悦自己" : `对${target}做`}`;
  if (!action) return null;

  const place = String(input.placeLabel ?? "").trim();
  const time = String(input.timeLabel ?? "").trim();
  const lines: string[] = [];
  lines.push("【身体互动 · 推演意图（只是意图与推演建议，不是既定事实，也不是必须逐字照搬的台词）】");
  lines.push(
    isSelf
      ? `${actor}想对自己的身体做（自慰、取悦自己）：${action}。`
      : `${actor}想对${target}做：${action}。`,
  );
  const detail: string[] = [];
  if (label) detail.push(`部位：${label}`);
  if (item) detail.push(`借助物品：${item}`);
  if (detail.length) lines.push(`- ${detail.join("；")}`);
  if (custom) lines.push(`- 我写的提示词（只是意图，不是已经发生的事）：${custom}`);
  if (place || time) lines.push(`此刻在：${place || "所在未详"}${time ? `（${time}）` : ""}。`);
  lines.push(
    isSelf
      ? "请顺着这条意图推演：把动作、身体反应、呼吸与感受补全得连贯、具体；提示词只是短句时，按它的方向扩写细节与衔接，但不要改变我在对谁做、做什么，也不要轻易违背我的提示词、把意图改成别的走向。"
      : "请结合当前处境、在场的人、我们的关系与对方一贯的立场，把这条意图补全成一次完整、连贯的尝试再推演：提示词短时按意图扩写细节、衔接上下文、把逻辑理顺，但不要改变我的对象与意图，也不要轻易违背我的提示词。",
  );
  lines.push(
    "得不得手由处境、对方的反应与判定决定——这是「尝试」，不是已经发生的事实；正文里不要把我这段提示词当作已发生的事，也不要把它原文照抄成既定事实或角色台词。若被拦下、被推开、被打断、被制住、被打醒或彻底失败，只写这一步没得手与原因；我的意图仍然保留，之后可以继续。",
  );
  return lines.join("\n");
}

/** 常用的一句摘要（界面预览用）。 */
export function bodyIntentHeadline(input: BodyIntentInput): string {
  const isSelf = !!input.isSelf || input.targetName === input.actorName;
  const label = adaptZoneLabelForGender(String(input.zoneLabel ?? "").trim(), input.gender ?? null);
  const custom = adaptBodyTextForGender(String(input.customText ?? "").trim(), input.gender ?? null);
  const item = String(input.itemName ?? "").trim();
  const bits: string[] = [];
  if (label) bits.push(`部位 ${label}`);
  if (custom) bits.push(`「${custom.slice(0, 24)}${custom.length > 24 ? "…" : ""}」`);
  if (item) bits.push(`用 ${item}`);
  if (!bits.length) bits.push("（还没选部位、没写提示词）");
  return `${isSelf ? "对自己" : `对${input.targetName || "对方"}`}：${bits.join(" · ")}`;
}

// ── 面对面：说话（v3.32.0）────────────────────────────────────────────────────
// 斯瑞：「互动本身就是面对面，应该是右侧互动，结果推演全部反应在正文，传音是远程」
// 所以互动页里的「说话」不做成独立聊天框（不直接回气泡）：把玩家想说的话合成为一条
// 「面对面 · 说话推演意图」，和身体互动一样交给正文回合机器（onAct → act("custom", …)），
// 对方的回应、沉默、打断、拒绝都演在正文里；远程说话仍走「传音」。

export interface SpeechIntentInput {
  actorName?: string;
  targetName?: string;
  /** 玩家想说的话（短句/提示词/一句台词都行） */
  text?: string;
  /** 可选：说话的方式（语气、神态、动作） */
  tone?: string;
  placeLabel?: string;
  timeLabel?: string;
}

export function buildSpeechIntent(input: SpeechIntentInput): string | null {
  const actor = String(input.actorName ?? "").trim() || "我";
  const target = String(input.targetName ?? "").trim();
  const text = String(input.text ?? "").replace(/\r/g, "").trim().slice(0, 400);
  if (!target || !text) return null;
  const tone = String(input.tone ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  const place = String(input.placeLabel ?? "").trim();
  const time = String(input.timeLabel ?? "").trim();
  const lines: string[] = [];
  lines.push("【面对面 · 说话推演意图（只是意图与推演建议，不是既定事实，也不是必须逐字照搬的台词）】");
  lines.push(`${actor}当面对${target}开口${tone ? `（${tone}）` : ""}，想说的是：「${text}」`);
  lines.push("- 这是玩家想对面前这个人说的话：正文可以顺着意思写成自然的对话与神态，但不要把它当成旁白里的既成事实，也不要原文照抄成固定台词。");
  if (place || time) lines.push(`此刻在：${place || "所在未详"}${time ? `（${time}）` : ""}。`);
  lines.push("请接着推演这一段面对面的交谈：按当前处境、在场的人、两人的关系与对方一贯的立场，写出对方的回应（也可能是沉默、反问、打断、不悦或答非所问）；这一步成不成、对方怎么接，由处境与判定决定。");
  lines.push("这只是一次交谈的尝试：若这句话没说完、被岔开、被挡回或彻底没得到回应，只写这一步没成与原因；玩家想说的意思仍然保留，不要因此换对象、改立场或把意图改成别的走向。");
  return lines.join("\n");
}