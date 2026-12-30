import { advance, found, type Order, type OrderPerson } from "./orders";
import { normalizePlaces, travelTo } from "./place-ledger";
import { buildPlaceTree } from "./place-tree";
import { estimateTravel } from "./travel";
import { advanceJourney } from "./scene-coherence";
import { appendEvent } from "./world-memory";
import {
  atHome,
  living,
  locationOf,
  move,
  plain,
  roster,
  societyFor,
  type SectWorld,
} from "./sect-state";
import {
  acceptByCode,
  construction,
  council,
  diplomacy,
  practice,
  promoteSuccessor,
  teach,
} from "./sect-council";
import { enforceRules } from "./sect-law";
import { influence, visitors } from "./sect-gate";
import { petition, purchase, workPetitions } from "./sect-petition";
import { industryDay, settleAccount } from "./sect-industry";

export type { SectWorld } from "./sect-state";

type Proposal = Record<string, any>;
const firstNames = [
  "庭霜",
  "明舟",
  "兰秋",
  "迎春",
  "问津",
  "春生",
  "守朴",
  "小满",
  "惊鸿",
  "青禾",
  "望川",
  "采玉",
];
const skills = [
  "归潮刀法",
  "烈火刀法与锻造",
  "云海剑术",
  "双棍法",
  "踏雪拳",
  "破阵枪法",
  "擒拿手",
  "青锋剑术",
];
const reasons = [
  "护住故乡",
  "另立炉火",
  "求学新法",
  "以商养武",
  "久慕同道",
  "愿守山门",
  "靠手艺安家",
  "磨练本领",
];
const roles = ["leader", "artisan", "field", "steward", "field", "guard", "guard", "recruit"] as const;

export function localFounders(w: SectWorld, plan: Proposal, count: number): OrderPerson[] {
  const taken = new Set([
    ...Object.keys(w.sheets),
    ...(plan.members || []).map((m: OrderPerson) => m.name),
    w.me,
    plan.candidate?.name,
    ...(plan.candidates || []).map((person: OrderPerson) => person.name),
    ...(plan.rejectedNames || []),
  ]);
  const generated: OrderPerson[] = [];
  const surnames = "沈江魏苏楚林方陶白秦罗余卢叶宋韩顾陆";
  const start = [...String(plan.name)].reduce((v, t) => v + t.charCodeAt(0), 0);
  for (let n = 0; n < surnames.length * firstNames.length && generated.length < count; n++) {
    const name =
      surnames[(start + n) % surnames.length] +
      firstNames[(start + Math.floor(n / surnames.length) + n) % firstNames.length];
    if (taken.has(name)) continue;
    const i = (plan.members?.length || 0) + generated.length;
    const fierce = /见人就砍|战斗|杀人|仇视|追杀/.test(plan.creed);
    const gender = i % 2 && !/仇视女|拒收女|敌视女/.test(plan.creed) ? "女" : "男";
    const volunteer: OrderPerson = {
      name,
      role: roles[Math.min(i, 7)],
      gender,
      age: 22 + ((start + i) % 24),
      skill: skills[i % skills.length],
      realm: i === 0 ? "金丹" : "筑基",
      motive: reasons[(start + n) % 8],
      preference: i % 2 ? "靛青窄袖" : "月白",
    };
    // 本地招募先逐人核对志向与门规，再从同意的人中补缺。被拒者不顶替原联署人。
    volunteer.consent =
      !(fierce && /护住故乡|安家|护住家人/.test(volunteer.motive)) &&
      !(/不得经商|禁止买卖/.test(plan.creed) && volunteer.motive === "以商养武") &&
      !acceptByCode(plan as Order, volunteer);
    if (!volunteer.consent) continue;
    generated.push(volunteer);
    taken.add(name);
  }
  return generated;
}

// 真实角色的意愿从本次独立回执或已有档案取得，补招不能抹去原有拒签。
export function createSect(w: SectWorld, raw: Proposal, invited: string[] = [], blocked: string[] = []) {
  if (!Array.isArray(raw.members) || !raw.members.length || !raw.creed?.trim())
    throw Error("联署与门规不全");
  const plan = structuredClone(raw);
  if (plan.members.some((m: OrderPerson) => !m || m.consent !== true))
    throw Error("仍有创派人未同意门规");
  if (plan.members.length < 7) plan.members.push(...localFounders(w, plan, 7 - plan.members.length));
  if (plan.members.length < 7) throw Error("创派须至少七人同意");
  const names = new Set<string>();
  if (!Array.isArray(plan.ranks) || plan.ranks.length < 3) throw Error("缺少门内位阶");
  if (plan.members.some((m: OrderPerson, i: number) => m.role === "leader" && i !== 0))
    throw Error("掌印人须唯一");
  for (const m of plan.members as OrderPerson[]) {
    if (
      typeof m.name !== "string" ||
      !m.name ||
      names.has(m.name.normalize("NFKC").trim()) ||
      /^(弟子|路人|众人|匿名|某人|未知|未详|掌门|长老)$/.test(m.name)
    )
      throw Error("须不同的具名角色卡");
    names.add(m.name.normalize("NFKC").trim());
    if (m.name === w.me && !invited.includes(w.me)) throw Error("不可代替玩家签字");
    const existing = w.sheets[m.name];
    if (existing) {
      if (
        !invited.includes(m.name) ||
        existing.orderId ||
        !living(existing) ||
        existing.captive ||
        existing.imprisoned ||
        existing.foundingConsent === false ||
        (existing.faction &&
          existing.faction !== plan.name &&
          !/^(散修|无门无派|无)$/.test(existing.faction))
      )
        throw Error("联署人另有所属或尚未同意");
      m.skill = plain(
        existing.powerPanel?.arts?.[0]?.name || existing.skill || existing.role,
        "未习武",
        60,
      );
      m.gender = existing.gender || existing.sex;
    }
    if (m.age != null && (!Number.isInteger(m.age) || m.age < 18)) throw Error("创派角色尚未成年");
    const refused = acceptByCode(plan as Order, m);
    if (refused) throw Error(refused);
  }
  if (!plan.candidate) plan.candidate = localFounders(w, plan, 1)[0];
  if (!plan.base && !plan.plannedSite) plan.base = plan.name + "山门";
  if (plan.base && w.ext.orders?.some((o) => o.sites.some((site) => site.name === plan.base)))
    throw Error("此地已有驻主");
  // 只接收建派所需字段，模型不能提供权限、账本或历史。
  const proposal = {
    name: plan.name,
    base: plan.base,
    creed: plan.creed,
    style: plan.style,
    ambition: plan.ambition,
    ranks: plan.ranks,
    mission: plan.mission,
    destination: plan.destination,
    risk: plan.risk,
    members: plan.members,
    candidate: plan.candidate,
    candidates: plan.candidates,
    kit: plan.kit || [],
    recruitPolicy: plan.recruitPolicy,
    rankThresholds: plan.rankThresholds,
    treasury: plan.treasury,
    plannedSite: plan.plannedSite,
  };
  const made = found(JSON.stringify(proposal), w.sheets, w.ext.orders || [], w.round, blocked, invited);
  const o = made.orders.at(-1)!;
  o.society = societyFor(w, o, plan);
  for (const m of o.members) {
    const card = made.sheets[m.name];
    card.quarters = m.spouse
      ? "家眷院"
      : card.orderLeader || card.orderRole === "steward"
        ? "堂院西厢"
        : "弟子房";
    card.settledDay = w.day;
    if (!living(card) || !card.foundingOath?.agreed) throw Error("联署名册校验未通过");
  }
  if (invited.includes(w.me)) {
    const leader = o.members[0].name === w.me;
    w.ext.factions = [
      ...(w.ext.factions || []),
      { name: o.name, joinedRound: w.round, rank: leader ? "掌门" : "外门弟子", contribution: 0 },
    ];
    for (const m of o.members) {
      if (m.name !== w.me)
        w.ext.acquaintances = [
          ...(w.ext.acquaintances || []),
          { a: w.me, b: m.name, round: w.round, from: "seen" },
        ];
    }
    const site = o.sites[0];
    if (site) {
      site.discoveredBy = [w.me];
      const places = normalizePlaces(w.ext.places);
      places.landmarks = Array.from(new Set([...(places.landmarks || []), site.name]));
      if (site.name !== o.society.region)
        places.parents = { ...places.parents, [site.name]: o.society.region };
      places.known = Array.from(new Set([...places.known, o.society.region, site.name])).slice(-24);
      w.ext.places = places;
    }
  }
  Object.assign(w.sheets, made.sheets);
  w.ext.orders = made.orders;
  return o;
}

export function autonomousPlan(w: SectWorld, name: string, proposal: Proposal = {}) {
  const region = plain(proposal.region, name + "河谷");
  const plan: Proposal = {
    name,
    region,
    base: plain(proposal.base, region + "渡口", 36),
    creed: plain(proposal.creed, "守信履约；不得盗窃；严禁同门相残", 80),
    ambition: "守住本地生计",
    mission: "经营商路",
    destination: "南津镇",
    ranks: ["门人", "执事", "掌门"],
    members: [],
    kit: [],
    treasury: { silver: 30, materials: { 稻米: 6, 木料: 6, 净布: 4 }, source: "旧业合股，期初立账" },
  };
  const people = localFounders(w, plan, 8);
  plan.members = people.slice(0, 7);
  plan.candidate = people[7];
  if (plan.members[1]?.gender === "女" && plan.members[2]?.gender === "男") {
    plan.members[1].spouse = plan.members[2].name;
    plan.members[2].spouse = plan.members[1].name;
  }
  for (const k of [
    "town",
    "specialBuilding",
    "garment",
    "weaponName",
    "artName",
    "dish",
    "toolName",
    "vacancies",
  ])
    plan[k] = proposal[k];
  return plan;
}

function seed(w: SectWorld) {
  if (w.ext.orders?.some((o) => o.society?.session === w.session && o.last >= w.round)) return;
  const existing = new Set(w.ext.orders?.map((o) => o.name));
  if (w.proposal && !existing.has(w.proposal.name) && existing.size < 12) {
    try {
      const created = createSect(w, w.proposal);
      created.society!.hidden = true;
      return;
    } catch {
      // 有人拒签、同名或缺少来历，当前提议作废，不用另一拨人替换拒签者。
      return;
    }
  }
  const entities = Array.isArray(w.entities) ? w.entities : [];
  const names = [
    ...(w.confirmed || []),
    ...entities
      .filter((e) => e?.type === "faction" && !e.hidden && e.visible !== false)
      .map((e) => e.name),
  ];
  const name = names.find(
    (n) =>
      typeof n === "string" &&
      /^[\p{L}]{1,14}(宗|派|门|谷|帮|社|盟|阁|寨)$/u.test(n) &&
      !existing.has(n) &&
      !Object.values(w.sheets).some((s) => s?.faction === n) &&
      !w.ext.factions?.some((f) => f.name === n),
  );
  if (!name || existing.size >= 12) return;
  const plan = autonomousPlan(w, name);
  if (w.ext.orders?.some((o) => o.base === plan.base)) return;
  createSect(w, plan);
}

function expose(w: SectWorld, o: Order) {
  const s = o.society!;
  const atBase = !w.ext.journey && w.ext.places?.current === o.base;
  const inside = w.sheets[w.me]?.orderId === o.id;
  if (
    s.hidden &&
    !s.announced &&
    s.market.voyages > 0 &&
    w.ext.places?.current === s.town &&
    !w.ext.journey &&
    w.me
  ) {
    s.announced = true;
    w.ext.npcEvents = appendEvent(w.ext.npcEvents, {
      kind: "rumor",
      source: "autonomy",
      line: "镇上收到了" + o.name + "押运的货。",
      who: [w.me],
      knownBy: [w.me],
      round: w.round,
      turnId: null,
    });
  }
  if (!atBase && !inside) return;
  const site = o.sites.find((x) => x.name === o.base);
  if (atBase && site && !site.discoveredBy.includes(w.me)) {
    site.discoveredBy.push(w.me);
    const greeter = roster(w, o).find(
      (n) => n !== w.me && locationOf(w.sheets[n]) === site.name && !w.sheets[n].injured,
    );
    if (greeter && w.me)
      w.ext.acquaintances = [
        ...(w.ext.acquaintances || []),
        { a: w.me, b: greeter, round: w.round, from: "seen" },
      ];
  }
  const line = inside ? s.news.at(-1) : undefined;
  if (line && !w.ext.npcEvents?.some((e) => e.line === o.name + "：" + line)) {
    w.ext.npcEvents = appendEvent(w.ext.npcEvents, {
      kind: "autonomy",
      source: "autonomy",
      line: o.name + "：" + line,
      who: [w.me],
      knownBy: [w.me],
      round: w.round,
      turnId: null,
    });
  }
}

export function settleSects(w: SectWorld) {
  seed(w);
  const orders = w.ext.orders || [];
  if (!orders.length) return;
  const due = orders.filter((o) => !o.society || o.society.session !== w.session || o.last < w.round);
  if (!due.length) return;
  for (const o of due) {
    if (!o.society) o.society = { ...societyFor(w, o), origin: "existing" };
    const s = o.society;
    if (s.session !== w.session) {
      for (const p of s.petitions || []) if (p.stage === "试制") p.started = w.round - 1;
      const old = o.last;
      o.last = w.round - 1;
      for (const site of o.sites)
        if (site.status === "building") site.readyRound = o.last + Math.max(1, site.readyRound - old);
      if (o.expedition) {
        o.expedition.arriveRound = o.last + Math.max(1, o.expedition.arriveRound - old);
        o.expedition.returnRound = o.last + Math.max(1, o.expedition.returnRound - old);
      }
      s.session = w.session;
      s.created = w.round;
      for (const n of roster(w, o)) w.sheets[n].orderJoinedRound = w.round;
      if (s.raid) delete s.raid;
    }
  }
  const state = {
    orders: orders.filter((o) => !o.society?.fallen),
    items: w.items,
    sheets: w.sheets,
    myFactions: w.ext.factions,
  };
  advance(state, w.round, { autonomous: true });
  w.items = state.items;
  for (const o of due) {
    const s = o.society!;
    if (s.fallen) {
      o.last = w.round;
      continue;
    }
    s.turns++;
    enforceRules(w, o);
    promoteSuccessor(w, o);
    if (!o.base || o.sites.some((site) => site.name === o.base && site.pendingRally)) {
      s.lastDay = Math.max(s.lastDay, w.day);
      continue;
    }
    const localOrder = s.petitions?.some(
      (p) => p.by === w.me && (p.stage === "待料" || p.stage === "试制"),
    );
    if (localOrder) workPetitions(w, o);
    for (let d = s.lastDay + 1; d <= w.day; d++) industryDay(w, o, d);
    s.lastDay = Math.max(s.lastDay, w.day);
    visitors(w, o);
    if (s.fallen) continue;
    if (!localOrder) workPetitions(w, o);
    const population = roster(w, o).length;
    const housing = 8 + 2 * o.sites.filter((site) => site.status === "active").length;
    if (
      s.turns % Math.max(5, 13 - influence(o)) === 0 &&
      !o.candidates.length &&
      o.recruitPolicy.openRecruit !== false &&
      population < Math.min(housing, o.recruitPolicy.maxMembers ?? 24) &&
      o.silver >= s.market.reserve + 4 &&
      atHome(w, o).length >= 2
    ) {
      const [volunteer] = localFounders(w, o, 1);
      if (volunteer && !o.rejectedNames.includes(volunteer.name)) o.candidates.push(volunteer);
    }
    council(w, o);
    construction(w, o);
    practice(w, o);
    expose(w, o);
  }
  diplomacy(w);
}

export function sectAction(w: SectWorld, o: Order, action: string, note: string) {
  const s = (o.society ??= societyFor(w, o));
  const atBase = !!o.base && !w.ext.journey && w.ext.places?.current === o.base;
  const inside = w.sheets[w.me]?.orderId === o.id && living(w.sheets[w.me]);
  const text = plain(note, "", 120);
  if (action === "visit") {
    const site = o.sites.find((site) => site.name === o.base && site.status === "active");
    if (
      !site ||
      (!inside && !site.discoveredBy.some((n) => n === w.me || n === "*")) ||
      atBase ||
      w.ext.journey ||
      (w.ext.battleMemory?.current && !w.ext.battleMemory.current.result)
    )
      throw Error("此刻不能启程");
    const places = normalizePlaces(w.ext.places);
    if (!places.current) throw Error("需先确定所在地点");
    const tree = buildPlaceTree(
      [...places.known, ...(places.landmarks || []), places.current, s.region, o.base],
      places.parents,
    );
    const estimate = estimateTravel(tree, places.current, o.base);
    const trip = advanceJourney({
      estimate,
      existing: null,
      round: w.round,
      action: "前往" + o.base,
      seed: w.session,
    });
    if (trip.nextJourney) w.ext.journey = trip.nextJourney;
    const dest = trip.arrived ? o.base : trip.waypoint;
    if (dest) {
      w.ext.places = travelTo(places, dest, w.round).next;
      for (const n of [w.me, ...(w.ext.partyMembers || [])]) {
        const card = w.sheets[n];
        if (living(card) && (n === w.me || locationOf(card) === places.current)) move(card, dest);
      }
    }
    if (trip.arrived) expose(w, o);
    return trip.statusLine;
  }
  if (action === "pass") {
    if (
      !atBase ||
      !inside ||
      !s.charters?.includes(text) ||
      text === o.base ||
      s.union?.stage !== "unified" ||
      (w.ext.battleMemory?.current && !w.ext.battleMemory.current.result)
    )
      throw Error("通票尚未生效");
    const peer = w.ext.orders?.find((x) => x.id === s.union?.peer);
    if (!peer || peer.base !== text || peer.society?.union?.stage !== "unified")
      throw Error("对岸未承认通票");
    const next = travelTo(normalizePlaces(w.ext.places), text, w.round);
    if (!next.moved) throw Error("航线已变");
    w.ext.places = next.next;
    move(w.sheets[w.me], text);
    for (const n of w.ext.partyMembers || [])
      if (living(w.sheets[n]) && locationOf(w.sheets[n]) === o.base) move(w.sheets[n], text);
    const site = peer.sites.find((x) => x.name === text);
    if (site && !site.discoveredBy.includes(w.me)) site.discoveredBy.push(w.me);
    return "凭共约抵达" + text;
  }
  if (action === "return") {
    if (
      !atBase ||
      s.town === o.base ||
      (w.ext.battleMemory?.current && !w.ext.battleMemory.current.result)
    )
      throw Error("此刻不能乘驿");
    const next = travelTo(normalizePlaces(w.ext.places), s.town, w.round);
    if (!next.moved) throw Error("暂未接通此镇");
    w.ext.places = next.next;
    if (w.ext.townVisit) delete w.ext.townVisit;
    for (const name of [w.me, ...(w.ext.partyMembers || [])]) {
      const card = w.sheets[name];
      if (living(card) && (name === w.me || locationOf(card) === o.base)) move(card, s.town);
    }
    return "已抵" + s.town;
  }
  if (action === "answer") {
    const trial = s.cases.find((c) => c.actor === w.me && c.stage === "question");
    if (!trial || !text) throw Error("暂无待答传问");
    trial.answer = text;
    return "申辩已递";
  }
  if (!atBase || !inside) throw Error("须本人到堂");
  if (action === "采买") return purchase(w, o);
  if (action === "许愿") {
    const [kind, title] = text.split("：");
    return petition(w, o, kind, title);
  }
  if (action === "撤愿") {
    const p = s.petitions?.find((x) => x.by === w.me && x.stage === "待料");
    if (!p) throw Error("此愿已受理");
    p.stage = "中止";
    p.result = "收回呈帖";
    return "呈帖已收回";
  }
  if (action === "report") {
    const e = w.ext.npcEvents?.find(
      (e) =>
        e.id === text &&
        e.knownBy.includes(w.me) &&
        e.who[0] !== w.me &&
        w.sheets[e.who[0]]?.orderId === o.id,
    );
    if (!e || s.checked.includes(e.id)) throw Error("未曾亲知此事或已呈报");
    e.knownBy = [w.me, ...e.knownBy.filter((n) => n !== w.me)];
    enforceRules(w, o, e.id);
    if (!s.cases.some((c) => c.event === e.id)) throw Error("证据不足");
    return "已递交人证";
  }
  if (action === "motion" && text) {
    if (!s.motion)
      s.motion = {
        subject: "堂上提议",
        proposal: text,
        proposer: w.me,
        stances: {},
        deadline: s.turns + 2,
      };
    s.motion.reply = text;
    const project = text.match(/(?:扩建|建造|兴建|修建)([\p{L}]{2,12})(?:$|，|。)/u)?.[1];
    if (project && s.vacancies > 0 && !/情报阁|听风阁|后门|暗道/.test(project)) {
      s.project = project;
      s.motion.proposal = "兴建" + project;
    }
    const choice = /分立|独立|分家/.test(text)
      ? "分立"
      : /合盟|统一|盟约/.test(text)
        ? "合盟"
        : /建|修|扩/.test(text)
          ? "扩建"
          : /教|传|授/.test(text)
            ? "传艺"
            : "生产";
    s.motion.stances[w.me] = choice;
    for (const n of atHome(w, o)) {
      if (s.motion.stances[n]) continue;
      const voter = w.sheets[n];
      if (voter.orderRole === "steward" && o.silver < 20) s.motion.stances[n] = "生产";
      else if (choice === "分立" && voter.merit > 1) s.motion.stances[n] = "合盟";
      else if (voter.orderRole === "artisan" && choice === "合盟") s.motion.stances[n] = "扩建";
      else s.motion.stances[n] = choice;
    }
    return "已入议程";
  }
  if (action === "upgrade") {
    const b = s.buildings.find((b) => b.name === text);
    if (!w.sheets[w.me].orderLeader && w.sheets[w.me].orderRole !== "steward")
      throw Error("须经掌印人同意");
    if (!b || b.improvement || b.state !== "营业") throw Error("当前不可改建");
    const upgrades: Partial<Record<typeof b.kind, string>> = {
      dock: "深水泊位",
      forge: "精锻炉",
      training: "亲传讲席",
      farm: "灌渠",
      kitchen: "储粮灶",
      tailor: "精裁台",
    };
    const next = upgrades[b.kind];
    if (
      !next ||
      o.silver < s.market.reserve + 6 ||
      !settleAccount(w, o, -6, { 木料: -2 }, "改建" + next, w.me)
    )
      throw Error("尚缺工料或无法改建");
    b.improvement = next;
    b.state = "施工";
    b.ready = s.turns + 2;
    return "已开工";
  }
  if (action === "repair") {
    const b = s.buildings.find((b) => b.name === text && b.state === "失修");
    if (!b || !settleAccount(w, o, -2, { 木料: -1 }, "修缮" + b.name, w.me)) throw Error("尚不能修缮");
    b.state = "营业";
    return "已修缮";
  }
  if (action === "study") {
    const manual = text ? s.manuals?.find((m) => m.name === text) : undefined;
    if (text && !manual) throw Error("未寻到此谱");
    const l = manual
      ? { art: manual.name, teacher: manual.teacher, version: 1, practice: 3 }
      : s.lineage;
    if (
      !s.buildings.some((b) => b.kind === "training" && b.state === "营业") ||
      !s.buildings.some((b) => b.kind === "library" && b.state === "营业")
    )
      throw Error("尚不能传授");
    if (l.practice < 3 || !atHome(w, o).includes(l.teacher) || l.teacher === w.me)
      throw Error("教习尚未到场");
    const student = w.sheets[w.me];
    if (student.sectStudyRound === w.round) throw Error("本拍已练");
    student.sectStudyRound = w.round;
    const prior = student.sectPractice;
    const sessions = prior?.art === l.art ? prior.sessions + 1 : 1;
    student.sectPractice = {
      art: l.art,
      version: l.version,
      teacher: l.teacher,
      sessions,
      level: sessions >= 2 ? "入门" : "试练",
    };
    if (sessions >= 2)
      teach(w, w.me, l.art, l.teacher + "·第" + l.version + "稿", sessions >= 4 ? "能授" : "入门",manual?.traits);
    return sessions >= 2 ? "已入门" : "试练一式";
  }
  throw Error("此事尚无着落");
}
