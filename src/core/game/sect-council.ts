import { admit, evaluateCandidate, planOrderSite, type Order, type OrderPerson } from "./orders";
import { settleAccount } from "./sect-industry";
import {
  atHome,
  living,
  martial,
  news,
  roster,
  staffed,
  warriorOnly,
  type SectWorld,
} from "./sect-state";
import { deniedByCreed } from "./sect-law";

export function promoteSuccessor(w: SectWorld, o: Order) {
  if (w.sheets[o.members[0].name]?.orderId === o.id && living(w.sheets[o.members[0].name])) return;
  const local = atHome(w, o);
  const candidate = local
    .filter((n) => n !== w.me || w.sheets[n]?.orderRole === "steward")
    .sort((a, b) => Number(w.sheets[b].merit || 0) - Number(w.sheets[a].merit || 0))[0];
  if (!candidate) return;
  const seat = w.sheets[candidate];
  const member = o.members.find((m) => m.name === candidate) || {
    name: candidate,
    skill: "守成",
    motive: "继任",
    realm: seat.realm || "凡人",
  };
  o.members = [
    { ...member, role: "leader" as const },
    ...o.members.filter((m) => m.name !== candidate),
  ].slice(0, 24);
  seat.orderLeader = true;
  seat.quarters = "堂院西厢";
  if (candidate === w.me) {
    const position = w.ext.factions?.find((f) => f.name === o.name);
    if (position) position.rank = "掌门";
  }
  seat.orderRole = "leader";
  seat.rank = o.ranks.at(-1);
  for (const room of o.society!.buildings)
    if (room.kind === "hall" || room.kind === "library") room.keeper = candidate;
  news(o, "堂上重新交印，旧账交给新任。");
}

export function acceptByCode(o: Order, person: OrderPerson) {
  if (deniedByCreed(o.creed, person)) return "门中拒收此人";
  if (warriorOnly(o.creed) && !martial(person)) return "尚无实战本领可凭";
  if (person.consent === false) return "来人不肯受此门规";
  return "";
}

function recruit(w: SectWorld, o: Order) {
  const s = o.society!;
  if (!o.candidates.length || s.turns < 3 || o.silver < s.market.reserve || !staffed(w, o, "hall"))
    return;
  const person = o.candidates.shift()!;
  const result = evaluateCandidate(o, person, w.sheets);
  const reason = acceptByCode(o, person);
  const accepted = result.accepted && !reason;
  o.applications = [
    ...o.applications.slice(-59),
    {
      name: person.name,
      round: w.round,
      decision: accepted ? "accepted" : "rejected",
      source: "candidate",
      reason: reason || result.reason,
    },
  ];
  if (!accepted) {
    o.rejectedNames = [...o.rejectedNames.slice(-59), person.name];
    return;
  }
  admit(o, person, w.sheets, w.round, "recruit");
  w.sheets[person.name].quarters = "弟子房";
  w.sheets[person.name].foundingOath = { orderId: o.id, creed: o.creed, round: w.round, agreed: true };
  s.lastRecruit = s.turns;
  news(o, "新弟子到院领了床位。");
}

export function council(w: SectWorld, o: Order) {
  const s = o.society!;
  const attendees = atHome(w, o);
  if (attendees.length < 2 || !staffed(w, o, "hall")) return;
  const guards = roster(w, o).filter((n) => w.sheets[n].onGuard);
  if (!s.motion && s.turns % 3 === 0) {
    const subject =
      s.union?.stage === "议约"
        ? "两岸是否共用一印"
        : s.vacancies && !s.projectVote
          ? "空地如何处置"
          : "工料与传艺";
    const stances: Record<string, string> = {};
    for (const name of attendees) {
      if (name === w.me) continue;
      const card = w.sheets[name];
      const words = String(card.goal || card.background || "");
      const prior = card.lastCouncil?.orderId === o.id ? card.lastCouncil.priority : undefined;
      stances[name] = /独立|分家/.test(words)
        ? "分立"
        : s.union?.stage === "议约"
          ? "合盟"
          : card.orderRole === "steward" && o.silver < 20
            ? "生产"
            : s.vacancies && !s.projectVote
              ? "扩建"
              : prior === "生产" && o.silver < s.market.reserve + 12
                ? "生产"
                : "传艺";
    }
    s.motion = {
      subject,
      proposer: attendees[0],
      proposal: subject === "空地如何处置" ? "建" + s.project : "按当下收支重排差事",
      deadline: s.turns + 1,
      stances,
    };
    return;
  }
  const motion = s.motion;
  if (!motion || motion.deadline > s.turns) return;
  const votes = Object.entries(motion.stances)
    .filter(([n]) => attendees.includes(n))
    .map(([, v]) => v);
  const choices = ["扩建", "生产", "传艺", "分立", "合盟"] as const;
  const winner = choices.find((v) => votes.filter((x) => x === v).length > attendees.length / 2);
  const chair = w.sheets[w.me]?.orderLeader && attendees.includes(w.me);
  const decree = chair ? choices.find((v) => motion.reply?.includes(v)) : undefined;
  const chosen = decree || winner;
  if (chosen) s.priority = chosen;
  if (chosen === "扩建") s.projectVote = true;
  const decision = chosen ? "议定" + chosen : "各堂未能合议，暂缓";
  o.meetings = [
    ...o.meetings.slice(-39),
    {
      id: o.id + "-会" + s.turns,
      round: w.round,
      siteId: o.sites.find((x) => x.name === o.base)?.id || o.id,
      siteName: o.base,
      attendees,
      guardsKept: guards,
      topic: motion.subject,
      decision,
      outcome: chosen === "扩建" ? "候料开工" : decision,
    },
  ];
  const proposal =
    motion.reply && !motion.proposal.includes(motion.reply)
      ? motion.proposal + "；堂上答复：" + motion.reply
      : motion.proposal;
  const votesByName = Object.fromEntries(
    Object.entries(motion.stances).filter(([name]) => attendees.includes(name)),
  );
  s.minutes = [
    ...(s.minutes || []).slice(-19),
    { round: w.round, subject: motion.subject, proposal, decision, votes: votesByName },
  ];
  for (const n of attendees) {
    const card = w.sheets[n];
    const line =
      "第" +
      w.round +
      "拍，" +
      proposal +
      "。" +
      (votesByName[n] ? "我主张" + votesByName[n] + "，" : "") +
      decision;
    card.orderHistory = [...(card.orderHistory || []).slice(-19), line];
    card.lastCouncil = { orderId: o.id, round: w.round, priority: chosen, position: votesByName[n] };
  }
  o.lastMeetingRound = w.round;
  news(o, motion.subject + "，" + decision + "。");
  delete s.motion;
}
export function construction(w: SectWorld, o: Order) {
  const s = o.society!;
  recruit(w, o);
  for (const b of s.buildings) {
    if (
      b.state === "施工" &&
      b.ready != null &&
      b.ready <= s.turns &&
      atHome(w, o).some(
        (n) => w.sheets[n].orderRole === "artisan" || w.sheets[n].orderRole === "steward",
      )
    ) {
      b.state = "营业";
      delete b.ready;
      news(o, b.name + "已落成，可去试用。");
    }
  }
  // 共约履行后另设分舵，优先修复损坏设施，不能把总堂全员挪去新址。
  const damaged = s.buildings.find((b) => b.state === "失修");
  if (
    damaged &&
    o.silver >= s.market.reserve + 2 &&
    staffed(w, o, "forge") &&
    settleAccount(w, o, -2, { 木料: -1 }, "重修" + damaged.name, o.members[0].name)
  ) {
    damaged.state = "营业";
    news(o, damaged.name + "已重新开门。");
    return;
  }
  if (
    s.union?.stage === "unified" &&
    s.union.ruler === o.id &&
    !s.expansion &&
    !o.plannedSite &&
    s.union.remitted >= 2 &&
    o.silver >= s.market.reserve + 8 &&
    (o.treasury.materials.木料 || 0) >= 2
  ) {
    const name = (s.town + "·" + o.name + "分舵").slice(0, 34);
    if (
      !w.ext.orders?.some((order) => order.sites.some((site) => site.name === name)) &&
      planOrderSite(
        o,
        {
          name,
          kind: "branch",
          purpose: "共约分舵",
          costSilver: 8,
          costMaterials: { 木料: 2 },
          buildRounds: 3,
        },
        w.round,
      ).ok
    ) {
      s.expansion = name;
      news(o, "议定在" + s.town + "设分舵。");
    }
  }
  const builder = staffed(w, o, "forge");
  if (!s.projectVote || !builder || s.vacancies < 1 || o.silver - s.market.reserve < 4) return;
  if (!s.market.voyages && s.buildings.some((b) => b.kind === "dock")) return;
  if (!settleAccount(w, o, -4, { 木料: -2 }, "拨木料兴建" + s.project, builder)) return;
  const name = s.buildings.some((b) => b.name === s.project)
    ? s.project + "别院" + s.vacancies
    : s.project;
  s.buildings.push({
    kind: "special",
    name,
    use: /药/.test(name) ? "晒药制散" : "试器、练步",
    state: "施工",
    ready: s.turns + 2,
    keeper: builder,
  });
  s.vacancies--;
  s.projectVote = false;
  s.priority = "生产";
}

export function teach(w: SectWorld, name: string, art: string, source: string, mastery: string, traits:import("./combat-traits").CombatTrait[]=[] ) {
  const card = w.sheets[name];
  const panel = card.powerPanel || {
    name,
    realm: card.realm || "未详",
    arts: [],
    traits: [],
    history: [],
    styleTags: [],
    equipment: [],
  };
  const desc=traits.length?traits.map(t=>t.kind).join("、"):"侧身卸力，借势稳住脚步";
  const learned = { name: art, source, mastery, grade: "师承",desc };
  if(traits.length)card.sectArts={...card.sectArts,[art]:traits.map(t=>({...t}))};
  panel.arts = [...(panel.arts || []).filter((a: any) => a.name !== art), learned];
  card.powerPanel = panel;
  if (mastery === "能授" || mastery === "自创") {
    const moves = Array.isArray(card.moves) ? card.moves : [];
    if (!moves.includes(art)) card.moves = [...moves, art];
  }
}
export function practice(w: SectWorld, o: Order) {
  const s = o.society!,
    l = s.lineage;
  const present = atHome(w, o).filter((n) => n !== w.me);
  if (!staffed(w, o, "training") || !present.length) return;
  if (l.teacher === w.me && l.practice === 0) {
    l.teacher = present[0];
    l.author = l.teacher;
    l.source = w.sheets[l.teacher].powerPanel?.arts?.[0]?.name || "同门演练";
  }
  if (!present.includes(l.teacher)) {
    const prior = l.students.find(
      (n) => present.includes(n) && w.sheets[n].sectPractice?.level === "能授",
    );
    if (!prior) return;
    l.teacher = prior;
  }
  l.practice++;
  if (l.practice === 3) {
    teach(w, l.author, l.art, l.source, "自创");
    l.manuscript = !!staffed(w, o, "library");
    news(o, "演武场试成新法，教习已收稿。");
  }
  if (l.practice < 4) return;
  if (l.practice === 12 && s.buildings.some((b) => b.kind === "special" && b.state === "营业")) {
    l.version++;
    teach(w, l.teacher, l.art, l.source + "·改稿", "能授");
  }
  const pupil = present.find((n) => n !== l.teacher && !l.students.includes(n));
  if (!pupil) return;
  const card = w.sheets[pupil];
  const old = card.sectPractice;
  const credit = s.buildings.some((b) => b.kind === "training" && b.state === "营业" && b.improvement)
    ? 2
    : 1;
  const sessions = old?.art === l.art && old.version === l.version ? old.sessions + credit : credit;
  const level = sessions < 2 ? "试练" : sessions < 4 ? "入门" : "能授";
  card.sectPractice = { art: l.art, version: l.version, teacher: l.teacher, sessions, level };
  if (sessions >= 2) teach(w, pupil, l.art, l.teacher + "·第" + l.version + "稿", level);
  if (level === "能授") {
    l.students.push(pupil);
    news(o, "弟子已能独立演练，准许带徒。");
  }
}

// 按通商、议约、交接和实际履约四步结盟。双方仍保留原契、库存和独立人员。
export function diplomacy(w: SectWorld) {
  const orders = (w.ext.orders || [])
    .filter((o) => o.society && o.base && roster(w, o).length > 0)
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const a of orders) {
    const left = a.society!;
    const b = orders.find(
      (o) =>
        o !== a &&
        (left.union
          ? o.id === left.union.peer
          : !o.society!.union && (o.society!.town === left.town || o.destination === a.destination)),
    );
    if (!b || a.id.localeCompare(b.id) > 0) continue;
    const right = b.society!;
    const since = Math.min(left.turns, right.turns);
    if (!left.union) {
      if (since < 4 || left.market.voyages + right.market.voyages === 0) continue;
      const ruler = a.silver >= b.silver ? a.id : b.id;
      left.union = { peer: b.id, ruler, stage: "通商", since, remitted: 0, billingDay: w.day };
      right.union = { ...left.union, peer: a.id };
      continue;
    }
    const x = left.union,
      y = right.union;
    if (!y || x.stage === "分立") continue;
    const refuse =
      [left, right].some((s) => s.priority === "分立") ||
      [a, b].some((o) => /不结盟|仇敌|杀人流|见人就砍/.test(o.creed));
    if (!refuse && since - x.since < 3) continue;
    if (refuse) x.stage = "分立";
    else if (x.stage === "通商") x.stage = "议约";
    else if (x.stage === "议约") {
      if (
        ![a, b].every((o) =>
          o.meetings.some((m) => m.topic === "两岸是否共用一印" && m.decision === "议定合盟"),
        )
      )
        continue;
      x.stage = "交接";
      x.billingDay = w.day;
    } else {
      if (x.stage === "unified" && w.day - x.billingDay < 7) continue;
      const [payer, recipient] = x.ruler === a.id ? [b, a] : [a, b];
      if (
        !staffed(w, payer, "hall") ||
        !staffed(w, recipient, "hall") ||
        payer.silver <= payer.society!.market.reserve
      ) {
        const grace = x.stage === "unified" ? 14 : 7;
        if (w.day - x.billingDay < grace) continue;
        x.stage = "分立";
      } else {
        settleAccount(w, payer, -1, {}, "缴付共约护航款", payer.members[0].name);
        settleAccount(w, recipient, 1, {}, "收到共约护航款", recipient.members[0].name);
        x.remitted++;
        x.billingDay = w.day;
        x.stage = "unified";
        left.charters = right.charters = [a.base, b.base];
      }
    }
    if (x.stage === "分立") {
      delete left.charters;
      delete right.charters;
    }
    x.since = since;
    Object.assign(y, x, { peer: a.id });
    const line = x.stage === "unified" ? "共约已履，通票可过两岸。" : "两岸" + x.stage + "。";
    news(a, line);
    news(b, line);
  }
}
