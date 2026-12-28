type Row = Record<string, any>;
export function hatredOf(person: Row | undefined) {
  return Math.min(100, Math.max(0, Math.round(Number(person?.enmity?.level) || 0)));
}
export function resent<T extends Row>(person: T, delta: number, reason: string, round: number) {
  const level = Math.min(100, Math.max(0, hatredOf(person) + Math.round(delta)));
  const history = Array.isArray(person.enmity?.history) ? person.enmity.history : [];
  return {
    ...person,
    enmity: {
      level,
      history: [...history, { round, reason: reason.slice(0, 95), delta: level - hatredOf(person) }].slice(-8),
    },
  };
}
export function hatredPrompt(person: Row) {
  const level = hatredOf(person);
  if (!level) return "";
  return (
    "对主角仇恨 " +
    level +
    "/100，与好感独立。" +
    (level >= 70
      ? "有机会会报复，畏惧高则隐忍或暗算。"
      : level >= 35
        ? "仍记恨，可能拒绝合作或开高价。"
        : "心有芥蒂。") +
    "起因：" +
    String(person.enmity?.history?.at(-1)?.reason || "旧怨")
  );
}
