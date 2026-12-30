"use client";
import { formatCalendarDay } from "@/core/game/world-clock";
import {ageMark} from "./role-age";
import { gameAudio } from "./game-audio";
import { RainLive, RainRooms, RainEdgeRail } from "./RainLive";
import { useEffect, useRef, useState } from "react";
import { BROTHEL_PEOPLE, BROTHEL_ZONES, isBrothelRoomId, type BrothelRoomId } from "@/core/game/brothel";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import type { RainIntent } from "./BrothelPanel";
import "./RainVenue.css";
import "./WordbuddyQinglou.css";
import "./RainCourt.css";
import { UpperFloor } from "./RainTower";
import type { TowerView } from "@/core/game/rain-tower";
import { SceneCastRail, type SceneCastMember } from "./SceneCastRail";

type Room = {
  art: string;
  day?: string;
  title: string;
  line: string;
  draft: string;
};
// 每间屋子的落点共用原来的交谈、推演和账本。这里不结算行动。
export const rainRooms: Record<BrothelRoomId, Room> = {
  hall: {
    art: "56",
    day: "33",
    title: "花厅",
    line: "茶刚斟上，柜前还留着一块空花牌。",
    draft: "我在柜边坐下，请九娘算一算新人的第一笔分成。",
  },
  chamber: {
    art: "hall",
    title: "雅间",
    line: "雨落窗沿，屏风那头的说话声忽然低了。",
    draft: "我把茶盏搁在窗边，听听屏风另一侧在说谁的名字。",
  },
  loft: {
    art: "52",
    title: "花阁",
    line: "三层帘后，一曲收在最后一个泛音上。",
    draft: "我隔帘哼出刚才那段曲子，问弹琴的人，这首曲子可有来历？",
  },
  yard: {
    art: "court",
    title: "教习院",
    line: "廊下摆着两张琴桌，靠里的一张空着。",
    draft: "我坐到空琴桌前，试弹了一段，请云姑指出哪一处最该改。",
  },
  bath: {
    art: "34",
    title: "梳妆浴房",
    line: "铜镜蒙着薄雾，案上并排放着几支簪子。",
    draft: "我拭去镜上的水汽，挑了支素簪，问这身打扮去花厅见客可合适。",
  },
  room: {
    art: "night/guest",
    title: "厢房",
    line: "灯芯挑过了，床头放着一壶温水。",
    draft: "我在床头留下一封短信，托熟人明日来厢房找我。",
  },
  ledger: {
    art: "16",
    day: "17",
    title: "账房",
    line: "账页翻到末笔，算盘上还压着一张收条。",
    draft: "我指着账上的最后一笔，问钱算子这笔银子是怎么分的。",
  },
  alley: {
    art: "75",
    day: "15",
    title: "后门暗巷",
    line: "巷口拐过去就是黑市，门环上系着一截红线。",
    draft: "我拉了一下门环上的红线，退到檐下，看谁先来应门。",
  },
  quiet: {
    art: "19",
    title: "静室",
    line: "合上门，正好理一理近来的人情旧账。",
    draft: "我掩上门，把近来听过的话逐句对照，找找其中的矛盾。",
  },
};
function scene(room: string) {
  const id = isBrothelRoomId(room) ? room : "hall";
  return { id, ...rainRooms[id] };
}
export function rainArt(room: string, light: string) {
  const x = scene(room);
  return "/weaver/ward/" + ((light === "day" && x.day) || x.art) + ".webp";
}

type Card = {
  age?:number|null;
  name: string;
  avatarUrl: string;
  role: string;
  bio?: string;
  isSelf: boolean;
  imprisoned: boolean;
  dead: boolean;
  axes: { affection: number; trust: number };
};
type Data = {
  live?: ReturnType<typeof import("@/core/game/rain-live").hallView>;
  portraits?: Record<string, string>;
  tower?: TowerView;
  openForBusiness?: boolean;
  rev?: string;
  currency?: string;
  redeem?: number;
  art?: boolean;
  share?: number;
  accessory?: string;
  letter?: { to: string; text: string; status: "sent" | "returned" | "delivered"; sentAt: number };
  clock?: { day: number; period: number };
  seat?: { name: string };
  actor: { stamina: number; name?: string };
  book?: { id: string; claim: string; verdict: string; used?: string }[];
  people?: { name: string; affection: number; trust: number; hatred: number; alive: boolean }[];
  topics?: number;
  earnings?: number;
  served?: number;
  board?: { name: string; score: number }[];
  ledger?: { note: string; amount: number }[];
  receipt?: { name: string; income: number; tip: number };
  xp?: number;
  next?: number;
  member: boolean;
  rank: string;
  performers: {
    name: string;
    price: number;
    role?: string;
    art?: string;
    work?: string;
    only?: boolean;
    age?: number;
    guest?: boolean;
    preview?: Record<string, unknown>;
    background?: string;
    appearance?: string;
  }[];
  recitals?: { name: string; work: string; heard: boolean }[];
  balance?: number;
  qinglou?: {
    skills: Record<string, { lv: number; xp: number; next: number }>;
    serviceBonus: number;
    songBonus: number;
    visitors: { name: string; kind: string; note: string }[];
  };
};
type QinglouAct = (op: string, payload?: Record<string, any>) => Promise<string>;
export function useRainRoster(
  sessionId: string,
  active: boolean,
  open: boolean,
  reload: () => Promise<void>,
  context = "",
): { data: Data | undefined; warning: string; qinglouAct?: QinglouAct } {
  useEffect(() => {
    if (active) return gameAudio.enterRain();
  }, [active, sessionId]);
  const [data, update] = useState<Data>();
  const [warning, warn] = useState("");
  const serial = useRef(0);
  const get = async (path: string) => {
    const r = await fetch("/api/game/world/" + path + "?sessionId=" + encodeURIComponent(sessionId), {
      cache: "no-store",
    });
    if (!r.ok) throw Error();
    return r.json();
  };
  // 青楼动作真实写回：POST /api/game/world/rain（带 rev 乐观锁），成功后刷新视图。
  // 城镇其它入口（切房/留意动静）也会写这份存档；版本冲突时读回现场，避免自动重放付费动作。
  const qinglouAct = async (
    op: string,
    payload: { id?: string; name?: string; text?: string } = {},
  ): Promise<string> => {
    const post = async (rev?: string) => {
      const r = await fetch("/api/game/world/rain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, rev, op, ...payload }),
      });
      return { r, j: await r.json() };
    };
    const latest = await get("rain");
    const res = await post(latest.rev);
    if (res.r.status === 409) {
      update(await get("rain"));
      throw Error("现场已变，已重新核对。请确认后再操作。");
    }
    const { r, j } = res;
    if (!r.ok || j.error) {
      if (op.startsWith("tower_")) {
        update(await get("rain"));
        await reload();
      }
      throw Error(j.error || "操作未完成");
    }
    serial.current++;
    update(j);
    await reload();
    return String(j.message || "已结算");
  };
  useEffect(() => {
    if (open) return;
    if (!active) {
      update(undefined);
      return;
    }
    let canceled = false;
    const generation = ++serial.current;
    warn("");
    // 旧档首次进楼，沿用楼内名册补齐角色卡，再刷新城镇里的在场名单。
    void get("brothel")
      .then(async (house) => {
        if (canceled) return;
        if (!house.ok) throw Error();
        if (house.state?.entered === false) {
          const entry = await fetch("/api/game/world/brothel", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId, op: "enter" }),
          });
          if (!entry.ok || !(await entry.json()).ok) throw Error();
        }
        await reload();
        if (canceled) return;
        const v = await get("rain");
        if (!canceled && generation === serial.current) update(v);
      })
      .catch(() => {
        if (!canceled) warn("花名册未能取到，请重新入楼。");
      });
    return () => {
      canceled = true;
    };
  }, [sessionId, active, open, reload, context]);
  return { data, warning, qinglouAct };
}
type Presence = { name: string; activity?: string; signal?: string; joined?: boolean; portrait?: string };
const atWork: Record<string, string> = {
  九娘: "照看柜前的花牌",
  小满: "提壶穿梭在茶桌间",
  柳眠: "临窗听雨",
  白蘅: "在帘后试琴",
  云姑: "指点席间礼数",
  钱算子: "核对收条",
  谢折枝: "整理镜前的簪匣",
  铁牛: "守着后门",
};
export function rainPeople(
  room: string,
  cards: Card[],
  sleeping: string[],
  rows: readonly Presence[] = [],
  relocated: string[] = [],
) {
  // 只接收城镇判定在场的卡。驻场身份仅补上角色简介，不能凭姓名把人召回来。
  return cards
    .filter((c) => !c.isSelf && !c.dead && !c.imprisoned && !sleeping.includes(c.name))
    .flatMap((card) => {
      const resident = BROTHEL_PEOPLE.find((u) => u.name === card.name);
      const row = rows.find((x) => x.name === card.name);
      if (resident && !relocated.includes(card.name) && !row?.joined && resident.room !== scene(room).id)
        return [];
      return [
        {
          card:
            !card.avatarUrl && row?.portrait?.startsWith("/weaver/ward/")
              ? { ...card, avatarUrl: row.portrait }
              : card,
          name: card.name,
          role: card.role || resident?.role || "访客",
          activity: row?.activity || atWork[card.name] || row?.signal || "",
          signal: row?.signal === "有事找你",
        },
      ];
    });
}
export type RainProps = Props;
type Props = {
  sagaId?: string;
  initialFocus?: string;
  workFirst?: boolean;
  sessionId?: string;
  task?: (id?: string) => void;
  room: string;
  light: string;
  locked: boolean;
  people: ReturnType<typeof rainPeople>;
  roster: ReturnType<typeof useRainRoster>;
  go: (id: string) => void;
  launch: (intent?: RainIntent) => void;
  draft: (text: string) => void;
  inspect?: { label: string; hint: string; cost: number; run: () => void };
  observe: () => void;
  message?: string;
  error?: string;
  meeting?: boolean;
  time?: string;
  trail?: string[];
  records?: () => void;
  wait?: () => void;
  read?: () => void;
  submit?: (text: string) => void;
  talk?: (name: string) => void;
};
function Face({ card }: { card: Card }) {
  const [fail, bad] = useState(false);
  return (
    <span className="rv-face">
      {card.avatarUrl && !fail ? (
        <img src={card.avatarUrl} alt="" onError={() => bad(true)} />
      ) : (
        card.name.slice(-1)
      )}
    </span>
  );
}
const seats = [
  ["听雨", "临窗", "窗外雨密，适合慢慢聊。", "我请对方临窗坐，先聊聊近来可有想去的地方。", "聊得深 · 信任易长"],
  [
    "留香",
    "花影",
    "有一盏桂花茶，适合说旧事。",
    "我续了桂花茶，问起对方最难忘的一位故人。",
    "说旧事 · 好感易长",
  ],
  [
    "藏月",
    "背灯",
    "屏风挡住了外人的视线。",
    "我移到屏风背后，低声问最近谁在打听楼里的消息。",
    "打探 · 易得风声",
  ],
  [
    "醉春",
    "暖席",
    "一壶温酒，可以行个酒令。",
    "我把酒盏推到桌心，提议各说一件旁人不知道的趣事。",
    "酒令 · 有输有赢",
  ],
] as const;
const MIRROR_LOOKS = [
  { key: "簪", name: "白玉素簪", line: "青丝松挽，簪一枝白玉。", tone: "清冷", who: "好文的客人会多看你一眼" },
  { key: "绳", name: "朱绳发带", line: "拢起长发，系一缕朱绳。", tone: "端丽", who: "重礼数的客人会多问一句" },
  { key: "脂", name: "点绛唇", line: "轻抿胭脂，唇间一点红。", tone: "明艳", who: "好热闹的客人会多看一眼" },
  { key: "玉", name: "青玉耳坠", line: "一弯青玉垂在耳畔。", tone: "利落", who: "" },
] as const;
const lessons = [
  {
    ask: "客人把酒杯推开，低声说今晚不想应酬。",
    answers: ["换一盏茶，等对方开口", "再敬一杯，热闹些"],
    right: 0,
    why: "先顺着客人的心意，留一点安静。",
  },
  {
    ask: "客人夸你琴弹得好，问能不能学两句。",
    answers: ["从头再弹完整一曲", "挪一挪琴凳，一起试两个音"],
    right: 1,
    why: "他想要的是一起学琴的机会。",
  },
  {
    ask: "席边有人套问隔壁客人的身份。",
    answers: ["报出昨夜的来客", "岔开话题，问想听什么曲子"],
    right: 1,
    why: "别把旁人的私事送上酒桌。",
  },
];
function Rehearsal({ draft, practice }: Pick<Props, "draft"> & { practice: () => void }) {
  const [step, setStep] = useState(0),
    [answer, answerWith] = useState<number>();
  const one = lessons[step];
  return (
    <div className="rv-sheet rv-lesson">
      <small>
        席间应答　{step + 1} / {lessons.length}　·　试练不耗体力
      </small>
      <h3>{one.ask}</h3>
      {one.answers.map((a, i) => (
        <button key={a} aria-pressed={answer === i} onClick={() => answerWith(i)}>
          {i ? "乙" : "甲"}　{a}
        </button>
      ))}
      {answer !== undefined && (
        <div role="status">
          <p>
            {answer === one.right ? "应对得体。" : "换个说法试试。"}
            {one.why}
          </p>
          {answer === one.right && <button onClick={practice}>跟练侍奉 · 耗6体力</button>}
          <button onClick={() => draft(one.ask + "我打算" + one.answers[answer] + "。请教习点评这番应对。")}>
            请教习点评
          </button>
          <button
            onClick={() => {
              answerWith(undefined);
              setStep((step + 1) % lessons.length);
            }}
          >
            {step === lessons.length - 1 ? "再练一次" : "下一题 →"}
          </button>
        </div>
      )}
    </div>
  );
}
// ===== 后门暗巷 · 三教九流／神人来客（按钮即结算：钱囊·恩怨·经历·时辰）=====
const BACKDOOR_FALLBACK = [
  { name: "灰衣客", kind: "三教九流", note: "卖消息，来路不明" },
  { name: "刀疤", kind: "江湖盗", note: "求财，腰间带刀" },
  { name: "无名道人", kind: "神人来客", note: "行踪不定，不问俗事" },
  { name: "铁牛", kind: "护院", note: "守后门，认得每个进出的人" },
];
const BACKDOOR_ACTS = [
  { id: "visitors", label: "递话问价", note: "先看今晚巷子里来了谁", cost: "不耗", danger: false },
  { id: "rob_money", label: "摸他的钱袋", note: "得手进钱；失手赔钱，还结怨", cost: "耗体力", danger: true },
  { id: "rob_color", label: "拦路试探", note: "成了记进经历；被拒就结仇", cost: "耗体力", danger: true },
  { id: "deal", label: "情报交易", note: "把风声换成钱，去情报簿", cost: "不耗", danger: false },
  { id: "together", label: "带他走过去", note: "换他的位置与知情范围", cost: "不耗", danger: false },
] as const;
function BackdoorAlley({ p }: { p: Props }) {
  const act = p.roster.qinglouAct;
  const visitors = p.people.map((x) => ({ name: x.name, kind: x.role, note: x.activity || "在巷口停留" }));
  const [chosen, setSel] = useState("");
  const sel = visitors.find((x) => x.name === chosen)?.name || visitors[0]?.name || "";
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const fire = async (id: (typeof BACKDOOR_ACTS)[number]["id"]) => {
    if (busy) return;
    if (id === "deal") {
      p.launch({ action: "intel" });
      return;
    }
    if (!act) {
      setNote("这处还没接上，先用主推演。");
      return;
    }
    setBusy(true);
    try {
      const msg =
        id === "visitors"
          ? await act("qinglou_visitors")
          : id === "rob_money"
            ? await act("qinglou_rob_money", { name: sel, id: "rob:" + sel })
            : id === "rob_color"
              ? await act("qinglou_rob_color", { name: sel, id: "color:" + sel })
              : await act("qinglou_together", { name: sel, id: "walk:" + sel });
      setNote(msg);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "没成");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rv-sheet wb-backdoor">
      <small>后门暗巷　·　体力 {p.roster.data?.actor.stamina ?? "—"}　·　先挑人，再动手</small>
      <h3>巷口来人</h3>
      {!sel && <p>眼下无人经过。</p>}
      <div className="wb-visitors">
        {visitors.map((v) => (
          <button key={v.name} aria-pressed={sel === v.name} onClick={() => setSel(v.name)}>
            <b>{v.name}</b>
            <small>
              {v.kind} · {v.note}
            </small>
          </button>
        ))}
      </div>
      <div className="wb-acts">
        {BACKDOOR_ACTS.filter((a) => sel || a.id === "deal").map((a) => (
          <button
            key={a.id}
            disabled={busy}
            className={a.danger ? "wb-danger" : ""}
            onClick={() => void fire(a.id)}
          >
            <b>{a.id === "together" ? "带" + sel + "一起走后门" : a.label}</b>
            <small>
              {a.note}　·　{a.cost}
            </small>
          </button>
        ))}
      </div>
      <div className="wb-log" role="status">
        {note || "巷里的人来去匆匆。"}
      </div>
    </div>
  );
}

// ===== 教习院 · 侍奉／花魁诗词／歌赋：练一次真涨经验，升级真计入席间表现 =====
type TrainKey = "qin" | "qi" | "shu" | "hua" | "service" | "poem" | "song";
const TRAIN_DEF: Record<TrainKey, { name: string; short: string; eff: (lv: number) => string }> = {
  qin: { name: "琴艺", short: "琴", eff: (lv) => "席间满意度加成 +" + Math.min(12, (lv - 1) * 3) },
  qi: { name: "棋艺", short: "棋", eff: (lv) => "席间满意度加成 +" + Math.min(12, (lv - 1) * 3) },
  shu: { name: "书法", short: "书", eff: (lv) => "席间满意度加成 +" + Math.min(12, (lv - 1) * 3) },
  hua: { name: "绘画", short: "画", eff: (lv) => "席间满意度加成 +" + Math.min(12, (lv - 1) * 3) },
  service: { name: "侍奉", short: "侍奉", eff: (lv) => `接客分成最多 +${(lv - 1) * 3} 文` },
  poem: { name: "花魁诗词", short: "诗词", eff: (lv) => `合意应答最多 +${(lv - 1) * 2}` },
  song: { name: "歌赋", short: "歌赋", eff: (lv) => `献曲打赏最多 +${(lv - 1) * 4} 文` },
};
function Classroom({ p }: { p: Props }) {
  const act = p.roster.qinglouAct;
  const mine = p.roster.data?.qinglou?.skills;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const practice = async (k: TrainKey) => {
    if (busy) return;
    if (!act) {
      setNote("这处还没接上。");
      return;
    }
    setBusy(true);
    try {
      setNote(await act("qinglou_practice", { name: k, id: "prac:" + k + ":" + Date.now() }));
    } catch (e) {
      setNote(e instanceof Error ? e.message : "没练成");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rv-sheet wb-classroom">
      <small>教习院　·　体力 {p.roster.data?.actor.stamina ?? "—"}　·　练一次 −6 体力 · 席间可献艺</small>
      <div className="wb-skills">
        {(Object.keys(TRAIN_DEF) as TrainKey[]).map((k) => {
          const sk = mine?.[k] ?? { lv: 1, xp: 0, next: 20 };
          return (
            <div
              key={k}
              className="wb-skill"
              title={TRAIN_DEF[k].eff(sk.lv).replace("文", p.roster.data?.currency || "文")}
            >
              <b>
                {TRAIN_DEF[k].name}
                <em>Lv{sk.lv}</em>
              </b>
              <progress value={sk.xp} max={sk.next || 20} />
              <small>
                {sk.xp} / {sk.next} · {TRAIN_DEF[k].eff(sk.lv).replace("文", p.roster.data?.currency || "文")}
              </small>
              <button disabled={busy} onClick={() => void practice(k)}>
                练{TRAIN_DEF[k].short}
              </button>
            </div>
          );
        })}
      </div>
      <Rehearsal draft={p.submit || p.draft} practice={() => void practice("service")} />
      {note && (
        <div className="wb-log" role="status">
          {note}
        </div>
      )}
    </div>
  );
}

// 各房当场可用的行动
function RoomActivity({ p }: { p: Props }) {
  const { id } = scene(p.room),
    v = p.roster.data;
  const [slot, choose] = useState(0),
    [note, write] = useState(""),
    [tab, change] = useState(false);
  const [recipient, address] = useState(""),
    [busy, setBusy] = useState(false),
    [result, say] = useState("");
  const act = async (op: string, opts: { id?: string; name?: string; text?: string } = {}) => {
    if (busy || !p.roster.qinglouAct) return;
    setBusy(true);
    say("");
    try {
      say(await p.roster.qinglouAct(op, opts));
      if (op === "postLetter") write("");
    } catch (err) {
      say(err instanceof Error ? err.message : "未能办理");
    } finally {
      setBusy(false);
    }
  };
  const launch = (action: RainIntent["action"], name?: string) => p.launch({ action, name });
  const book = (name: string, label: string) => {
    const price = v?.performers.find((x) => x.name === name)?.price;
    if (v?.seat) return null;
    return price ? (
      <button className="rv-gold" onClick={() => launch("book", name)}>
        {label} · {price} {v?.currency || "文"}
      </button>
    ) : (
      <button onClick={() => launch("book")}>查看花名册</button>
    );
  };
  switch (id) {
    case "hall":
      return null;
    case "chamber": {
      const s = seats[slot];
      return (
        <div className="rv-chamber">
          <div className="rv-screens">
            {seats.map(([name, where], i) => (
              <button key={name} aria-pressed={slot === i} onClick={() => choose(i)}>
                <b>{name}</b>
                <small>{where}</small>
              </button>
            ))}
          </div>
          <div className="rv-sheet">
            <small>择座叙话　/　{s[0]}</small>
            <p>{s[2]}</p>
            <p className="wb-tone">{s[4]}</p>
            <button onClick={() => (p.submit || p.draft)("我在" + s[0] + "落座。" + s[3])}>落座推演</button>
            {book("柳眠", "邀柳眠入席")}
          </div>
        </div>
      );
    }
    case "loft": {
      const bai = v?.people?.find((c) => c.name === "白蘅");
      return (
        <div className="rv-sheet rv-zither">
          <small>白蘅　·　琴席</small>
          <h3>隔帘听琴</h3>
          <p>琴席可直接约。另邀相叙，还须白蘅首肯。</p>
          {(
            [
              ["谈资", v?.topics, 8],
              ["信任", bai?.trust, 35],
              ["好感", bai?.affection, 55],
            ] as const
          ).map(([k, n, max]) => (
            <label key={k}>
              {k}
              <progress value={Math.max(0, n ?? 0)} max={max} />
              {n ?? "—"} / {max}
            </label>
          ))}
          {book("白蘅", "约白蘅琴席")}
          {v?.performers
            .filter((x) => x.guest)
            .map((x) => (
              <div key={x.name}>{book(x.name, x.name + " · " + x.work)}</div>
            ))}
        </div>
      );
    }
    case "yard":
      return <Classroom p={p} />;
    case "bath": {
      const look = MIRROR_LOOKS.find((x) => x.name === v?.accessory) ?? MIRROR_LOOKS[slot];
      return (
        <div className="rv-vanity">
          <div className="rv-mirror">
            <small>镜前试妆　·　{look.tone}</small>
            <h3>{look.name}</h3>
            <p>{look.line}</p>
          </div>
          <div>
            {MIRROR_LOOKS.map((x, i) => (
              <button
                aria-pressed={v?.accessory === x.name}
                key={x.key}
                disabled={busy}
                onClick={() => {
                  choose(i);
                  void act("adorn", { id: x.key });
                }}
              >
                {x.key}
              </button>
            ))}
          </div>
          <p role="status">{busy ? "正在梳妆…" : result || "佩戴中 · " + (v?.accessory || "无饰")}</p>
          <button disabled={busy} onClick={() => p.go("hall")}>
            下楼去花厅
          </button>
        </div>
      );
    }
    case "room": {
      const stamina = v?.actor.stamina;
      const after = stamina == null ? null : Math.min(100, stamina + 40);
      const gain = stamina == null || after == null ? null : after - stamina;
      return (
        <div className="rv-sheet rv-rest">
          <small>歇一时段　·　实得 {gain == null ? "—" : "+" + gain}（封顶 100）</small>
          <h3>
            体力　{stamina ?? "—"} → {after ?? "—"}
          </h3>
          <progress value={stamina ?? 0} max={100} />
          {v?.seat ? (
            <p>先散席再歇息。</p>
          ) : (
            <button className="rv-gold" disabled={busy || !gain} onClick={() => void act("rest")}>
              {gain === 0 ? "体力已满" : "歇一时段"}
            </button>
          )}
          <details className="rc-letter">
            <summary>案头留书</summary>
            {v?.letter && (
              <p>
                致{v.letter.to} ·{" "}
                {{ sent: "已寄出", delivered: "已送达", returned: "原信退回" }[v.letter.status]}
                <br />
                {v.letter.text}
              </p>
            )}
            {v?.letter?.status === "sent" ? (
              <button disabled={busy} onClick={() => void act("checkLetter")}>
                询问回执 · 隔一时段可查
              </button>
            ) : (
              <>
                <select aria-label="收信人" value={recipient} onChange={(e) => address(e.target.value)}>
                  <option value="">选择收信人</option>
                  {v?.people
                    ?.filter((x) => x.alive && BROTHEL_PEOPLE.some((r) => r.name === x.name))
                    .map((x) => (
                      <option key={x.name}>{x.name}</option>
                    ))}
                </select>
                <textarea
                  aria-label="信笺"
                  value={note}
                  placeholder="提笔拟稿…"
                  maxLength={240}
                  onChange={(e) => write(e.target.value)}
                />
                <button
                  disabled={busy || !recipient || !note.trim()}
                  onClick={() => void act("postLetter", { name: recipient, text: note })}
                >
                  封缄寄出
                </button>
              </>
            )}
          </details>
          <p role="status">{result}</p>
        </div>
      );
    }
    case "ledger": {
      const rows = tab
        ? v?.board?.slice(0, 5).map((u, i) => [i + 1 + "　" + u.name, u.score + " 分"])
        : v?.ledger
            ?.slice()
            .reverse()
            .map((x) => [x.note, x.amount + " " + (v?.currency || "文")]);
      return (
        <div className="rv-sheet rv-accounts">
          <button aria-pressed={!tab} onClick={() => change(false)}>
            楼账
          </button>
          <button aria-pressed={tab} onClick={() => change(true)}>
            花榜
          </button>
          <h3>{tab ? "楼中前五" : (v?.openForBusiness ? "营业中" : "歇业") + " · 累计实收　" + (v?.earnings ?? "—") + " " + (v?.currency || "文")}</h3>
          {rows?.length ? (
            rows.map(([k, n], i) => (
              <div key={i}>
                <span>{k}</span>
                <b>{n}</b>
              </div>
            ))
          ) : (
            <p>账上还没有记录。</p>
          )}
          {v?.member && <button onClick={() => launch("work")}>契书与赎身</button>}
        </div>
      );
    }
    case "alley":
      return <BackdoorAlley p={p} />;
    case "quiet": {
      const rows = (v?.people ?? [])
        .filter(
          (x) => x.alive && x.name.includes(note.trim()) && (note.trim() || x.hatred > 0 || x.affection > 0),
        )
        .sort((a, b) => (tab ? b.affection - a.affection : b.hatred - a.hatred));
      return (
        <div className="rv-sheet rv-quiet">
          <small>独处　·　往来旧账</small>
          <h3>念及何人</h3>
          <input
            type="search"
            aria-label="查找旧识"
            placeholder="写下名字"
            value={note}
            onChange={(e) => write(e.target.value)}
          />
          <button aria-pressed={tab} onClick={() => change(!tab)}>
            {tab ? "好感优先" : "仇恨优先"} ⇅
          </button>
          {rows.slice(0, 4).map((q) => (
            <button className="rv-name" key={q.name} onClick={() => launch("hatred", q.name)}>
              {q.name}
              <span>
                好感 {q.affection}　仇恨 {q.hatred} ›
              </span>
            </button>
          ))}
          <button onClick={() => launch("hatred")}>翻恩怨簿</button>
        </div>
      );
    }
  }
}
type Panel = "记事" | "身份与契约";
export function RainStage(p: Props) {
  const railCast: SceneCastMember[] = (p.people || []).map((q) => ({
    name: q.name,
    role: q.activity || q.role,
    age: q.card.age ?? null,
    gender: (q.card as { gender?: string }).gender,
    src: q.card.avatarUrl || "",
    sheet: { name: q.name, role: q.role, age: q.card.age, gender: (q.card as { gender?: string }).gender, portrait: q.card.avatarUrl },
  }));
  return (
    <>
      <Court key={scene(p.room).id} {...p} />
      <SceneCastRail
        cast={railCast}
        busy={p.locked}
        defaultOpen={false}
        avoidTopBar
        label="楼中"
        emptyText="此间暂无人影"
        onTalk={(n) => p.talk?.(n)}
        onInteract={(n) => p.draft?.(`我想与${n}搭话互动`)}
      />
    </>
  );
}
function Court(p: Props) {
  const x = scene(p.room),
    v = p.roster.data,
    hall = x.id === "hall";
  const [panel, show] = useState<Panel | null>(null),
    [line, write] = useState("");
  const [sawSeat, setSawSeat] = useState(false);
  useEffect(() => {
    if (x.id !== "chamber") setSawSeat(false);
    else if (v?.seat) setSawSeat(true);
  }, [x.id, v?.seat]);
  const field = useRef<HTMLInputElement>(null);
  const close = () => show(null);
  const fill = (text: string) => {
    close();
    write(text);
    field.current?.focus();
  };
  const go = (id: string) => {
    close();
    p.go(id);
  };
  const launch = (intent?: RainIntent) => {
    close();
    p.launch(intent);
  };
  const [working, busy] = useState(false),
    [feedback, tell] = useState("");
  const mutex = useRef(false);
  const tower = v?.tower?.room === x.id ? v.tower : undefined;
  const run = async (act: string, id = "", text = "") => {
    if (p.locked || mutex.current || !p.roster.qinglouAct) return;
    mutex.current = true;
    busy(true);
    tell("");
    try {
      const msg = await p.roster.qinglouAct("tower_" + act, { id, text });
      tell(msg);
      if (["stairs", "break", "back"].includes(act)) close();
    } catch (e) {
      tell(e instanceof Error ? e.message : "现场已变，请再看看。");
      close();
    } finally {
      mutex.current = false;
      busy(false);
    }
  };
  const status = p.error || p.roster.warning || feedback || p.message;
  if (tower && tower.place !== "floor")
    return (
      <UpperFloor
        t={tower}
        session={p.sessionId || ""}
        locked={working || p.locked}
        run={run}
        open={(id) => p.task?.(id)}
        intel={() => p.launch({ action: "intel" })}
        book={v?.book || []}
        error={feedback || p.error || ""}
      />
    );

  if (hall || (x.id === "chamber" && v?.seat && v.live)) return <RainLive {...p} />;
  const last = v?.live?.lastTable;
  if (x.id === "chamber" && sawSeat && last && !v?.seat)
    return (
      <div className="rl-root">
        <div className="rv-scene rl-scene" data-room-scene="chamber">
          <main className="rl-main">
            <section className="rl-focus" role="status">
              <div className="rl-kicker">{formatCalendarDay(last.day)} · 雅间</div>
              <h2>{last.name} · 席散</h2>
              <p>{last.summary}</p>
              <p>
                钱囊 {v?.balance} {v?.currency}　·　体力 {v?.actor?.stamina}
              </p>
              <button className="rl-primary" onClick={() => go("hall")}>
                回花厅
              </button>
              <button onClick={() => setSawSeat(false)}>留在雅间</button>
            </section>
          </main>
        </div>
      </div>
    );
  return (
    <div className="rv-stage rc-stage">
      <RainEdgeRail room={x.id} move={(id) => { if (!p.locked) go(id); }} />
      <div className="rv-scene" data-room-scene={x.id} hidden={!!panel}>
        <header className="rc-head">
          {hall ? (
            <span>听 雨 楼</span>
          ) : (
            <button disabled={p.locked} onClick={() => go("hall")}>
              ‹ 回花厅
            </button>
          )}
          <h1>{x.title}</h1>
          <p>{x.line}</p>
        </header>
        <fieldset className="rv-play" disabled={p.locked}>
          <RoomActivity p={{ ...p, draft: fill }} />
        </fieldset>
      </div>
      <fieldset className="rc-story" disabled={p.locked}>
        <div className="rc-row">
          {v?.seat ? (
            <button className="rc-bright" disabled={p.locked} onClick={() => launch({ action: "work" })}>
              续席 · {v.seat.name}
            </button>
          ) : null}
          {x.id === "alley" && tower && (
            <button onClick={() => void run("stairs")} disabled={working}>
              探侧梯
            </button>
          )}
          {p.inspect && (
            <button data-op="inspect" onClick={p.inspect.run} title={p.inspect.hint}>
              {p.inspect.label}
            </button>
          )}
          <button onClick={p.observe}>留意动静</button>
        </div>
        {status && (
          <div className="rc-result" role={p.error ? "alert" : "status"}>
            {status}
          </div>
        )}
        <form
          className="rc-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!p.locked && line.trim()) (p.submit || p.draft)(line.trim());
          }}
        >
          <span aria-hidden="true">✧</span>
          <input
            value={line}
            aria-label="现场行动"
            ref={field}
            onChange={(e) => write(e.target.value)}
            maxLength={600}
            placeholder={"在" + x.title + "，你想说什么、做什么？"}
          />
          <button type="submit" disabled={!line.trim()}>
            推演　›
          </button>
        </form>
      </fieldset>
      <fieldset className="rc-dock" disabled={p.locked}>
        <button onClick={() => show("记事")}>记事</button>
        <button onClick={() => show("身份与契约")}>{v?.member ? v.rank : "游客"} · 契约</button>
        <button onClick={p.read || (() => p.draft(""))}>自由推演</button>
        <span className="rv-meta">{v && "体力 " + v.actor.stamina + " / 100"}</span>
      </fieldset>
      <RainRooms
        room={x.id}
        move={(id) => {
          if (!p.locked) go(id);
        }}
      />
      <section className="rc-inline rc-dialog" hidden={!panel}>
        {panel && (
          <div className="rc-pane" key={panel}>
            <div className="rc-title">
              <h2>{panel}</h2>
              <button aria-label="关闭面板" onClick={close}>
                ×
              </button>
            </div>
            <fieldset disabled={p.locked || working} className="rc-content">
              {panel === "记事" && (
                <>
                  <h3>{p.time}</h3>
                  <p>
                    体力 {v?.actor.stamina ?? "—"} / 100　·　钱囊 {v?.balance ?? "—"} {v?.currency || "文"}
                  </p>
                  {v?.seat && (
                    <button onClick={() => launch({ action: "work" })}>未散席 · {v.seat.name}</button>
                  )}
                  {p.wait && (
                    <button
                      onClick={() => {
                        close();
                        p.wait?.();
                      }}
                    >
                      下一时段
                    </button>
                  )}
                  {p.records && (
                    <button
                      onClick={() => {
                        close();
                        p.records?.();
                      }}
                    >
                      往事记录
                    </button>
                  )}
                  <button onClick={() => launch({ action: "intel" })}>传闻簿 · {v?.book?.length ?? 0}</button>
                  <button onClick={() => launch({ action: "hatred" })}>恩怨簿</button>
                  {p.trail
                    ?.slice(-6)
                    .reverse()
                    .map((t, i) => (
                      <p key={i}>{t}</p>
                    ))}
                </>
              )}
              {panel === "身份与契约" &&
                (v?.member ? (
                  <>
                    <h3>
                      {v.rank} · {v.art ? "只接才艺席" : "可议私邀"}
                    </h3>
                    <p>
                      花榜 {v.xp} 分　已接 {v.served} 席　累计实收 {v.earnings} {v?.currency || "文"}
                    </p>
                    <p>
                      自留 {Math.round((v.share ?? 0.3) * 100)}% · 赎身 {v.redeem} {v?.currency || "文"}
                    </p>
                    <button onClick={() => launch({ action: "work" })}>
                      {v.seat ? "回到席间" : "查看花牌与赎身"}
                    </button>
                  </>
                ) : (
                  <>
                    <h3>游客 · 尚未挂牌</h3>
                    <p>
                      初入楼签活契，先接才艺席。常契自留三成，另可在投帖时议价。赎身需 300 {v?.currency || "文"}
                      。
                    </p>
                    {v && !v.seat && (
                      <button className="rc-bright" onClick={() => launch({ action: "work" })}>
                        投帖 · 领牌
                      </button>
                    )}
                    <button onClick={() => fill("我想先问清分成和赎身条件，再决定是否挂牌。")}>先谈条件</button>
                    <button onClick={close}>再想想</button>
                  </>
                ))}
            </fieldset>
          </div>
        )}
      </section>
    </div>
  );
}
export function RainMenu(p: Props) {
  const tower = p.roster.data?.tower;
  if (tower?.room === p.room && tower.guard && !p.meeting)
    return (
      <aside className="rv-cast" aria-label="此处人物">
        <h2>
          此处人物 <small>1 人</small>
        </h2>
        <article className="rt-guard">
          <span className="rv-face">卫</span>
          <div>
            <b>{tower.guard.label}</b>
            <small>{tower.guard.mood}</small>
          </div>
        </article>
      </aside>
    );
  return (
    <aside className="rv-cast" aria-label="此处人物">
      <h2>
        此处人物 <small>{p.people.length} 人</small>
      </h2>
      {!p.people.length && (
        <p className="rv-empty">{tower?.group ? "人都聚在桌边。" : "此处暂无可交谈的人。"}</p>
      )}
      {p.people.map(({ name, role, card, activity, signal }) => {
        const seated = p.roster.data?.seat?.name === name;
        const onStage = p.room === "hall" && p.roster.data?.live?.stage === name;
        const waiting = p.roster.data?.live?.guests.some((x) => x.name === name);
        activity = seated ? "与你同席" : onStage ? "正在曲台献艺" : waiting ? "等你回帖" : activity;
        return (
          <article key={name}>
            <button
              type="button"
              className="rv-profile"
              disabled={p.locked}
              onClick={() => requestCharacterCard(name)}
              aria-label={"查看" + name + "角色卡"}
            >
              <Face card={card} />
              <span>
                <b>{name}</b>
                <small>{role} · {ageMark(card?.age)}</small>
                {activity && <span className="rv-activity">{activity}</span>}
              </span>
              <em aria-hidden="true">›</em>
            </button>
            {!p.meeting && !seated && (
              <div className="rv-social">
                {signal && !seated && <span>有事找你</span>}
                <button type="button" disabled={p.locked} onClick={() => p.talk?.(name)}>
                  {signal ? "听听来意" : "交谈"}
                </button>
              </div>
            )}
          </article>
        );
      })}
    </aside>
  );
}
export function RainExtras({ active, children }: { active: boolean; children: React.ReactNode }) {
  if (!active) return <>{children}</>;
  return null;
}
