import {marketMaskOf} from "./mask-catalog";
import { advanceClock, formatCalendarClock, normalizeClock } from "./world-clock";
import { floorCast, canAttend } from "./rain-presence";
import { rainStep, rainView, money, remember, relationFor, type RainState } from "./rain-house";
import { isBrothelBanned } from "./brothel";
import { bills } from "./rain-salon";
import { spend } from "./rain-service";
import { drawVisitor } from "./rain-visitors";
import { applyRelationDelta } from "./relation-state";
import { isShut, visitView } from "./town-visit";
import { hatredOf } from "./world-hatred";
import { cityPortrait } from "./city-portraits";
import { favorsOf, hallNote, noteVia, unsentOf } from "./rain-note";
type Row = Record<string, any>;
const performances: Record<string, string> = {
  qin: "抚琴",
  qi: "摆残局",
  shu: "题扇",
  hua: "写照",
  wait: "候客",
};
function guestInfo(row: Row) {
  return {
    name: row.name,
    age: row.age,
    role: row.role,
    appearance: row.appearance,
    opening: row.rain?.opening,
    visits: row.rain?.visits || 0,
    gender: row.gender,
  };
}
function reserved(s: RainState) {
  const a = s.sheets[s.me]?.rainCareer?.appointment;
  if (!a || !canAttend(s.sheets[a.name]) || s.ext.partyMembers?.includes(a.name)) return;
  const now = normalizeClock(s.ext.clock);
  if (now.day > a.day || (now.day === a.day && now.period > a.period)) return;
  return { ...a, ready: now.day === a.day && now.period === a.period };
}
export function hallView(s: RainState) {
  const { key, stage, active, guests } = floorCast(s.ext, s.me, s.sheets);
  const p = s.sheets[s.me]?.rainCareer;
  return {
    key,
    stage,
    lastTable: p?.lastTable,
    appointment: reserved(s),
    heardWorks: p?.heardWorks || [],
    guests: guests.map((n) => guestInfo(s.sheets[n])),
    duty: performances[active.duty] || "",
    tips: active.tips || {},
    messages: active.messages || {},
    buzz: active.buzz || [],
    toasted: !!active.toasted,
    wine: !!active.wine,
    ticket: p?.seat?.name || "",
    unsent: unsentOf(active),
    favors: favorsOf(p),
    // 知情簿：谁亲眼在场、谁只是听说，玩家在规则层也能查，不只喂给模型。
    ledger: (s.ext.npcEvents || [])
      .filter((e: Row) => e.knownBy?.includes(s.me) && (e.who || []).includes(s.me))
      .slice(-6)
      .reverse()
      .map((e: Row) => ({
        line: e.line,
        parties: e.who || [],
        seen: (e.knownBy || []).filter((n: string) => !(e.who || []).includes(n)),
      })),
  };
}
export function hallStep(s: RainState, b: Row, allowed?: string[], ai: Row = {}) {
  const { ext, me, sheets } = s,
    actor = sheets[me];
  const here = visitView(ext, me, sheets);
  if (
    !actor ||
    !ext.brothel?.entered ||
    isBrothelBanned(ext.brothel, s.round) ||
    here.v.venue !== "brothel" ||
    (here.v.room !== "" && here.v.room !== "hall") ||
    here.entry.outside ||
    here.closed ||
    here.entry.infiltrated ||
    here.v.night.scene
  )
    throw Error("请回到花厅再行动");
  // 去处直达楼内与旧档都可能省略房间。通过门禁后才落座到默认花厅。
  if (!here.v.room && ext.townVisit) ext.townVisit.room = "hall";
  const v = rainView(s),
    { stage, key, active, guests } = floorCast(ext, me, sheets),
    name = String(b.name || "");
  const h: Row = { ...active, key };
  const p: Row = { ...actor.rainCareer, hall: h };
  const save = (line: string, target = me, known: string[] = []) => {
    h.buzz = [line, ...(h.buzz || [])].slice(0, 5);
    actor.rainCareer = { ...actor.rainCareer, hall: h };
    remember(s, target, line, known);
    return line;
  };
  if (b.op === "hall_cancel") {
    if (!reserved(s)) throw Error("此约已过");
    delete actor.rainCareer.appointment;
    return save("小满替你撤了约帖。");
  }
  if (b.op === "hall_wine") {
    if (h.wine || h.toasted || v.seat) throw Error("桌上还有酒");
    money(s, -6, "花厅 · 温酒");
    h.wine = true;
    return save("小满送来一壶温酒，搁在你手边。");
  }
  if (b.op === "hall_work") {
    if (!v.member || v.seat || !canAttend(actor) || !Object.hasOwn(performances, b.id))
      throw Error("先领牌，散席后才能应值");
    if (h.duty) throw Error("这班已经挂牌，换个时辰再来");
    if (b.id !== "wait") spend(actor, 3);
    h.duty = b.id;
    h.offers = [];
    // 先从台下找有空的客人。未公开的桌边人物和同伴不在候选里。
    const free = (n: string) =>
      n !== me &&
      n !== stage &&
      canAttend(sheets[n]) &&
      !marketMaskOf(sheets[n])?.worn &&
      !sheets[n].disguised &&
      !ext.partyMembers?.includes(n) &&
      hatredOf(sheets[n]) < 55;
    const audience = here.people.filter(
      (n: string) =>
        free(n) &&
        (!allowed || allowed.includes(n)) &&
        !here.sleeping.includes(n) &&
        (sheets[n].origin === "town-resident" || sheets[n].rain?.visits) &&
        !sheets[n].rainCareer,
    );
    const former = Object.keys(sheets).filter(
      (n) =>
        free(n) &&
        sheets[n]?.rain?.visits &&
        sheets[n].streetSlot !== -2 &&
        !sheets[n].townVenue &&
        (!here.people.includes(n) || !allowed || allowed.includes(n)),
    );
    const familiar = audience[0] || former[0];
    const draw = () =>
      drawVisitor(
        { ...sheets, [me]: true },
        v.charm,
        ["粗使", "清倌", "红倌", "头牌", "花魁", "掌事", "大掌事"].indexOf(v.rank),
      );
    if (familiar) {
      const guest = sheets[familiar];
      guest.rain ??= {
        ...draw().rain,
        opening: guest.core?.want ? "我有些事想说，关于" + guest.core.want + "。" : "借个座，听你说会儿话。",
        want: guest.core?.want || "清谈",
      };
      h.offers.push(familiar);
    }
    const addition: Row = draw();
    if (!addition.portrait)
      addition.portrait = cityPortrait(
        addition.gender === "女" ? "female" : "male",
        Number(addition.rain.favorite) || 0,
      );
    sheets[addition.name] = addition;
    h.offers.push(addition.name);
    let price = 0;
    if (b.id !== "wait") {
      h.stage = me;
      const level = Number(p.skills?.[b.id]?.lv) || 1;
      const total = 6 + level * 4 + Math.min(30, Math.floor(v.charm / 10));
      price = Math.floor(total * v.share);
      money(s, price, "花厅 · 登台赏钱");
      const member = ext.brothel.members.find((x: Row) => x.name === me);
      member.privatePurse = (member.privatePurse || 0) + price;
      const clock = normalizeClock(ext.clock);
      ext.brothel.shifts = [
        ...(ext.brothel.shifts || []),
        {
          day: clock.day,
          period: clock.period,
          members: [me],
          income: total,
          houseShare: total - price,
          selfShare: price,
          note: "花厅登台 · " + performances[b.id],
        },
      ].slice(-120);
      ext.brothel.ledger = [
        ...(ext.brothel.ledger || []),
        {
          at: Date.now(),
          round: s.round,
          kind: "income",
          amount: total,
          note: me + "登台" + performances[b.id] + "，实收 " + price,
        },
      ].slice(-120);
    }
    return save(
      (price ? "你登台" + performances[b.id] + "，分得赏钱 " + price + "。" : "花牌挂上了。") +
        addition.name +
        "递来了名帖。",
      addition.name,
    );
  }
  if (b.op === "hall_host" || b.op === "hall_decline") {
    if (!v.member || v.seat || !guests.includes(name) || !sheets[name]?.rain || hatredOf(sheets[name]) >= 55)
      throw Error("这位客人已不在席前");
    if (b.op === "hall_host") rainStep(s, { op: "host" }, { visitor: sheets[name] });
    h.offers = guests.filter((n) => n !== name);
    if (h.stage === me && b.op === "hall_host") delete h.stage;
    return save(
      b.op === "hall_host" ? "你接下" + name + "的名帖，往雅间落座。" : "你婉谢了" + name + "的邀约。",
      name,
    );
  }
  const bill = v.performers.find((x) => x.name === name);
  const card = sheets[name] || bills(s).find((x) => x.name === name)?.card;
  if (!bill || !canAttend(card) || name === v.seat?.name || ext.partyMembers?.includes(name))
    throw Error("此人现在不便赴席");
  const materialize = () => {
    if (!sheets[name]) sheets[name] = card;
    return sheets[name];
  };
  if (b.op === "hall_reserve") {
    if (v.seat || reserved(s) || bill.guest || hatredOf(card) >= 35) throw Error("此刻不便留约");
    materialize();
    const next = advanceClock(normalizeClock(ext.clock), 1);
    const due = isShut("brothel", next.period) ? advanceClock(next, 1) : next;
    const label = formatCalendarClock(due);
    actor.rainCareer = {
      ...p,
      appointment: { name, day: due.day, period: due.period, label, note: h.messages?.[name] },
    };
    return save(name + "应下了。" + label + "，在花厅等你，开席再付钱。", name);
  }
  if (b.op === "hall_hear") {
    if (
      v.seat ||
      stage !== name ||
      !v.recitals.some((x) => x.name === name && x.heard) ||
      p.heardWorks?.includes(bill.work)
    )
      throw Error("这支曲子现在不能再添谈资");
    spend(actor, 1);
    const who = materialize();
    who.relationState = applyRelationDelta(relationFor(s, name), { trust: 1 }, "听懂曲中意").next;
    actor.rainCareer = {
      ...p,
      heardWorks: [...(p.heardWorks || []), bill.work],
      topics: [...(p.topics || []), name + "《" + bill.work + "》"].slice(-50),
    };
    return save(
      (name === "白蘅"
        ? "最后一声琴响前，你先放下茶盏。白蘅隔帘向你颔首。"
        : "你用指尖轻叩桌面，柳眠把那半句又弹了一遍。") + " 谈资 +1",
      name,
    );
  }
  if (b.op === "hall_toast") {
    if (!h.wine || h.toasted || v.seat) throw Error("此刻不便敬酒");
    const who = materialize();
    h.wine = false;
    h.toasted = true;
    if (hatredOf(who) >= 35) return save(name + "推开酒盏，没接你的话。", name);
    h.toastWith = name;
    who.relationState = applyRelationDelta(relationFor(s, name), { trust: 1 }, "花厅举杯").next;
    return save(name + "举杯回礼，与你约好席间再叙。", name);
  }
  if (b.op === "hall_book") {
    if (v.seat) throw Error("先散了上一席");
    if (!["arts", "open"].includes(b.id)) throw Error("请确认席约");
    const a = reserved(s);
    const kept = a?.ready && a.name === name;
    const line = rainStep(s, { op: "book", name, id: b.id });
    const note = h.messages?.[name] || (kept ? a.note : null),
      tip = h.tips?.[name];
    if (a?.name === name) delete actor.rainCareer.appointment;
    const seat = actor.rainCareer.seat;
    if (note || tip || kept) {
      seat.opening = note?.reply || (kept ? "你果然如约来了。" : "刚才台下的赏，我记着呢。");
      seat.lines.push({
        text: note?.text || (kept ? "如期赴约" : "台下赠花"),
        reply: seat.opening,
        reason: "从花厅带来的话",
        cost: 0,
        kind: "hall",
        change: 0,
      });
    }
    return save(line, name);
  }
  if (b.op === "hall_song") {
    if (!v.recitals.some((x) => x.name === name) || v.seat) throw Error("这支曲子暂时不能点");
    const heard = v.recitals.find((x) => x.name === name)?.heard;
    if (!heard) rainStep(s, { op: "recital", name });
    if (heard && stage === name) return "重听《" + bill.work + "》，不另收茶钱。";
    h.stage = name;
    return save(name + "登台弹起《" + bill.work + "》" + (heard ? "，重听不收费。" : "，茶钱 8。"), name);
  }
  if (b.op === "hall_tip") {
    const amount = Number(b.id);
    if (![10, 30, 100].includes(amount) || h.tips?.[name]) throw Error("这轮已赠过花，或赏额已变");
    money(s, -amount, "曲台赠花 · " + name);
    const who = materialize();
    h.tips = { ...h.tips, [name]: amount };
    who.rainTips = (who.rainTips || 0) + amount;
    who.relationState = applyRelationDelta(
      relationFor(s, name),
      { affection: amount >= 100 ? 4 : amount >= 30 ? 2 : 1 },
      "曲台赠花",
    ).next;
    const witness = allowed?.find(
      (n) => n !== name && !["九娘", "小满", me].includes(n) && !marketMaskOf(sheets[n])?.worn && !sheets[n]?.disguised,
    );
    return save(
      name +
        "接了你送的花，向你欠身一礼。" +
        (witness && amount >= 30 ? witness + "也朝这边望了一眼。" : "花钱 " + amount + "。"),
      name,
      witness && amount >= 30 ? [witness] : [],
    );
  }
  if (b.op === "hall_note") {
    const text = String(b.text || "")
      .trim()
      .slice(0, 120);
    if (!text || h.messages?.[name]) throw Error("一班只递一笺，请先写下要说的话");
    materialize();
    const sent = hallNote(s, h, name, text, noteVia(b.id), allowed, !!bill?.only, ai);
    // 没送出去的笺只记在玩家这边，不能写成对方已经知道。
    return sent.sent ? save(sent.message, name, sent.witnesses) : save(sent.message, me);
  }
  throw Error("花厅里没有这个动作");
}
