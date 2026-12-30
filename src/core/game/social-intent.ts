/**
 * 社交互动 → 推演意图（v3.33.0）
 *
 * 右侧「互动」里，玩家选一个人、选一种互动（说话 / 切磋 / 杀死 / 赠送 / 交易），
 * 可以写提示词、拿出物品、附带条件、选一个地点。这里把这些合成一段交给正文回合机器
 * （action custom）的「推演意图」文字。
 *
 * 铁律（与 body-intent.ts 一致）：
 *   ① 玩家写下的任何提示词都只是「推演意图 / 推演建议」，不是既定事实，也不是要逐字照抄的台词；
 *   ② 提示词短，模型可以按意图补全细节、衔接上下文，但不得改变对象与核心意图；
 *   ③ 判定失败 / 被拒绝 / 被挡下 / 被打断，失败的只是「这一步」，意图保留，下一轮还可以继续。
 *   ④ 每种互动都不预设结果：切磋不预设输赢、更不是杀人；杀死不是既定死亡；
 *      赠送未收下不算已给；交易未成交前物品不转移。
 *   ⑤ 地点只是「玩家选择这一幕发生在哪里」的建议：没选就交给正文按当前处境决定。
 */

export type SocialKind = "speak" | "spar" | "kill" | "gift" | "trade";

export const SOCIAL_KINDS: SocialKind[] = ["speak", "spar", "kill", "gift", "trade"];

export const SOCIAL_KIND_LABEL: Record<SocialKind, string> = {
  speak: "说话",
  spar: "切磋",
  kill: "杀死",
  gift: "赠送",
  trade: "交易",
};

/** 给界面用的一句话说明。 */
const SOCIAL_KIND_HELP: Record<SocialKind, string> = {
  speak: "当面对话，把想说的话交给正文推演；对方的回应演在正文里。",
  spar: "当面的武艺 / 法术比试；胜负由正文推演，不是杀人。",
  kill: "起了杀意并动手；成败与后果由正文推演，不是既定死亡。",
  gift: "递出某物送人；对方可以收、不收或回礼，未收下不算已给。",
  trade: "讨价还价的开局 / 报价；对方可以还价、拒绝或接受，未成交前物品不转移。",
};

export interface SocialIntentInput {
  kind: SocialKind;
  /** 玩家 / 发起者名（如 阮白） */
  actorName: string;
  /** 对象名（必填；isSelf 时可等于 actorName 或留空） */
  targetName: string;
  /** 玩家写的提示词（可空） */
  text?: string;
  /** 涉及的物品（赠送的礼 / 交易里拿出的东西 / 切磋时用的兵器…） */
  items?: string[];
  /** 交易里想要对方拿出的东西 / 希望换到的东西（v3.35.0：从对方背包里点选的） */
  want?: string[];
  /** 附带条件 / 承诺（如「我欠你人情，替你杀一个人」「加上你的座上宾身份」） */
  terms?: string[];
  /** 玩家选择的地点（可空 = 交给正文按当前处境） */
  place?: string;
  /** 环境 / 氛围补充（可空） */
  setting?: string;
  /** 此刻所在（可空） */
  currentPlace?: string;
  /** 此刻时间（可空，如「第3日·午」） */
  timeLabel?: string;
  /** 对自己（自言自语 / 自我切磋之类）；选地点同样可用 */
  isSelf?: boolean;
}

const LIMITS = {
  name: 40,
  text: 400,
  item: 60,
  list: 6,
  place: 60,
  currentPlace: 60,
  setting: 120,
  time: 40,
} as const;

/** 运行时守卫：非法 kind 一律不生成意图（返回 ""），describeSocialKind 给兜底说明。 */
export function isSocialKind(v: unknown): v is SocialKind {
  return typeof v === "string" && (SOCIAL_KINDS as string[]).includes(v);
}

/** 一句话说明（给 UI 用）。非法值不抛错，返回兜底文案。 */
export function describeSocialKind(k: SocialKind): string {
  if (!isSocialKind(k)) return "未知的互动类型。";
  return `${SOCIAL_KIND_LABEL[k]}：${SOCIAL_KIND_HELP[k]}`;
}

function clean(v: unknown): string {
  return String(v ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 截到 max 个字符（含省略号）；没超长就原样返回。 */
function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, Math.max(0, max - 1)) + "…";
}

function normalizeList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const it of raw) {
    const v = clip(clean(it), LIMITS.item);
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
    if (out.length >= LIMITS.list) break;
  }
  return out;
}

const HEADER_TAIL = "推演意图（只是意图与推演建议，不是既定事实，也不是必须逐字照抄的台词）】";
const ATTEMPT =
  "这只是一次尝试：若被拒绝、被挡下、被打断或失败，只写这一步没成与原因；意图保留——不换对象、不改立场、不改写成别的走向。";

/**
 * 合成交给引擎的「推演意图」文本。
 *
 * 最小门槛（返回 "" = 没内容，不该发）：
 *   - targetName 为空且不是 isSelf；
 *   - kind 非法；
 *   - speak 没写 text；gift 既没物品也没 text；trade 既没物品、也没条件、也没 text。
 * 切磋 / 杀死 只需要对象即可生成最小意图文本。
 */
export function buildSocialIntent(input: SocialIntentInput): string {
  if (!input || typeof input !== "object") return "";
  const kindRaw = (input as { kind?: unknown }).kind;
  if (!isSocialKind(kindRaw)) return "";
  const kind = kindRaw;

  const actor = clip(clean(input.actorName) || "我", LIMITS.name);
  let target = clip(clean(input.targetName), LIMITS.name);
  const isSelf = !!input.isSelf || (!!target && target === actor);
  if (!target) {
    if (isSelf) target = actor;
    else return "";
  }
  const other = isSelf ? "自己" : target;

  const text = clip(clean(input.text), LIMITS.text);
  const items = normalizeList(input.items);
  const want = kind === "trade" ? normalizeList(input.want) : [];
  const terms = normalizeList(input.terms);
  const place = clip(clean(input.place), LIMITS.place);
  const currentPlace = clip(clean(input.currentPlace), LIMITS.currentPlace);
  const setting = clip(clean(input.setting), LIMITS.setting);
  const time = clip(clean(input.timeLabel), LIMITS.time);

  // 最小内容门槛：没内容的互动不生成（避免空气泡 / 空交易）
  if (kind === "speak" && !text) return "";
  if (kind === "gift" && !items.length && !text) return "";
  if (kind === "trade" && !items.length && !want.length && !terms.length && !text) return "";

  const label = SOCIAL_KIND_LABEL[kind];
  const lines: string[] = [];
  lines.push(`【${label} · ${HEADER_TAIL}`);

  let main = "";
  switch (kind) {
    case "speak":
      main = isSelf ? `${actor}想自言自语，想说的是：「${text}」` : `${actor}当面对${target}开口，想说的是：「${text}」`;
      break;
    case "spar":
      main = isSelf
        ? `${actor}想独自演练、与自己对招（自我切磋）。`
        : `${actor}想与${target}当面切磋武艺 / 法术。`;
      break;
    case "kill":
      main = `${actor}对${other}动了杀意，想动手杀了${other}。`;
      break;
    case "gift":
      if (isSelf) {
        main = items.length
          ? `${actor}想留给自己一件东西：${items.join("、")}。`
          : `${actor}想给自己留一样东西（见玩家写的提示词）。`;
      } else {
        main = `${actor}想把${items.length ? items.join("、") : "一件东西"}当面送给${target}。`;
      }
      break;
    case "trade":
      main = isSelf
        ? `${actor}想盘算一笔交易（与自己权衡，讨价还价的开局 / 报价）。`
        : `${actor}想与${target}做一笔交易——这是讨价还价的开局 / 报价。`;
      break;
  }
  lines.push(main);

  // 玩家写的提示词 / 物品 / 条件 / 环境
  const facts: string[] = [];
  if (text && kind !== "speak") facts.push(`- 玩家写的提示词（只是意图，不是已经发生的事）：${text}`);
if (items.length) {
    if (kind === "speak") facts.push(`- 提到的物品：${items.join("；")}`);
    else if (kind === "spar") facts.push(`- 拿出 / 使用的物品（兵器、法器…）：${items.join("；")}`);
    else if (kind === "kill") facts.push(`- 使用的物品 / 兵器：${items.join("；")}`);
    else if (kind === "trade") facts.push(`- ${isSelf ? "自己" : actor}这边拿出的东西 / 报价：${items.join("；")}`);
    // gift：礼物已在主句里写出，不重复
}
if (want.length) {
  facts.push(
    `- ${actor}想从${target}那里换到 / 希望${target}拿出的东西：${want.join("；")}（${target}愿不愿意拿出、有没有，由正文推演；未成交前不算${actor}的）`,
  );
}
if (terms.length) {
    facts.push(
      kind === "trade"
        ? `- 附带条件 / 想要的回报 / 承诺：${terms.join("；")}`
        : `- 附带条件 / 承诺（只是意图，尚未成立）：${terms.join("；")}`,
    );
  }
  if (setting) facts.push(`- 环境 / 氛围补充：${setting}`);
  lines.push(...facts);

  // 地点：玩家选了就安排在这一幕；没选就交给正文按当前处境
  if (place) {
    lines.push(`- 地点（玩家选择）：${place}——正文要把这一幕安排在${place}（可从当前处前往）；`);
  } else {
    lines.push("- 地点：玩家没有指定——由正文按当前处境决定这一幕发生在哪里。");
  }
  // 此刻所在：currentPlace（或只有 timeLabel）存在才写
  if (currentPlace || time) {
    lines.push(`- 此刻在：${currentPlace || "所在未详"}${time ? `（${time}）` : ""}。`);
  }

  // 该 kind 的硬约束
  const rules: string[] = [];
  let guide = "";
  switch (kind) {
    case "speak":
      rules.push(
        "- 这只是玩家想说的意思（说话意图），不是已经说出口的既定事实；正文可顺着意思写成自然的对话与神态、按意图补全细节与衔接上下文，但不要原文照抄成固定台词。",
      );
      guide = isSelf
        ? `请顺着这条意图推演：把${actor}这番话的落点、自己的心绪与之后的行动写出来。`
        : "请接着推演这一段面对面的交谈：按当前处境、在场的人、两人的关系与对方一贯的立场，写出对方的回应（也可能是沉默、反问、打断、不悦或答非所问）；这一步成不成、对方怎么接，由处境与判定决定。";
      break;
    case "spar":
      rules.push(
        "- 这是当面的武艺 / 法术比试意图：接不接、怎么交手、用什么招式、谁占上风、最后谁胜谁负，由正文按双方实力、状态与处境推演——胜负未定。",
      );
      rules.push("- 只是比试，不是杀人：不要写成取对方性命、致残或死亡。");
      guide = "请结合当前处境与对方的性格、立场，推演对方接不接受这场比试、怎么出手、最后谁胜谁负。";
      break;
    case "kill":
      rules.push(
        "- 这是杀意与动手的意图：是否得手、会不会被挡下 / 反制 / 被旁人拦下、后果如何，由正文按处境、双方实力与判定推演——不是既定死亡，不要预设已经得手或对方已死。",
      );
      guide = "请结合当前处境、在场的人与对方一贯的立场，推演这一下的结果与之后的局面。";
      break;
    case "gift":
      rules.push(
        `- 这是递出某物的意图：${other}可以收下、不收、推辞或回礼；未收下之前不算已给，物品不转移。`,
      );
      guide = `请结合当前处境、两人的关系与对方一贯的立场，推演${other}收不收、怎么回应。`;
      break;
    case "trade":
      rules.push(
        "- 这是讨价还价的开局 / 报价：对方可以还价、拒绝或接受；未明确成交之前不得视为已成交，物品不转移，承诺也不作数。",
      );
      guide = "请结合当前处境、两人的关系与对方一贯的立场，推演对方的还价、拒绝或接受。";
      break;
  }
  lines.push(...rules);
  lines.push(guide);
  lines.push(ATTEMPT);
  return lines.join("\n");
}

/* ── v3.36.0：交易进「世界动静」─────────────────────────────────────────────
 * 用户：「交易也没显示」。玩家点下交易的送出后，走的仍是正文回合（action custom）；
 * 这里把那段【交易 · 推演意图】文字读回来，记一条 world 动静（verb=trade → feed「交易」栏）。
 * 只是「提出报价」这一件事被记下；成没成、换没换成，仍由正文推演，未成交不动背包。
 */

export interface TradeIntentFacts {
  actor: string;
  target: string;
  /** 我方拿出的 */
  give: string[];
  /** 想从对方那里换到的 */
  want: string[];
  /** 附带条件 / 回报 / 承诺 */
  terms: string[];
  /** 玩家附言（只是意图） */
  note: string;
}

/** 从 buildSocialIntent 产出的交易意图文字里读回事实；不是交易意图就返回 null。 */
export function parseTradeIntent(raw: string): TradeIntentFacts | null {
  const text = String(raw || "").trim();
  if (!/^【交易\s*·\s*推演意图/.test(text)) return null;
  const main = text.match(/^(.+?)想与(.+?)做一笔交易/m);
  if (!main) return null;
  const actor = main[1].trim().slice(0, 30);
  const target = main[2].trim().slice(0, 30);
  if (!actor || !target || actor === target) return null;
  const pick = (re: RegExp): string => {
    const m = text.match(re);
    return m ? m[1].trim() : "";
  };
  const splitList = (s: string): string[] =>
    s
      ? s
          .split(/[；;]/)
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 8)
      : [];
  // 注意：buildSocialIntent 用「；」连接多件物品，用「、」连接同一件物品的多段描述，
  // 这里只按「；」拆，避免把「半包药材、旧帕子」式的单件描述拆碎。
  const give = splitList(pick(/- [^\n]*?这边拿出的东西 \/ 报价：([^\n]+)/));
  const wantRaw = pick(/- [^\n]*?想从.+?那里换到 \/ 希望.+?拿出的东西：([^\n]+)/);
  const want = splitList(wantRaw.replace(/（[^）]*）\s*$/, "").trim());
  const terms = splitList(pick(/- 附带条件 \/ 想要的回报 \/ 承诺：([^\n]+)/));
  const note = pick(/- 玩家写的提示词（只是意图，不是已经发生的事）：([^\n]+)/).slice(0, 160);
  if (!give.length && !want.length && !terms.length && !note) return null;
  return { actor, target, give, want, terms, note };
}

/** 交易意图 → 一条世界动静（只是报价，未成交）。玩家名以存档里的扮演名为准。 */
export function buildTradeLogEntries(
  raw: string,
  playerName: string,
  round: number
): import("./world-social").SocialLogEntry[] {
  const t = parseTradeIntent(raw);
  if (!t) return [];
  const actor = String(playerName || "").trim() || t.actor;
  const bits: string[] = [];
  if (t.give.length) bits.push(`拿出 ${t.give.join("、")}`);
  if (t.want.length) bits.push(`想换 ${t.want.join("、")}`);
  if (t.terms.length) bits.push(`条件：${t.terms.join("；")}`);
  if (t.note) bits.push(`附言：${t.note}`);
  const text = `${actor}向${t.target}提出交易：${bits.join("；") || "开了个口"}。（只是报价，还没成交）`;
  const entry: import("./world-social").SocialLogEntry = {
    id: `soc-trade-${round}-${actor}-${t.target}`,
    round,
    actor,
    target: t.target,
    verb: "trade",
    text,
    outcome: "waiting",
    knownBy: [actor, t.target],
  };
  return [entry];
}
