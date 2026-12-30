/**
 * v3.95：正文 ⇄ 城镇（坊市/暗牢）之间的「出行推演」。
 *
 * 问题：以前点右栏「城镇」就直接弹面板，正文没有任何告假/离开的过场；
 * 回来时也只是把面板卸载掉，同行的人完全不知道刚才发生过什么，下一轮接得非常硬。
 *
 * 现在的约定：
 *   1. 去城镇之前必须先推演一轮「为什么要去 + 怎么离开眼前的人与处境」；
 *      被拦住 / 被束缚 / 对方不放行就停在这一轮，玩家可以再推演设法脱身（attempt 递增）。
 *   2. 只有模型明确判定走成才打开城镇；走成时引擎把 places.current 记到坊市。
 *   3. 返回正文时再推演一轮「归来回话」；城镇/暗牢这期间写入的待消费事件与胶囊记忆
 *      会随 pendingEventsBoard 一起注入，引擎再按最近状态、地点、衣着与记忆自然接上。
 *
 * 判定标记由模型在正文末尾输出（不会显示给玩家），缺标记时用保守关键词兜底。
 */

export type TownTravelKind = "depart" | "return";

export interface TownTravelRequest {
  kind: TownTravelKind;
  /** depart：目的地（默认坊市）；return：不用传 */
  destination?: string;
  /** depart：脱身尝试计数（1 起，仅后台兼容用，不强行展示给玩家） */
  attempt?: number;
  /** depart：玩家可选补充的出行提示词（说辞、同行人、快慢方式等） */
  hint?: string;
  /** depart：normal=正常推演前往；force=强行突围离开（带代价风险） */
  mode?: "normal" | "force";
  /** return：回到出发前的地点 */
  returnTo?: string;
}

export interface TownTravelOutcome {
  kind: TownTravelKind;
  /** depart：是否成功离开并抵达；return：恒 true（已回到正文原处） */
  arrived: boolean;
  /** 没走成时给玩家看的原因 */
  reason: string;
  /** 剥掉隐藏标记后的干净正文 */
  cleanNarrative: string;
  /** 标记/兜底判定的来源，方便排查与测试 */
  source: "marker" | "fallback";
}

export const TOWN_DESTINATION = "坊市";

const INSIDE_TOWN_RE =
  /(坊市|集市|城镇|落石镇|回春堂|周伯茶摊|茶摊|青砚剑斋|剑斋|霓裳阁|衣铺|幽阁|黑门|黑市|奴隶市场|暗牢|竞技场|擂台|行商|药铺|街口|长街|街角)/;

/** 判断当前地点是否已经身处城镇内部（身处城内则进出免拦截、免多余出行推演） */
export function isPlaceInsideTown(place: string | null | undefined): boolean {
  const s = String(place || "").trim();
  if (!s) return false;
  return INSIDE_TOWN_RE.test(s);
}

const MARKER_RE = /\[\[\s*TRAVEL\s*:\s*(ARRIVED|RETURNED|BLOCKED)(?:\s*[:：]\s*([^\]]*))?\]\]\s*/gi;

/** 从正文里剥离 [[TRAVEL:...]] 标记；取最后一个作为本轮结论。 */
export function extractTownTravelMarker(raw: string): {
  clean: string;
  status?: "ARRIVED" | "RETURNED" | "BLOCKED";
  reason?: string;
} {
  const text = String(raw || "");
  let last: { status: "ARRIVED" | "RETURNED" | "BLOCKED"; reason?: string } | undefined;
  let m: RegExpExecArray | null;
  MARKER_RE.lastIndex = 0;
  while ((m = MARKER_RE.exec(text))) {
    const status = String(m[1] || "").toUpperCase() as "ARRIVED" | "RETURNED" | "BLOCKED";
    last = { status, reason: String(m[2] || "").replace(/[\[\]<>「」【】]/g, "").trim().slice(0, 80) || undefined };
  }
  // 有时模型会把「故标：未成行 / 此处已获放行，写未成行」这类幕后分析写进正文；成行判定之后统一剥掉这些元叙述行。
  const clean = text
    .replace(MARKER_RE, "")
    .split(/\r?\n/)
    .filter((line) => !/(故标\s*[:：]|此处离开已获放行|写未成行|故未到坊市|只标不确|标记应为\s*TRAVEL)/.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { clean, ...(last || {}) };
}

const BLOCKED_RE = /(没能走成|没走成|未能成行|没能成行|没能离开|没能脱身|走不成|走不脱|脱不了身|脱不开身|被拦下|被拦住|拦住了|拦住|拦下问话|被按住|按住|被拽住|拽住|扣住|不放行|不让走|不肯放行|别想走|走不出|留在原地|还在原地|仍停在原地|出不去|寸步难行|被堵住去路|门被堵|被捆|绑着|束着|堵着嘴|伤重|走不动|只能作罢|只好作罢|算了，走不成|今天走不了)/g;
const ARRIVED_RE = /((?:抵达|到了|来到|走进|踏进|进入|跨进|迈入|步入|进了|进城了?|赶到)[^。！？\n]{0,14}(?:坊市|城镇|集市|城门|街口|长街|暗牢|城里|城中))|((?:坊市|城镇|集市)[^。！？\n]{0,10}(?:到了|已在眼前|就在眼前|已在脚下))/g;

function lastIndex(re: RegExp, text: string): number {
  re.lastIndex = 0;
  let idx = -1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    idx = m.index;
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return idx;
}

/** 解析本轮出行推演结果（纯函数，供引擎与测试使用）。 */
export function resolveTownTravelOutcome(req: TownTravelRequest, rawNarrative: string): TownTravelOutcome {
  const { clean, status, reason } = extractTownTravelMarker(rawNarrative);
  const text = String(clean || "");
  if (req.kind === "return") {
    return {
      kind: "return",
      arrived: true,
      reason: "",
      cleanNarrative: text,
      source: status === "RETURNED" || status === "ARRIVED" ? "marker" : "fallback",
    };
  }

  if (status === "ARRIVED") {
    return { kind: "depart", arrived: true, reason: "", cleanNarrative: text, source: "marker" };
  }
  if (status === "BLOCKED") {
    const fallbackReason = reason || lastBlockedSentence(text) || "被拦住了，暂时走不开";
    return { kind: "depart", arrived: false, reason: fallbackReason, cleanNarrative: text, source: "marker" };
  }

  // 无标记：保守关键词兜底。以最后出现的一个信号为准——先被拦后趁隙走了，算走成；先到了又被人拖回去，算没走成。
  const b = lastIndex(BLOCKED_RE, text);
  const a = lastIndex(ARRIVED_RE, text);
  if (a >= 0 && a > b) {
    return { kind: "depart", arrived: true, reason: "", cleanNarrative: text, source: "fallback" };
  }
  const fallbackReason = lastBlockedSentence(text) || "没能离开眼前的人和处境";
  return { kind: "depart", arrived: false, reason: fallbackReason, cleanNarrative: text, source: "fallback" };
}

function lastBlockedSentence(text: string): string {
  const sentences = String(text || "").split(/[。！？\n]/).map((s) => s.trim()).filter(Boolean);
  for (let i = sentences.length - 1; i >= 0; i -= 1) {
    BLOCKED_RE.lastIndex = 0;
    if (BLOCKED_RE.test(sentences[i])) return sentences[i].slice(0, 46);
  }
  return "";
}

/** 给模型的本轮出行推演硬指令（拼在本轮 user prompt 尾部）。 */
export function buildTownTravelPrompt(req: TownTravelRequest, ctx?: { playerName?: string }): string {
  const name = String(ctx?.playerName || "").trim();
  const who = name || "主角";
  if (req.kind === "return") {
    const back = req.returnTo ? `回到出发前的「${req.returnTo}」` : "回到出发前的地方";
    return [
      "【城镇返程承接｜顺着最近状态与记忆回到正文】",
      `玩家（${who}）刚从城镇（坊市/集市/暗牢等）办完事${back}，回到原来同行的人与在场者身边。这一轮必须写「回来之后」的正文，不能当作没离开过、也不能直接跳到很久以后：`,
      "1. 先按当前状态落在原处：衣装/束缚/伤痕/物品/体力与情绪都按最近一次记录的真实样子写（例如衣袍换了、身上多了/少了什么、手里拿着什么），不许凭空复原。",
      "2. 参考『世界刚发生的事（待正文消费事件）』与最近记忆：刚才在城镇里经历的事（买了什么、见了谁、做了什么、花了多久）是真实发生过的。同行的人不知道的可以保留信息差，但他们看得见玩家此刻的样子、听得见回来的动静，必须有自然反应（关切/盘问/打趣/起疑/皱眉/接过话头等），不许所有人毫无反应。",
      "3. 用人物会说的话与动作把断点接起来：先接刚才的离开，再写现在回来的第一句与第一反应；不要总结成流水账，不要出现『时间一晃』『又过了很久』这类硬跳。",
      "4. 最后单独一行输出隐藏标记 [[TRAVEL:RETURNED]]（只输出一次，不要解释这个标记）。",
    ].join("\n");
  }

  const dest = String(req.destination || TOWN_DESTINATION).trim() || TOWN_DESTINATION;
  const attempt = Math.max(1, Math.trunc(Number(req.attempt) || 1));
  const hint = String(req.hint || "").trim().slice(0, 120);
  const isForce = req.mode === "force";
  return [
    `【${dest}出行推演｜顺势离开，不突兀瞬移】`,
    `玩家（${who}）现在打算前往「${dest}」。本轮演「为什么去 + 怎么离开眼前的处境」，绝不许跳过过程直接瞬移到${dest}。`,
    hint
      ? `【玩家指定的出行方式 / 说辞】：${hint}\n（务必照这个意图展开：如果写的是找谁同行就先去叫对方并写对方的反应；如果是借口/说辞就自然说出口；如果是尽快/慢慢走就按对应节奏写。）`
      : "1. 根据当前正文上下文、人物关系与记忆，给这次出行一个合理、贴合此刻处境的缘由（不是空泛的『有事要办』）。",
    isForce
      ? `2. 【强行突围模式】：${who}不再周旋，决定强行甩开阻拦、硬闯或顶着压力离开！除非此刻被物理捆死、重伤昏迷完全动弹不得，否则优先让${who}冲出并在这一轮抵达${dest}（标 ARRIVED），但必须在正文里真实留下代价（好感下降、对方怒火/追查、衣物散乱、受小伤或引人侧目等），不能白给。`
      : "2. 若此刻周围没人、没被限制行动，或对方没有强硬拦阻、理由顺理成章，就**直接自然放行**，不要为了拖轮次故意刁难玩家；只有确实存在在场阻拦、束缚/堵嘴/伤重或理由被当场戳穿时，才停在这一轮写明阻碍并标 BLOCKED。",
    `3. 只要离开成立（放行、趁隙溜走、甩开阻拦、或本来就能走），就顺势用一两句过场把${who}送到${dest}（收在刚抵达/刚进街口的时刻），不要停在「刚获准/刚要动身」的门口。抵达后不要展开${dest}内的逛店细节（那是面板里的事）。`,
    attempt > 1
      ? "4. 若上一轮刚被拦下：明确承接上一轮的阻碍，写出这次换了什么做法或态度（或新的说辞）以及对方的新反应。不要写「第几次尝试」之类的界面话。"
      : "4. 写自然、贴合人物性格与当前气氛的告别或动身过程。",
    `5. 最后单独一行输出隐藏标记之一：走成了写 [[TRAVEL:ARRIVED]]；没走成写 [[TRAVEL:BLOCKED:一句原因]]（只输出一种）。`,
    "6. 格式硬要求：正文只写故事；除这个隐藏标记以外，不要输出任何分析、推理或幕后说明。",
  ].join("\n");
}

/** 给前端/测试用的标准行动文案（引擎最终以 buildTownTravelPrompt 为准）。 */
export function townTravelActionText(kind: TownTravelKind, opts?: { hint?: string; mode?: "normal" | "force" } | number): string {
  if (kind === "return") return "我从坊市办完事回来，回到原来的地方和同行的人身边。";
  const hint = typeof opts === "object" && opts?.hint ? opts.hint.trim() : "";
  const isForce = typeof opts === "object" && opts?.mode === "force";
  if (isForce) {
    return hint
      ? `我不再周旋，强行突围前往${TOWN_DESTINATION}：${hint}`
      : `我不再周旋，强行突围前往${TOWN_DESTINATION}。`;
  }
  if (hint) return `我打算前往${TOWN_DESTINATION}：${hint}`;
  const isRetry = typeof opts === "number" && opts > 1;
  return isRetry
    ? `我换个法子，继续设法前往${TOWN_DESTINATION}。`
    : `我打算去一趟${TOWN_DESTINATION}。`;
}

/** 判断对象是不是合法的出行推演请求（action route 用）。 */
export function normalizeTownTravelRequest(raw: unknown): TownTravelRequest | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const kind = o.kind === "depart" || o.kind === "return" ? o.kind : "";
  if (!kind) return undefined;
  if (kind === "return") {
    return { kind, ...(typeof o.returnTo === "string" && o.returnTo.trim() ? { returnTo: o.returnTo.trim().slice(0, 40) } : {}) };
  }
  const hint = typeof o.hint === "string" && o.hint.trim() ? o.hint.trim().slice(0, 120) : undefined;
  const mode = o.mode === "force" ? "force" : o.mode === "normal" ? "normal" : undefined;
  return {
    kind,
    destination: typeof o.destination === "string" && o.destination.trim() ? o.destination.trim().slice(0, 40) : TOWN_DESTINATION,
    attempt: Math.max(1, Math.min(20, Math.trunc(Number(o.attempt) || 1))),
    ...(hint ? { hint } : {}),
    ...(mode ? { mode } : {}),
  };
}
