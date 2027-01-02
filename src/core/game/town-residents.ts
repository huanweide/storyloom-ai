// 居民身份只建一次。日程由同一份存档的日期推导，打开侧栏不掷骰、不调模型。
import { isRainName } from "./rain-names";
import { capable, contract, duty, ledger, settle, support } from "./adventure";
import { PERIODS_PER_DAY } from "./world-clock";
import { word } from "./power-panel";
import { cityPortrait } from "./city-portraits";
type Row = Record<string, any>;
const routes = [
  ["market", "", "坊市街口", "护送", "核对镖单"],
  ["market", "tea", "周伯茶摊", "交涉", "找茶客问路"],
  ["market", "board", "告示栏", "验货", "辨认印记"],
  ["merchant-street", "", "商业街", "验货", "看货问价"],
  ["market", "watch", "巡街处", "护送", "查验路引"],
] as const;
const stories = [
  [
    "女",
    "绣庄东家",
    "眉眼明艳，发间别着一枚金梭",
    "从一架旧织机起家，想寻回失传的双面绣谱",
    "爽利，看重守信",
    "老练",
  ],
  [
    "男",
    "护镖剑师",
    "肩背挺拔，剑眉下有一双琥珀色的眼睛",
    "曾独自护住一船药材，正物色新搭档",
    "稳重，先看退路",
    "出众",
  ],
  [
    "女",
    "游医",
    "青衫束发，笑起来有一对浅梨涡",
    "师父留下的药方缺一味，沿途替船户治病",
    "细心，愿以医术换消息",
    "老练",
  ],
  [
    "男",
    "旧军教头",
    "高大英武，左腕缠着褪色的军绦",
    "退役后教孤儿练武，想给旧部找份安稳差事",
    "寡言，护短",
    "老练",
  ],
  [
    "女",
    "鉴玉师",
    "肤如暖玉，耳下垂着一小截青翠",
    "替人误判过一块假玉，正追查旧货的来路",
    "爱较真，不肯轻易下结论",
    "熟练",
  ],
  [
    "女",
    "琴师",
    "乌发如漆，举止清雅，指间有薄茧",
    "为找一位失约的合奏者，随戏班走遍水陆",
    "温柔，遇到知音便健谈",
    "熟练",
  ],
  [
    "男",
    "散修刀客",
    "长眉俊朗，腰间横着一柄旧刀",
    "为救同门欠了债，正找肯付现银的雇主",
    "重诺，讨厌虚势",
    "老练",
  ],
  ["女", "剑庄少主", "红衣高马尾，眉目英秀", "离庄试剑三年，想找能并肩出手的人", "直率，好胜", "出众"],
  [
    "男",
    "当铺学徒",
    "眉目清秀，一身洗得发白的短衫",
    "刚从乡下来投亲，头一回独自跑腿，尚未习武",
    "谨慎怕事，会呼救",
    "生手",
  ],
  [
    "女",
    "行商",
    "容貌秀丽，长发用银簪随手绾起",
    "合伙人卷货失踪，正挨家核对收条",
    "精于盘算，偏爱机敏的人",
    "老练",
  ],
] as const;
const visitors = [
  [
    "女",
    "镖局信使",
    "杏眼含笑，青丝束在银扣下",
    "揣着一封退回三次的家书，想找识得印章的人",
    "心直口快",
    "老练",
  ],
  [
    "男",
    "北地枪客",
    "身姿挺拔，眸色深邃",
    "曾替商队挡下山匪，如今想赎回家传的枪头",
    "重情，言出必行",
    "出众",
  ],
  ["女", "香师", "秀眉如画，袖口绣着白兰", "替一位失去嗅觉的故人搜集旧香方", "善察言观色", "熟练"],
  [
    "男",
    "跑堂学徒",
    "眉目清朗，腰间挂着新牌",
    "被派来送账簿，出了门才想起没问路",
    "胆小，尚未习武",
    "生手",
  ],
] as const;
const surnames = Array.from("陆顾温叶钟裴虞孟徐谢许杜何岑江林祝沈穆秦乔周阮傅桑简程夏贺魏严楚");
const given = [
  [
    "清辞",
    "梨月",
    "如霜",
    "昭华",
    "晚棠",
    "瑶光",
    "疏桐",
    "云岚",
    "知夏",
    "映雪",
    "明绮",
    "照微",
    "清婉",
    "锦书",
    "见秋",
    "惜音",
  ],
  [
    "云衡",
    "怀川",
    "长风",
    "砚舟",
    "望舒",
    "归鸿",
    "凌霄",
    "南山",
    "景深",
    "怀瑾",
    "行远",
    "靖安",
    "鸣渊",
    "清远",
    "长宁",
    "临风",
  ],
];
function hash(s: string) {
  let n = 2166136261;
  for (const c of s) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return n >>> 0;
}
function profile(i: number, seed: number, sheets: Row, guest = false) {
  const [gender, role, appearance, background, personality, experienceHint] = guest
    ? visitors[i]
    : stories[i];
  const names = given[gender === "女" ? 0 : 1];
  let name = "";
  for (let j = 0; j < 512; j++) {
    const k = (seed + j) % 512;
    name = surnames[k % 32] + names[Math.floor(k / 32)];
    if (!isRainName(name) && !Object.hasOwn(sheets, name)) break;
    name = "";
  }
  if (!name) {
    // 常用姓名用尽后加辈字，长档也不覆盖之前认识的人。
    const extra = Array.from("观怀定思景知尚敬明承归宁映行寄如");
    for (let j = 0; !name; j++) {
      const k = (seed + j) % 512;
      const generation = Math.floor(j / 512);
      const candidate =
        surnames[k % 32] +
        extra[generation % extra.length] +
        names[Math.floor(k / 32)] +
        (generation >= extra.length ? String(generation) : "");
      if (!isRainName(candidate) && !Object.hasOwn(sheets, candidate)) name = candidate;
    }
  }
  return {
    name,
    gender,
    age: 22 + (seed % 18),
    role,
    appearance,
    background,
    profile: background,
    personality,
    experienceHint,
    charm: 65 + (seed % 24),
    origin: "town-resident",
    streetId: guest ? "旅" + seed : "居" + i,
    streetSlot: guest ? -1 : i,
    streetSeed: seed,
    portrait: cityPortrait(
      gender === "女" ? "female" : "male",
      guest ? seed : [0, 0, 1, 1, 2, 3, 2, 4, 3, 5][i],
    ),
    status: { hp: 100, spirit: 80, stamina: 80 },
    live: false,
  };
}
export function cityVisitor(seed: number, sheets: Row) {
  seed = seed >>> 0;
  return profile(seed % 10 === 0 ? 3 : seed % 3, seed, sheets, true);
}
export function streetCast(sagaId: string, sheets: Row, me = "") {
  const added: Row = {};
  if (Object.values(sheets).some((s) => s?.origin === "town-resident" && s.streetSlot >= 0))
    return added;
  stories.forEach((_, i) => {
    const p = profile(i, hash(sagaId + "#" + i), { ...sheets, ...added, [me]: true });
    added[p.name] = { ...p, townOffset: hash(sagaId + (i < 5 ? "东" : "西")) % 5 };
  });
  return added;
}
export function streetAlive(s: Row | undefined) {
  return (
    !!s &&
    !s.dead &&
    s.alive !== false &&
    !s.relationState?.dead &&
    !s.relationState?.imprisoned &&
    !s.imprisoned
  );
}
export function streetCharm(s: Row) {
  const seen = new Set<string>();
  let value = Number.isFinite(s?.charm) ? s.charm : 50;
  for (const part of Object.values(s?.attire?.worn || {}) as Row[]) {
    if (!part?.name || part.state === "off" || seen.has(part.id || part.name)) continue;
    seen.add(part.id || part.name);
    value += Number.isFinite(part.charm) ? part.charm : part.itemId ? 3 : 1;
  }
  return Math.min(100, Math.max(0, value));
}
// 两组居民沿不同方向走动。一天内同行、迁居或被拘束均优先于原日程。
export function streetSpot(s: Row, day: number, period: number) {
  if (s.metAt === day * PERIODS_PER_DAY + period) return 0;
  const n = s.streetSlot < 0 ? s.streetSeed % 10 : s.streetSlot;
  const direction = n < 5 ? 1 : -1;
  const offset = (s.townOffset ?? 0) + Math.floor(day / 5) * 2;
  return (((n + direction * (day + period * 2 + Math.floor(day / 5)) + offset) % 5) + 5) % 5;
}
export function streetState(raw: any) {
  const nums: Record<string, number> = Object.create(null);
  for (const [name, n] of Object.entries(raw?.xp || {}))
    if (name.length <= 40 && Number.isSafeInteger(n) && Number(n) > 0)
      nums[name] = Math.min(999, Number(n));
  const line = (s: unknown) => (typeof s === "string" ? s.slice(0, 120) : "");
  const job = raw?.job;
  return {
    xp: nums,
    book: ledger(raw?.book),
    pairTicket: line(raw?.pairTicket),
    day: Number.isSafeInteger(raw?.day) ? Number(raw.day) : 0,
    job:
      job && typeof job.lead === "string" && Number.isInteger(job.dest) && routes[job.dest as number]
        ? {
            ...contract(job),
            lead: line(job.lead),
            dest: Number(job.dest),
            added: !!job.added,
            tea: !!job.tea,
          }
        : null,
    done: Array.isArray(raw?.done)
      ? (raw.done.filter((s: unknown) => typeof s === "string").slice(-24) as string[])
      : ([] as string[]),
    news: line(raw?.news),
    due: Number.isSafeInteger(raw?.due) ? Number(raw.due) : 0,
    stop: Number.isInteger(raw?.stop) && routes[Number(raw.stop)] ? Number(raw.stop) : 0,
    partners: Array.isArray(raw?.partners)
      ? (raw.partners.slice(0, 2).map(line) as string[])
      : ([] as string[]),
  };
}
type State = ReturnType<typeof streetState>;
export const streetRank = (xp: number) => (xp >= 5 ? "熟手" : xp >= 2 ? "入门" : "初学");
const gain = (s: State, name: string) => {
  s.xp[name] = Math.min(999, (s.xp[name] || 0) + 1);
};
export function streetView(
  v: Row,
  clock: { day: number; period: number },
  me: string,
  sheets: Row,
  party: string[],
  excluded: string[],
  blocked: boolean,
) {
  const { day, period } = clock;
  const state = streetState(v.street);
  const spot = blocked || v.zone ? -1 : routes.findIndex((r) => r[0] === v.venue && r[1] === v.room);
  const residents = Object.values(sheets).filter(
    (s) =>
      s?.origin === "town-resident" &&
      s.streetSlot !== -2 &&
      s.name !== me &&
      streetAlive(s) &&
      !excluded.includes(s.name) &&
      (party.includes(s.name) ||
        (v.inn?.people?.[s.name]?.date !== day && v.inn?.people?.[s.name]?.stay !== day)),
  ) as Row[];
  if (day !== state.day) {
    state.done = [];
    state.day = day;
    state.news = "";
  }
  if (
    state.job &&
    (!party.includes(state.job.lead) || !residents.some((s) => s.name === state.job?.lead))
  )
    state.job = null;
  const now = day * PERIODS_PER_DAY + period;
  if (state.partners.some((n) => !residents.some((s) => s.name === n) || party.includes(n))) {
    state.partners = [];
    state.pairTicket = "";
    state.due = 0;
  }
  if (state.partners.length === 2 && now >= state.due) {
    const [a, b] = state.partners;
    const [, , place, task] = routes[state.stop];
    const ticket = state.pairTicket || [a, b, state.due].join("/");
    if (
      capable(sheets[a]) &&
      capable(sheets[b]) &&
      state.book.fund >= 30 &&
      !state.book.records.some((r) => r.ticket === ticket)
    ) {
      const skill =
        support(sheets[b], task) || (sheets[b].adventureLast?.task?.includes(task) ? "上回的经验" : "");
      const proof = a + "领路，" + b + (skill ? "凭" + skill : "") + "协助" + task;
      settle(state.book, contract({ ticket, proof, duty: task }), a, b, place + " · " + task, now);
      gain(state, a);
      gain(state, b);
      state.news = spot === state.stop ? proof + "，已交付。" : "";
    } else state.news = spot === state.stop ? a + "与" + b + "中止同行。" : "";
    state.pairTicket = "";
    state.partners = [];
    state.due = 0;
  }
  const locals =
    spot < 0
      ? []
      : residents.filter(
          (s) =>
            party.includes(s.name) ||
            (state.partners.includes(s.name) ? state.stop : streetSpot(s, day, period)) === spot,
        );
  const base = Object.values(sheets).find((s) => s?.origin === "town-resident" && s.streetSlot === 0);
  // 过客只保留一个当日候选，没发生互动就不写卡，不积累待清理的人名。
  const seed = hash("客" + day + "#" + (base?.streetSeed || 0));
  const guest =
    base && spot === 0 && !Object.values(sheets).some((s) => s?.streetId === "旅" + seed)
      ? { ...cityVisitor(seed, { ...sheets, [me]: true }), metAt: now }
      : null;
  const charm = streetCharm(sheets[me]);
  const rows = locals.map((s) => {
    const index = (spot + 1 + (s.streetSeed % 4)) % 5;
    const dest = routes[index];
    const joined = party.includes(s.name);
    const kind =
      !capable(s) ||
      joined ||
      state.partners.includes(s.name) ||
      state.done.includes(s.name) ||
      state.job
        ? ""
        : s.streetSlot === 6 && day % 3 === 0
          ? "rob"
          : (s.streetSlot + day) % 5 < 1 + Number(charm >= 75) &&
              Number(sheets[me]?.ageYears ?? sheets[me]?.age) >= 18 &&
              Number(s.ageYears ?? s.age) >= 18
            ? "date"
            : "invite";
    // offer 仅作内部叙事提示词（由 NPC 本人在对话里开口），不直接展示给玩家；
    // cue 是玩家可见的中性由头——不认识的人不会凭空下达邀约或抢夺。
    const offer =
      kind === "invite"
        ? "邀你去" + dest[2] + dest[4] + "，按期交货你分十二"
        : kind === "date"
          ? "想约你去喝茶"
          : kind === "rob"
            ? "盯住你的行囊，拦路索财"
            : "";
    const cue =
      kind === "invite"
        ? "似有话要说，来意未明"
        : kind === "date"
          ? "神色间似有所求"
          : kind === "rob"
            ? "目光落在你的行囊上"
            : "";
    return {
      name: String(s.name),
      role: String(s.role || "居民"),
      realm: word(s.powerPanel?.realm || s.realm || s.experienceHint, 32),
      kind,
      offer,
      cue,
      index,
      joined,
      weak:
        (s.experienceHint === "生手" || s.realm === "凡人") &&
        !joined &&
        !state.partners.includes(s.name) &&
        !v.stolen?.includes("客房/" + s.name) &&
        !state.done.includes(s.name),
      detail: String(s.background || "").slice(0, 30),
      xp: state.xp[s.name] || 0,
      activity: joined ? "随你同行" : routes[spot][4],
    };
  });
  const dest = state.job ? routes[state.job.dest] : null;
  return {
    spot,
    now,
    locals: rows,
    guest,
    state,
    goal:
      dest && state.job
        ? {
            ...state.job,
            lead: state.job.lead,
            late: !!state.job.deadline && now > state.job.deadline,
            venue: dest[0],
            room: dest[1],
            tea: state.job.tea,
            label: dest[2] + " · " + (state.job.tea ? "赴约喝茶" : dest[4]),
            here: state.job.dest === spot,
          }
        : null,
    rank: streetRank(state.xp[me] || 0),
    xp: state.xp[me] || 0,
    charm,
  };
}
export type Street = ReturnType<typeof streetView>;
export function streetPrompt(x: Street, target?: string) {
  const lead =
    x.locals.find((p) => p.name === target) ||
    x.locals.find((p) => p.kind === "rob") ||
    x.locals.find((p) => p.offer);
  const parts = [
    x.goal
      ? x.goal.lead +
        "领队，目的地" +
        x.goal.label +
        (x.goal.tea
          ? ""
          : "，你负责" +
            x.goal.duty +
            "，" +
            (x.goal.proof || "尚未出力") +
            (x.goal.hurt ? x.goal.hurt + "负伤" : "") +
            (x.goal.lost ? "货已丢失" : "") +
            (x.goal.late ? "，已误期" : "") +
            "。抵达不算完成，按实际行动写队友配合或受伤。交差由系统分账，勿另发钱。")
      : "",
    lead
      ? lead.name +
        "（" +
        lead.role +
        "，" +
        lead.realm +
        "，" +
        lead.detail +
        "）" +
        (lead.offer ? lead.offer + "。由本人开口，不替玩家答应或判定得手。" : lead.activity + "。")
      : "",
    x.spot >= 0 && x.state.day === Math.floor(x.now / 4) ? x.state.news : "",
  ];
  return parts.filter(Boolean).join(" ").slice(0, 170);
}
export function streetAct(
  x: Street,
  op: string,
  target: string,
  me: string,
  party: string[],
  sheets: Row,
  intent = "",
  outcome = "",
  roll = Math.random(),
) {
  const s = streetState(x.state),
    local = x.locals.find((r) => r.name === target);
  let reward = 0;
  let team = [...party],
    msg = "";
  const leave = () => {
    if (s.job?.added) team = team.filter((n) => n !== s.job!.lead);
    s.job = null;
  };
  if (op === "streetWork" || op === "streetGuard" || op === "streetCargo") {
    const j = s.job;
    if (!j || target !== j.lead || !x.goal?.here || !local?.joined || j.tea || j.proof)
      throw Error("须与领队一同抵达，且尚未出力");
    if (!capable(sheets[target]) || (sheets[me] && !capable(sheets[me])))
      throw Error("有人无法行动，先撤离");
    j.ticket ||= [target, x.now, j.dest].join("/");
    j.duty = op === "streetWork" ? duty(intent, j.duty) : "护送";
    const art = support(sheets[me], j.duty);
    const task = routes[j.dest][3];
    const assist = support(sheets[target], task);
    const result = outcome || (roll < (art || assist?.length ? 0.85 : 0.6) ? "gained" : "costly");
    const guard = op === "streetGuard";
    if (result === "fatal" || result === "blocked" || result === "undecided")
      throw Error("行动未成，尚不能交差");
    j.lost = result === "costly" && guard;
    j.hurt = result === "costly" && !guard ? (op === "streetCargo" ? target : me) : "";
    j.proof =
      target +
      (assist ? "凭" + assist : "") +
      "主办" +
      task +
      "，" +
      me +
      (art ? "用" + art : "") +
      (guard ? "护住同伴" : op === "streetCargo" ? "保住货物" : "负责" + j.duty);
    msg = j.proof + (j.hurt ? "，" + j.hurt + "受伤" : "") + (j.lost ? "，丢了货" : "") + "。等待交差。";
  } else if (op === "streetFinish" || op === "streetQuit") {
    if (!s.job || target !== s.job.lead) throw Error("已不在同行中");
    if (op === "streetFinish") {
      if (!x.goal?.here || !local?.joined) throw Error("两人须一同抵达约定地点");
      if (s.job.tea) msg = "你与" + target + "在茶摊喝过茶，约好有空再聚。";
      else {
        const res = settle(s.book, s.job, target, me, x.goal.label, x.now, true);
        reward = res.share;
        gain(s, me);
        gain(s, target);
        msg = res.report + (reward ? "。" + target + "领" + (30 - reward) + "，你领" + reward : "");
      }
    } else msg = "你与" + target + "道别，未取得历练。";
    leave();
  } else if (op === "streetSolo") {
    if (x.xp < 2 || x.spot < 0 || s.job || s.done.includes("@solo"))
      throw Error("须入门、空闲，且今日未独立办事");
    s.done.push("@solo");
    gain(s, me);
    msg = "你已能独自" + routes[x.spot][4] + "。";
  } else {
    if (!local?.kind || !streetAlive(sheets[target])) throw Error("此人已离开或邀约已结束");
    if (op === "streetJoin" && local.kind === "invite") {
      if (team.length >= 4) throw Error("同行队伍已满");
      if (sheets[me] && !capable(sheets[me])) throw Error("尚不能同行");
      if (s.book.fund < 30) throw Error("委托方余款不足");
      team.push(target);
      s.job = {
        ...contract({
          ticket: [target, x.now, local.index].join("/"),
          deadline: x.now + 5,
          duty: duty(intent, routes[local.index][3]),
          fixed: /只(?:拿|要|收)(?:六|6)/.test(intent),
        }),
        lead: target,
        dest: local.index,
        added: true,
        tea: false,
      };
      msg =
        "应下" +
        target +
        "的邀请，一起去" +
        routes[local.index][2] +
        routes[local.index][4] +
        "，你负责" +
        s.job.duty +
        "，按期交货可领" +
        (s.job.fixed ? 6 : 12) +
        "。";
    } else if (op === "streetDate" && local.kind === "date") {
      if (
        !(
          Number(sheets[me]?.ageYears ?? sheets[me]?.age) >= 18 &&
          Number(sheets[target]?.ageYears ?? sheets[target]?.age) >= 18
        )
      )
        throw Error("须双方已知成年");
      if (team.length >= 4) throw Error("同行队伍已满");
      team.push(target);
      s.job = { ...contract({}), lead: target, dest: 1, added: true, tea: true };
      msg = "你应下" + target + "的喝茶邀约，约好去周伯茶摊。";
    } else if (op === "streetPay" && local.kind === "rob") {
      msg = "你交出两枚钱，" + target + "收手离开。";
    } else if (op === "streetPass") {
      const peer =
        !s.partners.length &&
        x.locals.find(
          (r) =>
            (local.kind !== "date" || Number(sheets[r.name]?.ageYears ?? sheets[r.name]?.age) >= 18) &&
            !r.joined &&
            !s.partners.includes(r.name) &&
            r.name !== target &&
            !s.done.includes(r.name),
        );
      msg = "你没有应下，" + target + "先去忙自己的事。";
      if (peer) {
        const pair = target + "和" + peer.name;
        if (local.kind === "invite") {
          s.partners = [target, peer.name];
          s.pairTicket = [target, x.now, local.index].join("/");
          s.stop = local.index;
          s.due = x.now + 1;
          msg = pair + "约好同行，去" + routes[local.index][2] + routes[local.index][4] + "。";
        }
        if (local.kind === "date") msg = target + "转而邀" + peer.name + "喝茶，对方说下次再约。";
        if (local.kind === "rob") msg = target + "转而拦下" + peer.name + "，对方护住行囊，未丢东西。";
        s.done.push(peer.name);
      }
    } else throw Error("当前不能这样做");
    s.done.push(target);
  }
  s.news = msg;
  return { state: s, team, msg, reward };
}

// 只采信玩家明确承诺；判定取自主回合的 RESULT，不再掷第二次。
export function streetIntent(x: Street, text: string, target?: string) {
  const named = x.locals.filter((r) => text.includes(r.name));
  if (
    named.length > 1 ||
    (target && named.length && named[0].name !== target) ||
    /吗|么|？|\?|要是|假如|如果|先问|打听|再说|多少钱|考虑|不确定|能否|不想|别急/.test(text)
  )
    return;
  const who = target || named[0]?.name;
  const goal = x.goal;
  if (goal) {
    if (who && goal.lead !== who) return;
    const op = /撤离|道别|退出队伍|不干了|放弃委托/.test(text)
      ? "streetQuit"
      : /不|没|暂缓/.test(text)
        ? ""
        : /交差|交货|交付|分账|结账|一起喝茶/.test(text)
          ? "streetFinish"
          : /保人|护住同伴|保护队友|掩护他|掩护她/.test(text)
            ? "streetGuard"
            : /护货|保货|保住货|护住货/.test(text)
              ? "streetCargo"
              : /护送|交涉|验货|查验|核对|辨认|问路|谈价|鉴定|说服/.test(text)
                ? "streetWork"
                : "";
    if (op) return { op, target: goal.lead };
    return;
  }
  const options = x.locals.filter((r) => r.kind && (!who || r.name === who));
  if (options.length !== 1) return;
  const p = options[0];
  if (/不参与|拒绝|不去|不陪|婉拒|不接|谢绝/.test(text)) return { op: "streetPass", target: p.name };
  if (
    /不|没|别去/.test(text) ||
    !/一起去|我陪|跟你去|答应|应下|我加入|好[，,。！!]|接下委托|同意组队|我跟/.test(text)
  )
    return;
  if (p.kind !== "rob") return { op: p.kind === "date" ? "streetDate" : "streetJoin", target: p.name };
}
