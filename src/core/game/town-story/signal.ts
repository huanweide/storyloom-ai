/**
 * 城镇传音 · 求救、告别与传音送达（C）
 *
 * 判据（来自分工单 C）：
 *   ① chooseSignal 只给候选用途，不伪造原话和感情；允许沉默；
 *      需要信任、有传音渠道、当事人仍在生且有表达机会；风险中可求助，
 *      保护对方可能只告别或示警；没有「爱你」的已知证据绝不补告白。
 *   ② 文字由上游按本人已知事实生成、传入后冻结；本层不自动发给所有好友。
 *   ③ queued 发送时复核生存/表达/联系权限/打断/时间/非空文字，发不出即 failed，
 *      不允许死后补发；sent 表示已有效发出，下一次 step 且 tick>=due 且收件人可接收
 *      才 delivered；发送人此后死亡不撤销已发原文；暂时不可达继续 sent 等待。
 *   ④ delivered 与 failed 终态不变、不改时间；禁止回拨时钟；失败内容交由上层过滤。
 *
 * 只做意图与投递规则，不新建聊天服务；不决定收件人得知死因、位置或真实身份。
 */
export type Signal = {
  id: string;
  eventId: string;
  from: string;
  to: string;
  mode: "help" | "farewell" | "warning" | "entrust";
  created: number;
  due: number;
  state: "queued" | "sent" | "delivered" | "failed";
  sentAt?: number;
  deliveredAt?: number;
  text: string;
};

export type Circumstance = {
  tick: number;
  alive: boolean;
  canSpeak: boolean;
  channel: boolean;
  interrupted: boolean;
  recipientReachable: boolean;
  inDanger: boolean;
  wantsHelp: boolean;
  protectOther: boolean;
  trustsOther: boolean;
  canLeaveMessage: boolean;
};

function validTick(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
}

/** 当事人是否仍具备表达与发出一条传音的条件 */
function canExpress(c: Circumstance): boolean {
  return c.alive && c.canSpeak && c.channel && !c.interrupted && c.canLeaveMessage;
}

/**
 * 候选用途。沉默（null）永远是合法结果：没有明确证据就不生成告别、更不补告白。
 *   - 不在生 / 无渠道 / 被打断 / 无表达机会 → 沉默
 *   - 危险中且想求救 → help（求救不必以信任为前提）
 *   - 不信任对方 → 沉默
 *   - 想保护对方：危险临近 → warning，否则 → farewell（只表意图，不写内容）
 */
export function chooseSignal(c: Circumstance): Signal["mode"] | null {
  if (!c || !canExpress(c)) return null;
  if (c.inDanger && c.wantsHelp) return "help";
  if (!c.trustsOther) return null;
  if (c.protectOther) return c.inDanger ? "warning" : "farewell";
  if (c.wantsHelp) return "help";
  return null;
}

/**
 * 推进一条传音的状态机。输入只读，返回新对象。
 *   queued --(发送复核通过)--> sent --(下一 step 且 tick>=due 且收件人可达)--> delivered
 *   queued --(复核失败)--> failed
 *   delivered / failed 为终态；时钟回拨一律忽略。
 */
export function stepSignal(old: Signal, c: Circumstance): Signal {
  if (!old || typeof old !== "object") return old;
  // 终态不再变化，不改时间
  if (old.state === "delivered" || old.state === "failed") return { ...old };
  // 禁止回拨时钟：当前时序早于创建时刻则忽略
  if (!validTick(c?.tick) || c.tick < old.created) return { ...old };

  if (old.state === "queued") {
    const ok =
      canExpress(c) &&
      typeof old.text === "string" &&
      old.text.trim().length > 0 &&
      validTick(old.created) &&
      validTick(old.due);
    if (!ok) return { ...old, state: "failed" };
    return { ...old, state: "sent", sentAt: c.tick };
  }

  // sent：已有效发出，此后发送人存亡不影响；下一次 step 且到期、收件人可接收才投递
  if (c.tick >= old.due && c.recipientReachable) {
    return { ...old, state: "delivered", deliveredAt: c.tick };
  }
  return { ...old };
}
