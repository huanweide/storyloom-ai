import {
  actionOf,
  costs,
  energy,
  hostProgress,
  minEnergy,
  moveCost,
  quote,
  response,
  spend,
} from "./rain-service";
import { BROTHEL_TIERS, BROTHEL_NAME, normalizeBrothelState, emptyBrothelState, isBrothelBanned } from "./brothel";
import { applyMoneyChanges, normalizeEconomy } from "./economy";
import { adjustRepute } from "./reputation";
import { recordIntimacy } from "./brothel-intimacy";
import { applyRelationDelta, seedRelationState } from "./relation-state";
import { streetAlive, streetCharm } from "./town-residents";
import { normalizeClock, advanceClock, PERIOD_NAMES } from "./world-clock";
import { drawVisitor } from "./rain-visitors";
import { hatredOf, resent } from "./world-hatred";
import { harvest, noteIntel, readIntel, disclose } from "./world-intelligence";
import { TRAINING_BUTTONS } from "./training-buttons";
import { normalizeTrainingGender } from "./training-gender";
import { appendEvent } from "./world-memory";

type Row = Record<string, any>;
export type RainState = { session: string; me: string; round: number; sheets: Row; ext: Row; relations?: Row };
const ranks = [...BROTHEL_TIERS, "掌事", "楼主"];
const limits = [0, 12, 30, 60, 100, 165, 260];
const menu: Record<string, string> = {
  footjob: "三寸金莲",
  deepthroat: "探骊珠",
  oral: "含英",
  cunnilingus: "采莲",
  vaginal: "云雨",
  anal: "后庭花",
  voluntary_sex: "鸳鸯交颈",
  cowgirl: "飞燕乘风",
  intercrural: "并蒂莲",
  nipple_play: "点绛",
  ball_massage: "掌中珠",
  prostate_massage: "玉关",
  edge_start: "欲迎还拒",
  edge_stroke: "轻拢慢捻",
  edge_hold: "留春",
  edge_abort: "收弦",
  handjob: "纤纤玉手",
  titjob: "雪拥双峰",
  rimming: "探幽",
  self_masturbation: "独怜花",
};
const performers = [
  { name: "柳眠", price: 60 },
  { name: "谢折枝", price: 55 },
  { name: "白蘅", price: 180 },
];
export const relationFor = (s: RainState, name: string) =>
  seedRelationState({ existing: s.sheets[name]?.relationState, score: s.relations?.[name]?.level });
const adult = (s: Row) =>
  !!s &&
  (!s.age || parseInt(s.age, 10) >= 18) &&
  !s.minor &&
  !s.isMinor &&
  streetAlive(s) &&
  !s.trainingState?.fainted;
export function money(s: RainState, delta: number, reason: string) {
  const econ = normalizeEconomy(s.ext.economy, "");
  if (econ.wallet.amount + delta < 0) throw Error("钱囊不足");
  s.ext.economy = { ...econ, wallet: applyMoneyChanges(econ.wallet, [{ who: "主角", delta, reason }]).next };
}
export function remember(s: RainState, n: string, line: string) {
  s.ext.npcEvents = appendEvent(s.ext.npcEvents, {
    line,
    kind: "deed",
    who: [s.me, n],
    knownBy: [s.me, n],
    round: s.round,
    weight: "notable",
    turnId: null,
    source: "panel",
    action: "rain:visit",
    target: n,
    outcome: line.slice(0, 75),
  });
}
function profile(s: RainState) {
  const actor = s.sheets[s.me] || {};
  const p = actor.rainCareer || {};
  const xp = Number(p.xp) || 0;
  const tier = Math.max(0, limits.filter((x) => xp >= x).length - 1);
  const seat: Row | null = p.seat || null;
  const member = s.ext.brothel?.members?.find((x: Row) => x.name === s.me && x.entry === "willing");
  return { actor, p, xp, tier, seat, member, charm: streetCharm(actor) };
}
export function rainView(s: RainState) {
  const { actor, p, xp, tier, seat, member, charm } = profile(s);
  const n = seat?.name,
    other = s.sheets[n];
  const npc = other || {};
  const axes = relationFor(s, n).axes;
  const mine = normalizeTrainingGender(actor.gender),
    theirs = normalizeTrainingGender(npc.gender);
  const opposite = mine !== theirs;
  const can = seat?.agreed && adult(actor) && adult(npc) && !seat.art;
  const choices =
    seat && adult(actor) && adult(npc)
      ? TRAINING_BUTTONS.filter((b) => b.tab === "sex" && menu[b.id] && !b.danger)
          .filter(
            (b) =>
              opposite ||
              !(
                mine === "female"
                  ? [
                      "titjob",
                      "vaginal",
                      "voluntary_sex",
                      "cowgirl",
                      "ball_massage",
                      "prostate_massage",
                      "deepthroat",
                      "oral",
                      "edge_stroke",
                      "anal",
                    ]
                  : ["cunnilingus", "vaginal", "cowgirl", "titjob", "voluntary_sex"]
              ).includes(b.id),
          )
          .map((b) => ({ id: b.id, label: menu[b.id], cost: moveCost(b.id) }))
      : [];
  const board = Object.values(s.sheets)
    .filter((x) => x?.rainCareer?.xp || performers.some((v) => v.name === x?.name))
    .map((x) => ({
      name: x.name,
      score: x.rainCareer?.xp || ({ 白蘅: 100, 柳眠: 45, 谢折枝: 30 } as Row)[x.name],
    }))
    .sort((a, b) => b.score - a.score);
  return {
    actor: { name: s.me, stamina: energy(actor), gender: mine, role: actor.role || "本席主人" },
    receipt: p.receipt,
    member: !!member,
    rank: ranks[tier],
    xp,
    next: limits[tier + 1],
    charm,
    art: !!p.art,
    topics: p.topics?.length || 0,
    performers: performers.filter((x) => adult(s.sheets[x.name])),
    board,
    redeem: member?.contract?.redeemPrice,
    earnings: member?.privatePurse || 0,
    served: member?.served || 0,
    ledger: s.ext.brothel?.ledger?.slice(-5) || [],
    seat: seat
      ? {
          ...seat,
          name: seat.name as string,
          requested: String(seat.requested || ""),
          lines: seat.lines as Row[],
          progress: hostProgress(seat),
          pay: quote(seat, npc.rain?.budget),
          axes,
          role: npc.role,
          personality: npc.personality,
          appearance: npc.appearance,
          age: npc.age,
          background: npc.background,
          gender: theirs,
          mine,
          attire: npc.attire,
          selfAttire: actor.attire,
          realm: npc.realm,
          request: npc.rain?.want,
          preference: npc.rain?.preference,
          budget: npc.rain?.budget,
          visits: npc.rain?.visits || 0,
        }
      : null,
    moves: can ? choices : [],
    choices,
    patrons: Object.values(s.sheets)
      .filter((x) => x?.rain?.patron === s.me)
      .map((x) => ({ name: x.name, due: x.rain.due })),
  };
}
export function rainStep(s: RainState, b: Row, ai: Row = {}, rng = Math.random) {
  const { ext, me, round } = s;
  const house = normalizeBrothelState(ext.brothel) || emptyBrothelState();
  if (!house.entered || isBrothelBanned(house, round)) throw Error("请先进入听雨楼");
  ext.brothel = house;
  const { actor, xp, tier, member, seat, charm } = profile(s);
  const clock = normalizeClock(ext.clock);
  const p: Row = (actor.rainCareer = { ...actor.rainCareer });
  const op = b.op;
  if (!adult(s.sheets[me]) && op !== "cancel") throw Error("当前人物不能开席");
  const faction = (rank: string, score: number) => {
    const list = (ext.factions || []).filter((x: Row) => x.name !== BROTHEL_NAME);
    if (list.length >= 6) throw Error("势力名额已满");
    ext.factions = [
      ...list,
      { name: BROTHEL_NAME, contribution: score, rank, joinedRound: member?.joinedRound || round },
    ];
  };
  if (!seat) {
    if (op === "rest") {
      if (energy(actor) >= 100) throw Error("体力已满");
      const before = energy(actor),
        after = spend(actor, -40);
      ext.clock = advanceClock(clock, 1);
      return "歇息一个时段，体力 +" + (after - before) + "，现有 " + after;
    }
    if (op === "join") {
      if (house.members.some((x) => x.name === me) || house.members.length >= 80)
        throw Error("已有契书或楼中满员");
      faction(ranks[tier], xp);
      house.members.push({
        name: me,
        entry: "willing",
        tier: BROTHEL_TIERS[Math.min(4, tier)],
        room: "hall",
        joinedRound: round,
        contract: { kind: "活契", shareHouse: 0.7, shareSelf: 0.3, redeemPrice: 300 },
      });
      p.art = true;
      return "九娘收下名帖，初挂牌只卖艺。";
    }
    if (op === "redeem" && member) {
      money(s, -member.contract.redeemPrice, "听雨楼赎身");
      house.members = house.members.filter((x) => x !== member);
      ext.factions = (ext.factions || []).filter((x: Row) => x.name !== BROTHEL_NAME);
      return "契书已销，旧客仍记得你。";
    }
    if (op === "art" && member) {
      p.art = !p.art;
      return p.art ? "只接才艺席" : "可以接受私邀，仍需双方同意";
    }
    if (op === "patron") {
      const card = s.sheets[b.name];
      if (!adult(card) || card.rain?.patron !== me || clock.day < card.rain.due) throw Error("尚无可领的月例");
      card.rain.due = clock.day + 3;
      money(s, 80, "熟客供养");
      return "收下熟客赠银 80 文";
    }
    if (op === "host" && member) {
      if (energy(actor) < minEnergy) throw Error("至少留出 " + minEnergy + " 点体力再迎客");
      spend(actor, costs.host);
      const repeat = Object.values(s.sheets).filter(
        (x) =>
          x?.rain?.visits && adult(x) && x.name !== me && !ext.partyMembers?.includes(x.name) && hatredOf(x) < 65,
      );
      const guest: Row =
        ai.visitor ||
        (repeat.length && rng() < 0.22
          ? repeat[Math.floor(rng() * repeat.length)]
          : drawVisitor({ ...s.sheets, [me]: true }, charm, tier, rng, ai));
      s.sheets[guest.name] = guest;
      guest.streetSlot = -2;
      guest.status = { ...guest.status, location: "听雨楼·雅间" };
      p.seat = {
        name: guest.name,
        host: true,
        art: !!p.art,
        score: 35,
        lines: [],
        seen: [],
        price: 0,
        turns: 0,
        responded: false,
        spent: costs.host,
        opening: guest.rain.opening || "今日来是想" + guest.rain.want + "。你愿意陪我一会儿吗？",
      };
      remember(s, guest.name, guest.name + "慕名前往听雨楼，点了" + me + "的席。");
      return guest.name + "来访，先看看对方想要什么。";
    }
    if (op === "book") {
      const v = performers.find((x) => x.name === b.name);
      if (!v || v.name === me || !adult(s.sheets[v.name])) throw Error("此人不接待");
      money(s, -v.price, "听雨楼点席 · " + v.name);
      p.seat = {
        name: v.name,
        host: false,
        art: v.name === "白蘅",
        score: 40,
        lines: [],
        seen: [],
        price: v.price,
      };
      return "点席已付 " + v.price + " 文。" + (v.name === "白蘅" ? "白蘅只应琴席。" : "可先交谈或另约私席。");
    }
    throw Error("请先入楼挂牌或选一位相陪");
  }
  const n = seat.name,
    card = s.sheets[n];
  const release = () => {
    if (seat.host && card) {
      card.streetSlot = -1;
      card.status = { ...card.status, location: "坊市" };
    }
    delete p.seat;
  };
  if (op === "cancel") {
    if (seat.host && card) remember(s, n, "本席提前结束 · 互动 " + (seat.turns || 0) + " 轮，未收钱。");
    release();
    ext.clock = advanceClock(clock, 1);
    return seat.host ? "提前散席，未收取席钱，已用体力不返还。" : "已经散席，点席费不退。";
  }
  if (!adult(card)) throw Error("对方无法赴约，请散席");
  const rel = relationFor(s, n);
  const bond = (delta: number, reason: string) => {
    card.relationState = applyRelationDelta(rel, { affection: delta, trust: Math.ceil(delta / 2) }, reason).next;
  };
  if (op === "boundary" && seat.host) {
    seat.art = !seat.art;
    seat.agreed = false;
    seat.last = "";
    seat.requested = "";
    return seat.art ? "本席只卖艺" : "可向对方询问私邀，尚未得到应允";
  }
  if (op === "invite") {
    if (seat.agreed) throw Error("本席已获应允");
    if (seat.host && !seat.turns) throw Error("先与客人交谈");
    if (seat.host && seat.refused) throw Error("对方已拒绝，本席请换其他方式招待");
    if (seat.host && seat.art) throw Error("当前只卖艺");
    if (n === "白蘅" && ((p.topics?.length || 0) < 8 || rel.axes.trust < 35 || rel.axes.affection < 55))
      throw Error("白蘅要听八件不同的见闻，还需信任 35、好感 55");
    if (b.id && !rainView(s).choices.some((x) => x.id === b.id)) throw Error("请改选双方可参与的项目");
    const choices = rainView(s).choices;
    const proposed = choices.find((x) => x.id === b.id);
    const fallback = ai.fallback === true && seat.host && ai.consent === undefined;
    const willing = fallback
      ? card.rain?.privateWish === true && Number(card.age) >= 18 && Number(actor.age) >= 18 && seat.score >= 45
      : ai.consent === true;
    const accepted = hatredOf(card) < 55 && !card.artOnly && willing && seat.score >= 30;
    const preferred =
      choices.find((x) => x.id === ai.requested) ||
      (fallback ? choices[Number(card.rain?.favorite) % choices.length] : undefined);
    if (seat.host) {
      spend(actor, costs.invite);
      seat.spent = (seat.spent || 0) + costs.invite;
    }
    const reply = String(
      (accepted || ai.consent === false ? ai.reply : "") ||
        (accepted
          ? preferred
            ? "可以。我想选「" + preferred.label + "」，你愿意吗？"
            : "好，进屋细谈。"
          : "今天想留在席上说话。"),
    ).slice(0, 180);
    seat.lines = [
      ...seat.lines,
      {
        text: proposed ? "提议 · " + proposed.label : "询问私邀",
        reply,
        change: 0,
        cost: seat.host ? costs.invite : 0,
        reason: accepted ? "同意" : "婉拒",
      },
    ].slice(-18);
    if (!accepted) {
      if (seat.host) seat.refused = true;
      return n + "婉拒了私邀。";
    }
    seat.requested = preferred?.id || "";
    seat.last = "";
    seat.art = false;
    seat.agreed = true;
    return n + "应允私邀，可以随时停下。";
  }
  if (op === "stop") {
    seat.agreed = false;
    seat.last = "";
    seat.requested = "";
    return "已停下，回到闲谈。";
  }
  if (op === "talk" || op === "move" || op === "attend") {
    const move = rainView(s).moves.find((x) => x.id === b.id);
    if (op === "move" && !move) throw Error("此刻不能进行这项互动");
    if (op === "attend" && !seat.host) throw Error("只有接待客人时才能招待");
    const action = op === "attend" ? actionOf(b.id, card, seat) : null;
    const text =
      move && op === "move"
        ? move.label
        : action?.line ||
          String(b.text || "")
            .trim()
            .slice(0, 300);
    if (!text) throw Error("先说点什么");
    const cost = op === "move" ? moveCost(b.id) : seat.host ? (action?.cost ?? costs.talk) : 0;
    if (cost) spend(actor, cost);
    seat.spent = (seat.spent || 0) + cost;
    const feedback = response(card, seat, op, b.id, text, ai);
    const { fresh, key, reply, reason } = feedback;
    const before = seat.score;
    seat.score = Math.max(0, Math.min(100, before + feedback.delta));
    const change = seat.score - before;
    if (fresh) {
      seat.turns = (seat.turns || 0) + 1;
      seat.seen.push(key);
      if (feedback.addressed) seat.responded = true;
      if (typeof ai.nextWant === "string") seat.nextWant = ai.nextWant.slice(0, 60);
    }
    if (op === "move" && ai.consent !== false) {
      seat.last = b.id;
      seat.pulse = (seat.pulse || 0) + 1;
      seat.intimate = true;
    }
    if (ai.consent === false && seat.agreed) {
      seat.agreed = false;
      seat.refused = true;
      seat.last = "";
    }
    if (seat.agreed) seat.requested = ai.requested || (op === "move" ? "" : seat.requested);
    seat.lines = [...seat.lines, { text, reply, change, reason, cost, kind: op, turn: seat.turns || 0 }].slice(
      -18,
    );
    if (fresh) {
      bond(Math.round(feedback.delta / 3), "听雨楼 · " + text.slice(0, 35));
      if (change < 0) s.sheets[n] = resent(card, Math.abs(change), "席间不快", round);
      if (op === "talk" && n === "白蘅") {
        const topic = readIntel(ext.worldIntel).find(
          (x) => x.claim === text && x.source !== "自述" && !["trap", "false"].includes(x.verdict),
        );
        const signature =
          topic?.id ||
          String(ai.topic || "")
            .trim()
            .slice(0, 30);
        if (signature && !(p.topics || []).includes(signature))
          p.topics = [...(p.topics || []), signature].slice(-50);
      }
    }
    ext.worldIntel = harvest(
      disclose(readIntel(ext.worldIntel), text, n),
      reply,
      n,
      ext.places?.known || [],
      Object.keys(s.sheets),
    );
    if (ai.clue && reply.includes(ai.clue))
      ext.worldIntel = noteIntel(ext.worldIntel, {
        claim: ai.clue,
        about: ai.about,
        destination: ai.destination,
        source: n,
      });
    return reason + " · 满意 " + (change > 0 ? "+" : "") + change + (cost ? " · 体力 -" + cost : "");
  }
  if (op !== "finish" || !seat.lines.length) throw Error("先完成一次交谈或互动");
  if (seat.host && (!member || !hostProgress(seat).ready))
    throw Error("接待还没完成。至少三次不同的有效互动，并回应客人的来意。");
  const score = seat.score;
  const pay = quote(seat, card.rain?.budget);
  const gross = seat.host ? pay.gross : seat.price;
  const income = seat.host ? pay.income : 0;
  const title = seat.host ? "接待" : "赴席";
  let note = title + n + " · 满意 " + score;
  if (seat.host) {
    p.receipt = { ...pay, name: n, score, turns: seat.turns, spent: seat.spent, round, day: clock.day };
    note += " · 席钱 " + pay.fee + " + 赏钱 " + pay.tip + " · 楼里 " + (gross - income) + " 文";
  }
  if (seat.host && member) {
    money(s, income, "听雨楼分成");
    member.served = (member.served || 0) + 1;
    member.privatePurse = (member.privatePurse || 0) + income;
    house.shifts = [
      ...house.shifts,
      {
        day: clock.day,
        period: clock.period,
        members: [me],
        income: gross,
        houseShare: gross - income,
        selfShare: income,
        note,
      },
    ].slice(-120);
    p.xp = xp + Math.floor(score / 6) + (score >= 85 ? 5 : 0);
    const level = limits.filter((x) => p.xp >= x).length - 1;
    member.tier = BROTHEL_TIERS[Math.min(4, level)];
    faction(ranks[level], p.xp);
    card.rain.visits++;
    card.rain.lastScore = score;
    if (score >= 85 && card.rain.wealth && rng() < 0.45) {
      card.rain.patron = me;
      card.rain.due = clock.day + 3;
      note += " · 愿每三日供养 80 文";
    }
    note += " · 实收 " + income + " 文" + (level > tier ? " · 晋为" + ranks[level] : "");
  }
  house.ledger = [...house.ledger, { at: Date.now(), round, kind: "income" as const, amount: gross, note }].slice(
    -200,
  );
  bond(score > 65 ? 5 : score < 25 ? -5 : 1, note);
  const fame = seat.host && score >= 60 ? 2 : 0;
  const corruption = seat.intimate ? 2 : 0;
  ext.repute = adjustRepute(ext.repute, { name: me, fame, corruption, round }).book;
  if (seat.intimate)
    s.sheets = recordIntimacy(s.sheets, {
      player: me,
      npc: n,
      round,
      day: clock.day,
      period: PERIOD_NAMES[clock.period],
      summary: note,
      corruptionDelta: corruption,
      intercourse: seat.seen.some((v: string) => ["云雨", "鸳鸯交颈", "飞燕乘风", "后庭花"].includes(v)),
    }).sheets;
  release();
  if (seat.host && s.sheets[n]) {
    s.sheets[n].streetSlot = -1;
    s.sheets[n].status = { ...s.sheets[n].status, location: "坊市" };
  }
  const self = s.sheets[me];
  self.rainCareer = p;
  if (!seat.host) spend(self, -100);
  ext.clock = advanceClock(clock, 1);
  note +=
    (seat.host ? " · 体力 -" + seat.spent + "，余 " + energy(self) : " · 休息完成，体力恢复") +
    " · 堕落 +" +
    corruption +
    " · 名声 +" +
    fame;
  remember(
    s,
    n,
    note +
      " · 席间：" +
      seat.lines
        .slice(-2)
        .map((line: Row) => String(line.text).slice(0, 38))
        .join("、"),
  );
  return note;
}
