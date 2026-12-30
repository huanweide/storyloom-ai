import { knownParents, recordNpcFamilies, registerNpcChildren } from "./family-life";
import type { FamilyLedger } from "./narrative/types";
import { living, locationOf, type Cards } from "./sect-state";

// 只有双方卡上已有相互家庭关系、共同生活且都愿意时，才安排一次尝试。
export function sectFamilyTime(
  family: FamilyLedger,
  sheets: Cards | null,
  me: string,
  round: number,
  day: number,
) {
  if (!sheets) return family;
  const marks = [];
  for (const [name, card] of Object.entries(sheets)) {
    if (
      !living(card) ||
      !card.orderId ||
      !card.spouse ||
      card.gender !== "女" ||
      card.captive ||
      card.familyPlan === false
    )
      continue;
    const partner = sheets[card.spouse];
    if (
      !living(partner) ||
      partner.spouse !== name ||
      partner.captive ||
      partner.familyPlan === false ||
      !locationOf(card) ||
      locationOf(card) !== locationOf(partner) ||
      partner.orderId !== card.orderId
    )
      continue;
    if (
      family.children.some((c) => c.mother === name) ||
      family.pregnancies.some((p) => p.mother === name && p.status === "active") ||
      family.attempts.some((a) => a.mother === name && (a.status === "pending" || day - a.day < 90))
    )
      continue;
    if (day - (card.settledDay || 1) < 30) continue;
    marks.push({ mother: name, target: card.spouse, kind: "npc", outcome: "completed" });
  }
  const updated = recordNpcFamilies(family, marks, sheets, me, round, day);
  if (updated === family) return updated;
  const added = new Set(updated.attempts.slice(family.attempts.length).map((a) => "attempt_" + a.id));
  for (const event of updated.events) if (added.has(event.id)) event.text = "门中夫妻在住处安家。";
  return updated;
}

export function settleHouseholds(family: FamilyLedger, sheets: Cards, me: string) {
  let result = family;
  const names = ["初禾", "云舒", "小棠", "知远", "青川", "闻溪", "望舒", "明远"];
  for (const child of family.children) {
    const mother = sheets[child.mother];
    if (!mother?.orderId || knownParents(child).includes(me) || child.named) continue;
    const name = names.map((n) => child.mother[0] + n).find((n) => !Object.hasOwn(sheets, n));
    if (!name) continue;
    const next = registerNpcChildren(
      result,
      [{ kind: "name", outcome: "completed", mother: child.mother, target: name }],
      sheets,
      me,
    );
    if (next.changed) {
      result = next.family;
      Object.assign(sheets, next.sheets);
      Object.assign(sheets[name], {
        location: locationOf(mother),
        quarters: "家眷院",
        caregiver: child.mother,
      });
    }
  }
  for (const child of result.children) {
    const card = child.name && sheets[child.name];
    if (!card || card.family?.childId !== child.id || !card.caregiver) continue;
    card.age = child.age;
    card.family.stage = child.stage;
    if (!living(sheets[card.caregiver]))
      card.caregiver = knownParents(child).find((n) => living(sheets[n])) || "";
    if (child.age >= 8 && child.age < 18) card.apprenticeInterest ??= child.talents?.[0] || "制衣";
    if (child.age >= 18 && card.role === "孩子") card.role = card.apprenticeInterest || "行商学徒";
  }
  return result;
}
