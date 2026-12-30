/**
 * npc-schedule.ts —— 角色「日程解离态」纯函数模型（包 1 · 全局底座）
 *
 * 处于「候审 / 开庭 / 当值 / 闭关 / 歇息」等职责中的 NPC 进入解离态：
 *   1. NPC 知道自己正在履行当前职责（导出 buildNpcSchedulePrompt 喂入对话/推演上下文）；
 *   2. 侧边栏仍可见角色卡与当前差事状态标签；
 *   3. 锁死常规私交（闲聊 / 交易 / 赠送 / 抚摸），只保留场景合规接入或强行打断入口。
 *
 * 本模块零依赖、纯函数可测，供包 2（公堂）、包 3（活世界/洞府）、包 4（群战）直接消费。
 */

import { isFixedEventActive, type WorldClock } from "./world-clock";

export type NpcDutyKind = "none" | "awaiting_trial" | "in_trial" | "on_duty" | "secluded" | "resting";
export type NpcSceneKind = "town" | "rain" | "court" | "encounter" | "courtyard" | "sect";
export type SocialActionKind = "chat" | "trade" | "gift" | "touch";

export const LOCKED_PRIVATE_ACTIONS: readonly SocialActionKind[] = ["chat", "trade", "gift", "touch"];

export const DUTY_LABELS: Record<Exclude<NpcDutyKind, "none">, string> = {
  awaiting_trial: "候审",
  in_trial: "开庭",
  on_duty: "当值",
  secluded: "闭关",
  resting: "歇息",
};

export interface ScheduleCompliantAction {
  id: string;
  label: string;
}

export interface NpcDetachView {
  detached: boolean;
  kind: NpcDutyKind;
  label: string;
  scene: NpcSceneKind;
  reason: string;
  lockedActions: readonly SocialActionKind[];
  allowedActions: ScheduleCompliantAction[];
  interruptLabel: string;
}

export interface TrialScheduleSnapshot {
  status?: "scheduled" | "hearing" | "closed";
  judge?: string;
  advisor?: string;
  clerk?: string;
  plaintiff?: string;
  defendant?: string;
  witnesses?: string[];
}

export interface ScheduleQueryInput {
  name: string;
  scene: NpcSceneKind;
  clock: WorldClock;
  trial?: TrialScheduleSnapshot | null;
  onDutyNames?: readonly string[];
  secludedNames?: readonly string[];
  restingNames?: readonly string[];
}

const NORMAL_VIEW = (scene: NpcSceneKind): NpcDetachView => ({
  detached: false,
  kind: "none",
  label: "",
  scene,
  reason: "",
  lockedActions: [],
  allowedActions: [],
  interruptLabel: "",
});

function compliantActionsFor(kind: Exclude<NpcDutyKind, "none">, scene: NpcSceneKind): ScheduleCompliantAction[] {
  if (kind === "in_trial" || kind === "awaiting_trial") {
    return [
      { id: "listen", label: "旁听" },
      { id: "pass_note", label: "递话" },
    ];
  }
  if (kind === "on_duty") {
    return [
      { id: "inquire", label: scene === "court" ? "禀报" : "询问" },
      { id: "pass_note", label: "递话" },
    ];
  }
  if (kind === "secluded") {
    return [{ id: "leave_note", label: "留笺" }];
  }
  return [{ id: "leave_note", label: "留话" }];
}

function isTrialParticipant(name: string, trial: TrialScheduleSnapshot): boolean {
  if (!name) return false;
  return (
    trial.judge === name ||
    trial.advisor === name ||
    trial.clerk === name ||
    trial.plaintiff === name ||
    trial.defendant === name ||
    (Array.isArray(trial.witnesses) && trial.witnesses.includes(name))
  );
}

/** 计算单个 NPC 在指定场景与时钟下的解离态 */
export function queryNpcDetachState(input: ScheduleQueryInput): NpcDetachView {
  const name = (input.name || "").trim();
  if (!name) return NORMAL_VIEW(input.scene);

  // 1. 闭关优先级最高（人不露面办事）
  if (input.secludedNames?.includes(name)) {
    return {
      detached: true,
      kind: "secluded",
      label: DUTY_LABELS.secluded,
      scene: input.scene,
      reason: "正在闭关参悟",
      lockedActions: LOCKED_PRIVATE_ACTIONS,
      allowedActions: compliantActionsFor("secluded", input.scene),
      interruptLabel: "打断",
    };
  }

  // 2. 庭审相关（开庭 / 候审）
  const trial = input.trial;
  if (trial && trial.status && trial.status !== "closed" && isTrialParticipant(name, trial)) {
    const inSession = trial.status === "hearing" || isFixedEventActive("court_session", input.clock);
    const kind: Exclude<NpcDutyKind, "none"> = inSession ? "in_trial" : "awaiting_trial";
    const roleHint =
      trial.judge === name ? "升堂主审"
        : trial.plaintiff === name ? "待呈原词"
          : trial.defendant === name ? "在堂候辩"
            : trial.advisor === name || trial.clerk === name ? "随堂听录"
              : "候传作证";
    return {
      detached: true,
      kind,
      label: DUTY_LABELS[kind],
      scene: input.scene,
      reason: `${inSession ? "公堂开庭" : "公堂候审"}，${roleHint}`,
      lockedActions: LOCKED_PRIVATE_ACTIONS,
      allowedActions: compliantActionsFor(kind, input.scene),
      interruptLabel: "打断",
    };
  }

  // 3. 当值（巡夜 / 守门 / 值班差事）
  if (input.onDutyNames?.includes(name)) {
    return {
      detached: true,
      kind: "on_duty",
      label: DUTY_LABELS.on_duty,
      scene: input.scene,
      reason: "正在当值守职",
      lockedActions: LOCKED_PRIVATE_ACTIONS,
      allowedActions: compliantActionsFor("on_duty", input.scene),
      interruptLabel: "打断",
    };
  }

  // 4. 歇息（已睡）
  if (input.restingNames?.includes(name)) {
    return {
      detached: true,
      kind: "resting",
      label: DUTY_LABELS.resting,
      scene: input.scene,
      reason: "正在歇息安寝",
      lockedActions: LOCKED_PRIVATE_ACTIONS,
      allowedActions: compliantActionsFor("resting", input.scene),
      interruptLabel: "叫醒",
    };
  }

  return NORMAL_VIEW(input.scene);
}

/** 批量计算一个场景所有在场人物的解离态映射 */
export function resolveSceneSchedule(params: Omit<ScheduleQueryInput, "name"> & { names: readonly string[] }): Record<string, NpcDetachView> {
  const out: Record<string, NpcDetachView> = {};
  for (const raw of params.names) {
    const name = (raw || "").trim();
    if (!name || Object.hasOwn(out, name)) continue;
    out[name] = queryNpcDetachState({ ...params, name });
  }
  return out;
}

/** 判断某常规私交动作是否被当前解离态锁死 */
export function isActionLockedBySchedule(state: NpcDetachView | null | undefined, action: SocialActionKind): boolean {
  if (!state || !state.detached) return false;
  return state.lockedActions.includes(action);
}

/** 导出供对话/推演提示词注入的「职责自知」片段；非解离态返回空串 */
export function buildNpcSchedulePrompt(npcName: string, state: NpcDetachView | null | undefined): string {
  if (!state || !state.detached) return "";
  const sceneName: Record<NpcSceneKind, string> = {
    town: "街市",
    rain: "听雨楼",
    court: "公堂",
    encounter: "游历地界",
    courtyard: "庭院",
    sect: "宗门",
  };
  const where = sceneName[state.scene] || "此处";
  return `【当前职责 · ${state.label}】${npcName}此刻身在${where}，正处于「${state.label}」状态（${state.reason}）。你清楚自己正在履行当前差事，不得像闲散时那样随意寒暄、交易、收礼或亲昵；若对方强行搭话，须按自身立场回应或提醒待办完差事后再议。`;
}
