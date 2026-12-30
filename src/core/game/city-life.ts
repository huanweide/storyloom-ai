import {
  needs,
  liveDay,
  interaction,
  socialSignal,
  type Needs,
} from "./city-motives";
import { remember, stance } from "./inn-life";
import { innCard } from "./inn-cast";
import { cityPortrait } from "./city-portraits";
import { streetAlive, cityVisitor } from "./town-residents";
import { isDeepNight } from "./world-clock";
type R = Record<string, any>;
type Life = {
  needs: Needs;
  trust: number;
  last: number;
  help: number;
  wrong?: { day: number; note: string };
  stage: number;
  progress: number;
  trade: number;
  chapter: string;
  privateLife: string[];
  memory: string[];
  history: string[];
  ties: Record<string, number>;
};
type City = { day: number; people: Record<string, Life>; news: string[] };
const safe = (s: string) =>
  s && s.length <= 60 && !["__proto__", "prototype", "constructor"].includes(s);
const lines = (a: any, max = 8): string[] =>
  Array.isArray(a)
    ? a
        .filter((x) => typeof x === "string")
        .slice(-max)
        .map((x) => x.slice(0, 160))
    : [];
const int = (x: any) => (Number.isSafeInteger(x) ? x : 0);
const limit = (n: number) => Math.max(-6, Math.min(8, n));
function person(p: R = {}): Life {
  const ties = Object.create(null);
  for (const [key, value] of Object.entries(p?.ties || {}))
    if (safe(key)) ties[key] = limit(int(value));
  return {
    needs: needs(p?.needs),
    trust: limit(int(p?.trust)),
    last: int(p?.last),
    help: int(p?.help),
    wrong:
      p?.wrong?.note && int(p.wrong.day) > 0
        ? { day: int(p.wrong.day), note: String(p.wrong.note).slice(0, 125) }
        : undefined,
    stage: int(p?.stage),
    progress: int(p?.progress),
    trade: int(p?.trade),
    chapter: String(p?.chapter || "").slice(0, 120),
    privateLife: lines(p?.privateLife),
    memory: lines(p?.memory),
    history: lines(p?.history, 5),
    ties,
  };
}
export function cityState(raw: any): City {
  const people: City["people"] = Object.create(null);
  for (const [n, p] of Object.entries(raw?.people || {}))
    if (safe(n)) people[n] = person(p as R);
  return { day: int(raw?.day), people, news: lines(raw?.news, 14) };
}
const num = (s: string) => {
  let k = 123;
  for (const c of s) k = (Math.imul(k, 31) + c.charCodeAt(0)) >>> 0;
  return k;
};
const stops = [
  ["inn", "栖云酒楼", "向掌柜打听南来的客船"],
  ["arena", "擂台", "物色能押货的好手"],
  ["workshop", "工坊", "商量定做一只暗格箱"],
  ["blackmarket", "黑市", "找回被调包的旧物"],
  ["homes", "民居巷", "给巷尾老街坊捎信"],
  ["brothel", "青楼", "替戏班张罗下月场地"],
  ["erotic-shop", "幽阁", "核一张赊账单"],
  ["merchant-street", "行商街", "和铺主比价选料"],
];
export const publicStops = stops.map((s) => s[1]);
export function cityPlan(s: R, day: number) {
  // 旧版“听雨楼”是可公开听曲的花厅，迁入青楼不授予上层准入。
  const plan = s?.cityPlan?.place==="听雨楼" ? {...s.cityPlan,place:"青楼"} : s?.cityPlan;
  if (
    s?.streetSlot !== -2 ||
    !plan ||
    !Number.isSafeInteger(plan.day) ||
    plan.day < day ||
    plan.day > day + 3 ||
    !publicStops.includes(plan.place)
  )
    return null;
  return {
    day: Number(plan.day),
    place: String(plan.place),
    purpose: String(plan.purpose || "").slice(0, 60),
  };
}
const trades = [
  ["河运领船", "沿河认水道，讲究风信和准时", "试探一条新的水路"],
  ["修钟匠", "不爱寒暄，拆东西前总先画图", "想借一口停了百年的钟练手"],
  ["驿站书吏", "记得每个收件人的乡音", "找出路单上被改过的一个字"],
  ["窑工", "性子慢，对釉色却寸步不肯退", "追查不开裂的灰釉配方"],
  ["山野采药人", "不善还价，认路极准", "想替山里病人捎一副药"],
  ["旧书商", "不谈价钱，先问来历", "正把散落各处的家谱拼齐"],
  ["伞铺学徒", "爱听街谈，话到紧要处会收口", "要凑够头一间铺面的定钱"],
  ["戏班管事", "记账精细，替人打圆场有一手", "在寻一位会唱旧腔的搭档"],
  ["流动厨师", "好胜，拿手艺会友", "想在新开张的食肆掌勺"],
  ["勘察使", "慎言，先听各方再下判断", "顺着旧界碑查一宗侵田案"],
  ["行脚画师", "爱把心事藏在题款里", "想替多年未见的人补一幅像"],
  ["铁器匠", "话少，最看重承诺", "找旧军中认得断剑铭文的人"],
];
export const isCitizen = (sh?: R) =>
  sh?.origin === "town-resident" ||
  (sh?.origin === "town-night" && !!innCard(sh.name) && sh.name !== "罗掌柜");
const livesHere = (sh?: R) =>
  !!sh &&
  (isCitizen(sh) || sh.origin === "town-night" || sh.isTownNpc === true);
const tie = (n: number) =>
  n >= 5
    ? "挚友"
    : n >= 3
      ? "搭档"
      : n >= 1
        ? "相识"
        : n <= -3
          ? "结怨"
          : n < 0
            ? "不睦"
            : "疏远";
const profilePic = (s: R, i: number) =>
  cityPortrait(
    s.gender === "女" || s.gender === "female" ? "female" : "male",
    i,
  );
const origin = [
  "松陵",
  "雁门",
  "槐安",
  "西岭",
  "沧州",
  "栖霞",
  "清河",
  "东海",
  "武陵",
  "灵川",
];
const wish = [
  "受人托付，带了一包无人认领的旧信",
  "曾在过桥时被人救过，想找回恩人",
  "带着卖掉祖宅的钱，想另谋出路",
  "打算在城里拜师，暂时瞒着家人",
  "发现商队虚报了脚钱，想找证人",
  "兄长音讯全无，正在寻找当年的领队",
  "打听下月船期，打算往海上去",
];
export function arrivals(saga: string, day: number, sheets: R, me: string) {
  const added: R = {};
  const ids = new Set(Object.values(sheets).map((s) => s?.streetId));
  // 开档常住人口只建一次。新旅客仅在确实到访酒楼时登记。
  function spawn(slot: number, born: number) {
    const id = born ? "舟" + born : "坊" + slot;
    if (ids.has(id)) return;
    const seed = num(saga + "@" + id + "城");
    const c = cityVisitor(seed, { ...sheets, ...added, [me]: true });
    const [role, personality, aim] =
      trades[Math.floor(seed / 43) % trades.length];
    const detail =
      "来自" +
      origin[seed % origin.length] +
      "，" +
      wish[Math.floor(seed / 13) % wish.length] +
      "。";
    added[c.name] = {
      ...c,
      role,
      personality,
      streetId: id,
      streetSlot: -2,
      citySlot: slot,
      arrival: born,
      background: detail + aim + "。",
      profile: detail + aim + "。",
      bio: detail + aim + "。",
      portrait: profilePic(c, Math.floor(seed / 17) % 6),
    };
  }
  for (let i = 0; i < stops.length; i++) spawn(i, 0);
  if (day > 0) spawn(0, day);
  return added;
}
export function personNote(
  city: City,
  n: string,
  d: number,
  note: string,
  change = 0,
  lasting = false,
) {
  if (!safe(n)) return;
  const p = (city.people[n] ??= person());
  const line = "第" + d + "日 · " + note.slice(0, 146);
  p.memory = lines([...p.memory, line]);
  p.trust = limit(p.trust + change);
  if (lasting) p.history = lines([...p.history, line], 5);
}
function link(a: Life, b: Life, n: string, m: string, delta: number) {
  const prev = a.ties[m] || 0;
  a.ties[m] = b.ties[n] = limit(prev + delta);
  return tie(prev) + " → " + tie(a.ties[m]);
}
function daily(
  city: City,
  names: string[],
  day: number,
  sheets: R,
  unavailable: string[],
) {
  const active = names.filter(
    (n) =>
      !unavailable.includes(n) &&
      (!sheets[n].arrival || sheets[n].arrival <= day),
  );
  const emit = (s: string) => {
    city.news = lines([...city.news, "第" + day + "日 · " + s], 14);
  };
  // 按职业积累自己的经历。亲近的人相助会提早完成，拮据和争执会耽误。
  for (const n of names) {
    const p = city.people[n];
    if (sheets[n].arrival > day) continue;
    const plan = cityPlan(sheets[n], day);
    if (plan?.day === day && !unavailable.includes(n))
      p.privateLife = lines([
        ...p.privateLife,
        "第" + day + "日 · 计划前往" + plan.place + "，" + plan.purpose,
      ]);
    const event = liveDay(n, sheets[n], p, day, unavailable.includes(n));
    if (event) {
      p.chapter = "第" + day + "日，" + event;
      p.privateLife = lines([...p.privateLife, "第" + day + "日 · " + event]);
      if (p.needs.attention === day) emit(n + "想与你见面");
    }
  }
  if (active.length < 2) return;
  // 前次约好再见的两人优先，办完才换搭档；过客也有机会加入。
  const appointments = active.filter(
    (n) => city.people[n].trade > 0 && city.people[n].trade <= day,
  );
  const used = new Set<string>();
  for (let i = 0; i < Math.min(4, Math.floor(active.length / 2)); i++) {
    const n =
      appointments.find((k) => !used.has(k)) ||
      active[(day * 3 + i) % active.length];
    if (used.has(n)) continue;
    const a = city.people[n];
    const others = active.filter((k) => k !== n && !used.has(k)),
      familiar = others
        .filter((m) => a.ties[m] && a.ties[m] > 0)
        .sort((x, y) => a.ties[y] - a.ties[x]);
    const pool =
      familiar.length && (appointments.includes(n) || num(n + day) % 3 !== 0)
        ? familiar.slice(0, 1)
        : others;
    const m = pool[num("会" + n + day) % pool.length],
      b = city.people[m],
      prev = a.ties[m] || 0;
    used.add(n);
    used.add(m);
    const roll = num(n + "与" + m + "#" + day) % 10;
    const { change, action } = interaction(a.needs, b.needs, roll, prev);
    const quarrel = change < 0;
    const status = link(a, b, n, m, change);
    a.trade = b.trade = !quarrel && a.ties[m] < 3 ? day + 2 : 0;
    for (const p of [a, b])
      p.progress = Math.max(0, p.progress + (quarrel ? -1 : 2));
    const event = n + "与" + m + action + "（" + status + "）";
    if (tie(prev) !== tie(a.ties[m])) emit(event);
    for (const k of [n, m]) {
      const peer = city.people[k];
      peer.privateLife = lines([
        ...peer.privateLife,
        "第" + day + "日 · " + event,
      ]);
    }
  }
}
export function cityDay(
  v: R,
  clock: R,
  sheets: R,
  me: string,
  absent: string[],
) {
  const city = v.city as City;
  const names = Object.keys(sheets)
    .filter(
      (n) =>
        n !== me &&
        safe(n) &&
        livesHere(sheets[n]) &&
        streetAlive(sheets[n]) &&
        (!sheets[n].arrival ||
          clock.day - sheets[n].arrival < 6 ||
          sheets[n].cityStory ||
          city.people[n]?.wrong ||
          absent.includes(n) ||
          city.people[n]?.trust > 0 ||
          v.inn.people[n]?.trust > 0),
    )
    .sort();
  for (const n of names) city.people[n] ??= person();
  if (!city.day) city.day = clock.day;
  for (let d = Math.max(city.day + 1, clock.day - 365); d <= clock.day; d++)
    daily(city, names, d, sheets, absent);
  city.day = clock.day;
  return names;
}
export function cityLocation(s: R, clock: R) {
  if (s?.streetSlot !== -2) return null;
  if (s.arrival === clock.day) return stops[0];
  const plan = cityPlan(s, clock.day);
  if (plan && plan.day === clock.day && !isDeepNight(clock.period)) {
    const place = stops.find((z) => z[1] === plan.place)!;
    return [place[0], place[1], plan.purpose] as const;
  }
  const i =
    (int(s.citySlot) +
      clock.day +
      clock.period * 2 +
      (s.arrival ? int(s.streetSeed) : 0)) %
    stops.length;
  return stops[i];
}
// 同一人物在同一时段只落一处。既有行程先决定到哪栋楼，再按来意和需求选公共房间。
function rainStop(name:string, sheet:R, clock:R, person?:Life){
 const plan=cityPlan(sheet,clock.day);
 const need=person?.needs;
 if(plan && plan.day===clock.day && !isDeepNight(clock.period))return ["hall",plan.purpose];
 if(need?.attention===clock.day)return ["hall","在门边等人"];
 if(need && need.risk>64)return ["alley","留意巷口的脚步"];
 if(need && need.fatigue>65)return ["hall","靠窗歇脚"];
 const seed=num([name,sheet.streetSeed,clock.day,clock.period].join("/"));
 const options=[
 ["hall","在茶案旁听曲"],["hall","向掌柜打听消息"],
 ["yard","旁听一段排练"],["alley","在檐下等人接头"],
 ["ledger","在柜前核账"],["chamber","在屏风外等人赴约"]];
 if(need?.action==="精进")return options[2];
 if(need?.action==="找活")return ["yard","在廊下打听差事"];
 return options[seed%options.length];
}
export function cityHere(
  v: R,
  clock: R,
  sheets: R,
  me: string,
  absent: string[],
  blocked: boolean,
) {
  const names = cityDay(v, clock, sheets, me, absent);
  if (
    blocked ||
    v.zone ||
    (v.room && v.venue !== "brothel" && !(v.venue === "inn" && v.room === "lobby"))
  )
    return [];
  return names.filter((n) => {
    if (absent.includes(n) || !isCitizen(sheets[n])) return false;
    const seat=sheets[me]?.rainCareer?.seat;
    if(seat?.host && seat.name===n)return v.venue==="brothel" && v.room==="chamber";
    const c = v.inn.people[n];
    if (c && (c.date === clock.day || c.stay === clock.day))
      return v.venue === "inn" && !isDeepNight(clock.period);
    if (cityLocation(sheets[n], clock)?.[0] !== v.venue) return false;
    return v.venue!=="brothel" || !v.room || rainStop(n,sheets[n],clock,v.city.people[n])[0]===v.room;
  });
}
export function cityPanel(
  v: R,
  clock: R,
  people: string[],
  sheets: R,
  team: string[],
  home: R,
  sleeping: string[],
  me: string,
) {
  const city = v.city as City;
  const rows = people
    .filter((n) => n !== me && !!sheets[n] && streetAlive(sheets[n]))
    .map((name) => {
      const p = city.people[name] || person(),
        s = sheets[name],
        room = home.rooms.find((r: R) => r.residents.includes(name))?.name;
      const ties = Object.keys(p.ties)
        .filter((k) => streetAlive(sheets[k]))
        .map((k) => ({
          name: k,
          bond: tie(p.ties[k]),
          value: p.ties[k],
          available:
            isCitizen(sheets[k]) &&
            !team.includes(k) &&
            !home.rooms.some((h: R) => h.residents.includes(k)) &&
            !(v.inn.people[k]?.date >= clock.day) &&
            !v.street?.partners?.includes(k) &&
            (v.inn.people[k]?.trust ?? city.people[k]?.trust ?? 0) >= 0,
        }));
      return {
        name,
        role: String(s.role || "过客"),
        eligible: isCitizen(s),
        nextStop: cityPlan(s, clock.day),
        portrait: String(
          s.portrait ||
            s.avatarUrl ||
            (isCitizen(s) ? profilePic(s, s.streetSeed || 0) : ""),
        ),
        room,
        joined: team.includes(name),
        temporary: v.street?.job?.lead === name && v.street.job.added,
        signal: socialSignal(p.needs, clock.day),
        sleeping: sleeping.includes(name),
        trust: v.inn.people[name]?.trust ?? p.trust,
        chapter:
          p.chapter ||
          String(s.cares || s.background || s.profile || s.bio || "").slice(
            0,
            58,
          ),
        activity: room
          ? "住在" + room
          : team.includes(name)
            ? "与你同行"
            : v.venue==="brothel" && isCitizen(s)
              ? sheets[me]?.rainCareer?.seat?.name===name?"正在等你续席":rainStop(name,s,clock,p)[1]
              : cityLocation(s, clock)?.[2] || "",
        ties,
        privateLife: p.privateLife.slice(-2),
        gender: s.gender,
        helped: p.help === clock.day,
        met: p.last === clock.day,
        history: p.history,
        memory: p.memory.slice(-3),
      };
    });
  const find = Object.keys(city.people)
    .filter(
      (n) =>
        !people.includes(n) &&
        streetAlive(sheets[n]) &&
        (city.people[n].trust > 0 ||
          cityPlan(sheets[n], clock.day)?.day === clock.day) &&
        !team.includes(n) &&
        !home.rooms.some((r: R) => r.residents.includes(n)) &&
        sheets[n].streetSlot === -2,
    )
    .map((name) => {
      const p = v.inn.people[name],
        dest =
          p && (p.date === clock.day || p.stay === clock.day)
            ? stops[0]
            : cityLocation(sheets[name], clock)!;
      return { name, venue: dest[0], label: dest[1] };
    });
  return {
    rows,
    find,
    news: city.news.slice(-5),
    rooms: (home.rooms as R[]).map((r: R) => ({
      id: String(r.id),
      name: String(r.name),
      free: r.capacity - r.residents.length,
    })),
    me,
  };
}
export function cityAct(view: R, op: string, n: string, other: string) {
  const { v, clock } = view,
    city = v.city as City,
    p = city.people[n],
    r = view.city.rows.find((row: R) => row.name === n);
  if (
    !p ||
    !r ||
    r.sleeping ||
    view.entry.outside ||
    view.entry.infiltrated ||
    v.night.scene
  )
    throw Error("现在不方便搭话");
  const d = clock.day;
  let msg = "",
    gain = 1;
  if (op === "greet") {
    if (p.last === d) throw Error("今天已经谈过近况");
    p.last = d;
    p.needs.isolation = Math.max(0, p.needs.isolation - 20);
    msg = n + "与你聊起" + (p.chapter || r.chapter || r.activity) + "。";
  } else if (op === "support") {
    if (p.help === d) throw Error("今天已经帮过忙");
    if (p.last !== d && r.trust < 1) throw Error("先问问近况");
    p.help = d;
    p.needs.strain = Math.max(0, p.needs.strain - 18);
    p.progress += 3;
    msg = "你替" + n + "分担手上的事，一起为下一步备好了人手。";
  } else if (op === "introduce") {
    const q = city.people[other];
    if (
      !q ||
      r.trust < 2 ||
      p.help === d ||
      !r.ties.some((t: R) => t.name === other && t.value >= 3 && t.available)
    )
      throw Error("熟人还不能引荐这位朋友");
    p.help = d;
    msg = n + "托人带话，约你明日白天在栖云酒楼大堂见" + other + "。";
    if (!v.inn.people[other] && Object.keys(v.inn.people).length >= 80)
      throw Error("往来名册已满");
    remember(v.inn, other, d, msg, v.inn.people[other] ? 0 : q.trust);
    v.inn.people[other].date = d + 1;
    personNote(city, other, d, msg);
    gain = 0;
  } else {
    const q = city.people[other];
    if (!q || !r.ties.some((t: R) => t.name === other && t.value < 0))
      throw Error("没有这桩纠纷");
    if (p.help === d) throw Error("今天已经出过力");
    p.help = d;
    msg = "你替" + n + "和" + other + "传话说和，" + link(p, q, n, other, 3);
    personNote(city, other, d, msg, 1);
    city.news = lines([...city.news, "第" + d + "日 · " + msg], 14);
  }
  personNote(city, n, d, msg, gain);
  if (v.inn.people[n])
    v.inn.people[n].trust = limit(v.inn.people[n].trust + gain);
  return msg;
}
export function cityPrompt(x: R) {
  const cast = x.city.rows.filter((r: R) => !r.sleeping).slice(0, 6);
  return !cast.length
    ? ""
    : "在场人物的近况（私事须本人愿谈才透露，关系只属当事人，旧地不可写成现址）：" +
        JSON.stringify(
          cast.map((r: R) => [
            r.name,
            r.gender,
            r.role,
            r.activity,
            r.signal,
            r.nextStop,
            r.chapter,
            r.privateLife,
            r.ties.slice(-3).map((t: R) => t.name + "·" + t.bond),
            r.history.slice(-2),
            r.memory.slice(-2),
          ]),
        );
}
export function writeCityCards(view: R, sheets: R) {
  const city = view.v.city as City;
  let changed = false;
  const counters: Record<string, number> = {};
  for (const [n, p] of Object.entries(city.people)) {
    const s = sheets[n];
    if (!livesHere(s) || !streetAlive(s)) continue;
    const portrait = !isCitizen(s)
      ? s.portrait
      : s.portrait ||
        profilePic(
          s,
          s.streetSlot >= 0
            ? (counters[s.gender] = (counters[s.gender] || 0) + 1) - 1
            : s.streetSeed || 0,
        );
    const update = {
      ...(portrait ? { portrait } : {}),
      cityPersonal: p.privateLife,
      cityChapter: p.chapter,
      cityRelations: [
        ...new Set([
          ...(Array.isArray(s.cityKnown) ? s.cityKnown : []),
          ...Object.keys(p.ties).map((k) => k + " · " + tie(p.ties[k])),
        ]),
      ],
      cityMemory: [...new Set([...p.history, ...p.memory])],
      ...(view.v.inn.people[n]
        ? {
            innMemory: view.v.inn.people[n].memory,
            innRelationship: stance(view.v.inn.people[n]),
          }
        : {}),
    };
    if (
      Object.entries(update).some(
        ([k, val]) => JSON.stringify(s[k]) !== JSON.stringify(val),
      )
    ) {
      Object.assign(s, update);
      changed = true;
    }
  }
  return changed;
}
