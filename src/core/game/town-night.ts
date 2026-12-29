import {checkDoor,stealthSkill} from "./justice-prison";
import { reconcileManorEstate, MANOR_PRICE } from "./manor-estate";

type Row = Record<string, any>;
const safe = (value: unknown, n = 100) =>
  typeof value === "string" ? value.trim().slice(0, n) : "";
const list = (v: unknown, n: number, len: number): string[] =>
  Array.isArray(v)
    ? v
        .map((x) => safe(x, len))
        .filter(Boolean)
        .slice(-n)
    : [];
export function nightState(value: unknown) {
  const x = (value || {}) as Row;
  const scene = x.scene;
  return {
    access: ["inside", "invited", "rent", "outside"].includes(x.access)
      ? String(x.access)
      : "",
    rentDay: Number(x.rentDay) || 0,
    rentRoom: safe(x.rentRoom),
    kit: Math.max(0, Math.min(5, Number(x.kit) || 0)),
    practice: Math.max(0, Math.min(6, Number(x.practice) || 0)),
    heatDay: Number(x.heatDay) || 0,
    attempts:list(x.attempts,24,95),
    noise: Math.max(0,Math.min(12,Number(x.noise)||0)),
    patrol: safe(x.patrol,30), suspected: safe(x.suspected,105),
    slip: safe(x.slip,36),
    skin: Math.max(0, Math.min(1, Math.floor(Number(x.skin) || 0))),
    clues: list(x.clues, 32, 140),
    seen: list(x.seen, 20, 120),
    sedated: list(x.sedated, 12, 30),
    acted: list(x.acted, 24, 60),
    lastRoll: safe(x.lastRoll, 175),
    scene:
      scene && safe(scene.text)
        ? {
            text: safe(scene.text, 1100),
            choices: list(scene.choices, 3, 55),
            title: safe(scene.title, 40),
            step: Math.max(1, Number(scene.step) || 1),
            guest: safe(scene.guest, 30),
            seed: safe(scene.seed),
            proposal: safe(scene.proposal,240),
            history: list(scene.history, 6, 550),
            clue: safe(scene.clue, 140),
          }
        : null,
  };
}

export const innRooms = ["plum", "bamboo", "rain"];
export const homes = ["willow", "bridge", "mill"];
export function targetType(venue: string, room: string) {
  if (venue === "manor") return "manor";
  if (venue === "inn" && innRooms.includes(room)) return "inn";
  if (venue === "homes" && homes.includes(room)) return "home";
  return "";
}
export function isNightDoor(venue: string, room: string, shut: boolean) {
  return (
    !!targetType(venue, room) ||
    (shut &&
      (!!room ||
        ["workshop", "brothel", "arena", "erotic-shop"].includes(venue)))
  );
}
export function household(
  venue: string,
  room: string,
  day: number,
  seed: number,
) {
  const guests = [
    ["江绣", "替故人送一封迟了十年的信的绣娘"],
    ["杜闻舟", "隐瞒落榜的说书人"],
    ["池鹭", "护镖失手的女镖师"],
    ["闻澜", "借宿查账的女掌柜"],
    ["桑行", "追查假印的旧捕快"],
    ["唐璧", "准备退婚的玉匠"],
  ];
  const hosts = [
    ["魏婶", "掌管柳巷几户房契的寡居房东"],
    ["温岭", "给衙门抄卷的账房"],
    ["花棠", "开磨坊的母亲"],
  ];
  const idx = innRooms.indexOf(room);
  const [name, role] =
    venue === "inn" && idx >= 0
      ? guests[(day + idx + seed) % guests.length]
      : venue === "homes" && homes.includes(room)
        ? hosts[homes.indexOf(room)]
        : ["罗掌柜", "酒馆掌柜，替长住客保守秘密"];
  return { name, role };
}
export function nightView(
  v: Row,
  clock: Row,
  me: string,
  sheets: Row,
  shut: boolean,
  rumorAlertBonus = 0,
) {
  const n = nightState(v.night);
  const estate = reconcileManorEstate(v.estate, sheets, clock.day);
  // 原主全家迁离后，由短租户暂住。租客不进入继承顺位。
  const lodgers =
    estate.status === "away"
      ? ["秦砚秋", "李蒲生"].filter(
          (n) =>
            !estate.residents.includes(n) &&
            !sheets[n]?.dead &&
            !sheets[n]?.relationState?.dead &&
            sheets[n]?.alive !== false &&
            (!sheets[n] || sheets[n].origin === "town-night"),
        )
      : [];
  const occupants = [...estate.present, ...lodgers];
  const type = targetType(v.venue, v.room);
  const mine = type === "manor" && estate.owner === me && !!estate.deed;
  const paid =
    type === "inn" &&
    ((n.rentDay === clock.day && n.rentRoom === v.room) ||
      !!v.inn?.rentals?.includes(v.room));
  const inside =
    n.access === "inside" || n.access === "invited" || paid || mine;
  const gate = isNightDoor(v.venue, v.room, shut);
  const outside = !inside && (gate || n.access === "outside");
  const guest = household(v.venue, v.room, clock.day, n.skin);
  const pc = sheets[me] || {};
  const stealth=stealthSkill(pc);
  const doorKey=v.venue+"/"+(type==="manor"?"gate":v.room);
  const attempts=n.heatDay===clock.day?n.attempts:[];
  const tries=attempts.filter(a=>a===doorKey).length;
  const luck = Math.max(
    0,
    Math.min(
      3,
      Math.floor(Number(pc.status?.luck ?? pc.luck ?? pc.气运 ?? 0) / 10) || 0,
    ),
  );
  const skill = stealth + Math.min(3, Math.floor(n.practice / 2));
  const dc = Math.min(
    23,
    (type === "manor" ? 18 : type === "inn" ? 14 : 15) +
      Math.min(6, v.hot || 0) +
      Math.min(4, v.inn?.wine || 0) +
      Math.max(0, Math.min(4, Math.floor(rumorAlertBonus || 0))),
  );
  return {
    n,
    estate,
    lodgers,
    occupants,
    type,
    gate,
    outside,
    mine,
    paid,
    guest,
    skill, doorKey, tries, remaining:Math.max(0,Math.min(2-tries,4-attempts.length)),
    luck,
    dc,
    price: MANOR_PRICE,
    access: outside
      ? "门外"
      : n.access === "inside"
        ? "潜入中"
        : mine
          ? "持契"
          : paid
            ? "已租住"
            : n.access === "invited"
              ? "应邀入内"
              : "开放",
    privateDoor: !!type,
    infiltrated: n.access === "inside" && gate,
    giftCandidates: Object.keys(sheets).filter(
      (x) =>
        x !== me &&
        !sheets[x]?.dead &&
        !sheets[x]?.relationState?.dead &&
        sheets[x]?.alive !== false,
    ),
  };
}

export function nightRoll(
  x: ReturnType<typeof nightView>,
  useKit: boolean,
  random: number,
  bag: Record<string, number> = {},
) {
  if (!x.outside || !x.gate) throw Error("这里不能潜入");
  if (useKit && !x.n.kit) throw Error("夜行囊用完了");
  const die = 1 + Math.floor(Math.min(0.999999, Math.max(0, random)) * 20);
  const kitBonus = useKit ? 4 : 0;
  // 撬锁工具 +2、夜路图 +1、门房钥匙 +4（偷自外门打盹守卫）
  const toolBonus =
    (bag["撬锁工具"] > 0 ? 2 : 0) + (bag["夜路图"] > 0 ? 1 : 0) + (bag["门房钥匙"] > 0 ? 4 : 0);
  const total = die + x.skill + x.luck + kitBonus + toolBonus;
  if(x.remaining===0)throw Error("今夜这把锁不能再试。");
  const picks=bag["撬锁工具"]>0?2:0;
  const ok=checkDoor(x.skill+picks,x.tries||0,x.dc,die,x.luck+kitBonus+toolBonus-picks);
  const gear = kitBonus + toolBonus;
  return {
    ok,
    die,
    total,
    line: `骰点 ${die} ＋ 身法 ${x.skill} ＋ 气运 ${x.luck} ＋ 道具 ${gear} ＝ ${total} / 难度 ${x.dc} · ${die === 20 && ok ? "大成功" : die === 1 ? "失手" : ok ? "潜入成功" : "惊动了人"}`,
  };
}
