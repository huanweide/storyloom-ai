/**
 * 暗中图谋账（v3.39.0）
 *
 * 用户原话：「C 认可，并且让 A 盯着他，她跑就抓住……那么这个意图会成立，
 * 比如推进主角逃跑就会被阻碍或者他来抓住，进行阴谋，理解了吗」。
 *
 * 所以这里存的不是「氛围」而是一件会真的执行的事：
 *   owner（主使）— allies（帮手）— target（目标）— goal（要做什么）— progress（推进到哪一步）。
 * 记录由传音房（NPC 自己的日子）在模型写出 plot 时落账（world-npc-drama.ts → parseNpcDramaAnswer），
 * 每过一轮进度加深；主对话提示词（game-prompts.ts → buildPlotsContext）把它交给叙事者：
 *   「这些人是认真的：主角做与目标相关的事（逃、藏、去某地）时，他们会出手阻碍，而不是只站在旁边看」。
 *
 * 纯函数、确定性、可单测。
 */

export type PlotStatus = "lurking" | "watching" | "closing_in" | "done" | "abandoned";

export const PLOT_MAX = 12;
export const PLOT_PROGRESS_PER_ROUND = 12;

export interface NpcPlot {
  id: string;
  /** 主使 */
  owner: string;
  /** 帮手（一起做这件事的人） */
  allies: string[];
  /** 被图谋的人 */
  target: string;
  /** 要做什么（一句话，例如「盯着阮白，她一跑就截住」） */
  goal: string;
  status: PlotStatus;
  /** 0–100：每过一轮加深；越高越接近动手 */
  progress: number;
  createdRound: number;
  lastRound: number;
  /** 一句来源/由头（旁观者口吻，不进正文） */
  note?: string;
}

export interface PlotSeed {
  owner: string;
  target: string;
  goal: string;
  allies?: string[];
  note?: string;
  round: number;
}

function clean(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function plotHash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

const STATUSES: PlotStatus[] = ["lurking", "watching", "closing_in", "done", "abandoned"];

function statusForProgress(p: number, prev: PlotStatus): PlotStatus {
  if (prev === "done" || prev === "abandoned") return prev;
  if (p >= 60) return "closing_in";
  if (p >= 25) return "watching";
  return "lurking";
}

export function normalizePlots(raw: unknown): NpcPlot[] {
  if (!Array.isArray(raw)) return [];
  const out: NpcPlot[] = [];
  for (const x of raw.slice(-PLOT_MAX * 2)) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const owner = clean(o.owner, 30);
    const target = clean(o.target, 30);
    const goal = clean(o.goal, 160);
    if (!owner || !target || !goal) continue;
    const progress = Math.max(0, Math.min(100, Math.trunc(Number(o.progress) || 0)));
    const prevStatus = STATUSES.includes(o.status as PlotStatus) ? (o.status as PlotStatus) : "lurking";
    const status = prevStatus === "done" || prevStatus === "abandoned" ? prevStatus : statusForProgress(progress, prevStatus);
    const allies = Array.isArray(o.allies)
      ? Array.from(new Set(o.allies.map((a) => clean(a, 30)).filter((a) => a && a !== owner))).slice(0, 6)
      : [];
    out.push({
      id: clean(o.id, 48) || `plot-${plotHash(`${owner}|${target}|${goal}`)}`,
      owner,
      allies,
      target,
      goal,
      status,
      progress,
      createdRound: Math.max(0, Math.trunc(Number(o.createdRound) || 0)),
      lastRound: Math.max(0, Math.trunc(Number(o.lastRound) || 0)),
      ...(clean(o.note, 120) ? { note: clean(o.note, 120) } : {}),
    });
  }
  return out.slice(-PLOT_MAX);
}

/**
 * 一笔新的暗谋落账：同一主使 + 同一目标 + 同一件事 → 合并（进度加点、帮手并进来、更新轮次）；
 * 否则新开一条，初始进度 15。满了丢最旧的（不丢进度最高的那件）。
 */
export function upsertPlot(plots: NpcPlot[] | undefined, seed: PlotSeed): NpcPlot[] {
  const list = normalizePlots(plots);
  const owner = clean(seed.owner, 30);
  const target = clean(seed.target, 30);
  const goal = clean(seed.goal, 160);
  const round = Math.max(0, Math.trunc(seed.round) || 0);
  if (!owner || !target || !goal) return list;
  const allies = (seed.allies || []).map((a) => clean(a, 30)).filter((a) => a && a !== owner);
  const sameGoal = (a: string, b: string) => a === b || a.includes(b) || b.includes(a);
  const idx = list.findIndex((p) => p.owner === owner && p.target === target && sameGoal(p.goal, goal));
  if (idx >= 0) {
    const old = list[idx];
    const next: NpcPlot = {
      ...old,
      goal: old.goal.length >= goal.length ? old.goal : goal,
      allies: Array.from(new Set([...old.allies, ...allies])).slice(0, 6),
      progress: Math.min(100, Math.max(old.progress, 15) + 8),
      lastRound: Math.max(old.lastRound, round),
      status: old.status === "done" || old.status === "abandoned" ? old.status : statusForProgress(old.progress + 8, old.status),
      ...(seed.note && !old.note ? { note: clean(seed.note, 120) } : {}),
    };
    return list.map((p, i) => (i === idx ? next : p));
  }
  const fresh: NpcPlot = {
    id: `plot-${plotHash(`${owner}|${target}|${goal}|${round}`)}`,
    owner,
    allies: Array.from(new Set(allies)).slice(0, 6),
    target,
    goal,
    status: "lurking",
    progress: 15,
    createdRound: round,
    lastRound: round,
    ...(clean(seed.note, 120) ? { note: clean(seed.note, 120) } : {}),
  };
  const next = [...list, fresh];
  if (next.length <= PLOT_MAX) return next;
  // 丢：已了结的优先；否则丢进度最低且最早的那条
  const victim = next
    .filter((p) => p.status === "done" || p.status === "abandoned")
    .sort((a, b) => a.lastRound - b.lastRound)[0]
    || [...next].sort((a, b) => a.progress - b.progress || a.createdRound - b.createdRound)[0];
  return next.filter((p) => p !== victim);
}

/** 时间往前走：每过一轮进度 +12，封顶 100；状态跟着进度走（已了结的不再变）。 */
export function advancePlots(plots: NpcPlot[] | undefined, byRounds = 1): NpcPlot[] {
  const steps = Math.max(0, Math.trunc(byRounds));
  if (!steps) return normalizePlots(plots);
  return normalizePlots(plots).map((p) => {
    if (p.status === "done" || p.status === "abandoned") return p;
    const progress = Math.min(100, p.progress + PLOT_PROGRESS_PER_ROUND * steps);
    return { ...p, progress, status: statusForProgress(progress, p.status) };
  });
}

/** 把这件阴谋了结掉（成事 / 不成 / 放手）。 */
export function resolvePlot(plots: NpcPlot[], id: string, status: "done" | "abandoned" = "done"): NpcPlot[] {
  return normalizePlots(plots).map((p) => (p.id === id ? { ...p, status, progress: status === "done" ? 100 : p.progress } : p));
}

/** 正对着某人的阴谋（默认玩家）。 */
export function plotsTargeting(plots: NpcPlot[] | undefined, target: string): NpcPlot[] {
  const t = clean(target, 30);
  return normalizePlots(plots).filter((p) => p.status !== "done" && p.status !== "abandoned" && p.target === t);
}

const PROGRESS_WORD: Record<PlotStatus, string> = {
  lurking: "刚起了念头，还在暗处",
  watching: "已经盯上了，在等时机",
  closing_in: "快收网了，随时会动手",
  done: "已经得手",
  abandoned: "已经收手",
};

/**
 * 主对话提示词里的「暗中图谋」段。写主角的行动时，这些人必须真的会阻碍——
 * 不是背景板，也不是全知：只有图谋里点到的人才知情。
 */
export function buildPlotsContext(plots: NpcPlot[] | undefined, playerName: string): string {
  const list = plotsTargeting(plots, playerName).sort((a, b) => b.progress - a.progress).slice(0, 6);
  if (!list.length) return "";
  const lines: string[] = [
    "## 暗中图谋（已经成立，会真的执行；不是气氛描写）",
    "下面这些人背着你定了一件事，并且已经推进了一段时日。写主角的行动时：",
    "- 若主角要做的事正好撞在这件事上（逃跑、离开藏身处、去某处、找某样东西、接近某人、暴露行踪），他们**会真的出手**：盯梢的跟上、设卡的拦路、传信的把消息递出去、收网的把人截住。不要说「一切顺利」——阻碍或失败要有来由。",
    "- 阻碍要与图谋里写的人、事、力度相称：只是盯着的，不会天上掉下十位长老；已经快收网的，主角很难毫无代价地走出去。",
    "- 主角若无察觉也无反制（没换路、没拆穿盯梢、没找更强的靠山、没反将一军），图谋继续加深；主角若主动反制（换路/甩开/拆穿/搬救兵/提前动手），按她的行动认真推演成不成。",
    "- 只有图谋里点到的人知道这件事；其他人（包括主角除非有线索）并不知情，不许写成全员皆知。",
    "",
  ];
  for (const p of list) {
    const crew = p.allies.length ? `${p.owner}（同伙：${p.allies.join("、")}）` : p.owner;
    lines.push(`- ${crew} → 图谋「${p.goal}」（对着${p.target}；${PROGRESS_WORD[p.status]}，进度 ${p.progress}%${p.note ? `；缘由：${p.note}` : ""}）`);
  }
  return lines.join("\n");
}
