/**
 * courtyard.ts —— 庭院（地牢之上的掩身之所）核心状态与随机支线（v3.104.0）
 *
 * 设定骨架（固定开头 + 强延展）：
 *   1. 庭院不是天然归你的：第一次推门，是一位固定角色卡 NPC 匆忙把一处小院托付给你
 *      （房契、钥匙、几句没头没尾的交代），这个开场文字只写一次；
 *   2. 交接完即立下房产，之后每次回来可按轮次「在院里歇一歇」，回气血、稳心境；
 *   3. 地牢里的人可以带上庭院房间一起生活（住进正屋/东厢/西厢，按房间容量）；
 *   4. 支线任务由模板 + 当前院里的人/房间/主事者名确定性生成，可连续续写；
 *      也允许玩家自述一句，直接变成一条开放支线（任意延展）；
 *   全部状态存 extensions.courtyard，纯函数，可单测。
 */

export interface CourtyardRoom {
  id: string;
  name: string;
  glyph: string;
  desc: string;
  capacity: number;
  residents: string[];
  bonus: string;
}

export type CourtyardQuestStatus = "active" | "done";

export interface CourtyardQuest {
  id: string;
  template: string;
  title: string;
  kind: "side";
  giver: string;
  summary: string;
  stages: string[];
  choices: string[];
  stage: number;
  status: CourtyardQuestStatus;
  reward: { money?: number; note?: string };
  tags: string[];
  createdAtRound: number;
  updatedAtRound?: number;
  source: "template" | "custom";
}

export interface CourtyardLogEntry {
  at: number;
  round: number;
  kind: "handover" | "quest" | "resident" | "rest" | "note";
  text: string;
}

export type CourtyardStage = "unowned" | "settled";

export interface CourtyardState {
  stage: CourtyardStage;
  propertyName: string;
  agentName: string;
  agentRole: string;
  handoverRound?: number;
  rooms: CourtyardRoom[];
  quests: CourtyardQuest[];
  log: CourtyardLogEntry[];
  restCount: number;
  lastRestRound?: number;
  updatedAt?: number;
}

/** 固定主事 NPC 候选：优先用世界里已有的角色卡（真实卡、有头像、有记忆）。 */
export const COURTYARD_AGENT_CANDIDATES: ReadonlyArray<{ name: string; role: string }> = [
  { name: "周伯", role: "街口茶摊老翁 · 受托转交钥匙的人" },
  { name: "柳姨", role: "黑市老人 · 替旧主保管房契的人" },
  { name: "沈老三", role: "回春堂掌柜 · 受托交接的中间人" },
  { name: "陆九爷", role: "黑市牙人 · 替人过户房产的人" },
];

export const COURTYARD_DEFAULT_ROOMS: ReadonlyArray<CourtyardRoom> = Object.freeze([
  { id: "main", name: "正屋 · 栖身", glyph: "正", desc: "有床有榻，窗纸新糊过，夜里能听见檐下滴水。", capacity: 2, residents: [], bonus: "休息回气更多" },
  { id: "east", name: "东厢 · 客居", glyph: "东", desc: "旧主留给客人的厢房，被褥带着皂角味。", capacity: 2, residents: [], bonus: "可收留两人同住" },
  { id: "west", name: "西厢 · 静室", glyph: "西", desc: "最安静的一间，只容一人，适合养伤或闭门想事。", capacity: 1, residents: [], bonus: "住进来的人心境更稳" },
]);

function logEntry(round: number, kind: CourtyardLogEntry["kind"], text: string): CourtyardLogEntry {
  return { at: Date.now(), round: Math.max(0, Math.round(round)), kind, text };
}

export function defaultCourtyardRooms(): CourtyardRoom[] {
  return COURTYARD_DEFAULT_ROOMS.map((r) => ({ ...r, residents: [] }));
}

function pickAgent(sheets?: Record<string, any>): { name: string; role: string } {
  for (const c of COURTYARD_AGENT_CANDIDATES) {
    const s = sheets?.[c.name];
    if (s && !s?.relationState?.dead && !s?.relationState?.imprisoned) return c;
  }
  return COURTYARD_AGENT_CANDIDATES[0];
}

function agentRoleOf(name: string, sheets?: Record<string, any>): string {
  const known = COURTYARD_AGENT_CANDIDATES.find((c) => c.name === name);
  if (known) return known.role;
  const role = String(sheets?.[name]?.role || sheets?.[name]?.title || "").trim();
  return role ? `${role} · 受托转交钥匙的人` : "受托转交钥匙的人";
}

export function emptyCourtyardState(agent?: { name: string; role: string }): CourtyardState {
  const a = agent || COURTYARD_AGENT_CANDIDATES[0];
  return {
    stage: "unowned",
    propertyName: "竹影小院",
    agentName: a.name,
    agentRole: a.role,
    rooms: defaultCourtyardRooms(),
    quests: [],
    log: [],
    restCount: 0,
  };
}

/** 每次读档时把主事 NPC 对齐到当前世界里还活着的那位角色卡。 */
export function normalizeCourtyardState(raw: unknown, sheets?: Record<string, any>): CourtyardState {
  const fresh = emptyCourtyardState(pickAgent(sheets));
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fresh;
  const o = raw as Record<string, any>;
  const stage: CourtyardStage = o.stage === "settled" ? "settled" : "unowned";
  const roomsSrc = Array.isArray(o.rooms) && o.rooms.length ? o.rooms : COURTYARD_DEFAULT_ROOMS;
  const rooms: CourtyardRoom[] = roomsSrc
    .filter((r: any) => r && typeof r === "object")
    .slice(0, 6)
    .map((r: any, i: number) => {
      const base = COURTYARD_DEFAULT_ROOMS.find((d) => d.id === r.id) || COURTYARD_DEFAULT_ROOMS[Math.min(i, COURTYARD_DEFAULT_ROOMS.length - 1)];
      const residentsRaw: string[] = Array.isArray(r.residents) ? r.residents.map((x: any) => String(x || "").trim()).filter((x: string) => Boolean(x)) : [];
      const residents: string[] = Array.from(new Set<string>(residentsRaw)).slice(0, Math.max(1, Number(r.capacity) || base.capacity));
      return {
        id: String(r.id || base.id),
        name: String(r.name || base.name),
        glyph: String(r.glyph || base.glyph),
        desc: String(r.desc || base.desc),
        capacity: Math.max(1, Math.min(4, Math.round(Number(r.capacity) || base.capacity))),
        residents,
        bonus: String(r.bonus || base.bonus),
      };
    });
  const quests: CourtyardQuest[] = (Array.isArray(o.quests) ? o.quests : [])
    .filter((q: any) => q && typeof q === "object" && q.id)
    .slice(-24)
    .map((q: any, i: number) => {
      const stages = Array.isArray(q.stages) && q.stages.length ? q.stages.map((s: any) => String(s).slice(0, 240)) : [String(q.summary || "尚未展开的支线").slice(0, 240)];
      const stageNum = Math.max(0, Math.min(stages.length, Math.round(Number(q.stage) || 0)));
      const done = q.status === "done" || stageNum >= stages.length;
      return {
        id: String(q.id || `cq_${i}`),
        template: String(q.template || "custom"),
        title: String(q.title || "庭院支线").slice(0, 40),
        kind: "side" as const,
        giver: String(q.giver || "").slice(0, 30),
        summary: String(q.summary || "").slice(0, 200),
        stages,
        choices: Array.isArray(q.choices) ? q.choices.map((c: any) => String(c).slice(0, 24)).slice(0, 6) : ["亲自去办", "托人打点"],
        stage: stageNum,
        status: done ? "done" as const : "active" as const,
        reward: q.reward && typeof q.reward === "object" ? { ...(Number(q.reward.money) ? { money: Math.max(0, Math.round(Number(q.reward.money))) } : {}), ...(q.reward.note ? { note: String(q.reward.note).slice(0, 60) } : {}) } : {},
        tags: Array.isArray(q.tags) ? q.tags.map(String).slice(0, 6) : ["庭院"],
        createdAtRound: Math.max(0, Math.round(Number(q.createdAtRound) || 0)),
        ...(Number.isFinite(Number(q.updatedAtRound)) ? { updatedAtRound: Math.round(Number(q.updatedAtRound)) } : {}),
        source: q.source === "custom" ? "custom" as const : "template" as const,
      };
    });
  const log: CourtyardLogEntry[] = (Array.isArray(o.log) ? o.log : [])
    .filter((l: any) => l && typeof l === "object" && l.text)
    .slice(-40)
    .map((l: any) => ({
      at: Number(l.at) || 0,
      round: Math.max(0, Math.round(Number(l.round) || 0)),
      kind: ["handover", "quest", "resident", "rest", "note"].includes(l.kind) ? l.kind : "note",
      text: String(l.text).slice(0, 240),
    }));
  return {
    stage,
    propertyName: String(o.propertyName || fresh.propertyName).slice(0, 24),
    agentName: String(o.agentName || fresh.agentName).slice(0, 24),
    agentRole: agentRoleOf(String(o.agentName || fresh.agentName), sheets),
    ...(Number.isFinite(Number(o.handoverRound)) ? { handoverRound: Math.max(0, Math.round(Number(o.handoverRound))) } : {}),
    rooms,
    quests,
    log,
    restCount: Math.max(0, Math.round(Number(o.restCount) || 0)),
    ...(Number.isFinite(Number(o.lastRestRound)) ? { lastRestRound: Math.max(0, Math.round(Number(o.lastRestRound))) } : {}),
    ...(Number(o.updatedAt) ? { updatedAt: Number(o.updatedAt) } : {}),
  };
}

function hashStr(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rngOf(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 固定开场：第一次进庭院时，主事 NPC 匆忙把房产交接给你。只写一次。 */
export function handoverOpening(agentName: string, me: string, propertyName: string): string {
  return [
    `你推开院门时，${agentName}已经站在檐下等了不知多久，手里攥着一串生了些锈的铜钥匙，另一只手夹着一卷折得发毛的房契。`,
    `“你可算来了。”${agentName}把钥匙和房契一并塞进你掌心，语速快得像怕被谁听见，“旧主走得急，这院子托我转交——正屋、东厢、西厢三间都还能住人，院里有口井，墙根下那片药圃荒了半季。房契我替你过了明路，往后它就是你的地方，是${me}的掩身之处，也是你歇脚的小家园。”`,
    `话没说完，巷口传来两声不轻不重的脚步。${agentName}回头看了一眼，压低声音：“我这就得走。院里的规矩、旧主留下的零碎，还有那些没办完的事，都在西厢案上那本簿子里。你先安顿下来，改日我再来——记住，庭院开在暗牢上头，是拿来遮人耳目的，别让不该进的人进。”`,
    `铜钥匙还带着潮气。你站在${propertyName}的院心，听见风穿过空屋的窗纸。交接仓促得不像一桩买卖，倒像有人把一块烫手的东西，连声招呼都没打完就塞给了你。`,
  ].join("\n\n");
}

/** 接收交接：进入已立足状态，并当场埋下第一条支线。 */
export function acceptHandover(state: CourtyardState, round: number, me: string, seedInput?: string): CourtyardState {
  if (state.stage === "settled") return state;
  const now = Date.now();
  const seed = hashStr(`${seedInput || ""}|${state.agentName}|${round}|${now}`);
  const first = generateQuest({ ...state, stage: "settled" }, { round, seed, me });
  return {
    ...state,
    stage: "settled",
    handoverRound: round,
    quests: first.quest ? [...state.quests, first.quest] : state.quests,
    log: [
      ...state.log,
      logEntry(round, "handover", `${state.agentName}匆忙把${state.propertyName}的房契与钥匙交到你手里，转身就走。`),
      ...(first.quest ? [logEntry(round, "quest", `支线开启：${first.quest.title}`)] : []),
    ].slice(-40),
    updatedAt: now,
  };
}

interface QuestTemplate {
  id: string;
  tags: string[];
  reward: number;
  build: (ctx: { agent: string; me: string; residents: string[]; rooms: CourtyardRoom[]; property: string }) => { title: string; summary: string; stages: string[]; choices: string[] };
}

const QUEST_TEMPLATES: ReadonlyArray<QuestTemplate> = Object.freeze([
  {
    id: "roof_leak",
    tags: ["修缮", "庭院"],
    reward: 40,
    build: ({ agent, property }) => ({
      title: "东厢的雨",
      summary: "东厢的屋檐一到夜里就滴水，旧主临走前用一只瓦盆接着，没来得及修。",
      stages: [
        "你搬来梯子查看东厢屋檐，发现是两块瓦片松脱，雨水顺着椽缝渗进窗棂。",
        "瓦片换过了，可椽木已经泡得发软；你在院角翻出旧主留下的半匣铜钉，缺的是一根新椽。",
        `新椽上梁那天，${agent}托人捎来一句话：“屋修好了，人才能安心住。”东厢的滴水声终于停了。`,
      ],
      choices: ["自己爬高修缮", "花钱请匠人"],
    }),
  },
  {
    id: "old_ledger",
    tags: ["旧主", "悬疑"],
    reward: 55,
    build: ({ agent, property }) => ({
      title: "西厢案上那本簿子",
      summary: `${agent}说旧主留下的零碎都在西厢案上，可那本簿子的最后几页被人撕掉了。`,
      stages: [
        "你翻开西厢案上的旧簿，前面记着柴米油盐，最后几页却齐着根被撕走，只在装订缝里留下半行墨迹。",
        "顺着半行墨迹，你在灶台后的暗格里摸到几片碎纸——上头记着几个名字，和一句“三月之内，勿使人知”。",
        `你把碎纸拼回簿子里，发现旧主匆忙脱手这处院子，并不是因为缺钱。${agent}若再来，得问个清楚。`,
      ],
      choices: ["细查旧物", "等主事者上门"],
    }),
  },
  {
    id: "garden",
    tags: ["药圃", "生计"],
    reward: 60,
    build: ({ property }) => ({
      title: "荒了半季的药圃",
      summary: "墙根下那片药圃草比药高，土却肥得很，翻一翻还能种点换钱的东西。",
      stages: [
        "你蹲在墙根下拨开荒草，认出几株还活着的药苗，土是黑油油的肥土。",
        "翻地、除草、重新起垄——你手上磨出了泡，药圃总算清出了七八畦。",
        "药苗缓过劲来。等下一场雨，这片药圃就能收第一茬，晒干了拿到回春堂能换几个钱。",
      ],
      choices: ["亲手翻土", "雇短工来干"],
    }),
  },
  {
    id: "night_visitor",
    tags: ["夜访", "支线"],
    reward: 65,
    build: ({ agent, property }) => ({
      title: "院墙外的人影",
      summary: "连着两夜，院墙外都有人慢慢走过，脚步声到了门口就停。",
      stages: [
        "夜里你守在窗后，听见院墙外有脚步来回踱了三趟，像是探头探脑，又不敢叩门。",
        "第三夜你故意把门闩留了半寸，外头那人果然伸手推门，四目相对，是个面生的瘦小少年。",
        `少年哆嗦着说，是${agent}让他来送个口信：旧主留下的东西，最近有人在打听。`,
      ],
      choices: ["守夜蹲守", "托街坊盯着"],
    }),
  },
  {
    id: "tenant",
    tags: ["旧账", "市井"],
    reward: 45,
    build: ({ agent, property }) => ({
      title: "旧主留下的租子",
      summary: `旧主在街口还有一间小铺面，租客欠了两季租钱，${agent}提过一嘴让你自己去收。`,
      stages: [
        "你按旧簿上的地址找到街口那间小铺，卷帘门落了灰，门上贴着一张褪色的欠条。",
        "你找到租客，对方一看房契换了主，先是推脱，又说手头紧，只能先付一半。",
        "租钱收回来了大半，剩下的打了欠条。回院路上你掂了掂钱袋，心里记下这条街还得再来。",
      ],
      choices: ["上门催讨", "宽限几日"],
    }),
  },
  {
    id: "door_knock",
    tags: ["收留", "延展"],
    reward: 35,
    build: ({ agent }) => ({
      title: "叩门的陌生人",
      summary: "梅雨夜里，院门外有人叩了三下，又停了很久，像是在等一个心软的人。",
      stages: [
        "你拉开院门，檐下站着一个浑身湿透的人，说自己只求借住一宿，明日就走。",
        "长夜无事。那人蜷在廊下，听见院里的动静就睁眼，防备得像只野猫。",
        "天亮时人不见了，石阶上留着一枚旧铜扣和一句用炭条写的“谢”。这东西不简单，往后也许还会有下文。",
      ],
      choices: ["开门收留", "从门缝递碗热汤"],
    }),
  },
  {
    id: "host_feast",
    tags: ["人情", "宴"],
    reward: 30,
    build: ({ agent, residents }) => ({
      title: "院里摆一桌夜酒",
      summary: residents.length
        ? `院里住着${residents.join("、")}，也该请${agent}来坐一坐，把话头铺开。`
        : `院门开张以来还没正经摆过酒，不如请${agent}来坐一坐。`,
      stages: [
        "你买了些粗菜和一壶酒，在院中石桌上摆开，让人去给主事者递了个口信。",
        `酒过三巡，${agent}的话多了起来，说起这院子早年的事，说着说着又自己住了口。`,
        "一桌酒吃到月偏西。院里的灯还亮着，这处地方终于有了点人味儿。",
      ],
      choices: ["备酒相邀", "只备清茶"],
    }),
  },
]);

export function activeQuests(state: CourtyardState): CourtyardQuest[] {
  return state.quests.filter((q) => q.status === "active");
}

/** 生成一条新的随机支线（按当前院况与种子，不重复进行中的模板）。 */
export function generateQuest(
  state: CourtyardState,
  opts: { round: number; seed?: number; me?: string },
): { quest: CourtyardQuest | null; state: CourtyardState } {
  const seed = opts.seed ?? hashStr(`${state.agentName}|${state.quests.length}|${opts.round}|${Date.now()}`);
  const rng = rngOf(seed);
  const activeTemplates = new Set(activeQuests(state).map((q) => q.template));
  let pool = QUEST_TEMPLATES.filter((t) => !activeTemplates.has(t.id));
  if (!pool.length) pool = [...QUEST_TEMPLATES];
  const tpl = pool[Math.floor(rng() * pool.length) % pool.length];
  const residents = state.rooms.flatMap((r) => r.residents);
  const built = tpl.build({
    agent: state.agentName,
    me: opts.me || "你",
    residents,
    rooms: state.rooms,
    property: state.propertyName,
  });
  const quest: CourtyardQuest = {
    id: `cq_${seed.toString(36)}`,
    template: tpl.id,
    title: built.title,
    kind: "side",
    giver: state.agentName,
    summary: built.summary,
    stages: built.stages,
    choices: built.choices,
    stage: 0,
    status: "active",
    reward: { money: tpl.reward, note: `${state.propertyName}的支线` },
    tags: [...tpl.tags],
    createdAtRound: Math.max(0, Math.round(opts.round)),
    source: "template",
  };
  return { quest, state };
}

export interface QuestAdvanceResult {
  state: CourtyardState;
  quest?: CourtyardQuest;
  error?: string;
  rewardMoney: number;
  text?: string;
}

/** 推进支线一阶；走完最后一阶即完成并给赏钱。 */
export function advanceQuest(
  state: CourtyardState,
  questId: string,
  opts: { round: number; choice?: string },
): QuestAdvanceResult {
  const idx = state.quests.findIndex((q) => q.id === questId);
  if (idx < 0) return { state, error: "找不到这条支线", rewardMoney: 0 };
  const cur = state.quests[idx];
  if (cur.status === "done") return { state, error: "这条支线已经了结", rewardMoney: 0 };
  const nextStage = cur.stage + 1;
  const done = nextStage >= cur.stages.length;
  const chosen = String(opts.choice || cur.choices[0] || "").slice(0, 24);
  const nextQuest: CourtyardQuest = {
    ...cur,
    stage: nextStage,
    status: done ? "done" : "active",
    updatedAtRound: Math.max(0, Math.round(opts.round)),
    stages: [...cur.stages],
  };
  const text = `【${cur.title}】你选择「${chosen}」——${cur.stages[Math.min(cur.stage, cur.stages.length - 1)]}`;
  const now = Date.now();
  const log: CourtyardLogEntry[] = [
    ...state.log,
    logEntry(opts.round, "quest", `${cur.title} · ${chosen}`),
  ];
  if (done) log.push(logEntry(opts.round, "quest", `支线了结：${cur.title}${cur.reward.money ? `，得钱 ${cur.reward.money}` : ""}`));
  const quests = state.quests.map((q, i) => (i === idx ? nextQuest : q));
  return {
    state: { ...state, quests, log: log.slice(-40), updatedAt: now },
    quest: nextQuest,
    rewardMoney: done ? Math.max(0, cur.reward.money || 0) : 0,
    text,
  };
}

/** 玩家自述一句 → 立一条开放支线（任意延展）。 */
export function appendCustomQuest(
  state: CourtyardState,
  rawText: string,
  round: number,
): { state: CourtyardState; quest: CourtyardQuest; error?: string } {
  const text = String(rawText || "").replace(/\s+/g, " ").trim().slice(0, 120);
  const now = Date.now();
  const seed = hashStr(`custom|${text}|${round}|${state.quests.length}|${now}`);
  const quest: CourtyardQuest = {
    id: `cq_${seed.toString(36)}`,
    template: "custom",
    title: `自述 · ${text.slice(0, 14) || "院中事"}`,
    kind: "side",
    giver: state.agentName,
    summary: `你在${state.propertyName}里提起了这件事：${text}`,
    stages: [
      `你在院里提起了这件事：${text}`,
      "事情有了些眉目，院里的动静也开始被外人留意。",
      "这一条线索暂时收了尾，但它留下的口子，日后还会有人来敲。",
    ],
    choices: ["亲自去办", "托人打点"],
    stage: 0,
    status: "active",
    reward: { money: 20, note: "庭院自述支线" },
    tags: ["庭院", "自述"],
    createdAtRound: Math.max(0, Math.round(round)),
    source: "custom",
  };
  return {
    quest,
    state: {
      ...state,
      quests: [...state.quests, quest].slice(-24),
      log: [...state.log, logEntry(round, "quest", `新支线：${quest.title}`)].slice(-40),
      updatedAt: now,
    },
  };
}

export interface ResidentMoveResult {
  state: CourtyardState;
  error?: string;
  ok?: boolean;
  text?: string;
}

/** 把地牢里的人带进某个房间同住；一人只占一间，按容量限员。 */
export function moveResidentIn(state: CourtyardState, name: string, roomId: string, round: number): ResidentMoveResult {
  if (state.stage !== "settled") return { state, error: "还没有接过房契" };
  const clean = String(name || "").trim();
  if (!clean) return { state, error: "缺少人名" };
  const room = state.rooms.find((r) => r.id === roomId);
  if (!room) return { state, error: "没有这间房" };
  const already = state.rooms.find((r) => r.residents.includes(clean));
  if (already && already.id === room.id) return { state, error: `${clean}已经住在这间了` };
  if (room.residents.length >= room.capacity) return { state, error: `${room.name}住满了` };
  const rooms = state.rooms.map((r) => {
    const without = r.residents.filter((n) => n !== clean);
    return r.id === room.id ? { ...r, residents: [...without, clean] } : { ...r, residents: without };
  });
  const now = Date.now();
  return {
    ok: true,
    text: `${clean}住进了${room.name}。`,
    state: {
      ...state,
      rooms,
      log: [...state.log, logEntry(round, "resident", `${clean}被带进${room.name}一起生活。`)].slice(-40),
      updatedAt: now,
    },
  };
}

export function moveResidentOut(state: CourtyardState, name: string, round: number): ResidentMoveResult {
  const clean = String(name || "").trim();
  const room = state.rooms.find((r) => r.residents.includes(clean));
  if (!room) return { state, error: "这人没住在院里" };
  const now = Date.now();
  return {
    ok: true,
    text: `${clean}搬出了${room.name}。`,
    state: {
      ...state,
      rooms: state.rooms.map((r) => (r.id === room.id ? { ...r, residents: r.residents.filter((n) => n !== clean) } : r)),
      log: [...state.log, logEntry(round, "resident", `${clean}离开了${room.name}。`)].slice(-40),
      updatedAt: now,
    },
  };
}

/** 院里歇一轮：每轮一次，回气血/心境；有人同住时回得更多。 */
export function restInCourtyard(
  state: CourtyardState,
  opts: { round: number; hp?: number | null; spirit?: number | null },
): { state: CourtyardState; error?: string; hpGain: number; spiritGain: number; staminaGain: number; text: string } {
  if (state.stage !== "settled") return { state, error: "还没有接过房契", hpGain: 0, spiritGain: 0, staminaGain: 0, text: "" };
  if (state.lastRestRound === opts.round) return { state, error: "这一轮已经在院里歇过了", hpGain: 0, spiritGain: 0, staminaGain: 0, text: "" };
  const plan = courtyardRestPlan(state);
  const hpGain = plan.hp;
  const spiritGain = plan.spirit;
  const now = Date.now();
  const text = plan.hasCompany
    ? "你在院里烧了壶水，和同住的人说了几句闲话，又回屋睡了个整觉。醒来时肩背松快了不少。"
    : "你关了院门，在西厢静室里坐了半晌，又回正屋睡了个整觉。醒来时肩背松快了不少。";
  return {
    hpGain,
    spiritGain,
    staminaGain: plan.stamina,
    text,
    state: {
      ...state,
      restCount: state.restCount + 1,
      lastRestRound: opts.round,
      log: [...state.log, logEntry(opts.round, "rest", "在庭院歇了一轮，气血与心境都缓过来些。")].slice(-40),
      updatedAt: now,
    },
  };
}

/* ─────────────────────────────────────────────────────────────
 * 庭勇气力联动（v3.109.0）
 *
 * 角色卡上有两套气力，以前各走各的：
 *   · 外界（主推演「身体」行 / 角色卡 / 双修 / 背景折算）读 status.hp（气血）、status.spirit（灵力/心境）；
 *   · 调教地牢读 trainingState.health（生命/气血）、stamina（体力）、mood（心境）、fainted（昏倒）。
 * 庭院歇一轮必须两边一起动，同住的人也跟着缓过来——外面（主推演与地牢面板）立刻看得见。
 * 全部是纯函数：不改入参，返回新 sheets 与「封顶后的真实增量」。
 * ───────────────────────────────────────────────────────────── */

function vitalsNum(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : null;
}

function vitalsRec(v: unknown): Record<string, any> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : null;
}

export interface SheetVitals {
  /** 对外气血：角色卡 status.hp 优先，缺省回退到地牢生命 trainingState.health。 */
  hp: number | null;
  /** 对外灵力/心境：status.spirit 优先，缺省回退 trainingState.mood。 */
  spirit: number | null;
  /** trainingState.health / stamina / mood 原值。 */
  health: number | null;
  stamina: number | null;
  moodNum: number | null;
  /** status.mood 文案（如「松快」）。 */
  mood: string;
  fainted: boolean;
}

export function readSheetVitals(sheet: unknown): SheetVitals {
  const s = vitalsRec(sheet);
  const st = vitalsRec(s?.status);
  const ts = vitalsRec(s?.trainingState);
  const health = vitalsNum(ts?.health);
  const stamina = vitalsNum(ts?.stamina);
  const moodNum = vitalsNum(ts?.mood);
  return {
    hp: vitalsNum(st?.hp) ?? health,
    spirit: vitalsNum(st?.spirit) ?? moodNum,
    health,
    stamina,
    moodNum,
    mood: typeof st?.mood === "string" ? st.mood : "",
    fainted: Boolean(ts?.fainted),
  };
}

export interface CourtyardRestPlan {
  hasCompany: boolean;
  hp: number;
  spirit: number;
  stamina: number;
}

/** 主角歇一轮的计划增益：有人同住时气血/心境回得更多；体力一并回。 */
export function courtyardRestPlan(state: CourtyardState, overrides?: { hp?: number; spirit?: number }): CourtyardRestPlan {
  const hasCompany = state.rooms.some((r) => r.residents.length > 0);
  return {
    hasCompany,
    hp: overrides?.hp ?? (hasCompany ? 30 : 22),
    spirit: overrides?.spirit ?? (hasCompany ? 24 : 16),
    stamina: hasCompany ? 36 : 28,
  };
}

/** 同住者按房间得不同的照拂：正屋回气更多、西厢心境更稳、东厢居中。 */
export function courtyardResidentRestPlan(roomId: string): { hp: number; spirit: number; stamina: number } {
  if (roomId === "main") return { hp: 26, spirit: 14, stamina: 30 };
  if (roomId === "west") return { hp: 16, spirit: 22, stamina: 22 };
  return { hp: 18, spirit: 14, stamina: 24 };
}

export interface CourtyardRestReport {
  name: string;
  roomId?: string;
  roomName?: string;
  skipped?: boolean;
  /** 实际加上去的值（封顶 100 之后的真实增量，不虚报）。 */
  hpGain: number;
  spiritGain: number;
  staminaGain: number;
  faintedCleared: boolean;
  hpBefore: number | null;
  hpAfter: number | null;
  spiritBefore: number | null;
  spiritAfter: number | null;
  staminaBefore: number | null;
  staminaAfter: number | null;
}

const EMPTY_REST_REPORT: Omit<CourtyardRestReport, "name"> = {
  hpGain: 0, spiritGain: 0, staminaGain: 0, faintedCleared: false,
  hpBefore: null, hpAfter: null, spiritBefore: null, spiritAfter: null, staminaBefore: null, staminaAfter: null,
};

/**
 * 把一次歇息落到一张角色卡上：status.hp / status.spirit / status.mood 与
 * trainingState.health / stamina / mood / fainted 同步恢复，返回新卡与真实增量。
 */
export function restoreSheetByCourtyard(
  sheet: unknown,
  plan: { hp: number; spirit: number; stamina: number },
  round: number,
): { sheet: Record<string, any> | null; report: CourtyardRestReport } {
  const src = vitalsRec(sheet);
  if (!src) return { sheet: null, report: { ...EMPTY_REST_REPORT, name: "" } };
  const prevSt = vitalsRec(src.status) ?? {};
  const prevTs = vitalsRec(src.trainingState) ?? {};
  const before = readSheetVitals(src);

  // 缺省基线：没有对外气血就按角色卡满值 100；没有对外心境就按地牢默认心境 50；没有训练状态就按地牢默认（health 100 / stamina 80 / mood 50）。
  const hpBefore = before.hp ?? 100;
  const spiritBefore = before.spirit ?? before.moodNum ?? 50;
  const healthBefore = before.health ?? 100;
  const staminaBefore = before.stamina ?? 80;
  const moodBefore = before.moodNum ?? 50;
  const wasFainted = Boolean(prevTs.fainted);

  const hpAfter = Math.min(100, hpBefore + plan.hp);
  const spiritAfter = Math.min(100, spiritBefore + plan.spirit);
  const healthAfter = Math.min(100, healthBefore + plan.hp);
  const staminaRaw = Math.min(100, staminaBefore + plan.stamina);
  const moodAfter = Math.min(100, moodBefore + plan.spirit);
  // 昏倒的人睡了一整夜：体力至少回到能起身的 26，并自然醒转（与地牢「休息」同一口径）。
  const staminaAfter = wasFainted ? Math.max(staminaRaw, 26) : staminaRaw;
  const faintedAfter = wasFainted && staminaAfter >= 26 ? false : Boolean(prevTs.fainted);

  const nextSheet: Record<string, any> = {
    ...src,
    status: {
      ...prevSt,
      hp: hpAfter,
      spirit: spiritAfter,
      mood: "松快",
      restedAtRound: round,
    },
    trainingState: {
      ...prevTs,
      health: healthAfter,
      stamina: staminaAfter,
      mood: moodAfter,
      fainted: faintedAfter,
    },
  };
  return {
    sheet: nextSheet,
    report: {
      name: "",
      hpGain: hpAfter - hpBefore,
      spiritGain: spiritAfter - spiritBefore,
      staminaGain: staminaAfter - staminaBefore,
      faintedCleared: wasFainted && !faintedAfter,
      hpBefore, hpAfter,
      spiritBefore, spiritAfter,
      staminaBefore, staminaAfter,
    },
  };
}

/** 预览：现在歇一轮，画面上的气血 / 心境 / 体力各能涨多少（同样按封顶后的真实值）。 */
export function previewCourtyardRest(sheet: unknown, state: CourtyardState): { hp: number; spirit: number; stamina: number } {
  const plan = courtyardRestPlan(state);
  const r = restoreSheetByCourtyard(sheet, plan, 0).report;
  return { hp: r.hpGain, spirit: r.spiritGain, stamina: r.staminaGain };
}

export interface CourtyardRestApplyResult {
  sheets: Record<string, any>;
  me: CourtyardRestReport;
  residents: CourtyardRestReport[];
}

/**
 * 把主角与同住者的恢复一次性写进 sheets（纯函数，返回新对象）。
 * 在押、已死或没有角色卡的人跳过；住客按房间得不同照拂，同住者仍是地牢在押的人，
 * 只是这一轮的歇息在地牢面板、角色卡与主推演里同时生效。
 */
export function applyCourtyardRestToSheets(
  sheets: Record<string, any>,
  state: CourtyardState,
  opts: { me: string; round: number; hpGain?: number; spiritGain?: number },
): CourtyardRestApplyResult {
  const out: Record<string, any> = { ...(sheets || {}) };
  const plan = courtyardRestPlan(state, { hp: opts.hpGain, spirit: opts.spiritGain });
  const meName = String(opts.me || "");
  const meRest = restoreSheetByCourtyard(out[meName], plan, opts.round);
  let me: CourtyardRestReport;
  if (meRest.sheet) {
    out[meName] = meRest.sheet;
    me = { ...meRest.report, name: meName };
  } else {
    me = { ...EMPTY_REST_REPORT, name: meName, skipped: true };
  }
  const residents: CourtyardRestReport[] = [];
  for (const room of state.rooms) {
    for (const name of room.residents) {
      if (!name || name === meName) continue;
      const target = vitalsRec(out[name]);
      if (!target || target?.relationState?.dead || target?.dead) {
        residents.push({ ...EMPTY_REST_REPORT, name, roomId: room.id, roomName: room.name, skipped: true });
        continue;
      }
      const gain = restoreSheetByCourtyard(target, courtyardResidentRestPlan(room.id), opts.round);
      if (!gain.sheet) {
        residents.push({ ...EMPTY_REST_REPORT, name, roomId: room.id, roomName: room.name, skipped: true });
        continue;
      }
      out[name] = gain.sheet;
      residents.push({ ...gain.report, name, roomId: room.id, roomName: room.name });
    }
  }
  return { sheets: out, me, residents };
}

/** 主推演用的庭院近况板：没接过房契就什么都不说（返回空串），绝不污染提示词。 */
export function buildCourtyardBoard(state: CourtyardState, sheets: Record<string, any>, me?: string): string {
  if (!state || state.stage !== "settled") return "";
  const lines: string[] = [];
  lines.push(`## 庭院近况（${state.propertyName || "竹影小院"} · 地牢之上的掩身小院——正文里要有这处地方）`);
  if (state.agentName) lines.push(`- 受托主事：${state.agentName}${state.agentRole ? `（${state.agentRole}）` : ""}`);
  const housed: string[] = [];
  for (const r of state.rooms) {
    for (const n of r.residents) housed.push(`${n}住${r.name}`);
  }
  if (housed.length) {
    lines.push(`- 与主角同住：${housed.join("；")}。他们白天在院里活动、夜里睡在各自房间，仍在地牢看管名下（地牢规矩照旧）；写到家宅起居时他们可以自然在场。`);
  } else {
    lines.push("- 院里还空着，没有同住的人。");
  }
  if (me) {
    const v = readSheetVitals(sheets?.[me]);
    const bits: string[] = [];
    if (v.hp != null) bits.push(`气血 ${v.hp}/100`);
    if (v.spirit != null) bits.push(`心境/灵力 ${v.spirit}/100`);
    if (v.stamina != null) bits.push(`体力 ${v.stamina}/100`);
    if (v.fainted) bits.push("此刻昏睡着");
    if (bits.length) lines.push(`- 主角${me}此刻：${bits.join("，")}（与角色卡、地牢同一份数值）。`);
  }
  if (state.restCount > 0) {
    lines.push(`- 已在院里歇过 ${state.restCount} 轮${state.lastRestRound ? `，最近一次是第 ${state.lastRestRound} 轮` : ""}。`);
  }
  const active = state.quests.filter((q) => q.status === "active").slice(0, 3);
  if (active.length) {
    const qLines = active.map((q) => {
      const step = q.stages[Math.min(q.stage, Math.max(0, q.stages.length - 1))] || q.summary;
      return `「${q.title}」（${q.stage}/${Math.max(1, q.stages.length)}）：${step}`;
    });
    lines.push(`- 院子里的待办支线：${qLines.join("；")}。`);
  }
  return lines.join("\n");
}

export function questViewOf(q: CourtyardQuest) {
  return {
    ...q,
    currentStageText: q.stages[Math.min(q.stage, Math.max(0, q.stages.length - 1))] || q.summary,
    totalStages: q.stages.length,
  };
}
