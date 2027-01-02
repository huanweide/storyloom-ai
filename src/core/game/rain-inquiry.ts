import {marketMaskOf} from "./mask-catalog";
import { createCustody } from "./custody";
import { appraise, investigateLater, visibleGuests, type Office } from "./rain-office";
import { relationFor, remember, type RainState } from "./rain-house";
import { present, TOWER_OWNER, courtView } from "./rain-inner";
import { spend } from "./rain-service";
import { exchange, now, post } from "./rain-books";
import { readIntel } from "./world-intelligence";
import { studySeed, hasArt } from "./study-catalog";
import { carry, consume, owned } from "./rain-training";
import {
  bind,
  link,
  officer,
  officerIn,
  requireRank,
  source,
  trust,
  useLeverage,
  type CommandBook,
  type Context,
  type Reply,
} from "./rain-command";
import { streetAlive } from "./town-residents";
import { visitView } from "./town-visit";
import { normalizeClock } from "./world-clock";
import { faceName } from "./tidings-network";

const areas = ["青楼", "集市", "对家", "官府"];
export function targets(s: RainState) {
  const v = visitView(s.ext, s.me, s.sheets);
  const candidates = new Set([
    ...v.people,
    ...visibleGuests(s),
    ...courtView(s).map((p) => p.name),
    ...Object.keys(s.sheets).filter((n) => s.sheets[n]?.metAt || present(s, n) || s.sheets[n]?.rain?.visits),
  ]);
  return [...candidates].filter((n) => {
    const p = s.sheets[n];
    return (
      n !== s.me &&
      p &&
      streetAlive(p) &&
      !p.imprisoned &&
      !p.missing &&
      !p.unavailable &&
      !marketMaskOf(p)?.worn &&
      !p.disguised &&
      faceName(s, n) === n &&
      !p.away &&
      !p.status?.dead
    );
  });
}
function heldByTower(s: RainState, name: string) {
  const record = s.ext.custody?.[name];
  const card = s.sheets[name];
  return (
    !!record &&
    record.place === "听雨楼·暗雨室" &&
    !record.escaped &&
    card?.relationState?.imprisoned &&
    card.relationState.imprisonedAt === record.place &&
    !card.dead &&
    !card.relationState.dead &&
    card.alive !== false
  );
}
export function settleInquiry(s: RainState) {
  const tower = s.sheets[s.me]?.rainCareer?.tower;
  const h: CommandBook | undefined = tower?.hq;
  if (!h) return;
  const tick = now(s);
  if (h.project && !h.project.stalled && h.project.due <= tick) {
    const { site } = h.project;
    if (h.heat >= 4) {
      h.project.stalled = true;
      h.notice = site + "刚起梁，官差封了工地。";
      link(h, "封条未揭，" + site + "停工");
    } else {
      h.buildings.push(site);
      h.notice = site + "落成，钥匙已经送到。";
      delete h.project;
    }
    remember(s, s.me, h.notice);
  }
  for (const task of h.spies.filter((t) => t.due <= tick)) {
    const { area, agent, target, kind } = task;
    const cell = h.cells.find((x) => x.area === area);
    const adverse = studySeed(s.session, task.due, area + target + kind) % 9;
    const compromised = !present(s, agent) || h.heat >= 5 || s.sheets[agent]?.relationState?.hostile;
    let line = "";
    if (compromised || adverse === 0) {
      line = agent + "的暗号断了，" + area + "有人跟着送信的回了楼。";
      if (cell) cell.state = compromised ? "反水" : "暴露";
      h.heat++;
      link(h, area + "暗桩断联");
    } else if (kind === "布桩") {
      if (cell) cell.state = adverse === 1 ? "被挖" : "在岗";
      line = area + (adverse === 1 ? "的暗桩被人挖走了。" : "递来回执，暗桩已经落脚。");
      if (adverse === 1) link(h, area + "的暗桩失了约");
    } else if (!targets(s).includes(target)) {
      line = agent + "送来空封，" + target + "已不在原处。";
      link(h, target + "不知所踪");
    } else {
      const falsehood = adverse === 1 || (adverse === 2 && !h.buildings.includes("暗桩堂"));
      const actual = String(s.sheets[target]?.status?.location || s.sheets[target]?.location || area);
      const mark = kind === "递暗号" ? "收了联络的暗号" : kind === "监听" ? "与人私语" : "露过面";
      const claim =
        "第" +
        normalizeClock(s.ext.clock).day +
        "日，" +
        target +
        "在" +
        (falsehood ? "北渡旧仓" : actual) +
        mark +
        "。";
      source(s, h, "耳目", claim, target, falsehood);
      line = agent + "带回一角纸条：“" + claim + "”";
      if (cell) cell.state = adverse === 1 ? "被挖" : "在岗";
    }
    h.notice = line;
    remember(s, agent, line);
  }
  h.spies = h.spies.filter((t) => t.due > tick);
  for (const captive of h.captives) {
    if (captive.exit) {
      const person = s.sheets[captive.name];
      if (person?.rainDuty?.for !== s.me || !present(s, captive.name) || (captive.produced ?? tick) >= tick)
        continue;
      captive.produced = tick;
      const product =
        captive.exit === "制药"
          ? "伤药"
          : captive.exit === "制毒"
            ? "毒囊"
            : captive.exit === "抄卷"
              ? "手抄卷"
              : undefined;
      if (!product) continue;
      if (product !== "手抄卷") {
        const herb = owned(s).find((i) => i.name === "药草");
        if (!herb) {
          h.notice = captive.name + "的药匣空了。";
          continue;
        }
        consume(s, herb);
      }
      carry(s, product, 18, captive.name + "按约交付", product === "手抄卷" ? "other" : "consumable");
      h.notice = captive.name + "交来一份" + product + "。";
      post(s, "暗", "交付", 0, h.notice);
      remember(s, captive.name, h.notice);
      continue;
    }
    if (heldByTower(s, captive.name)) continue;
    captive.exit = "已离押";
    link(h, captive.name + "的下落要重查");
  }
}
export function dispatchSpy(c: Context): Reply {
  const { s, h, state, text } = c;
  requireRank(state);
  const who = officer(s, "燕拾");
  const area = areas.find((a) => text.includes(a)) || "青楼";
  const target = targets(s)
    .filter((n) => text.includes(n))
    .sort((a, b) => b.length - a.length)[0];
  const kind = /布桩|派驻|安插/.test(text)
    ? "布桩"
    : /监听/.test(text)
      ? "监听"
      : /递暗号/.test(text)
        ? "递暗号"
        : "探信";
  if (h.spies.some((t) => t.agent === who)) throw Error("燕拾还没回来。");
  const cell = h.cells.find((x) => x.area === area);
  if (kind === "布桩") {
    if (cell?.state === "在岗") throw Error("当地已经有人接应。");
    if (h.cells.length >= 1 && !cell && !h.buildings.includes("暗桩堂")) throw Error("多处铺线要有暗桩堂。");
  } else if (!target || target === who) throw Error("给燕拾一个你见过的人名。");
  if (["监听", "递暗号"].includes(kind) && cell?.state !== "在岗") throw Error("当地没人接应。");
  if (/人情/.test(text) && h.favor > 0) h.favor--;
  else exchange(s, "暗", "耳目经费", kind === "布桩" ? -20 : -8, area);
  if (kind === "布桩") {
    if (cell) cell.state = "待回音";
    else h.cells.push({ area, agent: who, state: "待回音" });
  }
  h.spies.push({ area, agent: who, kind, target: target || who, due: now(s) + 1 });
  return { line: "燕拾领帖去" + area + kind + "，约下一更回信。", seen: [who] };
}
function orderFor(c: Context) {
  const held = c.office.orders.filter((o) => o.status === "在手" && o.end >= now(c.s));
  const order = held.find((o) =>
    c.id
      ? o.id === c.id
      : c.text.includes(o.title) ||
        c.text.includes(o.target) ||
        (held.length === 1 &&
          !c.office.orders.some(
            (other) => other !== o && (c.text.includes(other.title) || c.text.includes(other.target)),
          )),
  );
  if (!order) throw Error("先挑一张手里的密单。");
  return order;
}
export function prepare(c: Context): Reply {
  const { s, h, text, office } = c;
  const order = orderFor(c);
  const setup = (h.setups[order.id] ??= {});
  const disguise = text.match(/客人|乐师|杂役|姑娘|货郎/)?.[0];
  const tool = owned(s).find(
    (i) => text.includes(i.name) && /毒囊|迷香|飞刀|暗器|机关|束缚|面具|菜|衣|袍/.test(i.name),
  );
  if (/请裴砚|托裴砚/.test(text)) return appraise(s, c.state, order);
  if (disguise) setup.disguise = disguise;
  else if (/内应/.test(text)) {
    if (setup.inside) throw Error("已有内应。");
    const cell = h.cells.find((x) => x.state === "在岗" && x.area === "青楼");
    if (!cell) exchange(s, "暗", "内应", -10, order.title);
    setup.inside = cell?.agent || "门边茶房";
  } else if (/护送|护法/.test(text)) {
    requireRank(c.state);
    const guard = officer(s, "林照雪");
    if (relationFor(s, guard).axes.trust < 0) throw Error("林照雪把刀放回鞘里，不肯给你担保。");
    setup.escort = guard;
  } else if (/不在场|夜宴|包场/.test(text)) {
    if (office.reserve === now(s)) setup.alibi = "西窗包场";
    else if (h.cells.some((x) => x.state === "在岗")) setup.alibi = "暗桩见证";
    else if (s.sheets[s.me].rainCareer?.lastTable?.day === normalizeClock(s.ext.clock).day)
      setup.alibi = "今日席证";
    else throw Error("得有当班包场、当日席证或在岗暗桩。");
  } else if (tool) setup.tool = tool.name;
  else if (/路线|踩点|布置/.test(text)) setup.route = text.slice(0, 42);
  else throw Error("没有找到要备的物件或掩护。");
  return { line: order.title + " · " + Object.values(setup).join("、") };
}
export function gaps(h: CommandBook, order: Office["orders"][number]) {
  const prep = h.setups[order.id];
  return [
    !order.checked && "验印",
    !prep?.disguise && !prep?.tool && "装束或器具",
    !prep?.inside && !prep?.escort && !prep?.route && "内应或接应",
  ].filter(Boolean) as string[];
}
export function ambush(c: Context): Reply {
  const { s, h, text } = c;
  const order = orderFor(c);
  const target = order.target;
  const person = s.sheets[target];
  const nearby = order.id.startsWith("guest-") ? visibleGuests(s).includes(target) : present(s, target);
  if (
    !nearby ||
    !targets(s).includes(target) ||
    person.rainCareer?.seat ||
    person.imprisoned ||
    s.ext.custody?.[target]
  )
    throw Error("人已经离席。");
  const missing = gaps(h, order);
  if (missing.length) throw Error("还缺" + missing.join("、"));
  const setup = h.setups[order.id];
  const tactic = text.match(/恐吓|挑衅|下药|设局|借刀|色诱|押送/)?.[0];
  if (!tactic || order.raided) throw Error("这次设局已经收场。");
  if (setup.escort && !present(s, setup.escort)) throw Error("护送人已经离开。");
  const actor = s.sheets[s.me];
  if (
    tactic === "色诱" &&
    (!hasArt(actor, "sensual") || [person, actor].some((p) => Number(p.age || 0) < 18 || p.consent === false))
  )
    throw Error("对方婉拒了私席。");
  if (tactic === "下药" && !/毒囊|迷香/.test(setup.tool || "")) throw Error("没备好香囊。");
  const tool = setup.tool && owned(s).find((i) => i.name === setup.tool);
  if (setup.tool && !tool) throw Error("先前备下的东西已不在行囊。");
  const capture = !order.fake && !["恐吓", "色诱", "借刀"].includes(tactic) && (tactic !== "挑衅" || setup.escort);
  if (capture && h.captives.filter((x) => !x.exit).length >= (h.buildings.includes("暗牢") ? 4 : 1))
    throw Error("看守抽不开身。");
  spend(actor, 3);
  if (tool && ["毒囊", "迷香"].includes(tool.name)) consume(s, tool);
  order.raided = true;
  order.suspect = false;
  if (!setup.alibi) {
    h.heat++;
    link(h, target + "追问当晚谁在场");
  }
  if (order.fake || (tactic === "挑衅" && !setup.escort)) {
    trust(s, target, -5, "看破设局");
    order.evidence = "埋伏处捡到的印纸";
    return { line: target + "反将一军，留下一张印纸脱身。", seen: [target] };
  }
  order.evidence = target + "留下的对牌";
  if (["恐吓", "色诱", "借刀"].includes(tactic)) {
    source(s, h, "口供", target + "证实「" + order.title + "」的信使去了" + order.room + "。", target);
    if (tactic !== "色诱") trust(s, target, -3, tactic);
    return { line: target + "留下口供，转身离席。", seen: [target] };
  }
  const place = "听雨楼·暗雨室";
  s.ext.custody = {
    ...s.ext.custody,
    [target]: createCustody({ entry: "tricked", mode: "locked", place, round: s.round, guards: 1 }),
  };
  h.captives.push({
    name: target,
    source: order.title,
    place,
    mood: "戒备",
    cooperation: 0,
    temperament: person.rain?.want || person.core?.want || "保住家人",
    former: person.status?.location,
  });
  person.imprisoned = true;
  person.relationState = { ...relationFor(s, target), imprisoned: true, imprisonedAt: place };
  person.status = { ...person.status, location: place, mood: "戒备" };
  carry(s, order.title + "押牌", 35, "窃自" + target, "other", target);
  return { line: target + "被押往暗雨室，随身押牌已入行囊。", seen: [target] };
}
export function question(c: Context): Reply {
  const { s, h, id, text } = c;
  const prisoner = h.captives.find((p) => !p.exit && (p.name === id || (!id && text.includes(p.name))));
  if (!prisoner || !heldByTower(s, prisoner.name)) throw Error("此人不在押。");
  const { name } = prisoner,
    actor = s.sheets[name],
    seen = [name];
  const exit = text.match(/眼线|刺客|人质|证人|抄卷|制药|制毒|自己人|释放|放回/)?.[0];
  if (exit && /转为|释放|放回|招安/.test(text)) {
    if (!/释放|放回/.test(exit) && prisoner.cooperation < 2) throw Error("对方没有答应这份条件。");
    prisoner.exit = exit;
    delete s.ext.custody[name];
    actor.imprisoned = false;
    actor.relationState = { ...relationFor(s, name), imprisoned: false };
    delete actor.relationState.imprisonedAt;
    actor.status = { ...actor.status, location: prisoner.former || "青楼", mood: "离押" };
    if (!["释放", "放回"].includes(exit)) {
      prisoner.produced = now(s);
      bind(s, h, name, name + "以" + exit + "身份离开暗雨室，依约报信");
      if (exit === "眼线" && !h.cells.some((cell) => cell.agent === name && cell.area === "青楼"))
        h.cells.push({ area: "青楼", agent: name, state: "在岗" });
      actor.rainDuty = { for: s.me, role: exit, round: s.round };
    }
    return { seen, line: name + "离开暗雨室，去向：" + exit + "。" };
  }
  const method =
    text.match(/许诺|说服|恐吓|挑衅|逼供|用刑|给药|奖励|足技|露出|羞耻|束缚|衣装/)?.[0] ||
    (text.includes("审问") ? "审问" : "");
  if (!method) throw Error("要问他什么？");
  if (text.includes("温芷") && /验伤|诊脉/.test(text)) {
    requireRank(c.state);
    const doctor = officer(s, "温芷");
    if (s.sheets[doctor].refuseTeaching || relationFor(s, doctor).axes.trust < 0) throw Error("温芷不肯接手。");
    const claim =
      name +
      (prisoner.wound ? "带着" + prisoner.wound : "脉息平稳") +
      "，最挂心的是" +
      prisoner.temperament +
      "。";
    source(s, h, "验伤", claim, name);
    return { line: "温芷收起脉枕。" + claim, seen: [name, doctor] };
  }
  const sensitive = /足技|露出|羞耻|衣装|束缚/.test(method);
  const willing =
    actor.consent === true &&
    actor.relationState?.consent !== false &&
    Number(actor.age || 0) >= 18 &&
    Number(s.sheets[s.me].age || 0) >= 18 &&
    !actor.unconscious &&
    !actor.trainingState?.fainted &&
    !actor.relationState?.hostile;
  if (sensitive && !willing) {
    prisoner.mood = "拒绝";
    return { seen, line: name + "往后退了一步，拒绝了这项安排。" };
  }
  if (method === "给药") {
    const drug = owned(s).find((i) => i.name === "伤药");
    if (!drug) throw Error("还缺伤药。");
    consume(s, drug);
    delete actor.status.injury;
    delete prisoner.wound;
    s.ext.custody[name].health = 100;
  }
  if (method === "奖励") exchange(s, "暗", "酬谢", -5, name);
  if (sensitive && /衣装|束缚|露出/.test(method)) {
    const cloth = owned(s).find((i) => i.craft?.slot === "outer" || /束缚带|衣袍/.test(i.name));
    if (!cloth) throw Error("没有合适的衣物。");
    cloth.owner = name;
    prisoner.clothing = cloth.name;
    actor.status.attire = cloth.name;
  }
  const harsh = /恐吓|挑衅|逼供|用刑/.test(method);
  if (harsh) {
    trust(s, name, -4, "暗雨室问话");
    h.heat++;
    if (method === "用刑") {
      actor.status.injury = prisoner.wound = "腕伤";
      s.ext.custody[name].health = Math.max(1, s.ext.custody[name].health - 12);
    }
  } else prisoner.cooperation += text.includes(prisoner.temperament) ? 2 : 1;
  const lie = harsh && (prisoner.cooperation === 0 || relationFor(s, name).axes.trust < 1);
  prisoner.mood = lie ? "反抗" : prisoner.cooperation >= 2 ? "愿意合作" : "犹豫";
  actor.status.mood = prisoner.mood;
  if (!prisoner.testimony || lie || method === "说服") {
    const claim =
      name +
      "指认「" +
      prisoner.source +
      "」的交割地是" +
      (lie ? "北门旧仓" : c.office.orders.find((o) => o.title === prisoner.source)?.room || "西窗雅间") +
      "。";
    source(s, h, "审讯", claim, name, lie);
    prisoner.testimony = claim;
    if (lie) link(h, name + "的供词与押牌不合");
  }
  prisoner.last = [name + " · " + method, prisoner.mood, prisoner.wound, prisoner.clothing, prisoner.testimony]
    .filter(Boolean)
    .join("。");
  return { seen, line: prisoner.last };
}
export function evidence(c: Context): Reply {
  const { s, h, id, text, office } = c;
  const book = readIntel(s.ext.worldIntel);
  const row = book.find((r) => r.id === id || (!id && text.includes(r.claim)));
  if (!row || row.used || row.thread || row.verdict !== "confirmed" || row.income)
    throw Error("要一份未交割的确证。");
  if (/抵账/.test(text)) {
    if (!office.debt) throw Error("账已清。");
    const value = Math.min(office.debt, row.value * 3);
    office.debt -= value;
    row.used = "抵暗账 " + value;
  } else if (/换软肋/.test(text)) {
    const order = office.orders.find(
      (o) => o.status === "在手" && !o.checked && (!row.about || row.about === o.target),
    );
    if (!order) throw Error("手中没有相合的未验密单。");
    order.checked = true;
    row.used = "换得" + order.target + "的软肋";
  } else if (/暗标/.test(text)) {
    carry(s, "封缄情报·" + (row.about || row.source), row.value * 2, "情报阁暗标", "other");
    row.used = "封入暗标";
  } else {
    h.leverage.push({
      id: row.id,
      title: row.source + " · " + (row.about || "证词"),
      claim: row.claim,
      about: row.about,
    });
    row.used = "封作把柄";
  }
  s.ext.worldIntel = book;
  post(s, "暗", "情报抵换", 0, row.used);
  return { line: row.used + "。" };
}
export function pressure(c: Context): Reply {
  const { s, h, state, text } = c;
  requireRank(state);
  const guard = text.includes("覆面守卫");
  const who = guard
    ? "覆面守卫"
    : targets(s)
        .filter((n) => text.includes(n) && (present(s, n) || visibleGuests(s).includes(n)))
        .sort((a, b) => b.length - a.length)[0];
  if (!who) throw Error("那人不在席上。");
  if (c.office.inquiries.some((x) => x.reason === "施压 · " + who)) throw Error("副帖尚未收回。");
  const backfire = guard || /挑衅/.test(text) || relationFor(s, who).axes.trust <= 0;
  if (!guard) trust(s, who, backfire ? -5 : -2, text.slice(0, 36));
  h.heat += backfire ? 2 : 1;
  if (backfire) {
    link(h, who + "托人追问席间的威胁");
    investigateLater(s, state, { reason: "施压 · " + who, by: guard ? "铁牛" : who, amount: 24 });
  } else {
    source(s, h, "口供", who + "指认有人在花厅倒卖副帖。", who);
  }
  return {
    line: who + (backfire ? "把茶盏重重一搁，托人捎走一张副帖。" : "压低声音，指出了花厅倒卖副帖的人。"),
    seen: guard ? [] : [who],
  };
}
export function cleanup(c: Context): Reply {
  const { s, h, text, office } = c;
  const q = office.inquiries[0];
  if (/平息风声/.test(text)) {
    if (!c.state.audience || !h.heat || office.debt || q) throw Error("旧账要先清。");
    exchange(s, "暗", "补封口供", -8 * h.heat);
    h.heat = 0;
    h.resolved = true;
    h.openLoops = h.openLoops.filter((x) => !x.includes("被收回") && !x.includes("暂时收印"));
    return { line: "旧供重新封存，门童准你进来复印。" };
  }
  if (!q && !office.debt) throw Error("没有查到追帖。");
  const who = officerIn(s, text);
  if (/出面/.test(text)) {
    requireRank(c.state);
    const host = officer(s, TOWER_OWNER);
    if (!h.favor && !office.mentor) throw Error(host+"没接这张帖。");
    if (h.favor) h.favor--;
    else office.mentor = false;
    trust(s, host, -1, "出面销案");
  } else if (/嫁祸|假证|反杀/.test(text)) {
    const proof = useLeverage(h, "");
    h.heat += 2;
    link(h, proof.about + "一方开始追查原件");
    if (who) trust(s, who.name, -5, "追帖牵连");
  } else if (/买通|谈判|赔钱/.test(text)) {
    exchange(s, "暗", "善后", -Math.max(10, Math.ceil((q?.amount || office.debt) * 0.8)));
  } else if (/毁证|赖账|跑路/.test(text)) {
    h.heat += 3;
    c.state.suspicion = (c.state.suspicion || 0) + 2;
    link(h, "官府留下一张查缉文书");
  } else throw Error("这笔追帖还悬着。");
  if (q) office.inquiries.shift();
  else office.debt = 0;
  if (!office.inquiries.some((i) => i.order)) office.proceeds = 0;
  for (const o of office.orders) if (q?.order === o.id || (!q && o.status === "追缴")) o.status = "销案";
  h.resolved = true;
  const line = "「" + text.slice(0, 45) + "」处置了" + (q?.reason || "旧债") + "。";
  post(s, "暗", "销案", 0, line);
  return { line };
}
