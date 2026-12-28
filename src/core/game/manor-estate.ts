/** 裴宅只认存档中的结构化事实。钱袋、物品和人物卡由调用方与本状态一起提交。 */
export const MANOR_RESIDENTS = [
  { name: "沈照棠", age: 39 },
  { name: "裴砚庭", age: 45 },
  { name: "裴知微", age: 19 },
  { name: "陆青", age: 24 },
] as const;
export const MANOR_PRICE = 5000;
export const MANOR_VACANCY_DAYS = 3;
const [wife, husband, child] = MANOR_RESIDENTS.map((r) => r.name);
type Pair = [string, string];
type Resident = { name: string; age: number };
type Sheets = Record<string, unknown>;
export interface ManorEstate {
  owner: string;
  residents: string[];
  present: string[];
  dead: string[];
  departed: string[];
  returned: string[];
  couples: Pair[];
  generation: number;
  vacantSince?: number;
  buyUntil?: number;
  canBuy: boolean;
  deed?: { id: string; owner: string; day: number };
  newcomers: Resident[];
  status: "occupied" | "away" | "vacant" | "owned";
  confirmed: string[];
  rifts: Pair[];
  widowed: string[];
  divorced: string[];
  eventIds: string[];
}
export type ManorEstateEvent = {
  kind: "confirm" | "rift" | "reconcile" | "divorce" | "marry" | "depart" | "return";
  actor: string;
  target?: string;
  id: string;
};
export type ManorEstateAction =
  | { op: "buy"; me: string; balance: number }
  | { op: "gift"; me: string; target: string }
  | { op: "event"; event: ManorEstateEvent };
export interface ManorEstateResult {
  ok: boolean;
  state: ManorEstate;
  delta: number;
  message: string;
  error?: string;
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function nameOf(v: unknown) {
  return typeof v === "string" ? v.trim() : "";
}
function names(v: unknown): string[] {
  return Array.isArray(v) ? [...new Set(v.map(nameOf).filter(Boolean))] : [];
}
function validDay(day: unknown): day is number {
  return typeof day === "number" && Number.isSafeInteger(day) && day >= 0;
}
function add(list: string[], name: string) {
  if (!list.includes(name)) list.push(name);
}
function same(p: Pair, a: string, b: string) {
  return (p[0] === a && p[1] === b) || (p[1] === a && p[0] === b);
}
function pairs(raw: unknown, members: string[]): Pair[] {
  const result: Pair[] = [];
  if (Array.isArray(raw))
    for (const entry of raw) {
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      const [a, b] = entry.map(nameOf);
      if (
        a !== b &&
        members.includes(a) &&
        members.includes(b) &&
        !result.some((p) => p.includes(a) || p.includes(b))
      )
        result.push([a, b]);
    }
  return result;
}
function sheet(sheets: Sheets, n: string) {
  if (!Object.prototype.hasOwnProperty.call(sheets, n)) return;
  const v = sheets[n];
  if (v && typeof v === "object" && !Array.isArray(v)) return obj(v);
}
function died(sh: Record<string, unknown>) {
  return sh.dead === true || sh.alive === false || obj(sh.relationState).dead === true;
}
function livingCard(sheets: Sheets, n: string) {
  const sh = sheet(sheets, n);
  return !!sh && !died(sh);
}
function isAway(sh: Record<string, unknown>) {
  return sh.manorDeparted === true || obj(sh.relationState).manorDeparted === true;
}

/** 原家主可随迁居更替。持契人迁出仍持有产权，身故后才按原顺位继承。 */
function refresh(s: ManorEstate, day: number) {
  const alive = s.residents.filter((n) => !s.dead.includes(n));
  s.departed = s.departed.filter((n) => alive.includes(n));
  s.returned = s.returned.filter((n) => alive.includes(n) && !s.departed.includes(n));
  s.present = alive.filter((n) => !s.departed.includes(n));
  const marriage = s.couples.find((p) => p.includes(s.owner));
  const spouse = marriage?.find((n) => n !== s.owner);
  s.couples = s.couples.filter(([a, b]) => {
    if (alive.includes(a) && alive.includes(b)) return true;
    if (alive.includes(a)) add(s.widowed, a);
    if (alive.includes(b)) add(s.widowed, b);
    return false;
  });
  s.rifts = s.rifts.filter(([a, b]) => s.couples.some((p) => same(p, a, b)));
  s.widowed = s.widowed.filter((n) => alive.includes(n));
  s.divorced = s.divorced.filter((n) => alive.includes(n));
  if (!alive.length) {
    s.owner = "";
    delete s.deed;
    s.status = "vacant";
    s.vacantSince ??= day;
    s.buyUntil = s.vacantSince + MANOR_VACANCY_DAYS - 1;
    s.canBuy = day >= s.vacantSince && day <= s.buyUntil;
    return s;
  }
  delete s.vacantSince;
  delete s.buyUntil;
  s.canBuy = false;
  const heirs = s.present.length ? s.present : alive;
  const keepTitle = s.deed && alive.includes(s.owner);
  if (!keepTitle && !heirs.includes(s.owner)) {
    s.owner = spouse && heirs.includes(spouse) ? spouse : heirs.includes(child) ? child : heirs[0];
  }
  if (s.deed) s.deed.owner = s.owner;
  s.status = s.deed ? "owned" : s.present.length ? "occupied" : "away";
  return s;
}

function readEstate(raw: unknown): ManorEstate {
  const v = obj(raw);
  const list = names(v.residents);
  const residents = list.length ? list : MANOR_RESIDENTS.map((r) => r.name);
  const members = (x: unknown) => names(x).filter((n) => residents.includes(n));
  const d = obj(v.deed);
  const owner = members([v.owner])[0] || (residents.includes(husband) ? husband : residents[0]);
  const seed = Array.isArray(v.newcomers) ? v.newcomers.map(obj) : [];
  const state: ManorEstate = {
    owner,
    residents,
    present: [],
    dead: members(v.dead),
    departed: members(v.departed),
    returned: members(v.returned),
    couples: pairs(Array.isArray(v.couples) ? v.couples : [[husband, wife]], residents),
    generation: validDay(v.generation) && v.generation > 0 ? v.generation : 1,
    canBuy: false,
    status: "occupied",
    newcomers: seed
      .filter(
        (r) => residents.includes(nameOf(r.name)) && typeof r.age === "number" && Number.isFinite(r.age),
      )
      .map((r) => ({ name: nameOf(r.name), age: Number(r.age) })),
    confirmed: members(v.confirmed),
    rifts: pairs(v.rifts, residents),
    widowed: members(v.widowed),
    divorced: members(v.divorced),
    eventIds: names(v.eventIds),
  };
  if (validDay(v.vacantSince)) state.vacantSince = v.vacantSince;
  if (d.owner === owner && nameOf(d.id) && validDay(d.day))
    state.deed = { id: nameOf(d.id), owner, day: d.day };
  return state;
}

export function normalizeManorEstate(raw: unknown): ManorEstate {
  const state = readEstate(raw);
  return refresh(state, state.vacantSince ?? 0);
}

function repopulate(old: ManorEstate, sheets: Sheets, day: number) {
  const generation = old.generation + 1;
  const used = new Set([...Object.keys(sheets), ...old.residents]);
  // 同一轮重试得到相同人名。已有卡无论生死都不覆盖。
  const families = [
    [
      { name: "温怀安", age: 42 },
      { name: "乔素云", age: 37 },
      { name: "温明珠", age: 20 },
    ],
    [
      { name: "余霁", age: 46 },
      { name: "许照川", age: 47 },
      { name: "许棠宁", age: 23 },
    ],
    [
      { name: "柏峥", age: 51 },
      { name: "梅砚书", age: 49 },
      { name: "柏晴", age: 26 },
    ],
  ];
  const newcomers = families[(generation - 2) % families.length].map(({ name, age }) => {
    let candidate = name,
      i = 2;
    while (used.has(candidate)) candidate = name + "·" + i++;
    return { name: candidate, age };
  });
  const residents = newcomers.map((r) => r.name);
  return refresh(
    readEstate({ generation, newcomers, residents, owner: residents[0], couples: [residents.slice(0, 2)] }),
    day,
  );
}

export function reconcileManorEstate(raw: unknown, sheets: Sheets, day: number): ManorEstate {
  const s = readEstate(raw);
  for (const n of s.residents) {
    const sh = sheet(sheets, n);
    if (!sh) continue;
    if (died(sh)) add(s.dead, n);
    // 返回和落卡之间可能隔一轮读取，已返回者先屏蔽过期标记，见到清除后恢复监听。
    if (!isAway(sh)) s.returned = s.returned.filter((x) => x !== n);
    else if (!s.returned.includes(n)) add(s.departed, n);
  }
  refresh(s, day);
  return s.buyUntil !== undefined && day > s.buyUntil ? repopulate(s, sheets, day) : s;
}

function adult(s: ManorEstate, sheets: Sheets, n: string) {
  const age =
    sheet(sheets, n)?.age ??
    MANOR_RESIDENTS.find((r) => r.name === n)?.age ??
    s.newcomers.find((r) => r.name === n)?.age;
  return (
    (typeof age === "number" || typeof age === "string") && Number.isFinite(Number(age)) && Number(age) >= 18
  );
}

/** 事件只由服务端把已提交事实转入，客户端不得直接指定事件或传余额。 */
export function applyManorEstate(
  raw: unknown,
  sheets: Sheets,
  day: number,
  action: ManorEstateAction,
): ManorEstateResult {
  const s = reconcileManorEstate(raw, sheets, day);
  const fail = (message: string): ManorEstateResult => ({
    ok: false,
    state: s,
    delta: 0,
    error: message,
    message,
  });
  const done = (message: string, delta = 0): ManorEstateResult => ({
    ok: true,
    state: refresh(s, day),
    delta,
    message,
  });
  if (action.op === "buy") {
    const me = nameOf(action.me);
    if (!s.canBuy) return fail("裴宅尚有生者或已过出售期限。");
    if (!livingCard(sheets, me) || s.dead.includes(me)) return fail("购宅人须在世且有名册。");
    if (!Number.isFinite(action.balance) || action.balance < MANOR_PRICE) return fail("购宅需五千灵石。");
    s.owner = me;
    s.residents = [me];
    s.dead = [];
    s.newcomers = [];
    s.confirmed = [];
    s.eventIds = [];
    s.deed = { id: `manor-${s.generation}-${day}-${me}`, owner: me, day };
    return done("购得裴宅，地契已登记。", -MANOR_PRICE);
  }
  if (action.op === "gift") {
    const me = nameOf(action.me),
      target = nameOf(action.target);
    if (!me || !s.deed || s.deed.owner !== me || s.owner !== me || !livingCard(sheets, me))
      return fail("只有在世的地契持有人能赠宅。");
    if (!target || target === me || s.dead.includes(target) || !livingCard(sheets, target))
      return fail("受赠人须为名册内在世的他人。");
    s.owner = target;
    add(s.residents, target);
    s.departed = s.departed.filter((n) => n !== target);
    // 单独过户后，原主退出此户，不能以迁出住户身份自动收回地契。仍有婚姻者保留亲属关系。
    if (s.couples.some((p) => p.includes(me))) add(s.departed, me);
    else {
      s.residents = s.residents.filter((n) => n !== me);
      s.confirmed = s.confirmed.filter((n) => n !== me);
    }
    if (isAway(sheet(sheets, target) ?? {})) add(s.returned, target);
    return done(`裴宅地契已过户给${target}。`);
  }
  if (action.op !== "event" || !action.event) return fail("无法识别的宅务。");
  const e = action.event,
    a = nameOf(e.actor),
    b = nameOf(e.target),
    id = nameOf(e.id);
  if (!id || s.eventIds.includes(id)) return fail("缺少事实编号或该事件已处理。");
  if (!s.residents.includes(a) || s.dead.includes(a)) return fail("当事人须为在世住户。");
  let message: string;
  switch (e.kind) {
    case "depart":
      if (s.departed.includes(a)) return fail("此人已迁出。");
      s.returned = s.returned.filter((n) => n !== a);
      add(s.departed, a);
      message = a + "已迁出。";
      break;
    case "return":
      if (!s.departed.includes(a)) return fail("此人未迁出。");
      s.departed = s.departed.filter((n) => n !== a);
      add(s.returned, a);
      message = a + "已回宅。";
      break;
    case "confirm":
      add(s.confirmed, a);
      message = a + "的线索已经查实。";
      break;
    case "marry": {
      if (!b || a === b || s.dead.includes(b) || (!s.residents.includes(b) && !livingCard(sheets, b)))
        return fail("婚配对象须为在世的他人。");
      if (
        !adult(s, sheets, a) ||
        !adult(s, sheets, b) ||
        s.couples.some((p) => p.includes(a) || p.includes(b))
      )
        return fail("双方须成年且没有婚约。");
      const [parent1, parent2, daughter] = s.newcomers;
      const family =
        s.newcomers.length === 3 ? [parent1.name, parent2.name, daughter.name] : [wife, husband, child];
      if ((a === family[2] && family.includes(b)) || (b === family[2] && family.includes(a)))
        return fail("直系亲属不能婚配。");
      add(s.residents, b);
      s.couples.push([a, b]);
      s.divorced = s.divorced.filter((n) => n !== a && n !== b);
      s.widowed = s.widowed.filter((n) => n !== a && n !== b);
      message = a + "与" + b + "结为夫妻。";
      break;
    }
    case "rift":
    case "reconcile":
    case "divorce": {
      if (!s.couples.some((p) => same(p, a, b))) return fail("双方没有有效婚姻。");
      const fractured = s.rifts.some((p) => same(p, a, b));
      if (e.kind === "rift") {
        if (fractured || (!s.confirmed.includes(a) && !s.confirmed.includes(b)))
          return fail("须先查实线索，且双方未破裂。");
        s.rifts.push([a, b]);
        message = "夫妻生隙。";
        break;
      }
      if (!fractured) return fail("双方尚未破裂。");
      s.rifts = s.rifts.filter((p) => !same(p, a, b));
      s.confirmed = s.confirmed.filter((n) => n !== a && n !== b);
      if (e.kind === "divorce") {
        s.couples = s.couples.filter((p) => !same(p, a, b));
        add(s.divorced, a);
        add(s.divorced, b);
        message = "双方解除婚姻。";
      } else message = "双方已和解。";
      break;
    }
    default:
      return fail("无法识别的宅务事件。");
  }
  add(s.eventIds, id);
  return done(message);
}
