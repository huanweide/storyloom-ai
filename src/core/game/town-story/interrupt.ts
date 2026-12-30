/**
 * 城镇传音 · 现场能否继续与旧操作失效（F）
 *
 * 判据（来自分工单 F）：
 *   ① 规则层收到「已经发生的改变」才处理；无关者离开、重复通知、已关闭事件
 *      不得重复加版本号；此对象生命周期内按 change.id 幂等。
 *   ② 有效离场、死亡、失去行动能力者退出参与名单。
 *   ③ 仍有至少两人且关键人物都在，普通人离开后可继续（active）。
 *   ④ 失去核心对象或现场冲突 → interrupted；少于两人或明确散场 → closed。
 *      冲突只处理现场参与者或上游明确传入的全场冲突（actor 缺省）。
 *   ⑤ 有效改变 revision 只加一。
 *   ⑥ checkAction 提交前/模型返回后复用：版本不一致先 refresh，同版本再查
 *      closed / paused / 目标是否还在；不抛让界面卡死的异常。
 *
 * 纯规则模块：不实现战斗、不改攻击接口、不吞并旧存档、不恢复说不出口的台词。
 */
export type SceneState = {
  id: string;
  revision: number;
  room: string;
  status: "active" | "interrupted" | "closed";
  members: string[];
  keyPeople: string[];
  applied: string[];
};

export type Change = {
  id: string;
  kind: "left" | "died" | "incapacitated" | "conflict" | "dispersed";
  actor?: string;
};

function clean(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/**
 * 应用一条已发生的现场变化，返回新 SceneState（输入只读）。
 * 无效变化只登记 applied（幂等），不加 revision。
 */
export function interruptScene(s: SceneState, change: Change): SceneState {
  if (!s || typeof s !== "object") return s;
  if (!change || typeof change !== "object") return { ...s };
  const cid = clean(change.id);
  if (!cid) return { ...s };
  // 已关闭事件不再处理；相同 change.id 幂等
  if (s.status === "closed" || s.applied.includes(cid)) return { ...s };

  const applied = [...s.applied, cid];
  const actor = clean(change.actor);
  const inScene = actor.length > 0 && s.members.includes(actor);

  let members = [...s.members];
  let status: SceneState["status"] = s.status;
  let effective = false;

  if (change.kind === "left" || change.kind === "died" || change.kind === "incapacitated") {
    if (inScene) {
      members = members.filter((m) => m !== actor);
      effective = true;
      if (s.keyPeople.includes(actor)) status = "interrupted";
    }
  } else if (change.kind === "conflict") {
    // 无 actor = 上游明确传入的全场冲突；有 actor 则须是现场参与者
    if (!actor || inScene) {
      effective = true;
      status = "interrupted";
    }
  } else if (change.kind === "dispersed") {
    effective = true;
    status = "closed";
    members = [];
  }

  // 少于两人 → closed（优先级高于 interrupted）
  if (members.length < 2) status = "closed";
  // 已中断的现场不会因普通人继续离开而自动恢复
  if (s.status === "interrupted" && status !== "closed") status = "interrupted";

  return {
    ...s,
    members,
    status,
    applied,
    revision: effective ? s.revision + 1 : s.revision,
  };
}

/**
 * 提交前与模型返回后复用的操作校验。永不抛异常。
 *   版本不一致 → refresh；同版本依次查 closed / paused / 目标是否已离场；否则 ok。
 */
export function checkAction(
  s: SceneState,
  expected: number,
  target?: string,
): "ok" | "refresh" | "gone" | "paused" | "closed" {
  if (!s || typeof s !== "object") return "refresh";
  if (!Number.isSafeInteger(expected) || expected !== s.revision) return "refresh";
  if (s.status === "closed") return "closed";
  if (s.status === "interrupted") return "paused";
  const t = clean(target);
  if (t && !s.members.includes(t)) return "gone";
  return "ok";
}
