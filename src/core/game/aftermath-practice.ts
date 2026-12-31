import { applyDualRound } from "./body-flow";
import { adultCard, pointsOfCard, practiceTogether } from "./practice";
import { artTierOf, practiceGainMul, applyEvolution, evolveArt } from "./artifact-tier";
import { evolutionBrief } from "./evolution-llm";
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
  // 修炼效率随功法品级（2026-12-31 用户令）：金品功法同修一日≈凡品两日——
  // 取两位参与者手上最高品功法的倍率，功法越好练得越快。
  const gainMul = Math.max(1, ...cards.map((card) => {
    const arts = (card.powerPanel?.arts && Array.isArray(card.powerPanel.arts)) ? card.powerPanel.arts : [];
    let best = 1;
    for (const a of arts.slice(0, 14)) {
      const name = String(a?.name || "").trim();
      if (!name) continue;
      const t = artTierOf(name, card, { force: 6 });
      const m = practiceGainMul(t);
      if (m > best) best = m;
    }
    return best;
  }));
  const growth = practiceTogether(c.sheets, participants.map(p=>p.name), ["dual"], key, Math.round((5 + (invest ? ESSENCE_GAIN : 0)) * gainMul));
  if (!growth) throw Error("这一周天已有记录。");
  const people = cards.map((card, i) => {
    const balance = before[i].spirit - (i === 0 ? cost : 0);
    card.status = applyDualRound({ ...card.status, spirit: balance }, "success").status;
    return {
      name: participants[i].alias, before: before[i], after: measure(card),
      breakthrough: growth[i].growth.breakthrough,
    };
  });
  // NPC 自我升级（2026-12-31 第四批用户令）：修炼收束时功法满级者自动进阶——
  // NPC 当场落账（回执记进阶 + 附 LLM 构思提示词供上层写进阶叙事）；
  // 主角返回 offer（含 brief）由玩家自己决定，不代做决定。
  const evolutions: string[] = [];
  const evolutionBriefs: string[] = [];
  const evolutionOffer: Array<{ who: string; art: string; brief: string }> = [];
  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    const arts = (card.powerPanel?.arts && Array.isArray(card.powerPanel.arts)) ? card.powerPanel.arts : [];
    for (const a of arts.slice(0, 14)) {
      const artName = String(a?.name || "").trim();
      if (!artName) continue;
      // 蒙面/别名防护（第六批盲审 F1）：玩家判定必须用**真名**（participants.name），
      // alias 是战阵展示名（蒙面客·甲），蒙面主角会被误判成 NPC 自动落账。
      const realName = participants[i]?.name || "";
      const who = participants[i]?.alias || realName;
      const isPlayer = realName === c.me;
      if (isPlayer) {
        // 主角：纯函数探测（evolveArt 不落账），可升者进 offer 由玩家决定
        if (evolveArt(artName, card)) evolutionOffer.push({ who, art: artName, brief: evolutionBrief(artName, who, card) });
      } else {
        // 构思提示词在落账**前**算——applyEvolution 会改功法名，落账后旧名查档失效
        const brief = evolutionBrief(artName, who, card);
        if (applyEvolution(card, artName)) {
          evolutions.push(`${who}的功法进阶了（${artName}）`);
          evolutionBriefs.push(brief);
        }
      }
    }
  }
  return {
    round: c.round, essenceCost: cost, people,
    ...(evolutions.length ? { evolutions } : {}),
    ...(evolutionBriefs.length ? { evolutionBriefs } : {}),
    ...(evolutionOffer.length ? { evolutionOffer } : {}),
  };
}

export type PracticeReceipt = ReturnType<typeof settlePractice>;
