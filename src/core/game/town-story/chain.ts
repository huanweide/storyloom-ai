/**
 * 城镇传音 · 三场景规则链（I · 整合层可独立验收部分）
 *
 * 对应 I 单第 1、10 节：
 *   「有人赴约前发出一条短讯 → 断联 → 亲友因失约开始追问 → 玩家在城外打开同一条传音
 *     → 回城发现两人交谈 → 听到有限见闻 → 选是否介入 → 下一回合只消费玩家已知结果。」
 *   把无声失联、发后死亡、最终生还做成三种确定性测试，**不是随机任务表**。
 *
 * 世界真相一经发生就固定；后来的叙述尊重历史。玩家只消费自己已知的结果：
 *   - A 记持有者私人记忆，十年后仍可召回受辱与纠错；
 *   - B 依「知道」而非「关系」规划亲友追问；
 *   - C 冻结已发原文、拒绝死后补发；
 *   - E 只投影可感知的现场（白名单、问号/叹号）；
 *   - F 处理离场/死亡/冲突并让旧操作失效；
 *   - projection 拦截公开行混入机密、按观察者绑代号。
 *
 * 纯规则链：不写库、不推进真实时间、不请求模型、不碰共享入口。
 * 仅为整合者提供「规则保底」的参考编排与待接测试；真实接入由 I 接线。
 */
import { remember, recall, type Memory } from "./memory";
import { planConcern, type Observer } from "./concern";
import { chooseSignal, stepSignal, type Circumstance, type Signal } from "./signal";
import { projectPresence, type FaceView, type GroupView } from "./presence";
import { interruptScene, checkAction, type SceneState, type Change } from "./interrupt";
import { projectEvents, projectSignalsForPlayer, type ProjectableEvent } from "./projection";

export type ScenarioKind = "silent-loss" | "died-after-send" | "survived";

export type ScenarioInput = {
  /** 世界时序（单调非负整数） */
  tick: number;
  /** 发信时刻是否仍在生（发前已死 → 不能发） */
  senderAlive: boolean;
  /** 是否在发出之后才死亡（发后死亡不撤销已发原文） */
  diesAfterSend?: boolean;
  /** 发信人发信后是否仍可表达 */
  canSpeak: boolean;
  /** 是否来得及发出传音 */
  channel: boolean;
  /** 收件人是否可达 */
  recipientReachable: boolean;
  /** 亲友的知情与意愿（整合方按证据算好 knows） */
  observers: readonly Observer[];
  /** 事件主体标识（发信人，用于 B 排除本人） */
  subject: string;
  /** 发信人已冻结的原文（上游按本人已知事实生成） */
  messageText: string;
  /** 现场可见人物与群体 */
  people: readonly FaceView[];
  groups: readonly GroupView[];
  /** 世界事件流（含真凶/隐藏势力，供泄露拦截测试） */
  worldEvents: readonly ProjectableEvent[];
  /** 不可外泄的词（真凶、隐藏势力） */
  secrets: readonly string[];
};

export type ScenarioResult = {
  kind: ScenarioKind;
  /** 传音候选意图（null = 沉默） */
  intent: Signal["mode"] | null;
  /** 传音经状态机推进后的终态 */
  signal: Signal;
  /** 玩家可见传音（failed 不出现） */
  playerSignals: Signal[];
  /** 亲友追问候选（按证据与意愿，不含全知死讯） */
  concerns: ReturnType<typeof planConcern>;
  /** 玩家在现场能感知的人物与 ?/! */
  scene: ReturnType<typeof projectPresence>;
  /** 玩家可见世界事实（已拦截机密） */
  knownEvents: ReturnType<typeof projectEvents>;
  /** 现场变化与旧操作校验 */
  interruption: SceneState;
  actionCheck: ReturnType<typeof checkAction>;
  /** 十年后持有者召回的固定记忆 */
  recalled: Memory[];
  /** 世界真相标记（仅整合验收读取，绝不进公共响应） */
  worldTruth: { senderAlive: boolean; fixedAtTick: number };
};

function baseSignal(input: ScenarioInput): Signal {
  return {
    id: `sig-${input.subject}`,
    eventId: `ev-${input.tick}`,
    from: input.subject,
    to: "樊斯瑞",
    mode: "farewell",
    created: input.tick,
    due: input.tick + 3,
    state: "queued",
    text: input.messageText,
  };
}

function circOf(input: ScenarioInput): Circumstance {
  return {
    tick: input.tick,
    alive: input.senderAlive,
    canSpeak: input.canSpeak,
    channel: input.channel,
    interrupted: false,
    recipientReachable: input.recipientReachable,
    inDanger: false,
    wantsHelp: false,
    protectOther: true,
    trustsOther: true,
    canLeaveMessage: input.canSpeak,
  };
}

const HUMILIATION: Memory = {
  id: "hum-1",
  causeId: "ev-past",
  owner: "白蘅",
  subject: "樊斯瑞",
  tick: 1,
  kind: "humiliation",
  basis: "seen",
  text: "当年在花厅当众受辱",
  pinned: true,
};

/**
 * 跑一条确定性规则链。世界真相在 tick 处固定，后续只按各人「知道」投影；
 * 十年后（tick + 3650*24）受辱记忆仍可召回。
 */
export function runScenario(kind: ScenarioKind, input: ScenarioInput): ScenarioResult {
  const intent = chooseSignal(circOf(input));

  // queued -> sent：发送时复核生存、表达、渠道、时间、非空文字
  let signal = stepSignal(baseSignal(input), circOf(input));
  // 下一拍：仅到期且收件人可达才 delivered；发送人此后死亡不撤销已发原文
  signal = stepSignal(signal, {
    ...circOf(input),
    tick: input.tick + 3,
    // 发后死亡场景：送达时发信人已亡，但已发出的原文不受影响
    alive: input.senderAlive && !(kind === "died-after-send" && input.diesAfterSend !== false),
  });

  const concerns = planConcern(`ev-${input.tick}`, input.subject, input.observers);
  const scene = projectPresence(input.people, input.groups);
  const knownEvents = projectEvents(input.worldEvents, "player", input.secrets);

  // 现场变化：若发信人已死且是核心人物，现场转为 interrupted；旧操作（旧 revision）应 refresh
  let interruption: SceneState = {
    id: `scene-${input.tick}`,
    revision: 1,
    room: "花厅",
    status: "active",
    members: input.people.map((p) => p.token),
    keyPeople: input.people.filter((p) => p.known).map((p) => p.token).slice(0, 2),
    applied: [],
  };
  const changes: Change[] = kind === "died-after-send" && input.people.length >= 2
    ? [{ id: "ch-death", kind: "died", actor: input.people[0].token }]
    : [];
  for (const ch of changes) interruption = interruptScene(interruption, ch);
  const actionCheck = checkAction(interruption, 1); // 拿旧版本提交 → refresh

  // 十年后仍可召回固定记忆（不因时间或琐事丢失）
  let memories: Memory[] = remember([], HUMILIATION);
  const farTick = input.tick + 3650 * 24;
  for (let i = 0; i < 40; i += 1) {
    memories = remember(memories, {
      id: `ord-${i}`, causeId: `ev-${i}`, owner: "白蘅", subject: "樊斯瑞",
      tick: input.tick + i + 1, kind: "ordinary", basis: "told",
      text: `琐事 ${i}`, pinned: false,
    });
  }
  const recalled = recall(memories, "白蘅", ["樊斯瑞"], 3);
  void farTick; // 固定记忆由 pinned 保证，无需逐日遍历

  return {
    kind,
    intent,
    signal,
    playerSignals: projectSignalsForPlayer([signal]),
    concerns,
    scene,
    knownEvents,
    interruption,
    actionCheck,
    recalled,
    worldTruth: {
      senderAlive: input.senderAlive && !(kind === "died-after-send" && input.diesAfterSend !== false),
      fixedAtTick: input.tick,
    },
  };
}
