/**
 * 任务区 · 悬赏与短工（v3.67.0）
 *
 * 设计口径（斯瑞）：
 *   「不是去打工就出现，而是因为点击去打工，接到悬赏——这个成为驱动的一部分。
 *    我去任务区接收悬赏，和对接人谈价码和信息，谈完我开始行动；
 *    正文理解我做的一切，知道我接了悬赏或者任务，或者打了工。」
 *
 * 规则层在这里（纯函数，不碰 DB、不调模型）：
 *   - 任务区挂出哪些活计（短工 + 悬赏），每桩的公开告示、对接人、酬劳区间、可透露的底细；
 *   - 与对接人的谈价/问话记录（LLM 只负责说；价码永远由这里的 clamp 夹在区间内）；
 *   - 接活 → 动身 → 交差的不可逆状态流转；何时落进 npcEvents / 正文，由路由与主叙事读 buildTaskBoard。
 */

export type TaskKind = "work" | "bounty";
export type TaskStage = "accepted" | "active" | "done";

export type TaskInfo = { key: string; label: string; text: string };

export type TaskOffer = {
  id: string;
  kind: TaskKind;
  title: string;
  giver: string;
  giverTitle: string;
  location: string;
  summary: string;
  greeting: string;
  basePay: number;
  minPay: number;
  maxPay: number;
  info: TaskInfo[];
};

export type TaskMessage = { role: "player" | "contact"; text: string };

export type Negotiation = {
  taskId: string;
  currentPay: number;
  revealed: string[];
  messages: TaskMessage[];
  lastMood?: string;
  updatedRound?: number;
};

export type ActiveTask = {
  id: string;
  offerId: string;
  kind: TaskKind;
  title: string;
  giver: string;
  location: string;
  summary: string;
  pay: number;
  currency: string;
  details: string[];
  stage: "accepted" | "active" | "done";
  acceptedRound: number;
  startedRound?: number;
  completedRound?: number;
  /** 老存档曾把交差与弃单都写成 done，缺少凭据不能推定已领钱。 */
  outcome?: "paid" | "abandoned";
};

export type TaskState = {
  negotiations: Record<string, Negotiation>;
  active: ActiveTask[];
  history: ActiveTask[];
};

export const TASK_MAX_MESSAGES = 24;
export const TASK_MAX_TEXT = 300;
export const TASK_MAX_HISTORY = 30;

export function taskKindLabel(kind: TaskKind): string {
  return kind === "bounty" ? "悬赏" : "短工";
}

export function taskStageLabel(stage: TaskStage): string {
  if (stage === "active") return "进行中";
  if (stage === "done") return "已了结";
  return "已接下 · 待动身";
}

function clampPay(offer: TaskOffer, n: number): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return offer.basePay;
  return Math.min(offer.maxPay, Math.max(offer.minPay, v));
}

function workPay(base: number, wi: number) {
  const w = Math.max(1, Math.round(base * wi));
  const min = Math.max(1, Math.round(w * 0.75));
  const max = Math.max(min, Math.round(w * 1.25));
  return { basePay: w, minPay: min, maxPay: max };
}

function bountyPay(base: number, wi: number) {
  const w = Math.max(5, Math.round((base * wi) / 5) * 5);
  const min = Math.max(1, Math.round(w * 0.65));
  const max = Math.max(min, Math.round(w * 1.3));
  return { basePay: w, minPay: min, maxPay: max };
}

/**
 * 任务区挂出的活计：三份短工（码头卸灵谷 / 药铺拣药 / 卫所抄牌）+ 三桩悬赏。
 * 工钱随行市工钱指数浮动；同一份契约在谈价时以它当次的数值为准。
 */
export function buildTaskOffers(wageIndex: number = 1, refreshSeed: number = 0): TaskOffer[] {
  const seed = Math.max(0, Math.floor(Number(refreshSeed) || 0));
  const wi = Number.isFinite(wageIndex) && wageIndex > 0 ? Math.min(3, Math.max(0.5, wageIndex)) : 1;
  // 刷新时微调行市基数并轮换展示顺序，确保每次刷新真有变化
  const wiShift = seed > 0 ? wi * (0.94 + ((seed * 17) % 21) / 100) : wi;
  const dock = workPay(4, wiShift);
  const apo = workPay(7, wiShift);
  const guard = workPay(9, wiShift);
  const bandit = bountyPay(120, wiShift);
  const formula = bountyPay(60, wiShift);
  const escort = bountyPay(90, wiShift);
  const baseList: TaskOffer[] = [
    {
      id: "work:dock", kind: "work", title: "码头卸灵谷 · 半日",
      giver: "老秦头", giverTitle: "城南码头脚行管事", location: "城南码头",
      summary: "城南码头缺两个有力气的，卸灵谷，半日，卸完当场结钱。",
      greeting: `卸灵谷？行啊，缺的就是有力气的。半日 ${dock.basePay} 枚灵石，卸完当场结，干不干？`,
      ...dock,
      info: [
        { key: "where", label: "找谁画卯", text: "到码头东头的脚行棚子找老秦头画卯，别在货堆边干站着。" },
        { key: "settle", label: "怎么结钱", text: "卸完最后一车就结现钱，半日工钱一分不少，当场点清。" },
        { key: "avoid", label: "有什么忌讳", text: "灵谷袋最怕受潮，别踩进货堆；砸了袋，工钱里要扣。" },
      ],
    },
    {
      id: "work:apothecary", kind: "work", title: "药铺拣药 · 一日",
      giver: "苏娘子", giverTitle: "回春堂掌柜", location: "回春堂",
      summary: "回春堂要人把新到的药材分拣上架，管一顿午饭，一日结钱。",
      greeting: `来拣药？手要稳，眼睛要细。一日 ${apo.basePay} 枚灵石，中午管饭，做得来么？`,
      ...apo,
      info: [
        { key: "where", label: "从哪进去", text: "走回春堂后门，跟灶房的婶子说一声是来拣药的，苏娘子在后院。" },
        { key: "duty", label: "都做些什么", text: "把新到的药材按根、叶、花分开，潮的挑出来摊在竹匾上，再搬上药架。" },
        { key: "perk", label: "有什么好处", text: "管一顿午饭，灶房炖的汤不错；手稳的话，苏娘子也许会多指点两句药性。" },
      ],
    },
    {
      id: "work:guard_scribe", kind: "work", title: "卫所抄牌 · 一日",
      giver: "陈录", giverTitle: "巡守卫所书吏", location: "巡守卫所",
      summary: "巡守卫所要人抄一夜符牌，认字的优先，坐夜，一日结钱。",
      greeting: `抄符牌，认得字么？要坐一夜的，油灯伤眼。一日 ${guard.basePay} 枚灵石，明早验牌结钱。`,
      ...guard,
      info: [
        { key: "where", label: "去哪应卯", text: "巡守卫所偏门，找一个叫陈录的书吏，天擦黑前到。" },
        { key: "duty", label: "做什么", text: "按旧样描符牌，字迹要齐，画错一张就得自己重来。" },
        { key: "tip", label: "夜里的讲究", text: "后半夜冷，带件厚的；卫所里不许喧哗，也别打听墙上悬赏的事。" },
      ],
    },
    {
      id: "bounty:bandit", kind: "bounty", title: "悬赏 · 黑风岭上的药贼",
      giver: "周捕头", giverTitle: "巡守卫所捕头", location: "巡守卫所 · 悬赏墙",
      summary: "近来黑风岭有贼人劫道抢药，官府贴了花红：取其首级或活捉，皆可领赏。",
      greeting: `药贼的赏格？前头来了几个，都说得好听，真敢上黑风岭的没两个。我开的价是 ${bandit.basePay} 枚灵石，活捉再加五枚。你打算怎么接？`,
      ...bandit,
      info: [
        { key: "gang", label: "贼人底细", text: "一共三人，领头的叫疤脸三，原先是个走方郎中，懂些粗浅药毒。" },
        { key: "camp", label: "落脚处", text: "他们常在北坡破山神庙里分赃，天黑后回庙，白天只留一人望风。" },
        { key: "danger", label: "凶险", text: "望风的手里有短弩，最好夜里摸近，先把望风的处置了。" },
        { key: "proof", label: "怎么交货", text: "提他的兵刃或绑活人回卫所都算数，别拎错人的。" },
      ],
    },
    {
      id: "bounty:formula", kind: "bounty", title: "悬赏 · 寻回济世堂失窃的丹方",
      giver: "沈老板", giverTitle: "济世堂东家", location: "济世堂",
      summary: "济世堂丢了一卷《回春丹方》，有人说看见内贼往城西去了。",
      greeting: `那卷丹方是祖上传下来的东西，丢不得。 ${formula.basePay} 枚灵石，你若有本事原样找回来，我再谢你。`,
      ...formula,
      info: [
        { key: "book", label: "丹方什么样", text: "是抄本，卷角焦黄，用青绳系着，外头裹了层油纸。" },
        { key: "thief", label: "谁偷的", text: "药童小六，近来常往城西赌坊跑，欠了一屁股债。" },
        { key: "shop", label: "城西的路数", text: "城西当铺的掌柜认钱不认人，丹方多半押在他那里，可赎，也可另想他法。" },
        { key: "proof", label: "怎样算数", text: "原样找回，油纸青绳都在才算；别让他抄了副本去。" },
      ],
    },
    {
      id: "bounty:escort", kind: "bounty", title: "悬赏 · 护送药商过黑风岭",
      giver: "罗镖头", giverTitle: "万安镖行镖头", location: "万安镖行",
      summary: "一批安神草要过黑风岭送进济世堂，缺个可靠的护卫随行。",
      greeting: `这趟货走黑风岭，路不算远，可眼睛得放亮。酬劳 ${escort.basePay} 枚灵石，货送到才结，接不接？`,
      ...escort,
      info: [
        { key: "goods", label: "护的是什么", text: "三车安神草，不是金银，可黑风岭上的人认得它值钱。" },
        { key: "road", label: "走哪条道", text: "走北坡旧道，脚程快；路上流民多，也有剪径的，夜里不能生火。" },
        { key: "danger", label: "提防什么", text: "最怕有人在前头设绊子，别让车队散开，货在人在。" },
        { key: "proof", label: "怎么交差", text: "送到济世堂后门，找沈老板验货签收条，再把收条捎回镖行。" },
      ],
    },
  ];
  if (seed === 0) return baseList;
  const rot = seed % baseList.length;
  const rotated = [...baseList.slice(rot), ...baseList.slice(0, rot)];
  const extras = ["急件", "加赏", "夜差"];
  return rotated.map((o, i) => ({
    ...o,
    title: i < 2 ? `${o.title} · ${extras[(seed + i) % extras.length]}` : o.title,
    basePay: o.basePay + (i < 2 ? (seed % 3) * 6 : 0),
    maxPay: o.maxPay + (i < 2 ? (seed % 3) * 8 : 0),
  }));
}

function asText(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function normTask(raw: any, expectedStage?: TaskStage): ActiveTask | null {
  if (!raw || typeof raw !== "object") return null;
  const id = asText(raw.id, 80);
  const offerId = asText(raw.offerId, 80) || id;
  const title = asText(raw.title, 120);
  if (!id || !offerId || !title) return null;
  const stage: TaskStage = raw.stage === "accepted" || raw.stage === "active" || raw.stage === "done" ? raw.stage : (expectedStage || "accepted");
  const kind: TaskKind = raw.kind === "bounty" ? "bounty" : "work";
  const pay = Math.max(0, Math.round(Number(raw.pay) || 0));
  const numOrUndef = (v: unknown) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : undefined);
  const out: ActiveTask = {
    id, offerId, kind, title,
    giver: asText(raw.giver, 40),
    location: asText(raw.location, 60),
    summary: asText(raw.summary, 240),
    pay,
    currency: asText(raw.currency, 12) || "灵石",
    details: Array.isArray(raw.details) ? raw.details.map((x: unknown) => asText(x, 200)).filter(Boolean).slice(0, 8) : [],
    stage,
    acceptedRound: Math.max(0, Math.round(Number(raw.acceptedRound) || 0)),
  };
  const sr = numOrUndef(raw.startedRound);
  const cr = numOrUndef(raw.completedRound);
  if (sr !== undefined) out.startedRound = sr;
  if (cr !== undefined) out.completedRound = cr;
  if (stage === "done" && (raw.outcome === "paid" || raw.outcome === "abandoned")) out.outcome = raw.outcome;
  return out;
}

/** 清洗存档：坏数据丢弃、消息只留最近若干条、状态归位（active 只放未了结的，history 只放已了结的）。 */
export function normalizeTaskState(raw: unknown): TaskState {
  const o = raw && typeof raw === "object" ? (raw as any) : {};
  const negotiations: Record<string, Negotiation> = {};
  if (o.negotiations && typeof o.negotiations === "object") {
    for (const [k, v] of Object.entries<any>(o.negotiations)) {
      const taskId = asText(v?.taskId, 80) || asText(k, 80);
      if (!taskId) continue;
      const msgs: TaskMessage[] = Array.isArray(v?.messages)
        ? v.messages
            .map((m: any): TaskMessage | null => {
              const text = asText(m?.text, TASK_MAX_TEXT);
              if (!text) return null;
              return { role: m?.role === "player" ? "player" : "contact", text };
            })
            .filter(Boolean as any)
            .slice(-TASK_MAX_MESSAGES)
        : [];
      negotiations[taskId] = {
        taskId,
        currentPay: Math.max(0, Math.round(Number(v?.currentPay) || 0)),
        revealed: Array.isArray(v?.revealed) ? Array.from(new Set(v.revealed.map((x: unknown) => asText(x, 40)).filter(Boolean))).slice(0, 12) as string[] : [],
        messages: msgs,
        lastMood: asText(v?.lastMood, 20) || undefined,
        updatedRound: Number.isFinite(Number(v?.updatedRound)) ? Math.round(Number(v.updatedRound)) : undefined,
      };
    }
  }
  const activeRaw = Array.isArray(o.active) ? o.active : [];
  const historyRaw = Array.isArray(o.history) ? o.history : [];
  const active: ActiveTask[] = [];
  const history: ActiveTask[] = [];
  for (const r of activeRaw) {
    const t = normTask(r);
    if (!t) continue;
    if (t.stage === "done") history.push({ ...t, stage: "done" });
    else active.push(t);
  }
  for (const r of historyRaw) {
    const t = normTask(r, "done");
    if (!t) continue;
    history.push({ ...t, stage: "done" });
  }
  return { negotiations, active, history: history.slice(-TASK_MAX_HISTORY) };
}

export function offerOf(offers: TaskOffer[], taskId: string): TaskOffer | undefined {
  return offers.find((o) => o.id === taskId);
}

/** 点「去打工 / 接悬赏」→ 进入与对接人的谈价（已经开始谈的，原样返回）。 */
export function ensureNegotiation(state: TaskState, offer: TaskOffer, round: number = 0): { state: TaskState; negotiation: Negotiation; created: boolean } {
  const cur = state.negotiations[offer.id];
  if (cur) return { state, negotiation: cur, created: false };
  const negotiation: Negotiation = {
    taskId: offer.id,
    currentPay: offer.basePay,
    revealed: [],
    messages: [{ role: "contact", text: offer.greeting }],
    updatedRound: round,
  };
  return {
    state: { ...state, negotiations: { ...state.negotiations, [offer.id]: negotiation } },
    negotiation,
    created: true,
  };
}

export type NegotiationReply = { say: string; mood?: string; payOffer?: number; reveal?: string[] };

/** 把模型给的还价夹回对接人肯出的区间、透露项限定为这桩事真有的底细，且不重复已有条目。 */
export function sanitizeNegotiationReply(offer: TaskOffer, negotiation: Negotiation, raw: NegotiationReply): NegotiationReply {
  const say = asText(raw?.say, TASK_MAX_TEXT) || "……";
  const mood = asText(raw?.mood, 20) || undefined;
  let payOffer: number | undefined;
  if (raw?.payOffer !== undefined && raw?.payOffer !== null && Number.isFinite(Number(raw.payOffer))) {
    payOffer = clampPay(offer, Number(raw.payOffer));
  }
  const have = new Set(negotiation.revealed || []);
  const known = new Set(offer.info.map((i) => i.key));
  const reveal = Array.isArray(raw?.reveal)
    ? Array.from(new Set(raw.reveal.map((x) => String(x)).filter((k) => known.has(k) && !have.has(k)))).slice(0, 4)
    : [];
  return { say, ...(mood ? { mood } : {}), ...(payOffer !== undefined ? { payOffer } : {}), ...(reveal.length ? { reveal } : {}) };
}

export function applyNegotiationTurn(
  state: TaskState,
  offer: TaskOffer,
  playerLine: string,
  reply: NegotiationReply,
  round: number = 0,
): { ok: true; state: TaskState; negotiation: Negotiation } | { ok: false; error: string } {
  const nego = state.negotiations[offer.id];
  if (!nego) return { ok: false, error: "还没和对接人搭上话——先点「去打工」或「接悬赏」。" };
  const line = asText(playerLine, TASK_MAX_TEXT);
  if (!line) return { ok: false, error: "先说点什么——问价、问底细、还个价都行。" };
  const clean = sanitizeNegotiationReply(offer, nego, reply);
  const messages: TaskMessage[] = [...nego.messages, { role: "player" as const, text: line }, { role: "contact" as const, text: clean.say }].slice(-TASK_MAX_MESSAGES);
  const revealed = Array.from(new Set([...nego.revealed, ...(clean.reveal || [])]));
  const negotiation: Negotiation = {
    ...nego,
    currentPay: clean.payOffer !== undefined ? clean.payOffer : nego.currentPay,
    revealed,
    messages,
    lastMood: clean.mood || nego.lastMood,
    updatedRound: round,
  };
  return { ok: true, state: { ...state, negotiations: { ...state.negotiations, [offer.id]: negotiation } }, negotiation };
}

/** 谈完接下：按此刻对方报的价（currentPay）立契，删除草稿谈判，进「待动身」。 */
export function acceptNegotiation(
  state: TaskState,
  offer: TaskOffer,
  opts: { currency?: string; round?: number } = {},
): { ok: true; state: TaskState; task: ActiveTask } | { ok: false; error: string } {
  const nego = state.negotiations[offer.id];
  if (!nego) return { ok: false, error: "还没和对接人谈过这桩事。" };
  if ([...state.active, ...state.history].some((t) => t.offerId === offer.id)) {
    return { ok: false, error: "这桩事已经接过或办过了，不能再接一次。" };
  }
  const pay = clampPay(offer, nego.currentPay);
  const task: ActiveTask = {
    id: offer.id,
    offerId: offer.id,
    kind: offer.kind,
    title: offer.title,
    giver: offer.giver,
    location: offer.location,
    summary: offer.summary,
    pay,
    currency: opts.currency || "灵石",
    details: offer.info.filter((i) => nego.revealed.includes(i.key)).map((i) => `${i.label}：${i.text}`),
    stage: "accepted",
    acceptedRound: Math.max(0, Math.round(Number(opts.round) || 0)),
  };
  const negotiations = { ...state.negotiations };
  delete negotiations[offer.id];
  return { ok: true, state: { ...state, negotiations, active: [...state.active, task] }, task };
}

/** 接下之后点「开始行动」：待动身 → 进行中（这一步返回的 intent 会递给主叙事，正文从此知道你在办这件事）。 */
export function startTask(
  state: TaskState,
  taskId: string,
  round: number = 0,
): { ok: true; state: TaskState; task: ActiveTask } | { ok: false; error: string } {
  const idx = state.active.findIndex((t) => t.id === taskId && t.stage === "accepted");
  if (idx < 0) return { ok: false, error: "没有待动身的这件事。" };
  const task: ActiveTask = { ...state.active[idx], stage: "active", startedRound: Math.max(0, Math.round(Number(round) || 0)) };
  const active = state.active.slice();
  active[idx] = task;
  return { ok: true, state: { ...state, active }, task };
}

/** 办完交差：进行中 → 已了结（挪进 history；钱由路由按 task.pay 入账）。 */
export function completeTask(
  state: TaskState,
  taskId: string,
  round: number = 0,
): { ok: true; state: TaskState; task: ActiveTask } | { ok: false; error: string } {
  const idx = state.active.findIndex((t) => t.id === taskId && t.stage === "active");
  if (idx < 0) return { ok: false, error: "手上没有正在办着的这件事。" };
  const done: ActiveTask = { ...state.active[idx], stage: "done", outcome: "paid", completedRound: Math.max(0, Math.round(Number(round) || 0)) };
  const active = state.active.filter((_, i) => i !== idx);
  return { ok: true, state: { ...state, active, history: [...state.history, done].slice(-TASK_MAX_HISTORY) }, task: done };
}

/** 主叙事里必须出现的一段：接了什么事、跟谁谈的、谈到多少、给了什么底细、哪些已经办完。 */
export function buildTaskBoard(state: TaskState, opts: { who?: string } = {}): string {
  const s = normalizeTaskState(state);
  const lines: string[] = [];
  const who = asText(opts.who, 30);
  if (s.active.length) {
    lines.push(`## 手上的事（${who ? `${who}（你）` : "你"}在任务区亲手接下的短工与悬赏——正文必须认得，不能写成没这回事）`);
    for (const t of s.active.slice(-6)) {
      const stage = t.stage === "active" ? "已动身，正在办" : "已谈妥酬劳、接下，尚未动身";
      const details = t.details.length ? `；打听到的底细：${t.details.join("；")}` : "；底细还没打听清楚";
      lines.push(`- 【${taskKindLabel(t.kind)} · ${stage}】「${t.title}」｜对接人：${t.giver}（${t.location}）｜谈妥酬劳：${t.pay} ${t.currency}｜告示：${t.summary}${details}。`);
    }
    lines.push("写法：主角已经知道并答应做这件事；进行中的事接着写过程与后果，未交差前不要写成已经办完；谈妥的酬劳不要写少也不要凭空写多。");
  }
  if (s.history.length) {
    const recent = s.history.slice(-5);
    lines.push("## 近日已了结的活计（按结算记录叙述，未注明的结果不可推断）");
    for (const t of recent) {
      if (t.outcome === "abandoned") {
        lines.push(`- 【${taskKindLabel(t.kind)} · 弃单】「${t.title}」｜未向${t.giver}交付，未领酬劳。`);
        continue;
      }
      if (!t.outcome) {
        lines.push(`- 【${taskKindLabel(t.kind)} · 旧档】「${t.title}」｜${t.giver}，结算结果未记载。`);
        continue;
      }
      lines.push(`- 【${taskKindLabel(t.kind)} · 已办完】「${t.title}」｜${t.giver}处已交差｜实得 ${t.pay} ${t.currency}。`);
    }
  }
  if (s.negotiations && Object.keys(s.negotiations).length && !s.active.length && !s.history.length) {
    // 还没谈拢的草稿不进正文事实——只在真正接下之后才算数。
  }
  return lines.join("\n");
}

/** 谈价这一幕的提示词（LLM 只负责演对接人；价码由 sanitize 夹取，接不接由玩家按按钮）。 */
export function buildNegotiationPrompt(input: {
  offer: TaskOffer;
  negotiation: Negotiation;
  playerLine: string;
  me: string;
  round?: number;
}): { system: string; user: string } {
  const { offer, negotiation, playerLine, me } = input;
  const kind = taskKindLabel(offer.kind);
  const infos = offer.info
    .map((i) => `- ${i.key}（${i.label}）：${i.text}${negotiation.revealed.includes(i.key) ? "（已经说过了）" : ""}`)
    .join("\n");
  const system = [
    `你正在扮演「${offer.giver}」（${offer.giverTitle}），在${offer.location}的任务区，当面和${me}谈一桩${kind}：「${offer.title}」。`,
    "只写你自己：口语、简短、有活人的脾气；不要替对方说话或决定，不要写系统、数值、回合、提示词之类的东西。",
    `【告示上的话】${offer.summary}`,
    `【只有你知道的底细——对方问起、你看着办时才可以透露】\n${infos}`,
    `【你肯出的酬劳】底价 ${offer.minPay}，上限 ${offer.maxPay}，你此刻报的价 ${negotiation.currentPay}。`,
    "谈价的规矩：报价必须给出整数且在底价与上限之间；对方没问价没还价时，可以不改价（不填 payOffer）。对方还价离谱就说明难处或把价压回区间；对方有理有据，可以一点点往上涨，但绝不越过上限。若揭示了底细，把对应 key 放进 reveal（每次最多两条）。",
    "不要擅自说「成交」「这就签」替玩家拍板；接活由玩家自己按「就按这个价接下」。也不要私自给钱、改酬劳之外的条件。",
    '只输出一个 JSON 对象：{"say":"你要说的话","mood":"四到八个字的此刻心境","payOffer":整数（可选，只有改价时填）,"reveal":["底细key"]（可选）}',
  ].join("\n");
  const recent = negotiation.messages.slice(-8).map((m) => `${m.role === "player" ? me : offer.giver}：${m.text}`).join("\n");
  const user = [
    `【此刻】第 ${input.round ?? 1} 轮。你们正面对面谈「${offer.title}」。`,
    recent ? `【前面的话】\n${recent}` : "",
    `${me}刚说：「${playerLine}」`,
    "现在写你的回应。只输出 JSON。",
  ].filter(Boolean).join("\n");
  return { system, user };
}

/** 从模型输出里抠 JSON（容忍围栏与前后话）。 */
export function extractTaskJson(raw: string): any | null {
  const text = String(raw || "");
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates: string[] = [];
  if (fenced?.[1]) candidates.push(fenced[1]);
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
  for (const c of candidates) {
    try {
      const o = JSON.parse(c.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, "$1"));
      if (o && typeof o === "object") return o;
    } catch { /* try next */ }
  }
  return null;
}

/** 解析模型给对接人的回复；say 非空才算数，其余字段缺失由 sanitize 补。 */
export function parseNegotiationReply(raw: string): NegotiationReply | null {
  const j = extractTaskJson(raw);
  if (!j) return null;
  const say = asText(j.say, TASK_MAX_TEXT);
  if (!say) return null;
  const out: NegotiationReply = { say };
  if (typeof j.mood === "string" && j.mood.trim()) out.mood = j.mood.trim().slice(0, 20);
  if (j.payOffer !== undefined && j.payOffer !== null && Number.isFinite(Number(j.payOffer))) out.payOffer = Math.round(Number(j.payOffer));
  if (Array.isArray(j.reveal)) out.reveal = j.reveal.map((x: unknown) => String(x));
  return out;
}

/** 模型失败/超时的保底：不编新价、不泄底细，只把话接住。 */
export function stockNegotiationReply(offer: TaskOffer, negotiation: Negotiation, playerLine: string): NegotiationReply {
  const hints = offer.info.filter((i) => !negotiation.revealed.includes(i.key));
  const askMoney = /价|钱|酬劳|赏|灵石|多少|加点|涨|便宜|砍|还/.test(playerLine);
  const askInfo = /怎么|哪里|哪|谁|什么|详情|底细|说说|情况|危险|小心|打听/.test(playerLine);
  if (askMoney) {
    const bump = Math.min(offer.maxPay, negotiation.currentPay + Math.max(1, Math.round((offer.maxPay - offer.minPay) * 0.15)));
    return { say: `这价已是实在数了。你要真肯出力，${bump} 枚灵石，不能再多了。`, mood: "掂量着", payOffer: bump };
  }
  if (askInfo && hints[0]) {
    return { say: `${hints[0].text}`, mood: "压低声音", reveal: [hints[0].key] };
  }
  return { say: `嗯，${offer.kind === "bounty" ? "这桩活计" : "这份短工"}就在这儿，${offer.basePay} 枚灵石起。你想问什么、觉得价不合适，都可以直说。`, mood: "不紧不慢" };
}

/**
 * 任务对接人的人物小传（v3.68.0）。
 * 任务区的对接人不该只是告示上的一个名字：点名字、点头像或点「角色卡」都能看到这个人。
 * 小传只写已定下的身份、性子与做事习惯；谈价还价、透露底细仍由 task-core 的规则与即时回话负责。
 */
export type TaskContactCard = {
  name: string;
  title: string;
  gender: string;
  location: string;
  temperament: string;
  appearance: string;
  speech: string;
  cares: string;
  background: string;
  attitude: string;
  tip: string;
};

export const TASK_CONTACTS: Record<string, TaskContactCard> = {
  "老秦头": {
    name: "老秦头", title: "城南码头脚行管事", gender: "男", location: "城南码头",
    temperament: "嗓门大、性子急，嘴上凶，心里只认干实事的人。",
    appearance: "背微驼，肩胛仍宽，旧短褂上搭一条汗巾；站着就爱叉腰。",
    speech: "粗声粗气，爱说「画卯」「扣半日钱」，却从不赖工钱。",
    cares: "灵谷袋别受潮，人手要实在；最烦细胳膊细腿还想混工钱。",
    background: "在城南码头扛了半辈子麻袋，脚行的规矩和话事人都服他。",
    attitude: "看力气也看态度——先把袖子挽起来，别急着讲条件。",
    tip: "到棚子里先画卯，再问半日怎么结钱。",
  },
  "苏娘子": {
    name: "苏娘子", title: "回春堂掌柜", gender: "女", location: "回春堂",
    temperament: "说话温软，心里有一本明账；对药材比对人还上心。",
    appearance: "一身洗得发白的青布衫，袖口挽到小臂，指尖常带药汁的青黄。",
    speech: "慢条斯理，先讲手上的讲究，再谈钱；不刻薄，也不松口。",
    cares: "手要稳、眼要细，根叶花别混；午饭管饱，账从不欠。",
    background: "独自撑起回春堂的柜台，城里药铺的行情、药材成色都瞒不过她。",
    attitude: "把活干在手上，比把话说在嘴上管用。",
    tip: "先问清怎么拣药、有什么好处，再谈酬劳。",
  },
  "陈录": {
    name: "陈录", title: "巡守卫所书吏", gender: "男", location: "巡守卫所",
    temperament: "谨慎、慢条斯理，怕抄错一个字胜过怕熬夜。",
    appearance: "清瘦，一身半旧的青袍，袖口和指节留着洗不净的墨痕。",
    speech: "用词讲究，爱说「按规矩」，答应前总要先翻一翻簿册。",
    cares: "符牌抄得工整、对得上号；夜班清苦，最看重靠得住。",
    background: "在卫所誊抄文书多年，各房的印信、牌票从四面八方经他的手。",
    attitude: "你认字、坐得住，他才肯把夜里的差事交给你。",
    tip: "先问是坐夜还是白班、抄错了怎么算。",
  },
  "周捕头": {
    name: "周捕头", title: "巡守卫所捕头", gender: "男", location: "巡守卫所 · 悬赏墙",
    temperament: "雷厉风行，公事公办；不爱听穿靴戴帽的客套。",
    appearance: "脸膛黝黑，腰挎一把旧捕刀，站在那儿肩背笔直。",
    speech: "话短，干脆，案子怎么办、要什么凭据，一句一句说清楚。",
    cares: "黑风岭药贼劫道抢药，坏了官道上的太平；活的、死的都要有个交代。",
    background: "在巡守卫所办过不少硬案，与各城门、各镖行都打过交道。",
    attitude: "看你有没有真本事；没本事别揭榜，有本事就按规矩来。",
    tip: "先问清药贼的落脚处和凭据怎么验，再做打算。",
  },
  "沈老板": {
    name: "沈老板", title: "济世堂东家", gender: "男", location: "济世堂",
    temperament: "精明、爱面子，赔了钱要念叨，丢了方子却真急眼。",
    appearance: "身形微胖，身着半新的绸衫，手里总盘着一把算珠。",
    speech: "客客气气，三句话里两句半带着盘算，紧要处会压低了声音。",
    cares: "失窃的《回春丹方》是济世堂的根，最怕落到外行人手里；赏钱不能白花。",
    background: "把济世堂从一间小药铺经营到城里有名号的字号，账本和丹方从不离身。",
    attitude: "拿得出线索才配谈价，空口白牙他理都不理。",
    tip: "问清丹方长什么样、内贼往哪去了，再还价。",
  },
  "罗镖头": {
    name: "罗镖头", title: "万安镖行镖头", gender: "男", location: "万安镖行",
    temperament: "豪爽里带着谨慎，喝了酒能笑，上路时眼里不揉沙子。",
    appearance: "肩宽背厚，小臂上一道旧伤，绑腿扎得利落，风尘仆仆。",
    speech: "嗓门亮，一半是和气一半是试探；讲镖行的规矩，先小人后君子。",
    cares: "一批安神草要平安送进济世堂；镖行接了的货，不能折在路上。",
    background: "押过南来北往的货，黑风岭哪段路有匪、哪家客栈不干净，心里有数。",
    attitude: "先看你靠不靠得住，再谈价钱；半路腿软的，给多少都嫌多。",
    tip: "问清走哪条道、货怎么分、出事怎么算。",
  },
};

/** 取一个对接人的角色卡；未登记的新对接人也能拿到一张只含公开告示信息的基础卡。 */
export function taskContactCard(
  name: string,
  fallback?: { giverTitle?: string; location?: string },
): TaskContactCard {
  const key = String(name || "").trim();
  const known = TASK_CONTACTS[key];
  if (known) return { ...known };
  return {
    name: key || "对接人",
    title: String(fallback?.giverTitle || "对接人"),
    gender: "不详",
    location: String(fallback?.location || ""),
    temperament: "",
    appearance: "",
    speech: "",
    cares: "",
    background: "",
    attitude: "",
    tip: "",
  };
}

/**
 * 对接人的公开小传 → 既有 saga 角色卡档案（characterSheets[name]）。
 * 任务区、外部角色卡（CharacterSheetPanel）、互动名录从此共用同一份人；
 * 已存在的档案不被覆盖，只给还没有卡的人落一份初始档案。
 */
export function taskContactToSheet(card: TaskContactCard): Record<string, unknown> {
  const notes = [
    card.cares ? `在意：${card.cares}` : "",
    card.attitude ? `对你：${card.attitude}` : "",
    card.tip ? `提醒：${card.tip}` : "",
  ].filter(Boolean).join("\n");
  const gender = card.gender && card.gender !== "不详" ? card.gender : "";
  return {
    name: card.name,
    role: card.title || undefined,
    gender: gender || undefined,
    personality: card.temperament || undefined,
    appearance: card.appearance || undefined,
    speech: card.speech || undefined,
    background: card.background || undefined,
    notes: notes || undefined,
    status: card.location ? { location: card.location } : undefined,
  };
}
