import type { GameExtensions } from "./session-extensions";
import type { GameItem } from "./types";
import type { Order, OrderPerson } from "./orders";

export type Cards = Record<string, Record<string, any>>;
export type SectWorld = {
  sheets: Cards;
  ext: GameExtensions;
  items: GameItem[];
  me: string;
  round: number;
  day: number;
  session: string;
  entities?: unknown;
  confirmed?: string[];
  proposal?: Record<string, any>;
  reviewed?: Array<{ event: string; order: string; rule: string }>;
};

export type Facility = {
  name: string;
  kind:
    | "hall"
    | "station"
    | "room"
    | "dock"
    | "forge"
    | "kitchen"
    | "tailor"
    | "library"
    | "training"
    | "store"
    | "farm"
    | "special";
  state: "营业" | "施工" | "失修" | "停用";
  keeper?: string;
  ready?: number;
  use: string;
  improvement?: string;
};
export type Violation = {
  event: string;
  actor: string;
  witness: string;
  rule: string;
  stage: "reported" | "question" | "warned" | "expelled" | "hunt" | "cleared";
  since: number;
  serious: boolean;
  answer?: string;
  hunter?: string;
  destination?: string;
  due?: number;
};
export type Emblem = { mark: string; tone: "朱" | "墨" | "青" | "金"; shape: "菱" | "圆" | "方" };
export function emblemOf(name: string, value?: Partial<Emblem>): Emblem {
  const mark =
    typeof value?.mark === "string" && /^[\p{Script=Han}]{1,2}$/u.test(value.mark)
      ? value.mark
      : name.slice(0, 1);
  const tone = value?.tone;
  const shape = value?.shape;
  return {
    mark,
    tone: tone === "青" || tone === "墨" || tone === "金" ? tone : "朱",
    shape: shape === "菱" || shape === "圆" ? shape : "方",
  };
}
export type Petition = {
  by: string;
  name: string;
  kind: "兵器" | "衣甲" | "宝物" | "功法" | "器物";
  design?:Pick<import("./sect-design").Design,"brief"|"traits">;
  stage: "待料" | "试制" | "已成" | "中止";
  madeBy?: string;
  submitted: number;
  started?: number;
  result?: string;
};
export type Society = {
  presence?: { entry: string; room: string; session: string; actor: string; round: number };
  emblem?: Emblem;
  petitions?: Petition[];
  vault?: GameItem[];
  manuals?: { name: string; teacher: string; traits?:import("./combat-traits").CombatTrait[] }[];
  minutes?: {
    round: number;
    subject: string;
    decision: string;
    proposal: string;
    votes: Record<string, string>;
  }[];
  lastIntrusion?: { round: number; session: string; actor: string };
  fallen?: boolean;
  visitors?: { actor: string; due: number; origin: string }[];

  session: string;
  created: number;
  origin: "founded" | "existing";
  lastDay: number;
  turns: number;
  region: string;
  town: string;
  rules: string[];
  buildings: Facility[];
  vacancies: number;
  project: string;
  workshop: {
    weapon: string;
    coat: string;
    dish: string;
    tool: string;
    serial: number;
    lastMeal?: number;
  };
  market: {
    buyerCash: number;
    supplierCash: number;
    supply: number;
    demand: number;
    cargo: number;
    delivered: number;
    due: number;
    paid: number;
    voyages: number;
    profit: number;
    status: "待装" | "在途" | "待收款" | "承运";
    loss?: boolean;
    reserve: number;
    wages: number;
  };
  lineage: {
    art: string;
    version: number;
    author: string;
    source: string;
    practice: number;
    students: string[];
    manuscript: boolean;
    teacher: string;
  };
  cases: Violation[];
  checked: string[];
  findings?: Record<string, string>;
  union?: {
    peer: string;
    ruler: string;
    stage: "通商" | "议约" | "交接" | "unified" | "分立";
    since: number;
    remitted: number;
    billingDay: number;
  };
  motion?: {
    subject: string;
    proposal: string;
    deadline: number;
    proposer: string;
    stances: Record<string, string>;
    reply?: string;
  };
  projectVote?: boolean;
  expansion?: string;
  maintenance?: number;
  charters?: string[];
  priority?: "生产" | "扩建" | "传艺" | "分立" | "合盟";
  lastRecruit?: number;
  news: string[];
  hidden?: boolean;
  announced?: boolean;
  raid?: {
    id: string;
    target: string;
    actor: string;
    place: string;
    round: number;
    reason: string;
    invader?: boolean;
  };
};

export const living = (s?: Cards[string]) =>
  !!s &&
  !s.dead &&
  s.alive !== false &&
  !s.status?.dead &&
  !s.relationState?.dead &&
  s.currentStatus !== "dead";
export const locationOf = (s?: Cards[string]) => String(s?.status?.location || s?.location || "");
export function move(s: Cards[string], place: string) {
  s.location = place;
  s.status = { ...s.status, location: place };
}
export function roster(w: SectWorld, o: Order) {
  return Object.keys(w.sheets).filter((n) => w.sheets[n]?.orderId === o.id && living(w.sheets[n]));
}
export function atHome(w: SectWorld, o: Order) {
  return roster(w, o).filter((n) => {
    const s = w.sheets[n];
    if (
      s.battleCaptive ||
      s.injured ||
      s.captive ||
      s.imprisoned ||
      s.orderHunting ||
      s.onGuard ||
      o.team.includes(n)
    )
      return false;
    if (n === w.me) return !w.ext.journey && w.ext.places?.current === o.base;
    return locationOf(s) === o.base;
  });
}
export function news(o: Order, line: string) {
  const s = o.society!;
  if (s.news.at(-1) !== line) s.news = [...s.news.slice(-11), line];
}
export function plain(value: unknown, fallback: string, limit = 22) {
  return typeof value === "string" &&
    value.trim() &&
    value.trim().length <= limit &&
    !/[<>\r\n]/.test(value)
    ? value.trim()
    : fallback;
}
export function martial(person: OrderPerson) {
  if (/不擅|不会|未习|无战力|无实战|不能作战|不通武/.test(person.skill)) return false;
  return /刀法|剑法|水战|近战|实战|战技|剑术|枪法|拳|掌法|格斗|武艺|斩|搏击|弓术|武师|剑修|护卫|武修|擒拿|棍法|杀手|刺客/.test(
    person.skill,
  );
}
export function warriorOnly(creed: string) {
  return /只收.{0,8}(战斗|好手|强者|武者|高手|能打)|杀人流|战斗好手|见人就砍/.test(creed);
}
export function societyFor(w: SectWorld, o: Order, raw: Record<string, any> = {}): Society {
  const owner = o.members[0].name;
  const artisan = o.members.find((m) => m.role === "artisan")?.name || owner;
  const clerk = o.members.find((m) => m.role === "steward")?.name || owner;
  const linkedTown = plain(raw.town, "");
  const nearest = [w.ext.places?.current, ...(w.ext.places?.known || [])].find(
    (n) => n && n !== o.base && /镇|城|县|市|都/.test(n),
  );
  const town =
    linkedTown && linkedTown !== o.base
      ? linkedTown
      : nearest || (o.base === "南津镇" ? "南埠镇" : "南津镇");
  const region = plain(raw.region, o.name + "辖地");
  const water = /渡|港|河|江|海|湖|船|水运|码头|漕/.test([o.base, region, o.mission, o.style].join(" "));
  const buildings: Facility[] = [];
  function add(kind: Facility["kind"], name: string, use: string, keeper?: string) {
    buildings.push({ kind, name, use, keeper, state: "营业" });
  }
  add("hall", "议事堂", "开会、受理申诉、接见", owner);
  add("room", "堂院西厢", "掌门与宿老居住", owner);
  add("room", "弟子房", "起居、换衣、休息");
  if (o.members.some((m) => m.spouse)) add("room", "家眷院", "照料、探亲、教养");
  add("station", "驿站", "回城镇", clerk);
  add("store", "账房与仓廪", "入库、签收、验货", clerk);
  add("forge", "锻造坊", "开炉、验刃、修器", artisan);
  add("kitchen", "灶房", "备餐、留饭", clerk);
  add("tailor", "制衣坊", "裁衣、染布", artisan);
  add("library", "藏经阁", "抄谱、保管", owner);
  add("training", "演武场", "练功、传艺", owner);
  add("farm", "田庄", "收粮、采料", clerk);
  if (water) add("dock", "码头", "接货、发船、收款", clerk);
  const special = plain(raw.specialBuilding, "");
  const rules = Array.from(
    new Set(
      o.creed
        .split(/[。；;\n]/)
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  );
  return {
    session: w.session,
    origin: "founded",
    emblem: emblemOf(o.name, raw.emblem),
    created: w.round,
    lastDay: w.day,
    turns: 0,
    region,
    town,
    rules,
    buildings,
    vacancies: Number.isInteger(raw.vacancies) ? Math.max(0, Math.min(3, raw.vacancies)) : 1,
    project:
      special && !/暗道|后门|情报阁|听风阁/.test(special)
        ? special
        : water
          ? "回澜试桨台"
          : "松风试剑坪",
    workshop: {
      weapon: plain(raw.weaponName, o.kit.find((k) => k.slot === "held")?.name || "压浪刀"),
      coat: plain(raw.garment, "窄袖长衫"),
      dish: plain(raw.dish, "姜米粥"),
      tool: plain(raw.toolName, water ? "回纹握桨" : "采药篓"),
      serial: 0,
    },
    market: {
      buyerCash: 78,
      supplierCash: 0,
      supply: 30,
      demand: 30,
      cargo: 0,
      delivered: 0,
      due: 0,
      paid: 0,
      voyages: 0,
      profit: 0,
      status: "待装",
      reserve: 8,
      wages: 0,
    },
    lineage: {
      art: plain(raw.artName, o.name + "·" + (water ? "听浪步" : "松风步")),
      version: 1,
      author: owner,
      teacher: owner,
      source: o.members[0].skill,
      practice: 0,
      students: [],
      manuscript: false,
    },
    cases: [],
    checked: [],
    news: [],
  };
}
export function staffed(w: SectWorld, o: Order, kind: Facility["kind"]) {
  const facility = o.society!.buildings.find((b) => b.kind === kind && b.state === "营业");
  if (!facility) return undefined;
  const workers = atHome(w, o).filter((n) => n !== w.me);
  return (
    workers.find((n) => n === facility.keeper) ||
    workers.find((n) => w.sheets[n]?.orderRole === "steward") ||
    workers[0]
  );
}
