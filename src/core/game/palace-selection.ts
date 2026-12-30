import { isDeepNight } from "./world-clock";
export type SelectionTrack = "guard" | "eunuch";
export type SelectionStatus = "admitted" | "waitlist" | "rejected";

export type SelectionCandidate = {
  name: string;
  isPlayer: boolean;
  age: number;
  gender: "男" | "女";
  background: string;
  trait: string;
  realm?: string;
};

export type SelectionResult = {
  name: string;
  status: SelectionStatus;
  post: string;
  comment: string;
};

export type SelectionState = {
  track: SelectionTrack;
  day: number;
  status: "open" | "done";
  quota: number;
  candidates: SelectionCandidate[];
  summary: string;
  results: SelectionResult[];
};

export const SELECTION_RULES: Record<
  SelectionTrack,
  {
    label: string;
    venueName: string;
    size: number;
    quota: number;
    cycle: number;
    offset: number;
    summary: string;
  }
> = {
  guard: {
    label: "侍卫集体选拔",
    venueName: "练武场",
    size: 6,
    quota: 2,
    cycle: 3,
    offset: 1,
    summary: "每 3 日白日于练武场开选，6 进 2。凭真实武艺、战绩、临场表现与口才一次集体考核，无固定概率或价码。",
  },
  eunuch: {
    label: "内廷内侍选拔",
    venueName: "内廷选拔场",
    size: 6,
    quota: 4,
    cycle: 2,
    offset: 1,
    summary: "每 2 日白日于内廷开选，6 进 4，标准更宽松。集体考核分派完才入候验簿并发放值服；未提前谈妥免验将到期净身（生命值 -10，名声加「阉人」）。",
  },
};

export function selectionSchedule(track: SelectionTrack, clock: { day: number; period: number }) {
  const rule = SELECTION_RULES[track];
  const day = Math.max(1, Math.floor(Number(clock.day) || 1));
  const matchDay = (day - rule.offset) % rule.cycle === 0 && day >= rule.offset;
  const night = isDeepNight(clock.period);
  const open = matchDay && !night;
  let nextDay = day;
  if (!open) {
    nextDay = night && matchDay ? day + rule.cycle : day;
    while ((nextDay - rule.offset) % rule.cycle !== 0 || nextDay < rule.offset || (nextDay === day && night)) {
      nextDay++;
    }
  }
  return { track, ...rule, open, nextDay };
}

function seeded(seedText: string) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedText.length; i++) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return h / 0x100000000;
  };
}

const SURNAMES = ["赵", "钱", "孙", "李", "周", "吴", "郑", "王", "冯", "陈", "褚", "卫", "蒋", "沈", "韩", "杨", "朱", "秦", "许", "何", "吕", "施", "张", "孔", "严", "魏", "陶", "姜", "戚", "谢"];
const GIVEN_GUARD = ["铁山", "长锋", "牧野", "烈风", "青崖", "镇北", "怀远", "鸣镝", "破阵", "松柏", "云龙", "定波"];
const GIVEN_EUNUCH = ["小顺", "阿福", "安平", "元吉", "顺德", "文禄", "庆余", "长生", "福寿", "喜财", "清和", "明诚"];
const GUARD_BG = [
  ["边军退役步卒，左手有刀疤，话不多。", "扛得住重压，实操扎实", "炼气"],
  ["镖局趟子手，走过三趟北路。", "眼力快，善盘问来客", "炼气"],
  ["武馆外院教习，擅长刀盾合击。", "基本功稳，略显木讷", "筑基"],
  ["世家旁支子弟，口才利落。", "会周旋，实战经验浅", "炼气"],
  ["巡街捕快出身，认得各路伪牒。", "懂查验，脾气略急", "炼气"],
  ["乡勇头目，曾守过县城西门。", "能带队，不懂朝仪", "炼气"],
  ["军中斥候，擅听声辨位。", "警觉性高，少言寡语", "筑基"],
];
const EUNUCH_BG = [
  ["城南穷户出身，识得几个常用字。", "手脚勤快，听话守规矩", ""],
  ["旧书铺打杂学徒，会拨算盘。", "细心记账，胆子小", ""],
  ["茶楼跑堂出身，懂察言观色。", "端茶利落，话多爱凑趣", ""],
  ["乡村药童，识得常见汤药。", "手稳心细，不大爱说话", ""],
  ["裁缝铺帮工，针线活不差。", "手巧干净，怕见生人", ""],
  ["酒肆伙计，认得不少达官面孔。", "机灵圆滑，易受人唆使", ""],
  ["寒门旁支子弟，只想挣口安稳饭。", "守本分，做事略慢", ""],
];

export function generateSelectionBatch(
  track: SelectionTrack,
  day: number,
  me: string,
  sheets: Record<string, any>,
): SelectionCandidate[] {
  const rule = SELECTION_RULES[track];
  const rand = seeded(`${track}:${day}:${me}`);
  const hero = sheets[me] || {};
  const used = new Set<string>([me, ...Object.keys(sheets)]);
  const pool = track === "guard" ? GIVEN_GUARD : GIVEN_EUNUCH;
  const bgs = track === "guard" ? GUARD_BG : EUNUCH_BG;
  const bgPick = [...bgs].sort(() => rand() - 0.5);

  const player: SelectionCandidate = {
    name: me,
    isPlayer: true,
    age: Number(hero.age) || 24,
    gender: hero.gender === "女" ? "女" : "男",
    background: String(hero.background || hero.profile || "前来应选的考生").slice(0, 80),
    trait: Array.isArray(hero.skills) && hero.skills.length ? `自备：${hero.skills.slice(0, 3).join("、")}` : "临场应对",
    realm: hero.realm ? String(hero.realm).slice(0, 16) : undefined,
  };

  const npcs: SelectionCandidate[] = [];
  for (let i = 0; i < rule.size - 1; i++) {
    let name = "";
    for (let t = 0; t < 40; t++) {
      const candidate = SURNAMES[Math.floor(rand() * SURNAMES.length)] + pool[Math.floor(rand() * pool.length)];
      if (!used.has(candidate)) {
        name = candidate;
        break;
      }
    }
    if (!name) name = (track === "guard" ? "候选卫" : "候选侍") + (day * 10 + i);
    used.add(name);
    const [background, trait, realm] = bgPick[i % bgPick.length];
    npcs.push({
      name,
      isPlayer: false,
      age: 19 + Math.floor(rand() * 14),
      gender: "男",
      background,
      trait,
      ...(realm ? { realm } : {}),
    });
  }
  return [player, ...npcs];
}

export function normalizeSelection(raw: unknown): SelectionState | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, any>;
  if (o.track !== "guard" && o.track !== "eunuch") return null;
  const day = Number(o.day);
  if (!Number.isSafeInteger(day) || day <= 0) return null;
  const rule = SELECTION_RULES[o.track as SelectionTrack];
  const candidates: SelectionCandidate[] = Array.isArray(o.candidates)
    ? o.candidates
        .slice(0, 12)
        .filter((c: any) => c && typeof c.name === "string" && c.name.trim())
        .map((c: any) => ({
          name: c.name.trim().slice(0, 40),
          isPlayer: c.isPlayer === true,
          age: Math.max(1, Math.min(120, Math.floor(Number(c.age) || 22))),
          gender: c.gender === "女" ? "女" : "男",
          background: String(c.background || "").slice(0, 100),
          trait: String(c.trait || "").slice(0, 80),
          ...(typeof c.realm === "string" && c.realm ? { realm: c.realm.slice(0, 16) } : {}),
        }))
    : [];
  if (!candidates.length) return null;
  const results: SelectionResult[] = Array.isArray(o.results)
    ? o.results
        .slice(0, 12)
        .filter((r: any) => r && typeof r.name === "string" && ["admitted", "waitlist", "rejected"].includes(r.status))
        .map((r: any) => ({
          name: r.name.trim().slice(0, 40),
          status: r.status as SelectionStatus,
          post: String(r.post || "").slice(0, 24),
          comment: String(r.comment || "").slice(0, 160),
        }))
    : [];
  return {
    track: o.track,
    day,
    status: o.status === "done" && results.length ? "done" : "open",
    quota: Math.max(1, Math.min(rule.size, Math.floor(Number(o.quota) || rule.quota))),
    candidates,
    summary: String(o.summary || "").slice(0, 300),
    results,
  };
}

export type SelectionDecision = {
  summary: string;
  results: SelectionResult[];
  target?: string;
};

export function parseSelectionDecision(raw: string, expectedNames: string[], quota: number): SelectionDecision {
  const data = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  if (!data || typeof data.summary !== "string" || !data.summary.trim() || !Array.isArray(data.results)) {
    throw Error("集体考核结果不完整，本次未分派，请重试。");
  }
  const expected = new Set(expectedNames);
  const seen = new Set<string>();
  const results: SelectionResult[] = [];
  let admitted = 0;
  for (const r of data.results) {
    const name = typeof r?.name === "string" ? r.name.trim() : "";
    if (!expected.has(name) || seen.has(name)) {
      throw Error("集体考核名单不符（含编造或重复人名），本次未分派。");
    }
    if (!["admitted", "waitlist", "rejected"].includes(r.status) || typeof r.comment !== "string" || !r.comment.trim()) {
      throw Error("集体考核缺评语或结论，本次未分派。");
    }
    seen.add(name);
    if (r.status === "admitted") admitted++;
    results.push({
      name,
      status: r.status,
      post: typeof r.post === "string" ? r.post.trim().slice(0, 24) : "",
      comment: r.comment.trim().slice(0, 160),
    });
  }
  if (seen.size !== expected.size) {
    throw Error("集体考核未分派完全部候选人，本次未结算。");
  }
  if (admitted > quota) {
    throw Error(`集体考核录取人数超出名额（最多 ${quota} 人），本次未分派。`);
  }
  return { summary: data.summary.trim().slice(0, 300), results };
}
