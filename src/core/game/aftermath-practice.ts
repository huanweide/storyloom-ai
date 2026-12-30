import { applyDualRound } from "./body-flow";
import { adultCard, pointsOfCard, practiceTogether } from "./practice";
import type { Context } from "./battle-exchange";

type Card = Context["sheets"][string];
const ESSENCE_SPIRIT = 12;
const ESSENCE_GAIN = 3;

export function canPractice(card: Card) {
  return adultCard(card) && !card.battleCaptive && !card.unconscious && !card.sleeping &&
    !card.status?.unconscious && !card.status?.sleeping && !card.status?.dead &&
    !card.status?.fainted && !card.trainingState?.fainted && !card.captive &&
    (card.status?.hp ?? 100) > 5;
}

function measure(card: Card) {
  return {
    hp: Number.isFinite(card.status?.hp) ? card.status.hp as number : 100,
    spirit: Number.isFinite(card.status?.spirit) ? card.status.spirit as number : 100,
    experience: Number.isSafeInteger(card.practice?.xp?.dual) ? card.practice.xp.dual as number : 0,
    points: pointsOfCard(card),
    realm: String(card.cultivation?.realm || card.realm || ""),
  };
}

export function practiceOffer(actor: Card) {
  const spirit = measure(actor).spirit;
  return { spirit, cost: ESSENCE_SPIRIT, bonus: ESSENCE_GAIN, canInvest: spirit >= ESSENCE_SPIRIT };
}

export function settlePractice(
  c: Context,
  participants: {name: string; alias: string}[],
  key: string,
  invest: boolean,
) {
  if (participants.length !== 2 || participants[0].name === participants[1].name) {
    throw Error("请重新核对同修者。");
  }
  const cards = participants.map(person => c.sheets[person.name]);
  if (!cards.every(canPractice)) throw Error("眼下无法运功。");
  const before = cards.map(measure);
  if (invest && !practiceOffer(cards[0]).canInvest) throw Error("凝炼精元所需的灵力不足。");
  const cost = invest ? ESSENCE_SPIRIT : 0;
  const growth = practiceTogether(c.sheets, participants.map(p=>p.name), ["dual"], key, 5 + (invest ? ESSENCE_GAIN : 0));
  if (!growth) throw Error("这一周天已有记录。");
  const people = cards.map((card, i) => {
    const balance = before[i].spirit - (i === 0 ? cost : 0);
    card.status = applyDualRound({ ...card.status, spirit: balance }, "success").status;
    return {
      name: participants[i].alias, before: before[i], after: measure(card),
      breakthrough: growth[i].growth.breakthrough,
    };
  });
  return { round: c.round, essenceCost: cost, people };
}

export type PracticeReceipt = ReturnType<typeof settlePractice>;
