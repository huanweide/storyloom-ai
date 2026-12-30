type Card = Record<string, any>;

export function linkedVoice(card: Card | undefined, hero: string) {
  return !!hero && card?.companion?.host === hero;
}

// 传音不会改变人物的位置。实体资格之外，调用方仍须验证场景在场名单。
export function canStandHere(card: Card | undefined, place: string) {
  if (card?.companion && (!card.companion.embodied || !card.companion.beside)) return false;
  const location = String(card?.status?.location || card?.location || "").trim();
  if (!location || !place || /^(未知|未详|行踪不明)$/.test(location)) return true;
  const leaf = (s:string) => s.split(/[›>→／/]/).at(-1)?.trim();
  return leaf(location) === leaf(place);
}

export function companionVoice(card: Card | undefined, hero: string) {
  if (!linkedVoice(card,hero) || !card) return "";
  const link = card.companion;
  return [
    card.name + "，" + (link.embodied ? "已有实体，按真实位置交互" : "无实体，只可传音、提醒和按约定赋能，无法接触实物或亲身参战"),
    String(card.personality || "").slice(0,100), String(card.background || "").slice(0,420),
    String(card.rewardRules || "").slice(0,820),
    "共同经历（旧事不可重新结算）" + [...link.milestones.slice(-5), ...link.memory.slice(-4)].join(" / "),
  ].join("\n");
}
