import { stageAvailable } from "./duet-stage";
import { isExplicitMinor } from "./participant-policy";
import { advanceBeat, availableEnds, endRequest, resolveBeat, tempos, tempoOf } from "./rain-beat";
import { bills, allowedClose, closeness, stageWear, artTurn, guestLook } from "./rain-salon";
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
import {
  BROTHEL_TIERS,
  BROTHEL_NAME,
  normalizeBrothelState,
  emptyBrothelState,
  isBrothelBanned,
} from "./brothel";
import { applyMoneyChanges, normalizeEconomy } from "./economy";
import { adjustRepute } from "./reputation";
import { recordIntimacy } from "./brothel-intimacy";
import { applyRelationDelta, seedRelationState } from "./relation-state";
import { studyFame } from "./study-catalog";
import { streetAlive, streetCharm } from "./town-residents";
import { normalizeClock, advanceClock, PERIOD_NAMES } from "./world-clock";
import { drawVisitor } from "./rain-visitors";
import { hatredOf, resent } from "./world-hatred";
import { harvest, noteIntel, readIntel, disclose } from "./world-intelligence";
import { TRAINING_BUTTONS } from "./training-buttons";
import { normalizeTrainingGender } from "./training-gender";
import { appendEvent } from "./world-memory";

type Row = Record<string, any>;
export type RainState = { items?: import("./types").GameItem[]; session: string; me: string; round: number; sheets: Row; ext: Row; relations?: Row };
const ranks = [...BROTHEL_TIERS, "掌事", "大掌事"];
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

export const relationFor = (s: RainState, name: string) =>
  seedRelationState({ existing: s.sheets[name]?.relationState, score: s.relations?.[name]?.level });
const adult = (s: Row) =>
  !!s &&
  !isExplicitMinor(s) &&
  streetAlive(s) &&
  !s.trainingState?.fainted;
export function money(s: RainState, delta: number, reason: string) {
  const econ = normalizeEconomy(s.ext.economy, "");
  if (econ.wallet.amount + delta < 0) throw Error("钱囊不足");
  s.ext.economy = { ...econ, wallet: applyMoneyChanges(econ.wallet, [{ who: "主角", delta, reason }]).next };
}
export function remember(s: RainState, n: string, line: string, known: string[] = []) {
  s.ext.npcEvents = appendEvent(s.ext.npcEvents, {
    line,
    kind: "deed",
    who: [s.me, n],
    // 谁在场谁知道：旁观者只进 knownBy，不进当事人 who，后来的人得靠口耳相传才知道。
    knownBy: Array.from(new Set([s.me, n, ...known])),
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
  return { actor, p, xp, tier, seat, member, charm: Math.max(0,streetCharm(actor)+studyFame(actor)*10-(actor.powerPanel?.madness?18:0)) };
}
// 各项奖励共用同一张报价，实收不超过本席总价，赏钱不突破来客预算。
function levelBonus(actor: Row, key: string, amount: number) {
  return Math.max(0, Math.floor(Number(actor.rainCareer?.skills?.[key]?.lv) || 1) - 1) * amount;
}
function settlement(actor: Row, seat: Row, budget: number, share?: number) {
  const pay = quote(seat, budget, share);
  if (!seat.host) return pay;
  const extra =
    seat.performed && pay.tip > 0
      ? Math.max(0, Math.min(Math.floor(budget) - pay.gross, levelBonus(actor, "song", 4)+studyFame(actor)*3))
      : 0;
  const gross = pay.gross + extra;
  return {
    ...pay,
    gross,
    tip: pay.tip + extra,
    income: Math.min(gross, pay.income + Math.round(extra * (share ?? 0.3)) + levelBonus(actor, "service", 3)),
  };
}
// 同一个动作从前端、推演、结算取同一方的姓名，避免交换主客身份。
export function describeMove(s: RainState, label: string, lead?: string) {
  if (lead && lead !== "me" && lead !== "partner") throw Error("请重新确认由谁主动");
  const n = s.sheets[s.me]?.rainCareer?.seat?.name;
  return lead === "partner" ? n + "主动 · " + label : s.me + "主动 · " + label;
}
// 挂牌只管交易。内房邀谈与更进一步的意愿，每次都按在场双方的现状核对。
function readyTogether(s: RainState, name: string) {
  const night = s.ext.townVisit?.night;
  return [s.me, name].every((n) => {
    const x = s.sheets[n];
    return adult(x) && !x.away && !x.unavailable && !x.imprisoned && !x.relationState?.imprisoned &&
      x.canParticipate !== false && x.consent !== false && x.relationState?.consent !== false &&
      !s.ext.deaths?.[n] && !night?.sedated?.includes(n) &&
      ![x, x.status, x.trainingState].some(state =>
        state?.sleeping || state?.asleep || state?.fainted || state?.sedated || state?.drunk || state?.unconscious);
  }) && allowedClose(s.sheets[s.me], s.sheets[name]);
}
function baiPromise(s: RainState, name: string) {
  if (name !== "白蘅") return;
  const axes = relationFor(s, name).axes;
  if ((s.sheets[s.me].rainCareer?.topics?.length || 0) < 8 || axes.trust < 35 || axes.affection < 55)
    throw Error("白蘅还记挂着那八件见闻，尚未向你敞开心扉。");
}
export function validateInvitation(s: RainState, b: Row) {
  const me = s.sheets[s.me],
    seat = me?.rainCareer?.seat,
    other = s.sheets[seat?.name];
  if (!seat || !readyTogether(s, seat.name)) throw Error("眼下不宜继续，待清醒后再谈");
  if (b.name !== seat.name) throw Error("请重新确认席上的人。");
  if (b.id) throw Error("先征得同意，再选择互动");
  if (seat.agreed || seat.refused || seat.declinedInvite || seat.incident || hatredOf(other) >= 55)
    throw Error("本席约定已变，请留在席上交谈");
  // 可私邀的雅席沿用直邀入口，内房谈心和挂牌仍走各自的校验。
  if (b.op==="invite" && b.choice==="direct" && !seat.inner && !seat.only && !seat.art && !other.artOnly && (!seat.host || seat.turns)) {
    baiPromise(s,seat.name);
    return;
  }
  if (seat.host ? !seat.turns : !seat.tableDone?.includes("show"))
    throw Error(seat.host ? "先招待来客。" : "先听完这席的节目。");
  if (b.op === "confide" ? seat.inner : !seat.inner || !seat.confided)
    throw Error("先听听对方的心意。");
  if (seat.host && (b.op === "listing" || (b.op === "invite" && seat.art)))
    throw Error("请按本席约定接待。");
  if (b.op === "listing" && seat.listingAsked) throw Error("对方已谈过挂牌的打算。");
  baiPromise(s, seat.name);
}
function returnToTable(seat: Row, refused: boolean) {
  seat.agreed = false;
  seat.inner = false;
  seat.confided = false;
  seat.art = seat.tableArt ?? seat.art;
  seat.coatOff = false;
  seat.gesture = "";
  seat.last = "";
  seat.requested = "";
  seat.lead = "";
  if (refused) seat.refused = true;
  seat.lines = [
    ...(seat.beforePrivate ?? []),
    {
      text: "回到席上",
      reply: refused ? "先停下吧。我们坐下喝杯茶。" : "帐帘收起，又听见了外间的琴声。",
      kind: "stop",
      reason: "回到清谈",
      cost: 0,
      change: 0,
    },
  ].slice(-18);
  delete seat.beforePrivate;
  delete seat.beat;
}
function parlor(s: RainState, b: Row, seat: Row, npc: Row, rng: () => number) {
  if (seat.name !== b.name || seat.host || seat.agreed || seat.inner) throw Error("席面已变，请重新看看");
  const id = b.id,
    key = ["odd", "even"].includes(id)
      ? "guess"
      : ["hookLeft", "hookRight"].includes(id)
        ? "hook"
        : ["potNear", "potFar"].includes(id)
          ? "pot" + (seat.pot?.length || 0)
          : id;
  if ((seat.tableDone || []).includes(key)) throw Error("本席已经做过了");
  const bill = bills(s).find((r) => r.name === seat.name);
  const title = seat.work || bill?.work || "旧曲";
  const art = seat.program || bill?.art;
  let text = "",
    reply = "",
    gain = 0;
  if (id === "show") {
    text = "请赏《" + title + "》";
    gain = 7;
    reply =
      (
        {
          琴: "琴声落下，隔桌的人停住了筷子。",
          舞: "一转身，袖口的铜铃恰好停在最后一拍。",
          茶: "第一盏先温杯，第二盏才递到你手上。",
          棋: "白子点在角上，原本断开的棋筋又活了。",
          画: "笔尖蘸了点淡墨，远山留出一片水色。",
          琵琶: "一声拨弦惊起窗外的雀，席间都静了。",
        } as Row
      )[art] || "一席演罢，满堂喝彩。";
  } else if (id === "tea") {
    text = "斟茶问候";
    gain = 4;
    reply = /冷|慢热|沉静/.test(npc.personality)
      ? "茶温正好。这一盏我慢慢喝。"
      : "难得有人肯陪我好好喝一盏茶。";
  } else if (id === "story") {
    text = "问一段往事";
    gain = 3;
    reply = npc.background || "往日的事，下回再讲吧。";
  } else if (id === "tip") {
    money(s, -10, "席间赏钱 · " + seat.name);
    text = "赏钱";
    gain = 3;
    reply = "这份赏，我记下了。";
    seat.tipPaid = 10;
  } else if (key === "hook") {
    const left = rng() < 0.5,
      win = (id === "hookLeft") === left;
    text = "藏钩 · " + (id === "hookLeft" ? "猜左手" : "猜右手");
    reply =
      seat.name +
      "摊开" +
      (left ? "左" : "右") +
      "手，一枚银钩躺在掌中。" +
      (win ? "被你看穿了。" : "这一杯归你。");
    gain = win ? 7 : 2;
    seat.hook = reply;
  } else if (key.startsWith("pot") && ["potNear", "potFar"].includes(id)) {
    const arrows = seat.pot || [];
    if (arrows.length >= 3) throw Error("三矢已尽");
    const far = id === "potFar",
      points = rng() < (far ? 0.38 : 0.75) ? (far ? 3 : 1) : 0;
    seat.pot = [...arrows, points];
    text = "投壶 · 第" + seat.pot.length + "矢 · " + (far ? "远投" : "近投");
    reply =
      (points ? "竹矢入壶，得" + points + "筹。" : "矢擦过壶沿，落地。") +
      "共" +
      seat.pot.reduce((a: number, b: number) => a + b, 0) +
      "筹。";
    gain = points;
    seat.potReply = reply;
  } else if (key === "guess") {
    const count = 1 + Math.floor(rng() * 8),
      correct = (count % 2 === 1) === (id === "odd");
    gain = correct ? 8 : 2;
    text = "猜枚 · " + (id === "odd" ? "单" : "双");
    reply = "掌心摊开，" + count + " 枚棋子。" + (correct ? "猜中了，这一局归你。" : "差了一点，承让。");
  } else throw Error("此席没有这项节目");
  seat.tableDone = [...(seat.tableDone || []), key];
  seat.turns = (seat.turns || 0) + 1;
  const change = Math.min(gain, 100 - seat.score);
  seat.score += change;
  seat.lines = [...seat.lines, { kind: "parlor", text, reply, change, cost: 0, reason: "雅席" }].slice(-18);
  npc.relationState = applyRelationDelta(
    relationFor(s, seat.name),
    { affection: Math.ceil(gain / 3), trust: id === "tea" ? 2 : gain ? 1 : 0 },
    text,
  ).next;
  remember(s, seat.name, seat.name + " · " + text + " · " + reply);
  return reply;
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
  const ready = !!seat && readyTogether(s, n) && hatredOf(npc) < 55 && !seat.refused && !seat.incident;
  const inner = !!seat?.inner && ready;
  const direct = !!seat?.agreed && !seat.inner && !seat.only && !npc.artOnly;
  const can = ready && (direct || (inner && !!seat.confided)) && !!seat?.agreed && !seat.art && !seat.declinedInvite;
  const secluded = !!(seat?.inner || seat?.agreed);
  const choices =
    seat && adult(actor) && adult(other) && allowedClose(actor, npc)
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
          .concat(
            mine === "male" || theirs === "male"
              ? [{ id: "handjob", label: menu.handjob, cost: moveCost("handjob") }]
              : [],
          )
          .filter(
            (b) => !b.id.startsWith("edge_") || (b.id === "edge_start" ? !seat.beat?.edge : !!seat.beat?.edge),
          )
      : [];
  const performers = bills(s).flatMap(({ card, ...x }) => {
    const item = s.sheets[x.name] || card;
    if (x.name === s.me || !adult(item) || item.unavailable || item.away || item.rainCareer?.seat) return [];
    return [
      {
        ...x,
        price: x.price + studyFame(item)*3,
        only: item.artOnly ?? x.only,
        role: item.role,
        background: item.background,
        appearance: item.appearance,
        age: item.age,
        guest: !!card,
        preview:
          card && !s.sheets[x.name]
            ? {
                name: card.name,
                role: card.role,
                background: card.background,
                gender: card.gender,
                appearance: card.appearance,
                personality: card.personality,
                age: card.age,
              }
            : undefined,
      },
    ];
  });
  const board = Object.values(s.sheets)
    .filter((x) => x?.rainCareer?.xp || performers.some((v) => v.name === x?.name))
    .map((x) => ({
      name: x.name,
      age: x.age,
      score: x.rainCareer?.xp || ({ 白蘅: 100, 柳眠: 45, 谢折枝: 30 } as Row)[x.name],
    }))
    .sort((a, b) => b.score - a.score);
  return {
    actor: { name: s.me, age: actor.age, stamina: energy(actor), gender: mine, role: actor.role || "本席主人" },
    recitals: performers
      .filter((x) => x.art === "琴")
      .map((x) => ({ ...x, heard: !!p.recitals?.includes(normalizeClock(s.ext.clock).day + "/" + x.name) })),
    receipt: p.receipt,
    member: !!member,
    share: member?.contract?.shareSelf ?? 0.3,
    rank: ranks[tier],
    xp,
    next: limits[tier + 1],
    charm,
    art: !!p.art,
    topics: p.topics?.length || 0,
    performers,
    board,
    redeem: member?.contract?.redeemPrice,
    earnings: member?.privatePurse || 0,
    served: member?.served || 0,
    ledger: s.ext.brothel?.ledger?.slice(-5) || [],
    seat: seat
      ? {
          ...seat,
          name: seat.name as string,
          pot: seat.pot as number[] | undefined,
          inner,
          confided: inner && !!seat.confided,
          listingAsked: !!seat.listingAsked,
          listedArt: !!npc.artOnly,
          agreed: !!can,
          canStage: can && stageAvailable(actor) && stageAvailable(other),
          beat: can ? seat.beat : undefined,
          ends: can ? availableEnds({ ...seat, gender: theirs, mine }) : [],
          requested: can ? String(seat.requested || "") : "",
          lines: (secluded && !can && !inner ? seat.beforePrivate || [] : seat.lines) as Row[],
          beforePrivate: undefined,
          seen: can ? seat.seen : (seat.seen || []).filter((item: string) => item.startsWith("craft/")),
          last: can ? seat.last : "",
          gesture: can ? seat.gesture : "",
          lead: can ? seat.lead : "",
          coatOff: can && !!seat.coatOff,
          progress: hostProgress(seat),
          pay: settlement(actor, seat, npc.rain?.budget, member?.contract?.shareSelf),
          axes,
          role: npc.role,
          personality: npc.personality,
          appearance: npc.appearance,
          age: npc.age,
          background: npc.background,
          gender: theirs,
          mine,
          attire: stageWear(npc, seat.coatOff && can),
          hair: npc.rainHair,
          selfHair: actor.rainHair,
          closeness: closeness(seat, axes),
          canClose: ready,
          only: !can && !!(seat.only ?? npc.artOnly),
          hasOuter: !!stageWear(npc, false).worn?.outer && !!stageWear(npc, false).worn?.top,
          selfAttire: stageWear(actor, false),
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
      .map((x) => ({ name: x.name, age:x.age, due: x.rain.due })),
  };
}
export function rainStep(s: RainState, b: Row, ai: Row = {}, rng = Math.random) {
  const { ext, me, round } = s;
  const house = normalizeBrothelState(ext.brothel) || emptyBrothelState();
  if (!house.entered || isBrothelBanned(house, round)) throw Error("请先进入青楼");
  ext.brothel = house;
  const { actor, xp, tier, member, seat, charm } = profile(s);
  const clock = normalizeClock(ext.clock);
  const p: Row = (actor.rainCareer = { ...actor.rainCareer });
  const op = b.op;
  const unit = normalizeEconomy(ext.economy, "").wallet.currency;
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
        contract:
          b.id === "share"
            ? { kind: "活契", shareHouse: 0.6, shareSelf: 0.4, redeemPrice: 500 }
            : { kind: "活契", shareHouse: 0.7, shareSelf: 0.3, redeemPrice: 300 },
      });
      p.art = true;
      remember(s, me, me + "在青楼签下活契，先接才艺席。");
      return "九娘收下名帖，初挂牌只卖艺。";
    }
    if (op === "redeem" && member) {
      money(s, -member.contract.redeemPrice, "青楼赎身");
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
      return "收下熟客赠银 80 " + unit;
    }
    if (op === "host" && member) {
      if (energy(actor) < minEnergy) throw Error("至少留出 " + minEnergy + " 点体力再迎客");
      spend(actor, costs.host);
      const repeat = Object.values(s.sheets).filter(
        (x) =>
          x?.rain?.visits &&
          adult(x) &&
          x.name !== me &&
          !ext.partyMembers?.includes(x.name) &&
          hatredOf(x) < 65,
      );
      const guest: Row =
        ai.visitor ||
        (repeat.length && rng() < 0.22
          ? repeat[Math.floor(rng() * repeat.length)]
          : drawVisitor({ ...s.sheets, [me]: true }, charm, tier, rng, ai));
      const look = guestLook(guest);
      guest.rainHair ??= look.rainHair;
      guest.attire ??= look.attire;
      s.sheets[guest.name] = guest;
      guest.streetSlot = -2;
      guest.status = { ...guest.status, location: "青楼·雅间" };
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
      remember(s, guest.name, guest.name + "慕名前往青楼，点了" + me + "的席。");
      return guest.name + "来访，先看看对方想要什么。";
    }
    if (op === "book" || op === "recital") {
      const v = rainView(s).performers.find((x) => x.name === b.name);
      if (!v) throw Error("此人不接待");
      const fresh = bills(s).find((x) => x.name === v.name)?.card;
      if (op === "recital") {
        const visit = s.ext.townVisit;
        if (visit?.venue !== "brothel" || visit.room !== "hall" || v.art !== "琴")
          throw Error("请到花厅曲台点琴曲");
        const key = clock.day + "/" + v.name;
        if (p.recitals?.includes(key)) throw Error("今日已经听过这支曲子");
        money(s, -8, "曲台茶钱 · " + v.work);
        p.recitals = [...(p.recitals || []), key].slice(-12);
        const line =
          v.name +
          "隔帘弹了一曲《" +
          v.work +
          "》。" +
          (v.name === "白蘅" ? "末一声落在雨里，满堂才有人放下茶盏。" : "琴弦轻颤，窗外正落着细雨。");
        remember(s, v.name, line);
        return line;
      }
      const payment = "点席 · " + v.name + "《" + v.work + "》";
      money(s, -v.price, "青楼" + payment);
      house.ledger = [
        ...house.ledger,
        { at: Date.now(), round, kind: "income" as const, amount: v.price, note: payment },
      ].slice(-200);
      if (fresh && !s.sheets[v.name]) s.sheets[v.name] = fresh;
      p.seat = {
        name: v.name,
        host: false,
        art: b.id === "arts" || v.only || v.name === "白蘅",
        only: b.id === "arts" || v.only,
        tableArt: b.id === "arts" || v.only || v.name === "白蘅",
        posted: true,
        work: v.work,
        program: v.art,
        opening:
          "今晚备的是《" + v.work + "》。" + (b.id === "arts" || v.only ? "我只接才艺席。" : "想先聊些什么？"),
        score: 40,
        lines: [],
        seen: [],
        price: v.price,
      };
      return (
        "点席已付 " +
        v.price +
        " " +
        unit +
        "。" +
        (b.id === "arts" || v.only
          ? "此席只卖艺。"
          : v.name === "白蘅"
            ? "白蘅只应琴席。"
            : "请入席赏艺。")
      );
    }
    throw Error("请先入楼挂牌或选一位相陪");
  }
  const n = seat.name,
    card = s.sheets[n];
  if (b.name && b.name !== n) throw Error("席上已换人");
  if (seat.agreed && (seat.inner ? !seat.confided : seat.only || card.artOnly)) returnToTable(seat, false);
  // 每次散席只调用一次。两张人物卡共用同一笔互动记录，谈心和拒绝不记亲密。
  const postIntimacy = (summary: string, fame: number) => {
    const corruption = seat.intimate ? 2 : 0;
    if (fame || corruption)
      ext.repute = adjustRepute(ext.repute, { name: me, fame, corruption, round }).book;
    if (seat.intimate && card) {
      s.sheets = recordIntimacy(s.sheets, {
        player: me, npc: n, round, day: clock.day, period: PERIOD_NAMES[clock.period],
        summary, corruptionDelta: corruption,
        intercourse: !!seat.intercourse ||
          seat.seen.some((v: string) => ["云雨", "鸳鸯交颈", "飞燕乘风", "后庭花"].includes(v)),
      }).sheets;
    }
    return corruption;
  };
  const release = () => {
    if (seat.host && card) {
      card.streetSlot = -1;
      card.status = { ...card.status, location: "坊市" };
    }
    delete p.seat;
  };
  if (op === "cancel") {
    const note = "本席提前结束 · " + n + (seat.host ? " · 未收钱。" : " · 席钱已付。");
    if (card) remember(s, n, note);
    release();
    postIntimacy(note, 0);
    ext.clock = advanceClock(clock, 1);
    return seat.host ? "提前散席，未收取席钱，已用体力不返还。" : "已经散席，点席费不退。";
  }
  if (!adult(card)) throw Error("对方无法赴约，请散席");
  if (seat.inner && !["stop", "finish"].includes(op) &&
      (!readyTogether(s, n) || hatredOf(card) >= 55))
    throw Error("此刻不便私谈，请先回席。");
  if ((seat.inner || seat.agreed) && ["attend", "perform", "boundary"].includes(op)) throw Error("请先回席。");
  const rel = relationFor(s, n);
  const bond = (delta: number, reason: string) => {
    card.relationState = applyRelationDelta(
      rel,
      { affection: delta, trust: Math.ceil(delta / 2) },
      reason,
    ).next;
  };
  if (op === "cadence") {
    const view = rainView(s).seat!;
    const text = endRequest(view, b);
    if (ai.consent === false) {
      returnToTable(seat, true);
      remember(s, n, n + "叫停，回到席上。");
      return "对方叫停，回到席上。";
    }
    const { reply, dispute, decline, ended } = resolveBeat(seat, b, ai, card);
    if (dispute) {
      returnToTable(seat, true);
      seat.lines.at(-1).reply = reply;
      seat.cool = true;
      seat.incident = true;
      bond(-12, "青楼 · 违约散席");
      remember(s, n, n + " · " + reply);
      return reply;
    }
    if (ended && !decline) bond(1, "青楼 · 依约收势");
    seat.lines = [...seat.lines, { text, reply, change: 0, reason: "缓急", cost: 0, kind: op }].slice(-18);
    remember(s, n, n + " · " + text + " · " + reply);
    return reply;
  }
  if (op === "tender" && seat.beat?.level === 100) throw Error("先商量如何收势");
  if (op === "parlor") return parlor(s, b, seat, card, rng);
  if (seat.agreed && ["perform", "attend", "boundary"].includes(op)) throw Error("请先回到席上");
  if (op === "perform" || op === "tender") {
    if (b.name !== n) throw Error("席面已变，请确认对方。");
    let text = "",
      reply = "",
      gain = 0,
      cost = 0;
    if (op === "perform") {
      const act = artTurn(actor, card, seat, b.id);
      cost = 3;
      spend(actor, cost);
      text = act.kind;
      reply = act.reply;
      gain = act.gain;
      seat.performed = true;
      seat.turns = (seat.turns || 0) + 1;
      seat.seen.push("craft/" + b.id);
      if (act.matches) seat.responded = true;
    } else {
      if (
        !readyTogether(s, n) ||
        !seat.agreed || (seat.inner ? !seat.confided : seat.only || card.artOnly) ||
        seat.art || seat.refused || seat.declinedInvite ||
        hatredOf(card) >= 55
      )
        throw Error("本席还没有双方的应允。");
      const id = b.id;
      if (!["kiss", "touch", "ask", "help", "dress"].includes(id)) throw Error("没有这项互动");
      const wear = stageWear(card, false);
      const cover = wear.worn?.top && wear.worn.top.state !== "off";
      if (id === "dress") {
        seat.gesture = "";
        if (!seat.coatOff) throw Error("外衣仍在身上");
        seat.coatOff = false;
        text = "取回外衣";
        reply = "多谢。";
        seat.last = "";
      } else {
        const clothing = id === "ask" || id === "help";
        if (clothing && (!cover || !wear.worn?.outer || seat.coatOff || seat.coatDeclined))
          throw Error("这件外衣不能再动。");
        if (seat.declined?.includes(id)) throw Error("对方已经拒绝。");
        const level = closeness(seat, rel.axes);
        const reserved = /矜持|多疑|冷酷|慢热|守分寸/.test(card.personality || "");
        const threshold = ({ kiss: 31, touch: 23, ask: 32, help: 44 } as Row)[id] + (reserved ? 8 : 0);
        const accepts = !seat.cool && level >= threshold;
        text = ({ kiss: "亲吻", touch: "轻抚", ask: "请对方自行宽衣", help: "询问能否帮忙解衣" } as Row)[id];
        if (!accepts) {
          seat.declined = [...(seat.declined || []), id];
          if (clothing) seat.coatDeclined = true;
          reply = clothing ? "这件外衣我还想披着。" : "先别这样，陪我坐一会儿吧。";
        } else {
          cost = clothing ? 0 : 2;
          if (cost) spend(actor, cost);
          if (clothing) {
            seat.coatOff = true;
            reply = id === "help" ? "好，替我收好。" : "我自己来。对方把外衣搭在椅背上。";
          } else {
            seat.intimate = true;
            const key = "tender/" + id;
            if (!seat.seen.includes(key)) {
              seat.seen.push(key);
              gain = 4;
            }
            reply = id === "kiss" ? "对方轻轻回吻，唇上还留着一点水光。" : "对方放松了肩膀，朝你靠近了一点。";
          }
        }
        seat.last = "";
        seat.gesture = accepts ? id : "decline";
        seat.pulse = (seat.pulse || 0) + 1;
      }
    }
    const change = Math.min(gain, 100 - seat.score);
    seat.score += change;
    seat.spent = (seat.spent || 0) + cost;
    if (gain) bond(Math.ceil(gain / 3), "青楼 · " + text);
    seat.lines = [
      ...seat.lines,
      {
        text,
        reply,
        kind: op,
        change,
        cost,
        reason: seat.gesture === "decline" && op === "tender" ? "婉拒" : text,
      },
    ].slice(-18);
    remember(s, n, n + " · " + text + " · " + reply);
    return reply;
  }
  if (op === "boundary" && seat.host) {
    seat.art = !seat.art;
    seat.agreed = false;
    seat.coatOff = false;
    seat.gesture = "";
    seat.last = "";
    seat.requested = "";
    return seat.art ? "本席只卖艺" : "可向对方询问私邀，尚未得到应允";
  }
  if (op === "confide" || op === "listing") {
    validateInvitation(s, b);
    const entering = op === "confide";
    const accepted = ai.consent === true;
    const stated = typeof ai.reply === "string" ? ai.reply.trim().slice(0, 180) : "";
    if (entering) {
      if (ai.fallback || typeof ai.consent !== "boolean") throw Error("还没听清对方的答复。");
      if (accepted) {
        seat.beforePrivate = seat.lines;
        seat.lines = [];
        seat.inner = true;
        seat.confided = false;
      } else if (ai.consent === false) seat.declinedInvite = true;
    } else {
      seat.listingAsked = true;
      // 只收本次专门问牌时角色给出的决定，不读玩家传入的牌面，不追改已付的席约。
      if (stated && ai.consent !== false && (ai.listing === "arts" || ai.listing === "open")) {
        card.artOnly = ai.listing === "arts";
        remember(s, n, n + "自行定下往后的花牌：" + (card.artOnly ? "只接清席" : "可接雅席") + "。" + stated);
      }
    }
    const reply = entering
      ? (typeof ai.consent === "boolean" && stated) || (accepted ? "进屋慢慢说吧。" : "我们还是在这里坐吧。")
      : stated || "往后的花牌，我还想再想想。";
    const text = entering ? "邀入内房谈心" : "问起往后的花牌";
    seat.lines = [...seat.lines, { kind: op, text, reply, change: 0, cost: 0 }].slice(-18);
    if (entering) remember(s, n, n + (accepted ? "应邀到雅间内房谈心。" : "留在席上。") + reply);
    return n + " · " + reply;
  }
  if (op === "invite") {
    validateInvitation(s, b);
    if (ai.fallback || typeof ai.consent !== "boolean") throw Error("还没听清对方的答复。");
    const accepted = ai.consent;
    const preferred = rainView(s).choices.find((x) => x.id === ai.requested);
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
        text: "表明心意",
        reply,
        change: 0,
        cost: seat.host ? costs.invite : 0,
        reason: accepted ? "同意" : "婉拒",
      },
    ].slice(-18);
    if (!accepted) {
      seat.declinedInvite = true;
      if (seat.host) seat.refused = true;
      return n + "婉拒了私邀。";
    }
    if (!seat.inner) seat.beforePrivate=seat.lines.slice(0,-1);
    remember(s,n,n+(seat.inner?"在内房应允了心意。":"应允了私邀。")+reply);
    seat.lines = seat.lines.slice(-1);
    seat.requested = preferred?.id || "";
    seat.last = "";
    seat.art = false;
    seat.agreed = true;
    return n + "应允私邀，可以随时停下。";
  }
  if (op === "stop") {
    if (!seat.agreed && !seat.inner) throw Error("已经回到席上");
    returnToTable(seat, false);
    remember(s, n, "双方结束私席，回到闲谈。");
    return "已停下，回到闲谈。";
  }
  if (op === "talk" || op === "move" || op === "attend") {
    if (op === "move") {
      tempoOf(b.tempo);
      if (b.id === "edge_hold" && (seat.beat?.level || 0) < 70) throw Error("情动七成再留春");
      if (seat.beat?.level === 100) throw Error("先商量如何收势");
    }
    const move = rainView(s).moves.find((x) => x.id === b.id);
    if (op === "move" && !move) throw Error("此刻不能进行这项互动");
    if (op === "attend" && !seat.host) throw Error("只有接待客人时才能招待");
    const action = op === "attend" ? actionOf(b.id, card, seat) : null;
    if ((seat.agreed || seat.inner) && ai.consent === false) {
      returnToTable(seat, true);
      remember(s, n, n + "提出停止，双方回到席上。");
      return n + "叫停了本次互动，回到交谈。";
    }
    const text =
      move && op === "move"
        ? describeMove(s, move.label, b.lead) + " · " + tempos[tempoOf(b.tempo)]
        : action?.line ||
          String(b.text || "")
            .trim()
            .slice(0, 300);
    if (!text) throw Error("先说点什么");
    const cost = op === "move" ? moveCost(b.id) : seat.host ? (action?.cost ?? costs.talk) : 0;
    if (cost) spend(actor, cost);
    seat.spent = (seat.spent || 0) + cost;
    const feedback = response(card, seat, op, b.id, text, ai);
    const { fresh, key, reason } = feedback;
    const reply =
      op === "move" && ai.fallback && !feedback.offended
        ? b.id === "edge_start"
          ? "留春令开始了。七成再示意我。"
          : b.id === "edge_abort"
            ? "好，收弦了。"
            : b.id === "edge_hold"
              ? "恰到好处，先缓一缓。"
              : !fresh
                ? "换个花样可好？"
                : b.tempo === "slow"
                  ? "就这个节拍，慢慢来。"
                  : b.tempo === "fast"
                    ? "急了些，再听我一句。"
                    : b.lead === "partner"
                      ? "这一回由我来。"
                      : "好，就照你说的。"
        : feedback.reply;
    if (feedback.offended) seat.cool = true;
    else if (feedback.addressed) seat.cool = false;
    if (seat.host && feedback.fresh && feedback.delta > 0) {
      if (op === "attend" && b.id === "music") seat.performed = true;
      if (op === "talk" && feedback.addressed) feedback.delta += Math.min(10, levelBonus(actor, "poem", 2));
    }
    const before = seat.score;
    seat.score = Math.max(0, Math.min(100, before + feedback.delta));
    const change = seat.score - before;
    if (fresh) {
      if (seat.inner && op === "talk" && !feedback.offended && !ai.fallback &&
          typeof ai.reply === "string" && ai.reply.trim()) seat.confided = true;
      seat.turns = (seat.turns || 0) + 1;
      seat.seen.push(key);
      if (feedback.addressed) seat.responded = true;
      if (typeof ai.nextWant === "string") seat.nextWant = ai.nextWant.slice(0, 60);
    }
    seat.gesture = "";
    if (op === "move" && ai.consent !== false) {
      advanceBeat(seat, b);
      seat.lead = b.lead || "me";
      seat.last = b.id;
      if (["vaginal", "voluntary_sex", "cowgirl", "anal"].includes(b.id)) seat.intercourse = true;
      seat.pulse = (seat.pulse || 0) + 1;
      seat.intimate = true;
    }
    if (seat.agreed) seat.requested = ai.requested || (op === "move" ? "" : seat.requested);
    seat.lines = [...seat.lines, { text, reply, change, reason, cost, kind: op, turn: seat.turns || 0 }].slice(
      -18,
    );
    if (fresh) {
      bond(Math.round(feedback.delta / 3), "青楼 · " + text.slice(0, 35));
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
    if (seat.inner && op === "talk" && fresh) remember(s, n, "雅间内房 · " + me + "：" + text.slice(0, 50) + " · " + n + "：" + reply.slice(0, 50));
    const channel = seat.inner && op === "talk" ? "枕边" : undefined;
    ext.worldIntel = harvest(
      disclose(readIntel(ext.worldIntel), text, n),
      reply,
      n,
      ext.places?.known || [],
      Object.keys(s.sheets),
      channel,
    );
    if (ai.clue && reply.includes(ai.clue))
      ext.worldIntel = noteIntel(ext.worldIntel, {
        claim: ai.clue,
        channel,
        about: ai.about,
        destination: ai.destination,
        source: n,
      });
    return reason + " · 满意 " + (change > 0 ? "+" : "") + change + (cost ? " · 体力 -" + cost : "");
  }
  if (op !== "finish" || !seat.lines.length) throw Error("先完成一次交谈或互动");
  if (seat.host && !member) throw Error("你已不在当值名册，无法分账。");
  if (seat.host && !hostProgress(seat).ready) throw Error("交谈或献艺一次后方可结账。");
  const score = seat.score;
  const pay = settlement(actor, seat, card.rain?.budget, member?.contract?.shareSelf);
  const gross = seat.host ? pay.gross : seat.price;
  const income = seat.host ? pay.income : 0;
  const title = seat.host ? "接待" : "赴席";
  let note = title + n + " · 满意 " + score;
  if (seat.host) {
    p.receipt = { ...pay, name: n, score, turns: seat.turns, spent: seat.spent, round, day: clock.day };
    note += " · 席钱 " + pay.fee + " + 赏钱 " + pay.tip + " · 楼里 " + (gross - income) + " " + unit;
  }
  if (seat.host && member) {
    money(s, income, "青楼分成");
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
      note += " · 愿每三日供养 80 " + unit;
    }
    note += " · 实收 " + income + " " + unit + (level > tier ? " · 晋为" + ranks[level] : "");
  }
  // 旧档点席时尚未登账。新席已在付款时登记，散席不重复记入。
  if (seat.host || !seat.posted) {
    house.ledger = [
      ...house.ledger,
      { at: Date.now(), round, kind: "income" as const, amount: gross, note },
    ].slice(-200);
  }
  bond(score > 65 ? 5 : score < 25 ? -5 : 1, note);
  const fame = seat.host && score >= 60 ? 2 : 0;
  const corruption = postIntimacy(note, fame);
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
