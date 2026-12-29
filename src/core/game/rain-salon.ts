import { defaultAttireFor, setSlotState, wearItem } from "./attire";
import { normalizeTrainingGender } from "./training-gender";
import { normalizeClock } from "./world-clock";
import type { RainState } from "./rain-house";
type Row = Record<string, any>;
const looks: Record<string, [number, string, string]> = {
  九娘: [36, "#402937", "烈焰绯袍"],
  小满: [20, "#412e27", "素色外袍"],
  云姑: [41, "#514650", "月白罗衫"],
  钱算子: [48, "#685c55", "玄青长袍"],
  白蘅: [25, "#29283f", "白狐裘"],
  柳眠: [24, "#683438", "月白罗衫"],
  谢折枝: [26, "#4a3532", "金丝云锦大氅"],
  铁牛: [32, "#232125", "玄青长袍"],
};
export function houseLook(name: string, gender: string) {
  const [age, hair, coat] = looks[name] || [];
  return {
    age,
    rainHair: hair,
    attire: wearItem(defaultAttireFor(normalizeTrainingGender(gender)), "outer", coat || "素色外袍"),
  };
}
function roll(key: string) {
  let n = 0;
  for (const ch of key) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return n;
}
export function guestLook(person: Row) {
  const v = roll(person.name + person.role);
  const hair = /染霜|白发|银发/.test(person.appearance)
    ? "#aaa4ab"
    : ["#2b2635", "#554132", "#462934", "#61382f", "#2d3643", "#47342b"][v % 6];
  const coat = (
    person.rain?.wealth ? ["金丝云锦大氅", "白狐裘", "烈焰绯袍"] : ["素色外袍", "月白罗衫", "玄青长袍"]
  )[(v >>> 5) % 3];
  return {
    rainHair: hair,
    attire: wearItem(defaultAttireFor(normalizeTrainingGender(person.gender)), "outer", coat),
  };
}
const touring = [
  [
    "沈听澜",
    "女",
    27,
    "邻城花魁",
    "琵琶",
    "旧渡春潮",
    "江楼停业后带着师妹巡演，正为重开乐坊攒钱。",
    "爽利，重诺",
    "绯衣乌发，左手戴着一只窄银镯。",
    150,
    true,
  ],
  [
    "崔砚舟",
    "男",
    29,
    "游方棋师",
    "棋",
    "灯下残局",
    "替棋社送来一卷残谱，想找到当年落款的人。",
    "沉静，好胜",
    "青衫长袖，指间常转着一枚白子。",
    75,
    false,
  ],
  [
    "宋绮云",
    "女",
    26,
    "客座舞师",
    "舞",
    "回风袖",
    "在南边戏班长大，正寻旧日同台的鼓师。",
    "活泼，爱打听旅事",
    "挽高髻，裙边点着细小铜铃。",
    85,
    false,
  ],
  [
    "温照影",
    "女",
    31,
    "书画名伎",
    "画",
    "汀洲小景",
    "沿河替人绘像，画匣里留着一幅没画完的家乡。",
    "慢热，守分寸",
    "素衫低髻，手背沾着几滴松烟。",
    95,
    true,
  ],
] as const;
const home = [
  { name: "柳眠", price: 60, art: "琴", work: "雨过西窗", only: false },
  { name: "谢折枝", price: 55, art: "茶", work: "松火分茶", only: false },
  { name: "白蘅", price: 180, art: "琴", work: "隔帘听雨", only: false },
];
export function bills(s: RainState) {
  const today = normalizeClock(s.ext.clock).day;
  const start = (roll(s.session) + today) % touring.length;
  const guests = [0, 1]
    .map((i) => {
      const [name, gender, age, role, art, work, background, personality, appearance, price, only] =
        touring[(start + i) % touring.length];
      const base = {
        name,
        gender,
        age,
        role,
        artOnly: only,
        background,
        personality,
        appearance,
        origin: "rain-tour",
        live: true,
        speech: personality,
        core: { want: "寻觅知音", fear: "失约", toward: "初见" },
        status: { location: "听雨楼·花阁", mood: "候场" },
      };
      return { name, price, art, work, only, card: { ...base, ...guestLook(base) } };
    })
    .filter((x) => !s.sheets[x.name] || s.sheets[x.name].origin === "rain-tour");
  return [...home.map((x) => ({ ...x, card: undefined })), ...guests];
}
export const crafts = {
  qin: ["琴", "抚琴", "一曲弹罢，客人用指节轻轻叩了两下案沿。", /琴|曲|乐|舞|赏/],
  qi: ["棋", "对弈", "对方收回要落的白子，重新端详起这盘棋。", /棋|博|胜|谋|试探/],
  shu: ["书", "题扇", "对方等墨干透，才把折扇小心合上。", /书|诗|字|墨|旧识/],
  hua: ["画", "写照", "对方接过小像，笑着指了指眉梢。", /画|妆|美|赞|陪伴/],
} as const;
export function craft(id: string) {
  return Object.hasOwn(crafts, id) ? crafts[id as keyof typeof crafts] : undefined;
}
export function allowedClose(a: Row, b: Row) {
  return [a, b].every((x) => Number.parseInt(x.age, 10) >= 18 && !x.minor && !x.isMinor);
}
export function closeness(seat: Row, axes: Row) {
  return Math.min(
    100,
    Math.max(0, Math.round((axes.affection || 0) * 0.3 + (axes.trust || 0) * 0.2 + seat.score * 0.5)),
  );
}
// 只借用席间副本试衣。离席、撤回意愿均恢复常服，不改背包或永久穿戴。
export function stageWear(sheet: Row, removed: boolean) {
  const a = sheet.attire ?? defaultAttireFor(normalizeTrainingGender(sheet.gender));
  if (!removed || !a.worn?.outer) return a;
  return setSlotState(a, "outer", "off");
}
export function artTurn(actor: Row, card: Row, seat: Row, id: string) {
  const skill = craft(id);
  if (!skill || !seat.host || seat.seen.includes("craft/" + id)) throw Error("本席不可重复献艺");
  const lv = Number(actor.rainCareer?.skills?.[id]?.lv) || 1;
  const matches = skill[3].test([card.rain?.want, card.rain?.preference, seat.nextWant, card.role].join(""));
  const gain = Math.min(24, (matches ? 12 : 4) + Math.min(12, (lv - 1) * 3));
  return { gain, reply: skill[2], kind: skill[1], matches };
}
