import { traitNames, type TraitName } from "./combat-traits";
const intent: Record<TraitName, RegExp> = {
  毒伤: /毒伤|中毒|毒性|涂毒|毒素|带毒|淬毒|毒雾/,
  虚弱: /软绵|无力|虚弱|脱力|乏力|削弱.{0,4}(力|攻击)|力气.{0,4}(消|减)/,
  灼伤: /灼伤|烧伤|燃烧|灼烧|引燃/,
  流血: /流血|失血|出血/,
  迟缓: /迟缓|减速|冻僵|步履沉重|动作变慢/,
  破甲: /破甲|削弱.{0,3}防御|碎甲/,
  汲取: /吸血|汲取|吸取气血/,
  抗毒: /解毒|抗毒|防毒|百毒不侵|抵御毒|抵抗毒/,
  护体: /护体|护盾|减伤|卸力/,
  回气: /回气|恢复.{0,3}(内力|真气)|吐纳/,
  生息: /回血|恢复.{0,3}气血|自愈|生息/,
  反震: /反震|反伤|反弹/,
  迅捷: /迅捷|提速|加速|身轻如燕/,
  强攻: /强攻|增伤|力量增强|提高.{0,3}攻击/,
};

export function intentOf(brief: string) {
  const clauses = brief
    .split(/[，。,；;、]/)
    .filter((t) => !/(不要|不带|别|不含|不需要|去掉|免去|不能有)/.test(t));
  const allowed = clauses.join("，");
  const matches = traitNames.filter((t) =>
    clauses.some(
      (part) =>
        intent[t].test(part) && !(t === "毒伤" && intent.抗毒.test(part) && !/(敌|对方|击中)/.test(part)),
    ),
  );
  return { allowed, matches };
}
