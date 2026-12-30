/**
 * 玩家行为遥测（W10b）——系统性能之外，回答「玩家在游戏里怎么走」：
 *   · 选项分布（选了第几个 / 自填 / 空过）
 *   · 动作类型与判定档位分布（未定 / 得手 / 有代价 / 受阻 / 丧命）
 *   · 会话停在哪一轮（流失轮次直方图）
 *   · 同一游戏本是否重开过（重开率）
 *
 * 只记行为形状（类型、编号、长度、结果），不记玩家原文。
 */
import { prisma } from "@/lib/prisma";

export interface PlayerActionInput {
  projectId?: string | null;
  sagaId?: string | null;
  sessionId: string;
  round: number;
  actionType: string;
  selectedOption?: number | null;
  isCustom?: boolean;
  isPass?: boolean;
  inputLength?: number;
  light?: boolean;
  outcome?: string | null;
  relationChanges?: number;
  optionsCount?: number;
}

export interface PlayerActionRecord {
  projectId: string | null;
  sagaId: string | null;
  sessionId: string;
  round: number;
  actionType: string;
  selectedOption: number | null;
  isCustom: boolean;
  isPass: boolean;
  inputLength: number;
  light: boolean;
  outcome: string | null;
  relationChanges: number;
  optionsCount: number;
}

/** 归一化一条玩家行为记录（纯函数，测试友好）。 */
export function buildPlayerActionRecord(input: PlayerActionInput): PlayerActionRecord {
  const selectedOption =
    typeof input.selectedOption === "number" && Number.isFinite(input.selectedOption)
      ? Math.trunc(input.selectedOption)
      : null;
  const actionType = (input.actionType || "custom").trim() || "custom";
  return {
    projectId: input.projectId ?? null,
    sagaId: input.sagaId ?? null,
    sessionId: input.sessionId,
    round: Number.isFinite(input.round) ? Math.max(0, Math.trunc(input.round)) : 0,
    actionType,
    selectedOption,
    isCustom: input.isCustom ?? (actionType === "custom" && selectedOption === null),
    isPass: input.isPass ?? actionType === "pass",
    inputLength: Math.max(0, Math.trunc(input.inputLength ?? 0)),
    light: !!input.light,
    outcome: input.outcome ?? null,
    relationChanges: Math.max(0, Math.trunc(input.relationChanges ?? 0)),
    optionsCount: Math.max(0, Math.trunc(input.optionsCount ?? 0)),
  };
}

export interface PlayerBehaviorSummary {
  totalTurns: number;
  sessions: number;
  /** 这一轮是怎么出手的：option_1..option_N / custom / pass */
  pickMix: Record<string, number>;
  pickShare: Record<string, number>;
  optionShare: number;
  customShare: number;
  passShare: number;
  actionTypeMix: Record<string, number>;
  outcomeMix: Record<string, number>;
  lightShare: number;
  avgRelationChanges: number;
  avgOptionsOffered: number;
  /** 会话停在哪一轮（流失轮次直方图）：{ "1": n, "2": n, ... } */
  stopRoundHistogram: Record<string, number>;
  /** 停在 1–2 轮就离开的会话占比（早期流失率） */
  earlyDropRate: number;
  sagasWithPlay: number;
  sagasRestarted: number;
  restartRate: number;
}

type LogRow = {
  actionType: string;
  selectedOption?: number | null;
  isCustom?: boolean;
  isPass?: boolean;
  light?: boolean;
  outcome?: string | null;
  relationChanges?: number;
  optionsCount?: number;
  sagaId?: string | null;
};

type SessionRow = {
  id: string;
  sagaId?: string | null;
  currentRound: number;
};

/** 纯函数：把行为日志 + 会话列表汇总成玩家侧指标。 */
export function summarizePlayerBehavior(
  logs: LogRow[],
  sessions: SessionRow[]
): PlayerBehaviorSummary {
  const totalTurns = logs.length;
  const pickMix: Record<string, number> = {};
  const actionTypeMix: Record<string, number> = {};
  const outcomeMix: Record<string, number> = {};
  let optionPicked = 0;
  let custom = 0;
  let pass = 0;
  let light = 0;
  let relationSum = 0;
  let optionsSum = 0;

  for (const l of logs) {
    const key =
      l.isPass ? "pass"
        : typeof l.selectedOption === "number" ? `option_${l.selectedOption}`
          : l.isCustom ? "custom"
            : (l.actionType || "other");
    pickMix[key] = (pickMix[key] || 0) + 1;
    if (key.startsWith("option_")) optionPicked++;
    if (key === "custom") custom++;
    if (key === "pass") pass++;
    actionTypeMix[l.actionType || "other"] = (actionTypeMix[l.actionType || "other"] || 0) + 1;
    const oc = l.outcome || "unknown";
    outcomeMix[oc] = (outcomeMix[oc] || 0) + 1;
    if (l.light) light++;
    relationSum += Math.max(0, l.relationChanges || 0);
    optionsSum += Math.max(0, l.optionsCount || 0);
  }

  const pickShare: Record<string, number> = {};
  if (totalTurns > 0) {
    for (const k of Object.keys(pickMix)) {
      pickShare[k] = Math.round((pickMix[k] / totalTurns) * 1000) / 1000;
    }
  }

  const stopRoundHistogram: Record<string, number> = {};
  for (const s of sessions) {
    const r = String(Math.max(0, Math.trunc(s.currentRound || 0)));
    stopRoundHistogram[r] = (stopRoundHistogram[r] || 0) + 1;
  }
  const earlyStops = sessions.filter((s) => (s.currentRound || 0) <= 2).length;

  const bySaga = new Map<string, number>();
  for (const s of sessions) {
    if (!s.sagaId) continue;
    bySaga.set(s.sagaId, (bySaga.get(s.sagaId) || 0) + 1);
  }
  const sagasWithPlay = bySaga.size;
  const sagasRestarted = [...bySaga.values()].filter((n) => n > 1).length;

  const round3 = (n: number) => Math.round(n * 1000) / 1000;

  return {
    totalTurns,
    sessions: sessions.length,
    pickMix,
    pickShare,
    optionShare: totalTurns > 0 ? round3(optionPicked / totalTurns) : 0,
    customShare: totalTurns > 0 ? round3(custom / totalTurns) : 0,
    passShare: totalTurns > 0 ? round3(pass / totalTurns) : 0,
    actionTypeMix,
    outcomeMix,
    lightShare: totalTurns > 0 ? round3(light / totalTurns) : 0,
    avgRelationChanges: totalTurns > 0 ? round3(relationSum / totalTurns) : 0,
    avgOptionsOffered: totalTurns > 0 ? round3(optionsSum / totalTurns) : 0,
    stopRoundHistogram,
    earlyDropRate: sessions.length > 0 ? round3(earlyStops / sessions.length) : 0,
    sagasWithPlay,
    sagasRestarted,
    restartRate: sagasWithPlay > 0 ? round3(sagasRestarted / sagasWithPlay) : 0,
  };
}

/** 写一条玩家行为遥测；失败由调用方兜底，不影响本回合。 */
export async function recordPlayerAction(input: PlayerActionInput): Promise<void> {
  const rec = buildPlayerActionRecord(input);
  await prisma.playerActionLog.create({ data: rec });
}

/** 从数据库汇总玩家行为指标（可按游戏本过滤）。 */
export async function getPlayerBehaviorSummary(filter?: { sagaId?: string }): Promise<PlayerBehaviorSummary> {
  const where = filter?.sagaId ? { sagaId: filter.sagaId } : {};
  const [logs, sessions] = await Promise.all([
    prisma.playerActionLog.findMany({
      where,
      orderBy: { createdAt: "asc" },
      select: {
        actionType: true, selectedOption: true, isCustom: true, isPass: true,
        light: true, outcome: true, relationChanges: true, optionsCount: true, sagaId: true,
      },
    }),
    prisma.gameSession.findMany({
      where: filter?.sagaId ? { sagaId: filter.sagaId } : {},
      select: { id: true, sagaId: true, currentRound: true },
    }),
  ]);
  return summarizePlayerBehavior(logs as LogRow[], sessions as SessionRow[]);
}
