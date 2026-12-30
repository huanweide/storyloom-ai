/** 目击者看到的称呼，不能用来索引玩家卡或决定记忆读取权限。 */
export function observedIdentity(me: string, masked: boolean, identified = false): string {
  return masked && !identified ? "蒙面人" : me;
}

export const MASKED_WITNESS_RULE =
  "来者是蒙面人，身份未明。可以记住亲眼所见、报官或转述，不可猜测姓名、套用旧交关系或凭空辨认嗓音。";

/** 仅筛选本次提供给目击者的片段。原始史料、权限名单和同名的角色卡保持不变。 */
export function witnessView(me: string, hidden: boolean) {
  const visible = (line: string) => !hidden || !me || !line.includes(me);
  return {
    actor: observedIdentity(me, hidden),
    rule: hidden ? MASKED_WITNESS_RULE : "",
    visible,
    line: (line: string, fallback = "") => visible(line) ? line : fallback,
  };
}
