import {arraign} from "./palace-law";
import {warrantKey} from "./palace-access";
import {royalPrompt} from "./royal-house";
import {checkPalace,palaceAct,palaceDoors,palaceMainDoors,palaceState,palaceView,palacePrompt,refreshPalace,departPalace} from "./palace";
import {buyStationery,stationery,manuscriptAct} from "./manuscript";
import {parseAge} from "./family-life";
import { workshopKeeper, workshopPost } from "./workshop-site";
import {checkDoor,confined,patrolFor,tickPrison,aliveHere} from "./justice-prison";
import {normalizeJustice,openCase,setCaseStatus,setMask,unmaskCases} from "./justice";
import {buildWantedMarks} from "./justice-marks";
import {buildRumorBoard,exposeRumorAlias,nightAlertBonusFromRumors,normalizeRumorMill,recordCrimeRumor,tickRumorMill} from "./rumor-engine";
import {createNightMark,die20,nightTargetProfile,rollMaskExposure,rollNightPluck,rollNightRummage,rollNightSedate,rollNightSteal} from "./crime-engine";
import {buildSleepScene,hasSleepingRoom,resolveRandomHomeOccupants,rollStealGuardKey} from "./sleep-scene";
import {floorCast} from "./rain-presence";
/* 城中生活 */
import {cityState,cityHere,cityAct,cityPanel,cityPrompt,personNote,isCitizen} from "./city-life";
import {neighborLedger,neighborGifts,roomBook,roomCode,roomLinks,roomOffers,settleRoom} from "./town-rooms";
import {companionAct} from "./town-companion";
import {
  advanceClock,
  formatCalendarClock,
  formatCalendarDay,
  isDeepNight,
  normalizeClock,
  PERIODS_PER_DAY,
  type WorldClock,
} from "./world-clock";
import { normalizeCourtyardState } from "./courtyard";
import { listDistrictBuildings } from "./district";
import { innCard } from "./inn-cast";
import {
  innState,
  innPanel,
  innOps,
  innRoster,
  remember,
  innPrompt,
  innAct,
  advanceInn,
} from "./inn-life";
import { SHOPS, ARENA_ZONES } from "./town-life";
import { maskAt } from "./shadow-policy";
import {hasMarketMask,wearingMarketMask,changeMarketMask} from "./market-mask";
import { BROTHEL_ZONES, peopleInRoom } from "./brothel";
import { applyMoneyChanges, normalizeEconomy } from "./economy";
import {
  BANK_BASE_VAULT,
  BANK_DEMAND_PER_DAY,
  BANK_MIN_DEMAND,
  BANK_MIN_TERM,
  BANK_TERM_RATE,
  BANK_MAX_TERMS,
  clampAmount,
  closeTerm,
  demandDailyMills,
  depositDemand,
  normalizeBankVault,
  openTerm,
  settleBank,
  termInterest,
  vaultCash,
  withdrawDemand,
  type BankTermDays,
  type BankVault,
} from "./bank-vault";

import {
  nightState,
  nightView,
  nightRoll,
  innRooms,
  homes,
} from "./town-night";
import { normalizeManorEstate, applyManorEstate } from "./manor-estate";
import { normalizeClosingLog, normalizeTownJobs } from "./closing-types";

import { roomState, readRoomHistory, roomStep, type RoomReply } from "./room-interaction";
type Rec = Record<string, any>;
type Door = { id: string; name: string; hint: string };
type Choice = {
  id: string;
  label: string;
  hint: string;
  cost: number;
  target?: string;
};
const make = (rows: string[]): Door[] =>
  rows.map((row) => {
    const [id, name, hint] = row.split("|");
    return { id, name, hint };
  });
const interiors: Record<string, Door[]> = {
  palace: palaceMainDoors,
  market: make([
    "board|告示栏|委托与悬赏",
    "tea|周伯茶摊|辨印与闲话",
    "watch|巡街处|报案与交证",
  ]),
  "merchant-street": make([
    "shop|回春堂|问方取药",
    "sword|青砚剑斋|验剑磨刃",
    "merchant|行商百货|查单备料",
    "cloth|霓裳阁|量体裁衣",
  ]),
  blackmarket: make([
    "black|黑门暗铺|辨认货记",
    "slave|牙行|查契寻人",
    "lane|巷口|买面具、听暗号",
  ]),
  "erotic-shop": SHOPS.find((x) => x.id === "erotic")!.zones.map((z) => ({
    id: z.id,
    name: z.name,
    hint: z.cue,
  })),
  arena: ARENA_ZONES.map((z) => ({ id: z.id, name: z.name, hint: z.cue })),
  courtyard: make([
    "main|正屋|歇息与会客",
    "east|东厢|访客与书信",
    "west|西厢|静养与旧簿",
  ]),
  brothel: BROTHEL_ZONES.map((z) => ({
    id: z.id,
    name: z.name,
    hint: z.blurb.slice(0, 16),
  })),
  dungeon: make([
    "guard|值房|查值守记录",
    "passage|外廊|探视与交谈",
    "records|卷宗室|口供查证",
  ]),
  workshop: make(["bench|木工台|院落修缮", "stores|料房|交付木料"]),
  justice: make([
    "duty|值房|悬赏墙 · 报案 · 交罚金",
    "cell|监牢|收押 · 服刑 · 探监",
    "court|公堂|升堂审问 · 辩护",
  ]),
  inn: make([
    "lobby|酒馆大堂|探听消息 · 购夜行囊",
    "plum|梅字房|西廊客房",
    "bamboo|竹字房|临窗客房",
    "rain|听雨间|楼上客房",
    "coffer|柜房|存取灵石 · 定期生息 · 金库铁门",
  ]),
  manor: make([
    "hall|正厅|家宴与访客",
    "library|书房|书信与旧账",
    "garden|后园|花架下的私语",
    "wing|西院|仆役的住处",
  ]),
  homes: make([
    "willow|柳巷小院|门楣下悬着一串铜铃",
    "bridge|石桥旧屋|窗前有盏小灯",
    "mill|水磨人家|有水声从后院传来",
  ]),
};
/** 旧独立「钱庄」画进栖云酒楼一楼柜房；读档时一次性映射，不再有单独建筑。 */
const LEGACY_BANK = "bank";
export function doorsFor(venue: string, room = ""): Door[] {
  const shop = SHOPS.find((x) => x.id === room);
  if (shop && venue !== "erotic-shop")
    return shop.zones.map((z) => ({ id: z.id, name: z.name, hint: z.cue }));
  return Object.hasOwn(interiors, venue) ? interiors[venue] : [];
}
const str = (x: unknown) => (typeof x === "string" ? x.slice(0, 80) : "");
const num = (x: unknown) =>
  Math.min(1e9, Math.max(0, Math.floor(Number(x) || 0)));
const lines = (x: unknown, n: number): string[] =>
  Array.isArray(x)
    ? x
        .filter((s) => typeof s === "string")
        .slice(-n)
        .map((s) => s.slice(0, 180))
    : [];
import {streetState, streetView, streetAct, streetPrompt, streetAlive} from "./town-residents";
export function visitState(input: unknown) {
  const o = (input && typeof input === "object" ? input : {}) as Rec;
  // 旧档：独立钱庄（bank/counter 或 bank/escrow）→ 栖云酒楼一楼柜房
  const legacyBank = str(o.venue) === LEGACY_BANK;
  const venue = legacyBank
    ? "inn"
    : Object.hasOwn(interiors, str(o.venue))
      ? str(o.venue)
      : "market";
  const room = legacyBank
    ? "coffer"
    : (venue==="palace"?palaceDoors:doorsFor(venue)).find((d) => d.id === o.room)?.id || "";
  const zone =
    room && SHOPS.some((s) => s.id === room)
      ? doorsFor(venue, room).find((d) => d.id === o.zone)?.id || ""
      : "";
  return {
    venue,
    room,
    zone,
    revision: num(o.revision),
    palace: palaceState(o.palace),
    night: nightState(o.night),
    inn: innState(o.inn),
    city: cityState(o.city),
    street: streetState(o.street),
    estate: normalizeManorEstate(o.estate),
    step: num(o.step) % 3,
    day: num(o.day),
    period: num(o.period) % PERIODS_PER_DAY,
    trail: lines(o.trail, 24),
    roomTurns: lines(o.roomTurns, 64),
    roomHistory: readRoomHistory(o.roomHistory),
    roomEntry: num(o.roomEntry),
    neighbors:neighborLedger(o.neighbors),
    // 只记成功办过的门牌行动，不统计失败、反复领取或动态伤员名单。
    practiced: [...new Set(lines(o.practiced, 256).filter(id => /^[a-z-]+\/[a-z-]+:local-\d+$/.test(id)))],
    hot: num(o.hot),
    awake: lines(o.awake, 12),
    alarm: lines(o.alarm, 20),
    caseId: str(o.caseId),
    supply: num(o.supply),
    deposit: num(o.deposit),
    escrow: num(o.escrow),
    job: str(o.job),
    serial: num(o.serial),
    side: num(o.side) % 4,
    marks: lines(o.marks, 60),
    key: str(o.key),
    stolen: lines(o.stolen, 50),
    tokens: lines(o.tokens, 60),
    last: str(o.last),
    quote: num(o.quote),
    bond: lines(o.bond, 30),
    ...(o.closingStay && typeof o.closingStay === "object"
      ? {
          closingStay: {
            venue: str((o.closingStay as Rec).venue),
            day: num((o.closingStay as Rec).day),
            period: num((o.closingStay as Rec).period),
            host: str((o.closingStay as Rec).host),
            reply: str((o.closingStay as Rec).reply),
            ...(str((o.closingStay as Rec).dealTerms)
              ? { dealTerms: str((o.closingStay as Rec).dealTerms) }
              : {}),
          },
        }
      : {}),
    ...(Array.isArray(o.closingLog) && normalizeClosingLog(o.closingLog).length
      ? { closingLog: normalizeClosingLog(o.closingLog) }
      : {}),
    ...(Array.isArray(o.jobs) && normalizeTownJobs(o.jobs).length
      ? { jobs: normalizeTownJobs(o.jobs) }
      : {}),
  };
}

function relation(me: string, name: string, ext: Rec) {
  return ext.links?.find(
    (k: Rec) =>
      k && ((k.a === me && k.b === name) || (k.b === me && k.a === name)),
  )?.bond;
}
function alive(s: Rec) {
  return s && s.alive!==false && !s.dead && !s.relationState?.dead;
}
export function eligibleResident(
  me: string,
  name: string,
  sheets: Rec,
  ext: Rec,
) {
  if (!Object.hasOwn(sheets, name) || !alive(sheets[name])) return "";
  const sh = sheets[name],
    rs = sh.relationState || {},
    tie = relation(me, name, ext);
  if (name === me) return "本人";
  if (tie === "spouse") return "配偶";
  if (tie === "lover") return "道侣";
  if (ext.partyMembers?.includes(name)) return "队友";
  if (rs.imprisoned) return "在押";
  if (
    ["guard", "disciple", "follower", "sworn"].includes(tie) ||
    rs.following === me ||
    rs.isFollower ||
    sh.isFollower ||
    /随从|跟随者|侍从|护卫/.test(String(sh.role || ""))
  )
    return "随行";
  return "";
}
export function isShut(id: string, p: number) {
  if (
    [
      "black",
      "slave",
      "blackmarket",
      "erotic",
      "erotic-shop",
      "brothel",
    ].includes(id)
  )
    return p === 0;
  return (
    isDeepNight(p) &&
    [
      "merchant-street",
      "shop",
      "sword",
      "merchant",
      "cloth",
      "tea",
      "workshop",
      "arena",
    ].includes(id)
  );
}
function synced(raw: unknown, clock: WorldClock) {
  const v = visitState(raw);
  refreshPalace(v,clock.day);
  if(v.night.heatDay!==clock.day){
    v.night.heatDay=clock.day;v.night.attempts=[];v.night.noise=0;v.night.slip="";
  }
  advanceInn(v.inn, clock.day);
  if (!(raw as Rec)?.inn) v.inn.seed = v.night.skin;
  if (
    v.night.rentDay === clock.day &&
    innRooms.includes(v.night.rentRoom) &&
    !v.inn.rentals.includes(v.night.rentRoom)
  )
    v.inn.rentals.push(v.night.rentRoom);
  if (v.day !== clock.day || v.period !== clock.period) {
    v.step = 0;
    v.inn.beat = 0;
    if (v.day && (v.period !== clock.period || v.day !== clock.day)) {
      if (
        v.night.access === "inside" &&
        !["manor", "inn", "homes"].includes(v.venue)
      )
        v.night.access = "";
      if (v.day !== clock.day && v.venue === "inn") {
        v.night.access = "";
        v.night.scene = null;
      }
    }
    v.awake = [];
    v.quote = 0;
    if (v.day !== clock.day) {
      v.marks = [];
      v.hot = Math.max(0, v.hot - 1);
    }
    v.day = clock.day;
    v.period = clock.period;
  }
  return v;
}
function placeKey(v: ReturnType<typeof visitState>) {
  return (
    [v.venue, v.room, v.zone].join("/") +
    (v.venue === "inn" && innRooms.includes(v.room)
      ? "/" +
        v.day +
        "/" +
        (v.inn.rentals.includes(v.room) ? "rent" : v.night.access || "door")
      : "")
  );
}
function summarizeExchange(name: string, prose: string) {
  const lines = prose
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const said = lines.filter((s) => s.includes(name) || /[“”]/.test(s));
  return (said.slice(-2).join(" ") || lines.at(-1) || "").slice(-118);
}
export function visitTime(
  ext: Rec,
  cost: number,
  round?: number,
  turn?: { name: string; action: string; prose: string },
  fastForward = false,
) {
  const start = normalizeClock(ext.clock),
    v = synced(ext.townVisit, start);
  if(turn?.name && v.city.people[turn.name])personNote(v.city,turn.name,start.day,turn.action.slice(0,50)+" → "+summarizeExchange(turn.name,turn.prose));
  if (turn?.name && v.venue === "inn") {
    remember(
      v.inn,
      turn.name,
      start.day,
      turn.action.slice(0, 50) +
        " → " +
        summarizeExchange(turn.name, turn.prose),
    );
  }
  // 客房内夜谈按三小步计一次行动，整段等待仍精确跨到目标时段。
  if (
    !fastForward &&
    cost === 1 &&
    v.venue === "inn" &&
    innRooms.includes(v.room) &&
    isDeepNight(start.period) &&
    ["inside", "invited"].includes(v.night.access)
  ) {
    v.inn.beat++;
    if (v.inn.beat < 3) cost = 0;
    else v.inn.beat = 0;
  }
  const ticks = v.step + cost,
    periods = Math.floor(ticks / 3);
  const clock = periods ? advanceClock(start, periods) : start;
  const next = synced(v, clock);
  // 只索引轮次，正文仍以 GameState 为准。回退后重写同一轮要丢弃之后的旧指针。
  if (round && round > 0) {
    next.roomTurns = next.roomTurns
      .filter((s) => Number(s.split("|")[0]) < round)
      .concat(round + "|" + placeKey(v))
      .slice(-64);
  }
  next.step = ticks % 3;
  next.revision++;
  return { clock, townVisit: next };
}
// 各分区交付的凭据可在下一站使用。地点编号和接力关系固定，任务按完成次数轮转。
const stops = [
  ["market", "board", "抄下缺药榜", "回春堂", "领到医棚缺药单"],
  ["merchant-street", "shop", "配齐药包", "竞技场医棚", "药包已封好"],
  [
    "arena",
    "clinic",
    "交药查伤册",
    "青楼账房",
    "医师交给你一张落款模糊的收条",
  ],
  ["brothel", "ledger", "核对收条", "霓裳阁", "查出一批未送到的绸缎"],
  ["merchant-street", "cloth", "核对布样", "幽阁缝阁", "取到原版绣样"],
  ["erotic-shop", "tailor", "比对针脚", "黑门暗铺", "夹层藏着暗铺的货记"],
  ["blackmarket", "black", "辨认货记", "暗牢卷宗室", "暗铺交出一份寄存凭证"],
  ["dungeon", "records", "查证寄存人", "行商百货", "原单在行商货栈"],
  [
    "merchant-street", "merchant", "补齐货单", "酒楼柜房", "货单已盖印",
  ],
  [
    "inn",
    "coffer",
    "核销货单",
    "工坊木工台",
    "领取一张修补工票",
  ],
  ["workshop", "bench", "修好货箱", "庭院东厢", "修好箱底，发现一封家书"],
  ["courtyard", "east", "交还家书", "周伯茶摊", "家书物归原主，得了一包新茶"],
  ["market", "tea", "沏茶问路", "青砚剑斋", "茶客托你送还剑穗"],
  [
    "merchant-street",
    "sword",
    "交还剑穗",
    "集市告示栏",
    "剑斋愿意出资悬赏下一趟差事",
  ],
];
const details: Record<string, string[]> = {
  shop: ["核药方", "查百子柜", "翻晒药材", "看火熬膏"],
  tea: ["听茶客谈资", "煮新茶", "问旧事"],
  sword: ["验剑铭", "磨钝刃", "拓剑谱"],
  merchant: ["验成色", "点货箱", "对账目"],
  cloth: ["挑布样", "试剪裁", "描衣样"],
  black: ["询暗价", "辨封蜡", "记接头号"],
  slave: ["查牌价", "寻当事人", "核旧契"],
  "erotic-shop": ["查货样", "量尺寸", "缝暗扣"],
  arena: ["看赛程", "记招式", "探伤势", "递药", "查赔率", "抄名次"],
  brothel: [
    "问客单",
    "留请柬",
    "听曲辨人",
    "旁听排练",
    "理衣冠",
    "访旧客",
    "查账册",
    "跟踪脚印",
    "听密谈",
  ],
  dungeon: ["抄值守表", "探视", "整理证词"],
  market: ["访榜主", "听茶客", "向巡捕问讯"],
  blackmarket: ["问路", "访当事人", "辨暗号"],
  courtyard: ["整理寝具", "换客房灯芯", "静坐调息"],
  workshop: ["制榫卯", "盘点木料"],
  // 只给柜房（inn 的第 5 道门，index 4）配一条；其余 inn 房间沿用空串不生成动作
  inn: ["", "", "", "", "查票根"],
};
/** 读档时把旧钱庄存款 v.deposit 并进活期（只在还没有 bankVault 时生效），并按当日结算。 */
function bankVaultOf(ext: Rec, deposit: number, day: number): BankVault {
  const raw = normalizeBankVault(ext.bankVault, day);
  // 时钟被调回（回档/重写）时，别让 lastDay 停在未来，否则利息永远不结
  if (raw.lastDay > day) raw.lastDay = day;
  const legacy = !ext.bankVault && deposit > 0 ? Math.floor(deposit) : 0;
  const base = legacy ? { ...raw, demand: raw.demand + legacy } : raw;
  return settleBank(base, day).vault;
}
/** 柜房一屏的数据：存票、定期、今日息、金库现银（给 BankCoffer 面板用）。 */
function cofferView(vault: BankVault, day: number, closed: boolean) {
  const mills = demandDailyMills(vault);
  return {
    demand: vault.demand,
    terms: vault.terms.map((t) => ({
      id: t.id,
      amount: t.amount,
      days: t.days,
      rate: t.rate,
      dueDay: t.dueDay,
      daysLeft: Math.max(0, t.dueDay - day),
      interest: termInterest(t.amount, t.days),
      matured: day >= t.dueDay,
      early: Math.floor(t.amount * BANK_DEMAND_PER_DAY * Math.max(0, day - t.openDay)),
    })),
    crumbs: vault.crumbs,
    todayMills: mills,
    todayWhole: Math.floor(mills / 1000),
    earned: vault.earned,
    vaultCash: vaultCash(vault),
    base: BANK_BASE_VAULT,
    closed,
    minTerm: BANK_MIN_TERM,
    minDemand: BANK_MIN_DEMAND,
    maxTerms: BANK_MAX_TERMS,
    dailyRate: BANK_DEMAND_PER_DAY,
    termRates: BANK_TERM_RATE,
    lastDay: vault.lastDay,
  };
}
export function visitView(ext: Rec, me: string, sheets: Rec,items:readonly unknown[]=[]) {
  const clock = normalizeClock(ext.clock),
    v = synced(ext.townVisit, clock);
  refreshPalace(v,clock.day,me);
  const palace=v.venue==="palace"?palaceView(v,ext,me,sheets,clock,items):null;
  const { venue, room, zone } = v;
  // 路过异地只构造现场人物，首笔实质往来才入档。不能补回已失踪的在任掌柜。
  if(venue==="merchant-street" && (room==="sword"||room==="cloth")){
    const post=workshopPost(ext,room,sheets);
    if(!Object.hasOwn(sheets,post.name)&&!ext.workshops?.shops?.some((s:Rec)=>s.keeper===post.name))
      sheets={...sheets,[post.name]:post};
  }
  const hasMask=hasMarketMask(ext,sheets,me,me);
  const j=ext.justice?.masked && !hasMask ? {...ext.justice,masked:false} : ext.justice;
  const held=!!j?.cases?.some((c:Rec)=>["custody","trial"].includes(c.status));

  const home = normalizeCourtyardState(ext.courtyard, sheets);
  const own = home.stage === "settled",
    inHome = venue === "courtyard",
    night = isDeepNight(clock.period);
  const building = listDistrictBuildings().find((x) => x.id === venue)!;
  const doors = (venue==="palace"?palaceDoors:doorsFor(venue)).map((d) => {
    const c = inHome ? home.rooms.find((x) => x.id === d.id) : null;
    return c
      ? {
          ...d,
          name: c.name.split("·")[0].trim(),
          hint: d.hint + " · " + c.residents.length + "/" + c.capacity + " 人",
        }
      : d;
  });
  const shop = SHOPS.find(
    (x) => x.id === (venue === "erotic-shop" ? "erotic" : room),
  );
  const zones = shop && venue !== "erotic-shop" ? doorsFor(venue, room) : [];
  const door = doors.find((d) => d.id === room),
    inside = zones.find((d) => d.id === zone);
  const label = [
    building.name,
    door?.name || (venue==="palace"?"承明门":"") || (venue === "inn" && !room ? "大堂" : ""),
    inside?.name,
  ]
    .filter(Boolean)
    .join(" · ");
  const baseClosed =
    isShut(shop?.id || venue, clock.period) &&
    !(venue === "merchant-street" && !room);
  // 柜房（原钱庄）与酒楼同作息：白日营业，入夜落闩
  const cofferShut = venue === "inn" && room === "coffer" && isDeepNight(clock.period);
  const closed = baseClosed || cofferShut;
  const rumorMill = normalizeRumorMill(ext.rumorMill);
  const rumorAlert = nightAlertBonusFromRumors(rumorMill);
  const entry = nightView(v, clock, me, sheets, baseClosed, rumorAlert);
  const doorReason=!entry.remaining?"今日机会已尽":entry.dc>=18&&entry.skill+(ext.townBag?.["撬锁工具"]>0?2:0)<2?"重锁 · 需身法或撬锁工具":"";
  v.estate = entry.estate;
  const place =
    label + (entry.outside ? " · 门前" : entry.infiltrated ? " · 潜入" : "");
  const roster =
    venue === "inn"
      ? innRoster(v.inn, clock.day, sheets, me, [
          ...home.rooms.flatMap((r) => r.residents),
          ...(ext.partyMembers || []),
        ])
      : ({} as Record<string, string>);
  if (venue === "inn" && entry.type === "inn") {
    const who = innCard(roster[room]);
    entry.guest = who
      ? { name: who.name, role: who.role }
      : { name: "", role: "无人入住" };
  }
  const innGuests =
    entry.type === "inn"
      ? entry.paid
        ? []
        : night || v.night.access === "invited"
          ? [entry.guest.name].filter(Boolean)
          : []
      : [
          ...new Set([
            "罗掌柜",
            ...Object.entries(roster)
              .filter(([id]) => !night || v.inn.rentals.includes(id))
              .map(([, n]) => n),
            ...Object.entries(v.inn.people)
              .filter(
                ([name, r]) =>
                  !home.rooms.some((r) => r.residents.includes(name)) &&
                  !(ext.partyMembers||[]).includes(name) && (r.date === clock.day || r.stay === clock.day) &&
                  !night &&
                  innCard(name),
              )
              .map(([n]) => n),
          ]),
        ].filter(
          (n) =>
            !!n &&
            n !== me &&
            !sheets[n]?.dead &&
            sheets[n]?.alive !== false &&
            !sheets[n]?.relationState?.dead &&
            !sheets[n]?.relationState?.imprisoned,
        );
  const homeOccupants =
    venue === "homes" && room
      ? resolveRandomHomeOccupants({
          room,
          day: clock.day,
          skin: v.night.skin,
          me,
          sheets,
          excluded: [
            ...home.rooms.flatMap((r) => r.residents),
            ...(ext.partyMembers || []),
            ...Object.keys(v.inn.people || {}),
          ],
          fallback: entry.guest,
        })
      : null;
  if (homeOccupants && homeOccupants.fromRandomCard) {
    entry.guest = homeOccupants.primary;
  }
  const privateStaff =
    venue === "inn"
      ? innGuests
      : venue === "manor"
        ? entry.occupants.filter(
            (n, i) =>
              !room ||
              room === "hall" ||
              (room === "garden"
                ? [0, 3]
                : room === "library"
                  ? [1, 2]
                  : [3]
              ).includes(i),
          )
        : venue === "homes" && room && !entry.paid
          ? homeOccupants
            ? homeOccupants.names
            : [entry.guest.name]
          : [];
  const residents = home.rooms.find((x) => x.id === room)?.residents || [];
  const housed = home.rooms.flatMap((x) => x.residents);
  const here = (n: string) => n !== me && alive(sheets[n]);
  const staff = shop
    ? [room==="sword"||room==="cloth"?workshopKeeper(ext,room,sheets):shop.keeper]
    : venue === "brothel" && room
      ? peopleInRoom(room as Parameters<typeof peopleInRoom>[0]).map(
          (x) => x.name,
        )
      : Object.keys(sheets).filter((n) => {
          const s = sheets[n];
          return venue === "dungeon"
            ? s?.relationState?.imprisoned && !housed.includes(n)
            : s?.townVenue === venue || s?.relationState?.townVenue === venue;
        });
  const regular = Array.from(
    new Set<string>(
      inHome
        ? room
          ? residents
          : [...housed,...(ext.partyMembers||[]).filter((n:string)=>!sheets[n]?.relationState?.imprisoned)]
        : [
            ...(closed || entry.outside
              ? []
              : staff.filter((n) => !housed.includes(n))),
            ...v.bond,
            ...(ext.partyMembers || []).filter(
              (n: string) => !housed.includes(n),
            ),
          ],
    ),
  ).filter(here);
  const street=streetView(v,clock,me,sheets,ext.partyMembers||[],housed,closed||entry.outside||entry.infiltrated)
  v.street=street.state
  const people = Array.from(
    new Set([
      ...cityHere(v,clock,sheets,me,[...housed,...(ext.partyMembers||[])],closed||entry.outside||entry.infiltrated),
      ...street.locals.map(r=>r.name),
      ...(entry.infiltrated ||
      (entry.type === "inn" && !entry.outside && !entry.paid)
        ? []
        : regular),
      ...(entry.outside
        ? []
        : privateStaff.filter(
            (n) =>
              n !== me &&
              !sheets[n]?.dead &&
              !sheets[n]?.relationState?.dead &&
              sheets[n]?.alive !== false,
          )),
    ]),
  ).filter(n=>sheets[n]?.origin!=='town-resident'||streetAlive(sheets[n]));
  if(venue==="brothel"&&ext.brothel?.entered&&!closed&&!entry.outside&&!entry.infiltrated){
    const {stage,guests,seat}=floorCast(ext,me,sheets);
    for(const n of [stage,...guests,seat]){
      if(!n||n===me)continue;
      const at=people.indexOf(n),hereRoom=n===seat?"chamber":"hall";
      if(at>=0&&room!==hereRoom)people.splice(at,1);
      if(at<0&&room===hereRoom&&here(n))people.push(n);
    }
  }
  if(palace){
    people.splice(0,people.length,...palace.staff);
    street.locals=[];
  }
  // 旧卡可能已有差事、尚无岗位表。只补实际在职的角色，不能凭空创建“门房”。
  const patrolSeats=j?.career?.seats ?? Object.fromEntries(Object.entries(sheets)
    .filter(([name,card])=>name!==me && aliveHere(card) && ["patrol_runner","patrol_captain","commander"].includes(card.careerPost))
    .map(([name,card])=>[card.careerPost,name]));
  const guards=patrolFor(patrolSeats,sheets,clock).filter(name=>!confined(j,name,clock.day));
  const streetNight=night && !entry.infiltrated && !["justice","courtyard","dungeon","palace"].includes(venue) && (!room||entry.outside||venue==="market"||venue==="merchant-street");
  const patrol=streetNight?guards:[];
  if(v.night.patrol&&!guards.includes(v.night.patrol))v.night.patrol=guards[0]||"";
  // 游荡者复用真实在场者，不将任意角色从别处移来。
  const walkers=streetNight?people.filter(name=>!guards.includes(name)&&aliveHere(sheets[name])&&!confined(j,name,clock.day)&&!ext.partyMembers?.includes(name)&&!sheets[name]?.careerPost):[];
  const wanderer=walkers.length?walkers[(clock.day+room.length)%walkers.length]:"";
  for(const name of patrol)if(!people.includes(name))people.push(name);
  const absent=(name:string)=>sheets[name]?.battleCaptive || confined(j,name,clock.day);
  for(let i=people.length-1;i>=0;i--)if(absent(people[i]))people.splice(i,1);
  street.locals=street.locals.filter(x=>!absent(x.name));
  const canSleepHere = night && !entry.outside && (hasSleepingRoom(venue,room,zone) || (venue==="palace" && room==="training"));
  const sleeping = canSleepHere
    ? people.filter((n) => !v.awake.includes(n) && !patrol.includes(n) && n !== me && !palace?.awake.includes(n))
    : [];
  const sleepScene = buildSleepScene({
    venue,
    room,
    zone,
    night,
    outside: entry.outside,
    infiltrated: entry.infiltrated,
    noise: v.night.noise,
    guardAlerted: Boolean(v.night.patrol),
    // 宫门巡卫、值房与应约之人都不占卧榻。只给真正就寝的人建立睡眠场景。
    people:palace?people.filter(n=>sleeping.includes(n)||v.awake.includes(n)):people,
    sleeping,
    sedated: v.night.sedated || [],
    awake: v.awake,
    patrol,
    sheets,
    me,
    place,
    hasGuardKey: (ext.townBag?.["门房钥匙"] || 0) > 0,
    skin: v.night.skin,
    privateDoor: entry.privateDoor,
  });
  const choices: Choice[] = [];
  const add = (
    id: string,
    label: string,
    hint: string,
    cost = 1,
    target?: string,
  ) => choices.push({ id, label, hint, cost, target });
  const alternatives = [
    ["market", "watch", "核验转托回执", "巡街处", "巡捕托你下次留心路引"],
    [
      "blackmarket",
      "lane",
      "找巷口接头人",
      "黑市巷口",
      "有人暗中接应，街面警觉下降",
    ],
    ["brothel", "alley", "从后巷送还旧物", "青楼后巷", "掌事人留下一封密信"],
  ];
  const stop = v.side
    ? alternatives[v.side - 1]
    : stops[v.serial % stops.length];
  const available = !closed && !entry.outside && (!inHome || own);
  const code=roomCode(v)
  const page=available&&!entry.infiltrated&&!v.night.scene?roomBook[code]:undefined
  const local=page?roomOffers(code,ext.townBag||{},me,ext.partyMembers||[],sheets):[]
  for(const a of local)add(a.id,a.label,a.hint,a.cost,a.target)
  if(page){
    for(const name of people){
      const gift=neighborGifts[name]
      if(!gift||!sheets[name]?.isTownNpc||sleeping.includes(name)||sheets[name].relationState?.imprisoned)continue
      const favor=v.neighbors[name]
      if(favor&&!favor.paid){
        if(favor.day<clock.day && !(ext.townBag?.[gift.reward]>0) &&
          !(gift.reward==="守擂帖"&&ext.townBag?.守擂印>0))
          add("receiveThanks","收下"+name+"的回礼","取得"+gift.reward,1,name)
      }else if(gift.at===code&&ext.townBag?.[gift.give]>0&&(!favor||favor.day<clock.day)){
        add("helpNeighbor","把"+gift.give+"送给"+name,gift.line+" · 用掉"+gift.give+" · 明日再来",1,name)
      }
    }
  }
  const done = page?.deals.filter((_,i)=>v.practiced.includes(code+":local-"+i)).length || 0;
  const fresh = local.find(a=>a.id.startsWith("local-")&&!v.practiced.includes(code+":"+a.id));
  const site=page?{
    progress:{done,total:page.deals.length,caption:done===page.deals.length?"此处的差事都办过了":fresh?"可试 · "+fresh.label:"循线找齐所需物件"},
    code,scene:page.scene,ask:page.ask,
    title:inside?.name||door?.name||building.name,
    links:roomLinks(code,ext.townBag||{}).map(link=>{
      const [group,id]=link.code.split("/")
      const shop=SHOPS.find(s=>s.id===group)
      const venue=shop?Object.keys(interiors).find(k=>interiors[k].some(d=>d.id===group))!:group
      const room=shop?group:id
      const zone=shop?id:""
      const dest=shop?.zones.find(z=>z.id===id)?.name||interiors[venue].find(d=>d.id===room)?.name
      return {...link,venue,room,zone,place:(shop?.name||listDistrictBuildings().find(b=>b.id===venue)?.name)+" · "+dest,shut:isShut(group,clock.period)||(link.code==="inn/coffer"&&isDeepNight(clock.period))}
    })
  }:null
  const check = venue + "/" + room + "/" + zone;
  const stepId = venue === stop[0] && room === stop[1];
  if (available && stepId) {
    if (v.side) add("rejoin", stop[2], "核实后回原商路 · 警觉 −1 · 赏钱 3");
    else {
      add("relay", stop[2], "交付后去" + stop[3] + " · 工钱 8");
      add(
        "delegate",
        "转托他人 · " + stop[2],
        "少领 4，改走" +
          alternatives[v.hot ? 1 : (v.serial + clock.day) % 2 ? 0 : 2][3],
      );
    }
  }
  if (venue === "market" && v.bond.length) {
    add("walk", "相伴游街", "沿灯市走到茶摊 · 可能遇见熟人");
    add("quiet", "沿僻静小路回家", "一同回庭院正屋，避开人群");
  }
  if (venue === "market" && night)
    add("nightwalk", "按当前衣着夜游", "经过灯火明亮的街口 · 留意路人目光");

  if (
    available &&
    room &&
    (!zones.length || zone) &&
    !v.marks.includes(check)
  ) {
    const group = zone ? room : venue,
      index = (zone ? zones : doors).findIndex((d) => d.id === (zone || room));
    const task = details[group]?.[index];
    if (task) add("inspect", task, "取得本地见闻，三处可到巡街处交证");
  }
  if (
    venue === "market" &&
    room === "watch" &&
    v.tokens.filter((t) => t.startsWith("见闻·")).length >= 3
  )
    add("report", "汇报三处见闻", "赏钱 15 · 街面警觉降低");
  if (inHome && own) {
    if (room === "west" && !v.caseId) {
      add("copy", "拓下旧簿印记", "去周伯茶摊查旧账");
      add("letter", "留信约见主事者", "去东厢收取回信");
    }
    if (room === "east" && v.caseId === "letter")
      add("reply", "拆开回信", "领取库房钥匙，去工坊修屋");
    if (room === "west" && v.caseId === "fixed")
      add("tea", "开窗读书", "修缮后的静室 · 获取新见闻", 1);
    for (const n of room ? people : []) {
      if (sleeping.includes(n)) {
        add("wake", "轻声唤醒" + n, "醒来后才能交谈", 1, n);
        if (!v.stolen.includes("客房/" + n))
          add(
            "steal",
            "偷取" + n + "的随身钱袋",
            "熟睡 · 有惊醒风险，失主会记得",
            1,
            n,
          );
      } else {
        if (
          ["spouse", "lover"].includes(relation(me, n, ext)) &&
          !sheets[n]?.relationState?.imprisoned
        ) {
          add(
            "date",
            "邀" + n + (night ? "一同夜游" : "一同出游"),
            "前往集市 · 街上可能遇见熟人",
            1,
            n,
          );
          if (people.length === 1)
            add(
              "private",
              "邀" + n + "共度良宵",
              "私下询问意愿 · 由对方回应",
              0,
              n,
            );
        }
        if (v.stolen.includes("客房/" + n))
          add("return", "归还" + n + "的钱袋", "归还原物，缓和警觉", 1, n);
      }
    }
  }
  if (!closed && room === "tea" && v.caseId === "copy")
    add("verify", "请周伯辨印", "核实后追回 55 灵石，得到托运单");
  if(available&&venue==="merchant-street"&&room==="merchant"&&!entry.infiltrated){
    const {currency}=normalizeEconomy(ext.economy,"").wallet;
    add("buyPaper","买一张宣纸",stationery.buyPaper.price+" "+currency+" · 回庭院写诗作书",0);
    add("buyInkstone","买一方砚台",stationery.buyInkstone.price+" "+currency+" · 可反复研墨",0);
  }
  if (!closed && room === "merchant" && v.caseId === "verified")
    add("freight", "查托运单", "追回两份木料，交工坊");
  if (!closed && room === "merchant")
    add("wood", "购买一份木料", "支付 12 灵石");
  if (
    available &&
    venue === "workshop" &&
    room === "bench" &&
    ["keys", "loaded"].includes(v.caseId) &&
    v.supply
  )
    add("fix", "修补屋顶", "消耗一份木料 · 解锁西厢读书", 3);
  // 柜房（原钱庄）：存/取/定期/开票由中央一屏面板（BankCoffer）直接办，不占右侧 choices；
  // 只有旧档里还挂着的「托管运费」就地退掉或结清。
  if (available && venue === "inn" && room === "coffer" && v.escrow) {
    add("refund", "退回托管 " + v.escrow, "原路退回押金");
    if (v.job === "checked")
      add("redeem", "凭验货单结款", "取回 " + v.escrow + "，另得工钱 6");
  }
  if (!closed && room === "merchant" && v.escrow && v.job !== "checked")
    add("check", "代柜房验货", "带验货单回栖云酒楼柜房");
  if (
    available &&
    venue === "erotic-shop" &&
    room === "shopfront" &&
    !v.tokens.includes("铜扣")
  ) {
    if (!v.quote) add("offer", "向柳姨议价", "铜扣标价 30，询价不扣款", 0);
    else {
      add("buy", "确认买下铜扣", "支付 24 灵石 · 本时段有效");
      add("cancel", "取消报价", "不扣款", 0);
    }
  }
  if (
    available &&
    venue === "erotic-shop" &&
    room === "backroom" &&
    v.tokens.includes("铜扣") &&
    !v.tokens.includes("试戴过")
  )
    add("try", "试戴铜扣", "去缝阁调整");
  if (
    available &&
    venue === "erotic-shop" &&
    room === "tailor" &&
    v.tokens.includes("试戴过") &&
    !v.tokens.includes("合身铜扣")
  )
    add("fit", "调整铜扣", "换成合身铜扣");
  if (entry.infiltrated && entry.privateDoor)
    for (const name of privateStaff.filter((n) => people.includes(n))) {
      if (sleeping.includes(name) && !v.stolen.includes("客房/" + name))
        add(
          "steal",
          "取走" + name + "的钱袋",
          "可能惊醒失主 · 可去巡街处归还",
          1,
          name,
        );
      if (!sleeping.includes(name) && v.stolen.includes("客房/" + name))
        add("return", "归还" + name + "的钱袋", "交还原物", 1, name);
    }
  if (
    closed &&
    entry.infiltrated &&
    shop &&
    !v.stolen.includes("店/" + shop.id)
  )
    add(
      "steal",
      "取走封存货包 · " + shop.name,
      "打烊中 · 有惊动巡夜人的风险",
      1,
      shop.id,
    );
  if (v.stolen.length && venue === "market" && room === "watch")
    add("surrender", "交还全部失物", "不取报酬，消除警觉");
  const clue =
    (
      {
        copy: "带拓片去周伯茶摊",
        letter: "东厢有回信",
        keys: "备木料去工坊修屋",
        verified: "去行商百货核单",
        loaded: "去工坊修屋",
        fixed: "屋顶修好，西厢可读书",
      } as Record<string, string>
    )[v.caseId] || "";
  const roomKey=[clock.day,clock.period,placeKey(v),entry.outside?"door":"in",v.roomEntry].join("|");
  const presentNames=entry.outside ? [] : people.filter(name=>name!==me && !patrol.includes(name)&&aliveHere(sheets[name]));
  const roomView=roomState(v.roomHistory,roomKey,me,Boolean(j?.masked),sleepScene,presentNames,sheets,sleeping,v.night.sedated||[]);
  const targets=roomView.present.map(name=>{
    const prof=nightTargetProfile(name,sheets[name]?.title||entry.guest?.role||"住户",sheets[name]);
    return {name,role:prof.role,gender:prof.gender,adult:prof.adult,married:prof.married,temper:prof.temper,
      sleeping:sleeping.includes(name),sedated:(v.night.sedated||[]).includes(name),...roomView.access(name)};
  });
  return {
    v,
    palace,
    watch:{ages:Object.fromEntries([...new Set([me,...people,...patrol,v.night.patrol,...(entry.type==="manor"?entry.occupants:[])])].filter(Boolean).map(n=>[n,parseAge(sheets[n]?.age)])),doorReason,patrol,wanderer,held,masked:!!j?.masked,hasMask,guard:v.night.patrol,noise:v.night.noise,
      flower:night&&entry.infiltrated&&entry.skill>=5&&!v.night.slip?people.filter(name=>aliveHere(sheets[name])&&Number(sheets[name]?.age)>=18&&Number(sheets[me]?.age)>=18):[]},
    clock,
    place,
    doors:palace?doors.filter(d=>palace.allowed.includes(d.id)):
      entry.outside &&
      ["manor", "workshop", "arena", "brothel", "erotic-shop"].includes(
        venue,
      )
        ? []
        : doors,
    zones: entry.outside ? [] : zones,
    entry,
    city:cityPanel(v,clock,people,sheets,ext.partyMembers||[],home,sleeping,me),
    tavern: innPanel(
      v,
      clock.day,
      night,
      people,
      sleeping,
      entry,
      sheets,
      me,
      roster,
    ),
    closed,
    sleepScene,
    crime: {
      masked: Boolean(j?.masked),
      hasMask,
      hasSedative: (ext.townBag?.["迷香"] || 0) > 0 || (ext.townBag?.["配好的药"] || 0) > 0,
      rumorAlert,
      hotRumors: rumorMill.topics.filter((t) => t.active && t.heat >= 10).sort((a, b) => b.heat - a.heat).slice(0, 5),
      chatter: rumorMill.recentChatter.slice(-4),
      roomKey, targets, target:targets[0]??null,
      dialogue:roomView.dialogue, lastCue:roomView.lastCue,
    },
    vault:
      venue === "inn" && room === "coffer"
        ? cofferView(bankVaultOf(ext, v.deposit, clock.day), clock.day, closed)
        : null,
    street,
    people,
    sleeping,
    site,
    roomItems:Object.keys(ext.townBag||{}).filter(k=>ext.townBag[k]>0).slice(-50),
    choices: entry.outside||palace ? [] : choices,
    own,
    roomRounds: v.roomTurns
      .filter((s) => s.split("|")[1] === placeKey(v))
      .map((s) => Number(s.split("|")[0]))
      .slice(-10),
    shopId: shop?.id,
    roomHint: palace?.hint || inside?.hint || door?.hint || building.blurb,
    time:
      formatCalendarClock(clock) +
      " · " +
      (3 - v.step) +
      " 行动" +
      (venue === "inn" &&
      entry.type === "inn" &&
      night &&
      !entry.outside &&
      !entry.paid
        ? " · 夜谈 " + (3 - v.inn.beat) + "/3"
        : ""),
    goal: {
      venue: stop[0],
      room: stop[1],
      label: stop[2],
      name: doorsFor(stop[0]).find((d) => d.id === stop[1])!.name,
    },
    clue,
  };
}

// 按游戏时钟结算。按钮操作和正文推演共用，刷新页面不会多算一次。
export function advanceStreet(view: ReturnType<typeof visitView>, next: ReturnType<typeof visitTime>, me:string, party:string[], sheets:Rec) {
  const street=view.street;
  if (view.clock.period===next.clock.period && view.clock.day===next.clock.day) return;
  if (street.goal || street.state.partners.length) return;
  const ask=street.locals.find(p=>p.kind==="rob")||street.locals.find(p=>p.kind==="date")||street.locals.find(p=>p.kind==="invite");
  if (!ask || !street.locals.some(p=>p.name!==ask.name&&!p.joined)) return;
  const apart=streetAct(street,"streetPass",ask.name,me,party,sheets);
  // 从换班后起算，留出一个时段能在目的地遇到他们。
  if(apart.state.partners.length)apart.state.due=next.clock.day*PERIODS_PER_DAY+next.clock.period+1;
  next.townVisit.street=apart.state;
}

export function visitAction(
  ext: Rec,
  me: string,
  sheets: Rec,
  body: Rec,
  round: number,
  roll = Math.random(),
  items:readonly unknown[]=[],
  roomReply?:RoomReply,
) {
  const view = visitView(ext, me, sheets,items),
    { v, clock } = view;
  const op = str(body.op),
    target = str(body.target);
  if(view.watch.held&&!(op==="enter"&&body.venue==="justice"))throw Error("收押期间请先在巡守卫所办理提审、赎刑或脱身。");
  if(v.night.patrol&&!["giveUp","showPapers","runWatch"].includes(op))throw Error("巡夜人拦住去路，请先回应盘问。");
  if(target&&confined(ext.justice,target,clock.day))throw Error("此人已在监中，请到卫所探望。");
  const econ = normalizeEconomy(ext.economy, "");
  const patch: Rec = {};
  const party:string[]=(ext.partyMembers||[]).filter((n:string)=>!confined(ext.justice,n,clock.day)&&(sheets[n]?.origin!=="town-resident"||streetAlive(sheets[n])))
  if(party.length!==(ext.partyMembers||[]).length)patch.partyMembers=party
  const bag: Record<string, number> = { ...ext.townBag };
  let msg = "",
    cost = 0;
  function pay(delta: number, reason: string) {
    if (econ.wallet.amount + delta < 0)
      throw Error("钱袋不足，需 " + -delta + " " + econ.wallet.currency);
    patch.economy = {
      ...econ,
      wallet: applyMoneyChanges(econ.wallet, [{ who: "主角", delta, reason }])
        .next,
    };
  }
  function item(name: string, n: number) {
    const count = num(bag[name]) + n;
    if (count < 0) throw Error("物品已不在背包");
    if (count) bag[name] = count;
    else delete bag[name];
    patch.townBag = bag;
  }
  // 柜房账本：先补结算到今日（子时结息、到期定期本息入活期），旧档 v.deposit 并入活期一次。
  let vault = normalizeBankVault(ext.bankVault, clock.day);
  if (vault.lastDay > clock.day) vault = { ...vault, lastDay: clock.day };
  let vaultDirty = false;
  if (!ext.bankVault && v.deposit > 0) {
    vault = { ...vault, demand: vault.demand + Math.floor(v.deposit) };
    v.deposit = 0;
    vaultDirty = true;
  }
  const settledVault = settleBank(vault, clock.day);
  let settleNote = "";
  if (
    settledVault.vault.demand !== vault.demand ||
    settledVault.vault.crumbs !== vault.crumbs ||
    settledVault.vault.earned !== vault.earned ||
    settledVault.vault.lastDay !== vault.lastDay ||
    settledVault.vault.terms.length !== vault.terms.length
  ) {
    vault = settledVault.vault;
    vaultDirty = true;
    if (settledVault.interest > 0)
      settleNote =
        "柜房结息 +" +
        settledVault.interest +
        " 灵石" +
        (settledVault.matured.length ? "（含到期定期 " + settledVault.matured.length + " 笔）" : "");
  }
  const die=1+Math.floor(Math.max(0,Math.min(.9999,roll))*20);
  const law=normalizeJustice(ext.justice);
  if(law.masked && !view.watch.hasMask){law.masked=false;patch.justice=law;}
  const guards=patrolFor(law.career?.seats,sheets,clock).filter(name=>!confined(law,name,clock.day));
  const criminal=(crime:"theft"|"burglary",watcher:string,detail:string,caught=false)=>{
    const masked=law.masked&&!!bag["面具"]&&!caught;
    const opened=openCase(law,{crime,round,masked,...(masked?{identityConfirmed:false,suspectAlias:"蒙面夜贼"}:{}),location:view.place.replace(/ · 门前$/,""),evidence:[{kind:"witness",weight:masked?1:3,witnessName:watcher,text:watcher+"目睹"+(masked?"蒙面人":me)+detail}],note:view.place});
    const state=caught?setCaseStatus(opened.state,opened.case.id,"custody",round):opened.state;
    patch.justice=state;
    patch.worldMarks=buildWantedMarks(ext.worldMarks,state,me,round,econ.wallet.currency);
    if(caught){v.venue="justice";v.room="cell";v.zone="";v.night.access="";v.night.scene=null}
  };
  const risk=(key:string,bad:boolean,crime:"theft"|"burglary")=>{
    const n=v.night;
    if(n.attempts.length>=4)throw Error("今夜出手太多，沿街已有防备。");
    n.attempts.push(key);
    n.noise=Math.min(12,n.noise+(bad?die<=4?4:2:die>=17?0:1));
    if(!guards.length||!isDeepNight(clock.period)||!bad&&n.noise<4)return;
    const patrol=guards[(clock.day+key.length)%guards.length];
    if(n.noise>=3||law.bounty>0||die<=6){
      n.patrol=patrol;n.suspected=crime;
      msg+=" · "+patrol+"循声赶来，横刀拦住去路。";
    }else msg+=" · 巷口传来梆子声，再响一次就会招来巡夜人。";
  };
  if(op==="roomAction"){
    msg=roomStep(view,body,me,roomReply);
  }else if(op==="buyPaper"||op==="buyInkstone"){
    if(v.venue!=="merchant-street"||v.room!=="merchant"||view.entry.infiltrated||!view.choices.some(c=>c.id===op))
      throw Error("请到开门营业的商业街行商百货置办纸砚。");
    const sku=stationery[op];
    const changed=buyStationery(items,me,op,round);
    pay(-sku.price,"在行商百货买"+sku.name);
    patch.__writtenItems=changed;
    msg="掌柜包好一"+sku.unit+sku.name+"，你付了 "+sku.price+" "+econ.wallet.currency+"，收入行囊。";
  }else if(op==="manuscriptWrite"||op==="manuscriptGive"){
    if(op==="manuscriptWrite"&&(v.venue!=="courtyard"||!view.own))throw Error("请先接过房契，回自宅庭院的书案落笔。");
    if(view.palace?.hidden||view.entry.infiltrated)throw Error("身在暗处不便落笔或送礼。");
    const present=view.people.filter(n=>!view.sleeping.includes(n)&&!ext.deaths?.[n]);
    const written=manuscriptAct(items,me,sheets,present,body,round);
    patch.__writtenItems=written.items;patch.__reader=written.target;
    msg=written.msg;cost=1;
  }else if(op.startsWith("palace")){
    const out=palaceAct(v,ext,me,sheets,clock,body,die,round,items,view.entry);
    msg=out.msg;cost=out.cost;Object.assign(patch,out.patch);
    if(patch.__court?.money)pay(patch.__court.money,patch.__court.reason);
    if(patch.__paid)pay(-patch.__paid,"给内侍茶钱");delete patch.__paid;
    if(op==="palaceDebrief")pay(20,"御前复命，领巡禁赏银");
    if(op==="palaceVisit"&&body.food===true)pay(-3,"诏狱送饭");
    if(patch.justice)patch.worldMarks=buildWantedMarks(ext.worldMarks,patch.justice,me,round,econ.wallet.currency);
  }else if(op==="wearMask"){
    if(!view.watch.hasMask)throw Error("请先到黑市巷口买面具。");
    if(!law.masked && v.venue!=="blackmarket" && !view.entry.outside && !isDeepNight(clock.period))throw Error("请在黑市或夜路上戴面具。");
    const next:Rec={...ext,justice:law};
    changeMarketMask(next,sheets,me,me,law.masked?"remove":"wear",round);
    patch.justice=next.justice;
    if(next.rainAuction!==ext.rainAuction)patch.rainAuction=next.rainAuction;
    msg=next.justice.masked?"戴上面具，旧案目击记录不变。":"收起面具。";
  }else if(["giveUp","showPapers","runWatch"].includes(op)){
    const n=v.night,guard=n.patrol;
    if(!guard)throw Error("此刻无人盘问。");
    const crime=n.suspected==="theft"?"theft":"burglary";
    n.patrol="";n.suspected="";cost=1;
    if(op==="showPapers"&&n.noise<5&&!v.stolen.length&&!law.bounty){
      n.access="outside";msg=guard+"核过身份，记下衣着，责令离开。";
    }else if(op==="runWatch"&&die+view.entry.skill+view.entry.luck>=15+guards.length){
      criminal(crime,guard,"趁盘查脱逃");n.access="outside";msg=guard+"记下口供，卫所已贴出悬赏。";
    }else{
      criminal(crime,guard,"在"+view.place+"附近被查获",true);msg=guard+"将你押往巡守卫所候审。";
    }
    if(op==="runWatch"){n.lastRoll="骰点 "+die+" ＋ 身法与气运 "+(view.entry.skill+view.entry.luck)+" / 难度 "+(15+guards.length)+" · "+msg;msg=n.lastRoll}
  }else if(op==="leaveBloom"){
    if(!view.watch.flower.includes(target))throw Error("今夜不能留笺。");
    const text=str(body.text);
    if(!text)throw Error("花笺尚空。");
    v.night.slip=target;cost=1;
    const accepts=["spouse","lover"].includes(relation(me,target,ext))&&!view.sleeping.includes(target);
    msg=target+"窗前留花笺「"+text.slice(0,60)+"」。"+(accepts?"对方点头相邀，可以叙谈。":"未得应允，已退到门外。");
    v.night.access=accepts?"invited":"outside";personNote(v.city,target,clock.day,msg);
  }else if(op==="watchAsk"){
    if(!view.watch.patrol.includes(target)&&(!target||target!==view.watch.wanderer))throw Error("人已经走远。");
    if(v.night.seen.includes("问路/"+clock.day+"/"+target))throw Error("这人已经说过了。");
    v.night.seen.push("问路/"+clock.day+"/"+target);
    msg=target+(view.watch.patrol.includes(target)?
      (v.hot?"握紧刀鞘。「听到响动就要盘问。近来留心些。」":"挑起灯。「出入带好路引，别在关门的铺子外逗留。」"):
      "指了指巷口。「"+(guards[0]||"值夜的")+"刚从那头过来，今晚"+(v.night.noise?"有人惊动了巡捕。":"街上还算清静。")+"」");
    v.night.clues.push(msg);cost=1;
  }else if(["recruit","settle","depart","moveOut"].includes(op)){
    if(!isCitizen(sheets[target])||v.night.scene||view.entry.outside)throw Error("先在现场见到对方")
    const draft:Rec={...ext,partyMembers:party}
    msg=companionAct(draft,me,sheets,{...view,round},op,target,str(body.room))
    patch.partyMembers=draft.partyMembers
    if(draft.courtyard)patch.courtyard=draft.courtyard
    if(op==="recruit"&&v.inn.people[target]){v.inn.people[target].date=0;v.inn.people[target].stay=0;v.inn.people[target].invite=0}
    personNote(v.city,target,clock.day,msg,0,true)
    cost=1
  }else if(["greet","support","mediate","introduce"].includes(op)){
    msg=cityAct(view,op,target,str(body.other));cost=1
  }else if(op==="streetMeet") {
    if(!view.street.guest||view.street.guest.name!==target) throw Error("过客已经离开")
    msg="结识了"+target+"，往后可从人物卡认出。"
  } else if (op==="streetSnatch") {
    if(!view.street.locals.some(p=>p.name===target&&p.weak)||v.stolen.length>=50)
      throw Error("此处没有可抢的钱袋")
    v.street.done.push(target)
    cost=1
    // 复用夜访失物账、城镇背包和巡街处归还流程，同一钱袋只能在一处。
    const owner="客房/"+target
    const snatchKey="snatch/"+target;
    if(v.night.attempts.includes(snatchKey))throw Error("此人已起了戒心。");
    const success=checkDoor(view.entry.skill,0,15+Math.min(6,v.hot),die,view.entry.luck);
    if(!success){
      v.hot+=2
      msg=target+"呼救，抢夺失败。警觉 +2"
    }else{
      v.hot++
      v.stolen.push(owner)
      item(lootName(owner),1)
      msg="夺走"+lootName(owner)+"，可到巡街处归还。警觉 +1"
    }
    v.street.news=msg
    personNote(v.city,target,clock.day,msg,-3,true)
    const victim=v.city.people[target]
    if(victim){
      victim.wrong={day:clock.day,note:msg}
      victim.needs.risk=85
      if(v.inn.people[target])remember(v.inn,target,clock.day,msg,-3)
    }
    msg="骰点 "+die+" · "+msg;v.night.lastRoll=msg;risk(snatchKey,!success,"theft");
  } else if (op.startsWith("street")) {
    const out=streetAct(view.street,op,target,me,party,sheets,"","",roll)
    if(out.reward)pay(out.reward,out.msg)
    if(op==="streetPay")pay(-2,target+"拦路索财")
    v.street=out.state
    patch.partyMembers=out.team
    msg=out.msg
    cost=1
  } else if (innOps.has(op)) {
    ({ msg, cost } = innAct(view, op, target, pay, roll));
  } else if (op === "bankPut" || op === "bankTake") {
    // 柜房一屏面板直办：存/取/开定期；服务端重新验金额与现存银
    if (v.venue !== "inn" || v.room !== "coffer")
      throw Error("请到栖云酒楼一楼柜房办理");
    if (view.closed) throw Error("柜房已落闩，白日再来");
    if (view.entry.outside || view.entry.infiltrated)
      throw Error("要进到柜房里才办得成");
    // 柜房连着办几笔不算行动：存取是同一桩事，不占 3 次行动里的次数
    cost = 0;
    if (op === "bankPut") {
      const termRaw = Number(body.term);
      const term = termRaw === 3 || termRaw === 7 ? (termRaw as BankTermDays) : 0;
      const want = Number(body.amount);
      if (!Number.isFinite(want) || Math.floor(want) < 1)
        throw Error("先填要存的数目");
      if (Math.floor(want) > econ.wallet.amount)
        throw Error("钱袋不足，只有 " + econ.wallet.amount + " " + econ.wallet.currency);
      const amount = clampAmount(want, econ.wallet.amount);
      if (term) {
        const opened = openTerm(vault, amount, term, clock.day);
        pay(-amount, "存入定期 " + term + " 日");
        vault = opened.vault;
        msg =
          "存入定期 " +
          amount +
          " 灵石，锁 " +
          term +
          " 日；到期息 " +
          termInterest(amount, term) +
          " 灵石，" +
          formatCalendarDay(opened.term.dueDay) +
          " 转入活期。";
      } else {
        if (amount < BANK_MIN_DEMAND)
          throw Error("活期最少存 " + BANK_MIN_DEMAND + " 灵石");
        pay(-amount, "存入活期");
        vault = depositDemand(vault, amount);
        msg = "存入活期 " + amount + " 灵石，随时可取；每日子时结息。";
      }
      vaultDirty = true;
    } else {
      const id = str(body.id || body.target);
      if (id) {
        const closedTerm = closeTerm(vault, id, clock.day);
        pay(closedTerm.payout, "定期支取");
        vault = closedTerm.vault;
        msg = closedTerm.matured
          ? "定期 " +
            closedTerm.term.amount +
            " 灵石到期支取，本息 " +
            closedTerm.payout +
            "（息 " +
            closedTerm.interest +
            "）。"
          : "定期未到期支取，本金 " +
            closedTerm.term.amount +
            " + 活期息 " +
            closedTerm.interest +
            " = " +
            closedTerm.payout +
            " 灵石。";
      } else {
        if (vault.demand < 1) throw Error("活期账上没有可取的灵石");
        const want = Number(body.amount);
        if (!Number.isFinite(want) || Math.floor(want) < 1)
          throw Error("先填要取的数目");
        if (Math.floor(want) > vault.demand)
          throw Error("活期只有 " + vault.demand + " 灵石");
        const amount = clampAmount(want, vault.demand);
        pay(amount, "活期取款");
        vault = withdrawDemand(vault, amount);
        msg = "从活期取出 " + amount + " 灵石。";
      }
      vaultDirty = true;
    }
  } else if (op === "enter") {
    const next = visitState({
      venue: body.venue,
      room: body.room,
      zone: body.zone,
    });
    if (
      next.venue !== body.venue ||
      next.room !== (body.room || "") ||
      next.zone !== (body.zone || "")
    )
      throw Error("这里没有这道门");
    if(next.venue==="brothel"){
      const look=maskAt(next.room||"hall",view.watch.masked);
      if(look.blocked)throw Error(look.warning);
    }
    if(v.venue==="palace"&&(next.venue!=="palace"||!next.room))departPalace(v);
    if(next.venue==="palace"&&warrantKey(ext.justice)){
      patch.justice=arraign(v,ext,me,round,clock.day);
      patch.worldMarks=buildWantedMarks(ext.worldMarks,patch.justice,me,round,econ.wallet.currency);
      next.venue="justice";next.room="court";next.zone="";msg=v.last;
    }
    if(next.venue==="palace"){
      const access=checkPalace(v,ext,me,sheets,items);
      if(next.room&&!v.palace.allowed.includes(next.room))throw Error("宫门尚未放行，请先核验这处的通行资格。");
      if(!next.room&&v.venue!=="palace"&&v.palace.allowed.includes("court"))next.room=access.inner?"garden":"court";
    }
    if (next.venue === "courtyard" && next.room && !view.own)
      throw Error("请先接过房契");
    const movingInside = next.venue === v.venue && next.room === v.room;
    const projected = visitView(
      {
        ...ext,
        townVisit: {
          ...v,
          venue: next.venue,
          room: next.room,
          zone: "",
          night: { ...v.night, access: "" },
        },
      },
      me,
      sheets,items,
    );
    const singleBuilding = [
      "workshop",
      "arena",
      "brothel",
      "erotic-shop",
    ].includes(next.venue);
    const internalBuilding =
      singleBuilding && next.venue === v.venue && view.entry.infiltrated;
    // 委托可导航到闭店门外；室内去向与交易仍受 entry.outside 限制。
    const internalManor =
      v.venue === "manor" && next.venue === "manor" && !view.entry.outside;
    if (
      next.venue === "manor" &&
      next.room &&
      !internalManor &&
      !projected.entry.mine
    )
      throw Error("请先在宅门外拜访或潜入");
    if (
      next.zone &&
      ((movingInside && view.entry.outside) ||
        (projected.entry.outside && !(movingInside && view.entry.infiltrated)))
    )
      throw Error("门已落锁，无法直达室内");
    if (!movingInside && !internalManor && !internalBuilding)
      v.night.access = "";
    if (!movingInside || v.night.scene?.seed==="cityTalk") {
      v.night.scene = null;
      v.night.lastRoll = "";
    }
    if (next.venue === "manor" && !next.room && v.room) v.night.access = "";
    if (
      next.venue === "homes" &&
      v.venue !== "homes" &&
      !v.night.seen.includes("初访民居")
    ) {
      v.night.skin = roll < 0.5 ? 0 : 1;
      v.night.seen.push("初访民居");
    }
    Object.assign(v, { venue: next.venue, room: next.room || (next.venue==="justice"?"duty":""), zone: next.zone });
  } else if (op === "endScene") {
    msg = v.night.scene?.seed==="cityTalk"?"暂别对方，交谈已记入人物生涯。":"你收回目光，仍在原处。已得到的线索留在见闻中。";
    v.night.scene = null;
  } else if (op === "withdraw") {
    if (!view.entry.infiltrated && !view.entry.privateDoor)
      throw Error("已在门外");
    v.night.access = "outside";
    v.night.scene = null;
    v.zone = "";
    if (
      ["workshop", "arena", "brothel", "erotic-shop", "manor"].includes(v.venue)
    )
      v.room = "";
    msg = "已退到门外";
  } else if (op === "cross") {
    if (!view.entry.outside || view.entry.gate || view.closed)
      throw Error("门没有开");
    v.night.access = "";
    v.night.scene = null;
    msg = "已跨过门槛";
  } else if (op === "sneak" || op === "sneakKit") {
    const test = nightRoll(view.entry, op === "sneakKit", roll, bag);
    if (op === "sneakKit") v.night.kit--;
    cost = 1;
    if(test.ok)v.night.practice = Math.min(6, v.night.practice + 1);
    v.night.lastRoll = test.line;
    msg = test.line;
    if (test.ok) {
      v.night.access = "inside";
      v.night.scene = null;
      msg += " · 可以查看屋内了";
    } else {
      v.hot = Math.min(20, v.hot + 2);
      v.night.access = "outside";
      v.alarm.push(view.place);
      msg += " · 警觉 +2，仍在门外";
    }
    risk(view.entry.doorKey,!test.ok,"burglary");
  } else if (op === "buyKit") {
    if (
      v.venue !== "inn" ||
      view.entry.outside ||
      (!!v.room && v.room !== "lobby") ||
      v.night.kit >= 5
    )
      throw Error("请在酒馆大堂购买，最多五份");
    msg = "购得夜行囊";
    pay(-12, msg);
    v.night.kit++;
    cost = 1;
  } else if (op === "rent") {
    if (v.venue !== "inn" || !innRooms.includes(v.room) || !view.entry.outside)
      throw Error("请选择未租住的客房");
    msg = "包下客房至次日，掌柜领原客另住";
    pay(-30, msg);
    v.inn.rentals.push(v.room);
    v.night.rentDay = clock.day;
    v.night.rentRoom = v.room;
    v.night.scene = null;
    v.night.access = "";
  } else if (op === "sleepInn") {
    if (!view.entry.paid) throw Error("请先租房");
    cost = (PERIODS_PER_DAY - clock.period) * 3 - v.step;
    msg = "在栖云酒馆歇到天明";
    v.room = "lobby";
    v.night.scene = null;
    v.night.access = "";
  } else if (op === "findHome") {
    if (v.venue !== "homes") throw Error("请先到民居巷");
    v.room =
      homes.filter((id) => id !== v.room)[
        Math.floor(roll * (v.room ? 2 : 3))
      ] || "willow";
    v.night.access = "";
    v.night.scene = null;
    v.night.lastRoll = "";
    v.zone = "";
    msg = "寻到一户人家";
  } else if (op === "deedBuy" || op === "deedGift") {
    if (v.venue !== "manor") throw Error("请到宅邸办理交割");
    const deal = applyManorEstate(
      view.entry.estate,
      sheets,
      clock.day,
      op === "deedBuy"
        ? { op: "buy", me, balance: econ.wallet.amount }
        : { op: "gift", me, target },
    );
    if (!deal.ok) throw Error(deal.error || deal.message);
    v.estate = deal.state;
    msg = deal.message;
    if (deal.delta) pay(deal.delta, msg);
    v.night.access = "";
    v.night.scene = null;
    v.room = "";
  } else if (op === "dawn" || op === "night" || op === "wait") {
    v.night.scene = null;
    cost =
      op === "wait"
        ? 3 - v.step
        : ((op === "dawn" ? PERIODS_PER_DAY : PERIODS_PER_DAY - 1) - clock.period) * 3 - v.step;
    if (cost <= 0) throw Error("已是夜间");
    msg = "等候至下一时段";
  } else {
    const isNightCrimeOp = ["nightMask", "nightSteal", "nightSedate", "nightPluck", "nightRummage", "nightMark", "nightStealGuard"].includes(op);
    if(isNightCrimeOp && body.roomKey!==undefined && body.roomKey!==view.crime.roomKey) throw Error("房间已变化。");
    if(["nightSteal","nightSedate","nightPluck","nightRummage"].includes(op)){
      const person=target||view.crime.target?.name;
      if(!isDeepNight(clock.period)||view.entry.outside||!person||!view.crime.targets.some(p=>p.name===person))
        throw Error("目标已不在房间。");
    }
    const action = isNightCrimeOp
      ? null
      : view.choices.find((c) => c.id === op && (c.target || "") === target);
    if (!isNightCrimeOp && !action) throw Error("条件已经改变，请重新查看这里的行动");
    if (action) {
      cost = action.cost;
      msg = action.label;
    }
    switch (op) {
      case "helpNeighbor":
      case "receiveThanks": {
        const gift=neighborGifts[target]
        if(op==="helpNeighbor"){
          item(gift.give,-1)
          v.neighbors[target]={day:clock.day,paid:false}
          msg=target+"收下"+gift.give+"，说要"+gift.line+"。明日再来，有份回礼。"
        }else{
          item(gift.reward,1)
          v.neighbors[target]={day:clock.day,paid:true}
          msg=target+"还记得那份"+gift.give+"，把"+gift.reward+"交到你手里。"
        }
        personNote(v.city,target,clock.day,msg,op==="helpNeighbor"?1:0,true)
        break
      }
      case "delegate": {
        v.side = v.hot ? 2 : (v.serial + clock.day) % 2 ? 1 : 3;
        v.serial++;
        pay(4, msg);
        msg +=
          "，收下转托单。工钱 +4，得去" +
          ["", "巡街处", "黑市巷口", "青楼后巷"][v.side] +
          "查验。";
        break;
      }
      case "rejoin": {
        pay(3, msg);
        v.hot = Math.max(0, v.hot - 1);
        v.tokens.push("见闻·" + (action?.label || msg));
        v.side = 0;
        msg += "，已回商路。赏钱 +3";
        break;
      }
      case "relay": {
        const step = stops[v.serial % stops.length];
        v.serial++;
        pay(8, msg);
        msg = step[4] + "。工钱 +8，下一站：" + step[3];
        break;
      }
      case "inspect": {
        const mark = v.venue + "/" + v.room + "/" + v.zone;
        v.marks.push(mark);
        const clue = "见闻·" + (action?.label || msg);
        if (!v.tokens.includes(clue)) v.tokens.push(clue);
        msg += "，记下" + view.place + "的见闻。集齐三种可到集市交证。";
        break;
      }
      case "report": {
        const facts = v.tokens.filter((x) => x.startsWith("见闻·")).slice(0, 3);
        if (facts.length < 3) throw Error("需要三处不同见闻");
        v.tokens = v.tokens.filter((t) => !facts.includes(t));
        pay(15, msg);
        v.hot = Math.max(0, v.hot - 1);
        msg = "交证完毕，赏钱 +15";
        break;
      }
      case "copy":
        v.caseId = "copy";
        msg = "取得拓片，去周伯茶摊问印记来历。";
        break;
      case "letter":
        v.caseId = "letter";
        msg = "留信后一封回信送到东厢。";
        break;
      case "reply":
        v.caseId = "keys";
        msg = "收下库房钥匙，去行商百货买木料。";
        break;
      case "verify":
        v.caseId = "verified";
        pay(55, msg);
        msg = "追回 55 灵石，商队的托运单已交给你。";
        break;
      case "freight":
        v.caseId = "loaded";
        v.supply += 2;
        item("木料", 2);
        msg = "追回木料两份，可去工坊修屋。";
        break;
      case "wood":
        pay(-12, msg);
        v.supply++;
        item("木料", 1);
        break;
      case "fix":
        v.caseId = "fixed";
        v.supply--;
        item("木料", -1);
        msg = "屋顶修好了。西厢不再漏雨，可安静读书。";
        break;
      case "tea":
        if (!v.tokens.includes("见闻·旧主手札")) v.tokens.push("见闻·旧主手札");
        msg = "从旧主手札中读到街面的旧事。";
        break;
      case "wake":
        v.awake.push(target);
        msg = target + "醒来，可以交谈了。";
        break;
      case "walk": {
        const seen = roll < 0.45;
        msg =
          "与" +
          v.bond.join("、") +
          "游街，" +
          (seen
            ? "被茶客认出，明晨街上会有人提起。"
            : "借灯影穿过街角，到了茶摊。");
        if (seen) v.hot++;
        v.room = "tea";
        break;
      }
      case "quiet":
        v.venue = "courtyard";
        v.room = "main";
        v.zone = "";
        msg = "避开人群，两人回到正屋。";
        break;
      case "nightwalk": {
        const worn = sheets[me]?.attire?.worn || {};
        const exposed =
          sheets[me]?.attire?.nude === true ||
          (sheets[me]?.attire?.worn &&
            !Object.keys(worn).some((k) => worn[k]?.name));
        if (exposed || roll < 0.25) {
          v.hot++;
          msg = "街口灯光明亮，有人记下了你的衣着。警觉 +1";
        } else msg = "沿着河边走过，巡夜人没有留意。";
        break;
      }
      case "date":
        v.venue = "market";
        v.room = "";
        v.zone = "";
        v.bond = [target];
        msg = "与" + target + "一同走到街上。";
        break;
      case "private":
        msg = "待询问" + target + "的意愿，尚未发生其他行动。";
        break;
      case "deposit":
        pay(-20, msg);
        v.deposit += 20;
        break;
      case "withdraw":
        pay(20, msg);
        v.deposit -= 20;
        break;
      case "pledge":
        pay(-20, msg);
        v.escrow = 20;
        v.job = "pending";
        msg = "20 灵石已托管，去行商百货验货。";
        break;
      case "refund":
      case "redeem":
        pay(v.escrow + (op === "redeem" ? 6 : 0), msg);
        v.escrow = 0;
        v.job = "";
        break;
      case "check":
        v.job = "checked";
        msg = "取得验货单，回栖云酒楼柜房结款。";
        break;
      case "offer":
        v.quote = 24;
        msg = "柳姨报价 24 灵石，本时段有效，未付款。";
        break;
      case "cancel":
        v.quote = 0;
        break;
      case "buy":
        pay(-24, msg);
        item("铜扣", 1);
        v.quote = 0;
        v.tokens.push("铜扣");
        break;
      case "try":
        v.tokens.push("试戴过");
        msg = "铜扣略松，可去缝阁调整。";
        break;
      case "fit":
        item("铜扣", -1);
        item("合身铜扣", 1);
        v.tokens.push("合身铜扣");
        break;
      case "nightMask": {
        const curJ = normalizeJustice(patch.justice || ext.justice);
        const wantMask = body.masked !== undefined ? Boolean(body.masked) : !curJ.masked;
        if (wantMask && !view.watch.hasMask) throw Error("行囊里没有面具，先去黑市巷口购置。");
        patch.justice = setMask(curJ, wantMask, round);
        patch.worldMarks = buildWantedMarks(ext.worldMarks, patch.justice, me, round, econ.wallet.currency);
        msg = wantMask ? "覆上面具，夜行中陌生人难辨真容。" : "摘下面具，恢复本来面目。";
        break;
      }
      case "nightSteal": {
        if (!view.entry.infiltrated && !view.entry.privateDoor) throw Error("须先潜入室内方可摸索行窃。");
        const whoName = target || view.crime?.target?.name || view.entry.guest.name;
        if (!whoName) throw Error("此处并无可下手的目标。");
        const actKey = `steal:${roomCode(v)}:${clock.day}`;
        if ((v.night.acted || []).includes(actKey)) throw Error("这间屋子今夜已翻摸过，别再逗留以免惊动邻里。");
        const prof = nightTargetProfile(whoName, sheets[whoName]?.title || view.entry.guest.role, sheets[whoName]);
        const isSedated = (v.night.sedated || []).includes(whoName);
        const awake = !view.sleeping.includes(whoName) && !isSedated;
        const curJ = normalizeJustice(patch.justice || ext.justice);
        const res = rollNightSteal({
          skill: view.entry.skill, luck: view.entry.luck, noise: v.night.noise,
          bag, awake, sedated: isSedated, masked: curJ.masked, die, target: prof,
        });
        v.night.noise = Math.min(12, v.night.noise + res.noiseDelta);
        v.night.acted = [...(v.night.acted || []), actKey].slice(-24);
        v.night.lastRoll = res.line;
        msg = res.line;
        cost = 1;
        let rm = normalizeRumorMill(patch.rumorMill || ext.rumorMill);
        if (res.ok && res.item) {
          item(res.item.name, 1);
          if (res.money) pay(res.money, `夜窃${whoName}`);
          (patch as Rec).__stolenItem = { name: res.item.name, desc: res.item.desc, owner: res.item.owner, qty: 1 };
          const rum = recordCrimeRumor(rm, {
            alias: curJ.masked ? "蒙面夜贼" : me,
            crimeLabel: "夜窃失物",
            place: view.place,
            detail: `${whoName}房中失窃了「${res.item.name}」`,
            linkedToPlayer: !curJ.masked,
            day: clock.day,
            heatGain: 14,
          });
          patch.rumorMill = rum.mill;
        } else {
          const isAcq = Boolean(sheets[whoName]?.relationState?.history?.length || v.inn.people[whoName]?.trust);
          const exp = rollMaskExposure({ masked: curJ.masked, isAcquaintance: isAcq, criticalFail: res.criticalFail, die: die20((roll * 7.13) % 1) });
          v.awake = Array.from(new Set([...v.awake, whoName])).slice(-12);
          msg += ` · ${exp.line}`;
          let nextJ = curJ;
          if (exp.maskRipped) nextJ = setMask(nextJ, false, round);
          const opened = openCase(nextJ, {
            crime: "theft", round, masked: curJ.masked && !exp.exposed,
            suspectAlias: exp.exposed ? "" : "蒙面夜贼",
            identityConfirmed: exp.exposed,
            location: view.place,
            note: exp.exposed ? `${whoName}当场认出行窃者` : `蒙面贼在${view.place}行窃惊动${whoName}`,
            evidence: [{ kind: "witness", text: `${whoName}目击失窃动静`, weight: exp.exposed ? 3 : 2, witnessName: sheets[whoName] ? whoName : undefined }],
          });
          nextJ = opened.state;
          if (curJ.masked && exp.exposed) {
            nextJ = unmaskCases(nextJ, "蒙面夜贼", `${whoName}识破真容`, round).state;
            rm = exposeRumorAlias(rm, "蒙面夜贼", me, clock.day);
          }
          patch.justice = nextJ;
          patch.worldMarks = buildWantedMarks(ext.worldMarks, nextJ, me, round, econ.wallet.currency);
          const rum = recordCrimeRumor(rm, {
            alias: exp.exposed ? me : "蒙面夜贼",
            crimeLabel: "行窃败露",
            place: view.place,
            detail: `${whoName}房中惊觉贼人`,
            linkedToPlayer: exp.exposed,
            day: clock.day,
            heatGain: 16,
          });
          patch.rumorMill = rum.mill;
        }
        break;
      }
      case "nightSedate": {
        if (!view.entry.infiltrated && !view.entry.privateDoor) throw Error("须先潜入室内方可使用迷香。");
        const whoName = target || view.crime?.target?.name || view.entry.guest.name;
        if (!whoName) throw Error("此处并无目标。");
        const prof = nightTargetProfile(whoName, sheets[whoName]?.title || view.entry.guest.role, sheets[whoName]);
        const res = rollNightSedate({ skill: view.entry.skill, luck: view.entry.luck, bag, die, target: prof });
        item(res.consumeItem, -1);
        v.night.noise = Math.min(12, v.night.noise + res.noiseDelta);
        v.night.lastRoll = res.line;
        msg = res.line;
        cost = 1;
        if (res.ok) {
          v.night.sedated = Array.from(new Set([...(v.night.sedated || []), whoName])).slice(-12);
          v.awake = v.awake.filter((n) => n !== whoName);
        } else {
          v.awake = Array.from(new Set([...v.awake, whoName])).slice(-12);
        }
        break;
      }
      case "nightPluck": {
        if (!view.entry.infiltrated && !view.entry.privateDoor) throw Error("须先潜入室内方可近身试探。");
        const whoName = target || view.crime?.target?.name || view.entry.guest.name;
        if (!whoName) throw Error("此处并无对象。");
        const actKey = `pluck:${roomCode(v)}:${clock.day}`;
        if ((v.night.acted || []).includes(actKey)) throw Error("今夜已在这间屋里走过一遭，天亮前先避风头。");
        const prof = nightTargetProfile(whoName, sheets[whoName]?.title || view.entry.guest.role, sheets[whoName]);
        const isSedated = (v.night.sedated || []).includes(whoName);
        const mode: "tease" | "bold" = body.mode === "bold" ? "bold" : "tease";
        const curJ = normalizeJustice(patch.justice || ext.justice);
        const axes = sheets[whoName]?.relationState?.axes || {};
        const res = rollNightPluck({
          mode, skill: view.entry.skill, luck: view.entry.luck, noise: v.night.noise,
          sedated: isSedated, masked: curJ.masked,
          affection: Number(axes.affection) || 0, desire: Number(axes.desire) || 0,
          die, target: prof,
        });
        v.night.noise = Math.min(12, v.night.noise + res.noiseDelta);
        v.night.acted = [...(v.night.acted || []), actKey].slice(-24);
        v.night.lastRoll = res.line;
        msg = res.line;
        cost = 1;
        let rm = normalizeRumorMill(patch.rumorMill || ext.rumorMill);
        if (res.relationDelta) {
          (patch as Rec).__relationShift = { target: whoName, delta: res.relationDelta, note: res.outcome === "romance" ? `夜访${view.place}，暗中生出情愫` : `夜半${view.place}遭潜近惊扰` };
        }
        if (res.outcome === "stealth_success" || res.outcome === "romance") {
          if (res.keepsake) {
            item(res.keepsake, 1);
            (patch as Rec).__stolenItem = { name: res.keepsake, desc: `${whoName}的贴身之物`, owner: whoName, stolen: res.outcome !== "romance" };
          }
          if (res.rumorAlias) {
            const alias = curJ.masked ? res.rumorAlias : me;
            const rum = recordCrimeRumor(rm, {
              alias,
              crimeLabel: "夜扰闺阁",
              place: view.place,
              detail: `${whoName}房中遗失「${res.keepsake}」，疑有${alias}潜入`,
              linkedToPlayer: !curJ.masked,
              day: clock.day,
              heatGain: mode === "bold" ? 26 : 18,
            });
            patch.rumorMill = rum.mill;
          }
          if (res.willReport && res.outcome === "stealth_success") {
            const opened = openCase(curJ, {
              crime: "stalking", round, masked: curJ.masked,
              suspectAlias: curJ.masked ? "采花大盗" : "",
              identityConfirmed: !curJ.masked,
              location: view.place,
              note: `${whoName}察觉夜半被人潜近并遗失信物`,
              evidence: [{ kind: "witness", text: `${whoName}次日报称夜遇采花贼`, weight: 2, witnessName: sheets[whoName] ? whoName : undefined }],
            });
            patch.justice = opened.state;
            patch.worldMarks = buildWantedMarks(ext.worldMarks, opened.state, me, round, econ.wallet.currency);
          }
        } else {
          const isAcq = Boolean(sheets[whoName]?.relationState?.history?.length || v.inn.people[whoName]?.trust);
          const exp = rollMaskExposure({ masked: curJ.masked, isAcquaintance: isAcq, criticalFail: res.criticalFail, die: die20((roll * 5.37) % 1) });
          v.awake = Array.from(new Set([...v.awake, whoName])).slice(-12);
          msg += ` · ${exp.line}`;
          let nextJ = curJ;
          if (exp.maskRipped) nextJ = setMask(nextJ, false, round);
          const opened = openCase(nextJ, {
            crime: "stalking", round, masked: curJ.masked && !exp.exposed,
            suspectAlias: exp.exposed ? "" : "采花大盗",
            identityConfirmed: exp.exposed,
            location: view.place,
            note: exp.exposed ? `${whoName}当场指认${me}夜闯采花` : `${whoName}遇袭呼救，只见蒙面采花贼逃离`,
            evidence: [{ kind: "witness", text: `${whoName}惊醒呼救`, weight: exp.exposed ? 3 : 2, witnessName: sheets[whoName] ? whoName : undefined }],
          });
          nextJ = opened.state;
          if (curJ.masked && exp.exposed) {
            nextJ = unmaskCases(nextJ, "采花大盗", `${whoName}当场认出面容`, round).state;
            rm = exposeRumorAlias(rm, "采花大盗", me, clock.day);
          }
          patch.justice = nextJ;
          patch.worldMarks = buildWantedMarks(ext.worldMarks, nextJ, me, round, econ.wallet.currency);
          const rum = recordCrimeRumor(rm, {
            alias: exp.exposed ? me : "采花大盗",
            crimeLabel: "夜闯被撞破",
            place: view.place,
            detail: `${whoName}在${view.place}惊呼抓贼`,
            linkedToPlayer: exp.exposed,
            day: clock.day,
            heatGain: 28,
          });
          patch.rumorMill = rum.mill;
        }
        break;
      }
      case "nightRummage": {
        if (!view.entry.infiltrated && !view.entry.privateDoor) throw Error("须先潜入室内方可翻查私密物事。");
        const whoName = target || view.crime?.target?.name || view.entry.guest.name || "屋主";
        const prof = nightTargetProfile(whoName, sheets[whoName]?.title || "", sheets[whoName]);
        const res = rollNightRummage({ skill: view.entry.skill, luck: view.entry.luck, noise: v.night.noise, die, target: prof, place: view.place });
        v.night.noise = Math.min(12, v.night.noise + res.noiseDelta);
        v.night.lastRoll = res.line;
        msg = res.line;
        cost = 1;
        if (res.ok) {
          item(res.item, 1);
          v.night.clues = [...v.night.clues, res.clue].slice(-32);
        }
        break;
      }
      case "nightStealGuard": {
        if (!view.sleepScene?.canStealGuardKey) throw Error("门口守卫此刻并未打盹，或你已拿到门房钥匙。");
        const guard = view.sleepScene.actors[0];
        const res = rollStealGuardKey({
          skill: view.entry.skill,
          luck: view.entry.luck,
          noise: v.night.noise,
          die,
          guardName: guard.name,
        });
        v.night.noise = Math.min(12, v.night.noise + res.noiseDelta);
        v.night.lastRoll = res.line;
        msg = res.line;
        cost = 1;
        if (res.ok) {
          item("门房钥匙", 1);
        } else {
          v.awake = Array.from(new Set([...v.awake, guard.name])).slice(-12);
          v.night.patrol = guard.name;
          v.hot = Math.min(20, v.hot + 2);
        }
        break;
      }
      case "nightMark": {
        if (!view.entry.infiltrated && !view.entry.privateDoor) throw Error("须先潜入室内方可留字。");
        const mk = createNightMark({
          alias: str(body.alias) || (view.watch.masked ? "采花大盗" : me),
          message: str(body.message),
          place: view.place,
          day: clock.day,
        });
        v.night.clues = [...v.night.clues, mk.clue].slice(-32);
        const rm = normalizeRumorMill(patch.rumorMill || ext.rumorMill);
        const rum = recordCrimeRumor(rm, {
          alias: mk.alias,
          crimeLabel: "现身留字挑衅",
          place: view.place,
          detail: mk.note,
          linkedToPlayer: mk.alias === me && !view.watch.masked,
          day: clock.day,
          heatGain: 28,
        });
        patch.rumorMill = rum.mill;
        msg = `在现场留下「${mk.alias}」字条，传闻热度升至 ${rum.topic.heat}。`;
        cost = 0;
        break;
      }
      case "steal": {
        const guest = v.venue === "courtyard" || view.entry.privateDoor;
        const owner = (guest ? "客房/" : "店/") + target;
        const key="theft/"+owner;
        const dc=Math.min(23,(guest?14:16)+v.hot+(v.alarm.includes(owner)?3:0));
        if(v.night.attempts.includes(key))throw Error("同一处今日只能下手一次。");
        const bonus=view.entry.luck+(bag["撬锁工具"]>0&&!guest?2:0);
        const ok=checkDoor(view.entry.skill,0,dc,die,bonus);
        if (!ok) {
          if (guest) v.awake.push(target);
          v.hot += 2;
          v.alarm.push(owner);
          msg =
            (guest ? target + "惊醒了" : "巡夜人发现了动静") +
            "，空手而回。警觉 +2";
        } else {
          v.stolen.push(owner);
          v.hot++;
          item(lootName(owner), 1);
          msg = "取得" + lootName(owner) + "，失主会查找。警觉 +1";
        }
        v.night.lastRoll="骰点 "+die+" ＋ 技巧与行装 "+(view.entry.skill+bonus)+" / 难度 "+dc+" · "+msg;
        msg=v.night.lastRoll;
        risk(key,!ok,"theft");
        break;
      }
      case "return":
      case "surrender": {
        const returned = v.stolen.filter(
          (x) => op === "surrender" || x === "客房/" + target,
        );
        for (const key of returned) item(lootName(key), -1);
        v.stolen = v.stolen.filter((k) => !returned.includes(k));
        v.hot = op === "surrender" ? 0 : Math.max(0, v.hot - 1);
        msg = "失物已归还。";
        break;
      }
      default:{
        const offer=roomOffers(roomCode(v),bag,me,party,sheets).find(a=>a.id===op&&a.target===target)
        if(!offer||!view.site)throw Error("未知行动")
        msg=settleRoom(offer,roll,v,pay,item)
        const stamp=view.site.code+":"+offer.id
        if(roll>=offer.risk&&!v.practiced.includes(stamp))v.practiced.push(stamp)
        break
      }
    }
  }
  if (v.venue === "courtyard" || v.venue === "dungeon") v.bond = [];
  if (v.venue === "inn" && view.entry.type === "inn" && view.entry.guest.name) {
    const who = view.entry.guest.name;
    if (op === "steal" && v.awake.includes(who))
      remember(v.inn, who, clock.day, "当场发现你翻动钱袋", -3);
    if (op === "return") remember(v.inn, who, clock.day, "你归还了钱袋", 1);
    if ((op === "sneak" || op === "sneakKit") && v.night.access === "outside")
      remember(v.inn, who, clock.day, "听见有人在门外弄响了门闩，没看清是谁");
  }
  if(target&&["streetMeet","streetDate","streetFinish","streetJoin","streetQuit","streetPass","streetPay"].includes(op))personNote(v.city,target,clock.day,msg,["streetMeet","streetDate","streetFinish"].includes(op)?1:0)
  if(target&&innOps.has(op)&&v.inn.people[target]&&v.city.people[target]){
    personNote(v.city,target,clock.day,msg)
    v.city.people[target].trust=v.inn.people[target].trust
  }
  const next = visitTime(
    { ...ext, townVisit: v },
    cost,
    undefined,
    undefined,
    ["wait", "night", "dawn", "sleepInn"].includes(op),
  );
  // 每次入室与变更身份都重新核对邀请，以前的对话只作记忆。
  if (["enter","sneak","sneakKit","withdraw","nightMask","knock"].includes(op)
      || view.entry.outside !== (next.townVisit.night.access==="outside")
      || (op==="roomAction" && next.townVisit.roomHistory.at(-1)?.kind==="withdraw")) {
    next.townVisit.roomEntry=next.townVisit.revision;
  }
  if(!op.startsWith("street")) advanceStreet(view,next,me,party,sheets);
  next.townVisit.estate = nightView(
    next.townVisit,
    next.clock,
    me,
    sheets,
    false,
  ).estate;
  if (op === "enter"&&!patch.justice) {
    msg = "已到" + visitView({ ...ext, ...next }, me, sheets,items).place;
    if(v.venue==="brothel"){
      const warning=maskAt(v.room||"hall",wearingMarketMask(ext,sheets,me,me)).warning;
      if(warning)msg+=" · "+warning;
    }
  }
  else {
    if (["dawn", "night", "wait"].includes(op))
      msg = "等到" + formatCalendarClock(next.clock);
    next.townVisit.trail = [
      ...v.trail,
      formatCalendarClock(clock) +
        " · " +
        view.place +
        " · " +
        msg,
    ].slice(-24);
  }
  if(ext.justice && next.clock.day!==clock.day){
    const update=patch.justice||law;
    tickPrison(update,next.clock.day);
    patch.justice=update;
  }
  if (next.clock.day !== clock.day) {
    const rmCur = normalizeRumorMill(patch.rumorMill || ext.rumorMill);
    if (rmCur.topics.length) {
      patch.rumorMill = tickRumorMill(rmCur, { day: next.clock.day, sheets, me });
    }
    next.townVisit.night.sedated = [];
    next.townVisit.night.acted = [];
  }
  if (vaultDirty) patch.bankVault = vault;
  if (settleNote) msg = msg ? msg + " · " + settleNote : settleNote;
  // 宫中私人往来走知情人事件。全城共读的行程不记银封与私语。
  if(patch.__court||op==="roomAction")next.townVisit.trail=[...v.trail];
  next.townVisit.last = msg;
  cityHere(next.townVisit,next.clock,sheets,me,[...normalizeCourtyardState(patch.courtyard||ext.courtyard,sheets).rooms.flatMap(r=>r.residents),...(patch.partyMembers||party)],true);
  return { patch: { ...patch, ...next }, msg };
}
function lootName(key: string) {
  return key.startsWith("客房/")
    ? key.slice(3) + "的随身钱袋"
    : (SHOPS.find((s) => s.id === key.slice(2))?.name || "店铺") + "的封存货包";
}
export function visitPrompt(ext: Rec, me: string, sheets: Rec,target?:string,items:readonly unknown[]=[]) {
  const x = visitView(ext, me, sheets,items);
  return [
    "城镇当前事实优先于旧场景。地点：" + x.place,
    ...(x.palace?[palacePrompt(x.palace,x.v.palace,target),royalPrompt(sheets,x.v.room)]:[]),
    x.time,
    ...(x.site?[x.site.scene]:[]),
    ...x.people.filter(n=>x.v.neighbors[n]&&!x.v.neighbors[n].paid).map(n=>n+"欠一份回礼，须见面后领取。"),
    x.entry.infiltrated
      ? "已经潜入室内，避免惊动住户，不可正常交易"
      : x.entry.outside
        ? "尚在门外，不能隔门看见室内或默认潜入成功"
        : x.closed
          ? "已打烊，不能正常交易"
          : "可活动",
    ...(x.vault
      ? [
          x.vault.closed
            ? "柜房已落闩，存取要等白日。"
            : "柜房账目：活期 " +
              x.vault.demand +
              " 灵石；定期 " +
              x.vault.terms.length +
              " 张；今日可结息 +" +
              (x.vault.todayMills / 1000).toFixed(2) +
              "；金库现银约 " +
              x.vault.vaultCash +
              " 灵石（存取以服务端结算为准，不凭空增减）。",
        ]
      : []),
    innPrompt(x),
    cityPrompt(x),
    streetPrompt(x.street,target),
    buildRumorBoard(ext.rumorMill, x.people),
    ...(x.sleepScene?.active ? [x.sleepScene.atmosphere] : []),
    "面具状态：" + (x.watch.masked ? "已蒙面（陌生人看不清真容，禁止无据直接认定主角真名）" : "未蒙面"),
    "已知见闻：" + x.v.night.clues.slice(-4).join("；"),
    x.v.night.scene ? "刚才亲历：" + x.v.night.scene.text : "",
    "此地人物：" +
      (x.people.join("、") || "未见其他人") +
      "。熟睡：" +
      (x.sleeping.join("、") || "无"),
    "街面警觉 " +
      x.v.hot +
      "，待找回：" +
      (x.v.stolen.map(lootName).join("、") || "无"),
    "近况：" + x.v.trail.slice(-3).join("；"),
    x.clue,
    "按当前地点承接，不把上一处的人带进来。一次推演为一次短行动，不擅自跳时。已结算的交易、交付和物品不再重复发放。亲密邀约需双方成年、清醒并自愿，询问不代表同意。",
  ].join("\n");
}

// 只处理明确的本人移动，问路、引用、跟别人说“去某处”均不换景。
export function townDestination(input: string, raw: unknown) {
  const v = visitState(raw);
  const text = input
    .replace(
      /(?:我)?(?:没|不|别|并未|不要|不想|不打算|不愿)[^，。；！？]*/g,
      "",
    )
    .replace(/[“「『"][^”」』"]*[”」』"]/g, "")
    .trim();
  const verbs =
    /(?:我(?:们)?|^|[，。；、]\s*)(?:(?:悄悄|偷偷|沿街|径直|转身|慢慢|随即|再|先|决定|想要|要|便|直接|一路|向前|试着|继续|往前|小心地|向前走了几步|从[^，。]{1,12}?出来)[，、 ]*)*(?:走到|来到了?|走近|走向|前往|赶到|到达|去|回到|到了?|进入|走进|推门进|进了|走了几步到|移步到|潜入|停在|来到|站在|沿着?[^。；，]{1,12}?走到)(?:了)?\s*([^。！？?；，、]{1,28})/g;
  const aliases: [string, string, string, string?][] = [
    ["皇宫","palace",""],["宫门","palace",""],["承明门","palace",""],
    ...palaceDoors.flatMap(d=>[d.name,"皇宫"+d.name].map(k=>[k,"palace",d.id] as [string,string,string])),
    ["栖云酒楼", "inn", ""],
    ["酒楼", "inn", ""],
    ["钱庄", "inn", "coffer"],
    ["柜房", "inn", "coffer"],
    ["栖云酒馆", "inn", ""],
    ["裴宅", "manor", ""],
    ["客栈", "inn", ""],
    ["酒店", "inn", ""],
    ["酒馆", "inn", ""],
    ["府邸", "manor", ""],
    ["宅邸", "manor", ""],
    ["裴府", "manor", ""],
    ["裴家", "manor", ""],
    ["住宅", "homes", ""],
    ["民居", "homes", ""],
    ["大街", "merchant-street", ""],
    ["街上", "merchant-street", ""],
    ["街口", "market", ""],
    ["药铺", "merchant-street", "shop"],
    ["药店", "merchant-street", "shop"],
    ["茶摊", "market", "tea"],
    ["剑斋", "merchant-street", "sword"],
    ["布庄", "merchant-street", "cloth"],
    ["行商铺", "merchant-street", "merchant"],
  ];
  // 与点击共用门牌。先认完整路径，避免“巡守卫所公堂”只走到值房。
  for (const b of listDistrictBuildings()) {
    aliases.push([b.name, b.id, ""]);
    if (b.id==="manor") continue;
    for (const d of doorsFor(b.id)) {
      const short=d.name.split("·")[0].trim();
      const doorNames=new Set([d.name,short]);
      for(const door of doorNames){
        const full=b.name+door;
        aliases.push([full,b.id,d.id]);
        if(door.length>=2 && (v.venue===b.id || ["merchant-street","market","inn","homes"].includes(b.id)))
          aliases.push([door,b.id,d.id]);
      }
      if (!SHOPS.some(s=>s.id===d.id)) continue;
      for (const z of doorsFor(b.id,d.id)) {
        const parts=z.name.split("·").map(s=>s.trim());
        const shortZone=parts[0]===d.name ? parts[1] : parts[0];
        for(const title of new Set([z.name,shortZone].filter(Boolean))){
          aliases.push([b.name+d.name+title,b.id,d.id,z.id],[d.name+title,b.id,d.id,z.id]);
          if(v.venue===b.id&&v.room===d.id)aliases.push([title,b.id,d.id,z.id]);
        }
      }
    }
  }
  const compact=(s:string)=>s.replace(/[\s·的]/g,"");
  const routes=aliases.map(([k,venue,room,zone])=>({key:compact(k),venue,room,zone}))
    .filter(r=>r.key).sort((a,b)=>b.key.length-a.key.length);
  let result: {venue:string;room:string;zone?:string;outside:boolean}|undefined;
  for (const match of text.matchAll(verbs)) {
    const part = match[1];
    if (/怎么|附近吗|吗$|在哪|打听怎么去/.test(part)) continue;
    const local = part.replace(
      /^(?:那家|一家|那座|坊市的|商业街的?|大街上的?|街角的?|街边的?|一间|一家名叫)+(?=.{2})/,
      "",
    );
    const full=compact(part), short=compact(local);
    const hit=routes.find(r=>full.startsWith(r.key)) || routes.find(r=>short.startsWith(r.key));
    if (!hit) continue;
    const {venue,room,zone}=hit;
    const outside =
      (venue==="palace"||!!room ||
        ["inn", "workshop", "arena", "brothel", "erotic-shop"].includes(
          venue,
        )) &&
      /门口|门前|店前|门外|铺前|店外/.test(part);
    result = { venue, room, outside, ...(!outside && zone ? {zone}:{}) };
  }
  // 明确要求随机挑店时，先定门牌再开写，避免模型临时虚构一间无法互动的店。
  if (
    !result &&
    /(?:走到|来到|挑|找|选|去|走近|看看)(?:一家|一间|某个|某家|附近的|路边的|个|一处)[^。！？]{0,12}(?:店|铺)/.test(
      text,
    ) &&
    !/问路|打听|怎么|哪里|在哪|吗[？?]?$/.test(text)
  ) {
    const shops = doorsFor("merchant-street").filter((d) => d.id !== v.room);
    return {
      venue: "merchant-street",
      room: shops[Math.floor(Math.random() * shops.length)].id,
      outside: true,
    };
  }
  if (
    !result ||
    (v.venue === result.venue && v.room === result.room && v.zone === (result.zone||"") && !result.outside)
  )
    return;
  return result;
}

export function walkTo(ext: Rec, dest: ReturnType<typeof townDestination>,me="",sheets:Rec={},items:readonly unknown[]=[]) {
  if(!dest&&ext.townVisit?.venue!=="palace")return ext;
  const v = visitState(ext.townVisit);
  if(!dest){
    refreshPalace(v,normalizeClock(ext.clock).day,me);
    if(v.venue==="palace"&&warrantKey(ext.justice)){
      const justice=arraign(v,ext,me,Number(ext.round)||1,normalizeClock(ext.clock).day);
      return {...ext,justice,townVisit:v};
    }
    checkPalace(v,ext,me,sheets,items);
    return {...ext,townVisit:v};
  }
  if (v.night.patrol || (dest.venue!=="justice" && ext.justice?.cases?.some((c:Rec)=>["custody","trial"].includes(c.status)))) return ext;
  v.night.scene = null;
  refreshPalace(v,normalizeClock(ext.clock).day,me);
  if(v.venue==="palace"&&(dest.venue!=="palace"||!dest.room||dest.outside))departPalace(v);
  if(dest.venue==="palace"&&warrantKey(ext.justice)){
    const justice=arraign(v,ext,me,Number(ext.round)||1,normalizeClock(ext.clock).day);
    return {...ext,justice,townVisit:v};
  }
  if(dest.venue==="palace"){
    const access=checkPalace(v,ext,me,sheets,items);
    const entry=!dest.outside&&v.palace.allowed.includes("court")?(access.inner?"garden":"court"):"";
    if(dest.outside||!dest.room||!v.palace.allowed.includes(dest.room))
      dest={...dest,room:entry,outside:false};
  }
  v.night.access = dest.outside ? "outside" : "";
  v.night.lastRoll = "";
  v.last = "";
  v.venue = dest.venue;
  v.room = dest.room || (dest.venue==="justice"?"duty":"");
  const shut = isShut(v.room,normalizeClock(ext.clock).period);
  v.zone = dest.outside || shut ? "" : dest.zone || "";
  if (
    ["workshop", "arena", "brothel", "erotic-shop"].includes(v.venue) &&
    isShut(v.venue, normalizeClock(ext.clock).period)
  )
    v.room = "";
  if (v.venue === "courtyard" || v.venue === "dungeon") v.bond = [];
  return { ...ext, townVisit: v };
}

// 玩家只说沿街走时，接受正文中本人明确停步的门牌。提及店名、路人移动和备选动作都不算抵达。
export function narratedDoor(
  action: string,
  prose: string,
  raw: unknown,
  hero: string,
) {
  const walk = action.replace(/[“「『"][^”」』"]*[”」』"]/g, "");
  if (
    !/(走走|逛|漫步|散步|沿街走|转转|往前走|沿[^。]{0,10}街[^。]{0,5}走|随便走)/.test(
      walk,
    ) ||
    /别走|没走|不走|不想|不去|留在|原地|问路/.test(walk)
  )
    return;
  const body = prose.replace(/[“「『"][^”」』"]*[”」』"]/g, "");
  const lines = body.split(/[。！\n]/).reverse();
  for (const sentence of lines) {
    const s = hero ? sentence.replaceAll(hero, "你") : sentence;
    const m = s.match(
      /(?:^|[，；])\s*(?:你|我)(?:终于|缓缓|慢慢|不知不觉|恰好|已|已经|又|便|正好|最后|径直|也)*?(?:来到|走到|停在|站在|驻足在|停步在)(?:了)?([^，。；]{1,20}(?:门口|门前|店前|门外|铺前|店外))/,
    );
    if (!m) continue;
    const d = townDestination("我走到" + m[1], raw);
    if (d?.outside || d?.venue === "manor" || d?.venue==="palace") return d;
  }
}
