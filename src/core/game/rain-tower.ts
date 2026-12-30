import {maskAt} from "./shadow-policy";
import { commandView, command } from "./rain-hq";
import { rankOf, requireRank } from "./rain-command";
import { cabinetView, floorSources, listenIn, settleCredit, transact, vouched, type Cabinet } from "./rain-intel";
import { daybook, officeAction, officeView } from "./rain-office";
import { courtKey, seatCourt, present, TOWER_OWNER, separateKeeper } from "./rain-inner";
import {floorCast} from "./rain-presence";
import { projectPresence, type GroupView } from "./town-story/presence";
import { checkAction, interruptScene, type SceneState } from "./town-story/interrupt";
import { visitView } from "./town-visit";
import { streetAlive } from "./town-residents";
import { isBrothelBanned } from "./brothel";
import { normalizeClock } from "./world-clock";
import { relationFor, type RainState } from "./rain-house";
import { applyRelationDelta } from "./relation-state";
import { spend } from "./rain-service";
import { appendEvent } from "./world-memory";
import { tableTalk, recordTableTalk } from "./tidings-talk";
import { faceName } from "./tidings-network";
import { normalizeTaskState } from "./task-core";

type Group = SceneState & {
  cue: GroupView["cue"];
  talkKey?: string;
  speakerId?: string;
  overheard?: boolean;
  hidden?: boolean;
  heard?: boolean;
  joined?: boolean;
  said?: string;
  prompted?: string;
  response?: string;
};
type RecordState = Cabinet & {
  group?: Group;
  phrase?: string;
  sponsor?: string;
  gate?: string;
  admitted?: string;
  warning?: string;
  plans?: Record<string, string>;
  reports?: Record<string, string>;
  last?: string;
};
type Row = Record<string, any>;
const codes = ["檐下不留灯", "明月照归舟", "一夜过重山", "雨歇听残钟", "白露湿青苔", "燕子过南桥"];
// 同一时段沿用原席和口信，消息只能取自此刻仍在席上的人。
function roll(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
function identity(s: RainState, name: string) {
  return String(s.sheets[name]?.streetId || "人/" + name);
}
function scene(s: RainState) {
  const { me, ext, sheets } = s;
  const v = ext.townVisit,
    actor = sheets[me];
  if (
    !actor ||
    v?.venue !== "brothel" ||
    !["hall", "alley"].includes(v.room) ||
    actor.rainCareer?.seat ||
    (ext.brothel && isBrothelBanned(ext.brothel, s.round))
  )
    return;
  const view = visitView(ext, me, sheets);
  if (ext.journey || view.watch.held || view.watch.guard || view.closed || view.entry.outside || view.entry.infiltrated || view.v.night.scene) return;
  const state: RecordState = actor.rainCareer?.tower || {};
  const time = normalizeClock(ext.clock),
    slot = [s.session, time.day, time.period].join("/");
  const visit = slot + "/" + v.room + "/" + view.v.revision;
  const {stage,guests}=floorCast(ext,me,sheets);
  const available = view.people.filter(
    (n) =>
      n !== me && streetAlive(sheets[n]) && !sheets[n].trainingState?.fainted && !view.sleeping.includes(n) &&
      !sheets[n].away && !sheets[n].unavailable && !sheets[n].missing && !sheets[n].rainCareer?.seat,
  );
  const tune = state.tune === slot;
  const friend = vouched(s);
  const pass = state.barred !== slot && (state.phrase || state.sponsor || state.audience || state.hq?.pass || tune || friend);
  const inside = !!pass && !maskAt("tower",!!s.ext.justice?.masked).blocked && state.admitted === visit;
  const gate = !inside && state.gate === visit;
  let group: Group | undefined;
  if (v.room === "hall" && !inside && !gate) {
    const prior = state.group;
    if (prior?.id.startsWith(roll(slot).toString(36) + "-")) {
      group = prior;
      for (const id of prior.members) {
        if (!available.some((n) => n!==stage&&!guests.includes(n)&&identity(s, n) === id)) {
          group = { ...group, ...interruptScene(group, { id: "gone/" + id, kind: "left", actor: id }) };
        }
      }
    } else if (available.filter(n=>n!==stage&&!guests.includes(n)).length >= 2) {
      const ordered = available.filter(n=>n!==stage&&!guests.includes(n))
        .slice()
        .sort(
          (a, b) =>
            Number(!!sheets[b].streetId) - Number(!!sheets[a].streetId) || roll(slot + a) - roll(slot + b),
        );
      const members = ordered
        .slice(0, ordered.length > 3 && roll(slot + "count") % 3 === 0 ? 3 : 2)
        .map((n) => identity(s, n));
      const chance = roll(slot + "sound") % 10;
      const cue = chance === 0 ? "clash" : chance === 1 ? "cry" : chance === 2 ? "argument" : "murmur";
      group = {
        id: roll(slot).toString(36) + "-" + roll(JSON.stringify(members)).toString(36),
        revision: 0,
        room: "hall",
        status: "active",
        members,
        keyPeople: [members[0]],
        applied: [],
        cue,
      };
    }
  }
  const names = available.filter((n) => group?.members.includes(identity(s, n)));
  const token = group?.id + "." + (group?.revision || 0);
  return { view, state, slot, visit, available, names, token, inside, gate, group, pass, actor, tune, friend };
}
function conversation(s: RainState, names: string[], g: Group) {
  // 已经开口的谈话不能在中途换人、换题；说话人收口后也不能用旧缓存补全。
  if (g.talkKey === "" || (g.talkKey === undefined && (g.joined || g.heard || g.overheard))) return;
  const topic = g.talkKey ? tableTalk(s, names, g.talkKey) : tableTalk(s, names);
  if (!topic?.key || !names.includes(topic.speaker)) return;
  if (g.talkKey !== undefined &&
    (topic.key !== g.talkKey || identity(s, topic.speaker) !== g.speakerId)) return;
  return topic;
}
export function towerView(s: RainState) {
  const ctx = scene(s);
  if (!ctx) return;
  const { view, state, available, names, token, inside, gate, group: g, pass } = ctx;
  const urgent = g?.cue === "clash" || g?.cue === "cry";
  const faces = available.map((name, i) => {
    const card = s.sheets[name],
      alias = faceName(s, name);
    const known =
      alias === name &&
      ((!!g?.joined && names.includes(name)) ||
        !!card.metAt ||
        !!card.relationState?.history?.length ||
        !!card.rain?.visits ||
        !!s.relations?.[name]?.level);
    return {
      token: "p" + i,
      known,
      label: known ? name : alias !== name ? alias : String(card.role || "客人"),
    };
  });
  const projection = projectPresence(
    faces,
    g && g.status === "active"
      ? [
          {
            token,
            members: names.map((n) => faces[available.indexOf(n)].token),
            cue: g.cue,
            visible: true,
            audible: true,
            priority: 1,
          },
        ]
      : [],
  );
  const group = projection.groups[0];
  const speaker = names.find(n => identity(s, n) === g?.speakerId);
  const quotedBy = speaker && group?.members.find(m => m.token === faces[available.indexOf(speaker)].token)?.label;
  const tasks = normalizeTaskState(s.ext.tasks);
  const done = tasks.history.filter((t) => t.kind === "bounty" && t.outcome === "paid");
  return {
    room: view.v.room,
    place: inside ? "upper" : gate ? "gate" : "floor",
    roster: inside || gate ? [] : projection.roster.map((f) => available[Number(f.token.slice(1))]),
    group:
      group && g
        ? {
            ...group,
            urgent,
            hidden: !!g.hidden,
            overheard: !!g.overheard,
            heard: !!g.heard,
            word: g.heard ? state.phrase : undefined,
            joined: !!g.joined,
            quotedBy,
            response: g.talkKey !== undefined ? g.response : undefined,
            said: g.said,
            prompted: g.prompted,
          }
        : undefined,
    ...(ctx.tune ? { tune: true } : {}),
    ...(ctx.friend ? { friend: ctx.friend } : {}),
    ...(!gate && !inside ? { sources: floorSources(s), daybook: daybook(s,state) } : {}),
    seal: !!state.audience,
    ...(state.hq?.pass && !state.audience ? { grayPass:true } : {}),
    access: !!pass,
    phrase: state.phrase,
    sponsor: state.sponsor,
    warning: gate ? state.warning : undefined,
    last: state.last,
    guard:
      inside || gate
        ? { label: "覆面守卫", mood: inside ? "已验过凭据" : state.warning ? "戒备" : "正等你回话" }
        : undefined,
    upper: inside
      ? {
          active: tasks.active
            .filter((t) => t.kind === "bounty")
            .map((t) => ({ id: t.id, title: t.title, location: t.location, plan: state.plans?.[t.id] })),
          done: done.map((t) => ({
            id: t.id,
            title: t.title,
            pay: t.pay,
            currency: t.currency,
            report: state.reports?.[t.id],
          })),
          audience: !!state.audience && rankOf(state)>=2,
          ...({hq:commandView(s,state)} as {hq?:ReturnType<typeof commandView>}),
          ...({desk:cabinetView(s,state),office:officeView(s,state)} as {
            desk?: ReturnType<typeof cabinetView>;
            office?: ReturnType<typeof officeView>;
          }),
        }
      : undefined,
  };
}
export type TowerView = NonNullable<ReturnType<typeof towerView>>;
export function towerStep(s: RainState, b: Row) {
  const ctx = scene(s);
  if (!ctx) throw Error("地点有变，先回楼里看看。");
  const { actor, group: g, names, visit, token, inside, gate, pass } = ctx;
  const state: RecordState = { ...ctx.state };
  separateKeeper(s);
  const note = (line: string, seen: string[] = []) => {
    state.last = line;
    actor.rainCareer = { ...actor.rainCareer, tower: state };
    const who = [s.me, ...seen];
    s.ext.npcEvents = appendEvent(s.ext.npcEvents, {
      kind: "deed",
      who,
      knownBy: who,
      line,
      round: s.round,
      weight: "notable",
      turnId: null,
      source: "panel",
      action: b.op,
      target: seen[0] || s.me,
      outcome: line.slice(0, 75),
    });
    return line;
  };
  const bond = (n: string, d: number, why: string) => {
    s.sheets[n].relationState = applyRelationDelta(relationFor(s, n), { trust: d, affection: d }, why).next;
  };
  if ((!gate && !inside && b.op==="tower_ambush") || (inside && b.op==="tower_declare")) {
    const result=command(s,state,b.id,b.text,!inside);
    return note(result.line,result.seen);
  }
  if (!gate && !inside && ["tower_reserve","tower_tip","tower_protect_fee","tower_trail","tower_wait"].includes(b.op))
    return note(officeAction(s,state,b.op.slice(6),b.id,b.text,false));
  if (!gate && !inside && b.op === "tower_listen_in")
    return note(listenIn(s,state,b.id,ctx.slot));
  if (!inside && b.op === "tower_force") {
    if (state.barred === ctx.slot) throw Error("守卫认得你，这班进不去了。");
    state.gate = state.admitted = state.warning = undefined;
    if (state.protection) {
      state.protection = false;
      return note("你硬闯侧门，掌柜交出保帖，守卫松开刀柄。");
    }
    spend(actor, 5);
    state.barred = ctx.slot;
    state.suspicion = Math.min(9,(state.suspicion || 0) + 1);
    const guards = ctx.available.filter(n => /护院|守卫/.test(s.sheets[n].role || ""));
    for (const n of guards) bond(n,-8,"硬闯侧门");
    return note("硬闯惊动了护院。守卫将你推回楼下，记下了你的相貌。",guards);
  }
  if (["tower_stairs","tower_answer"].includes(b.op)) {
    const check=maskAt("tower",!!s.ext.justice?.masked);
    if(check.blocked) {
      state.gate=state.admitted=undefined;
      state.warning=check.warning;
      return note(check.warning);
    }
  }
  if (b.op === "tower_stairs") {
    if (inside || gate) throw Error("你已经在楼梯上了。");
    if (!pass) return note("守门人按住了门环。「这里不迎散客。」");
    state.gate = visit;
    state.warning = undefined;
    return note("暗门开了一线。石阶尽头，守卫提灯拦住了你。");
  }
  if (b.op === "tower_back" && (gate || inside)) {
    state.gate = state.admitted = state.warning = undefined;
    return note("你循原路下楼，暗门在身后合拢。");
  }
  if (gate && b.op === "tower_answer") {
    const ok =
      (b.id === "word" && state.phrase && b.text?.trim() === state.phrase) ||
      (b.id === "sponsor" && state.sponsor) ||
      (b.id === "tune" && ctx.tune) ||
      (b.id === "friend" && ctx.friend) ||
      (b.id === "seal" && (state.audience || state.hq?.pass));
    if (!ok) {
      state.warning = "守卫将灯举近。「再想清楚。说错了，就从原路回去。」";
      return note(state.warning);
    }
    if (state.audience) seatCourt(s);
    state.admitted = visit;
    state.gate = state.warning = undefined;
    return note("守卫退了半步，露出楼上的悬赏壁。");
  }
  if (inside) {
    if (b.op==="tower_skill" || b.op==="tower_speak") requireRank(state);
    if (["tower_inspect","tower_bargain","tower_take","tower_claim","tower_fund","tower_expose",
      "tower_assign","tower_press","tower_betray","tower_fraud","tower_wait","tower_repay","tower_life",
      "tower_standin","tower_launder","tower_speak","tower_skill"].includes(b.op)) {
      const line=officeAction(s,state,b.op.slice(6),b.id,b.text,true);
      const seen=["tower_assign","tower_press"].includes(b.op) ? [b.text] : ["tower_speak","tower_skill"].includes(b.op) ? [b.id] : [];
      return note(line,seen);
    }
    if (["tower_buy","tower_check","tower_half","tower_sell","tower_forge","tower_protect","tower_credit","tower_redeem"].includes(b.op)) {
      const result = transact(s,state,b.op,b.id,b.text);
      return note(result.line,result.buyer ? [result.buyer] : []);
    }
    const tasks = normalizeTaskState(s.ext.tasks);
    const active = tasks.active.find((t) => t.kind === "bounty" && t.id === b.id);
    const done = tasks.history.find((t) => t.kind === "bounty" && t.outcome === "paid" && t.id === b.id);
    const text = String(b.text || "")
      .trim()
      .slice(0, 180);
    if (b.op === "tower_plan" && active && text) {
      state.plans = { ...state.plans, [active.id]: text };
      return note("落雨轩 · 为「" + active.title + "」留下行前安排：" + text);
    }
    if (b.op === "tower_report" && done && text && !state.reports?.[done.id]) {
      state.reports = { ...state.reports, [done.id]: text };
      return note("暗雨室 · 「" + done.title + "」已交差。归档见闻：" + text + settleCredit(s,state,done.id));
    }
    const invited = !!b.id && (state.office?.warrant === b.id || done && state.reports?.[done.id]);
    if (b.op === "tower_audience" && invited && !state.audience) {
      seatCourt(s);
      const owner=courtKey(s,TOWER_OWNER);
      if (!present(s,owner) || s.sheets[owner].rainIdentity!=="shenzhaowei")
        throw Error("楼主今日不在内室。");
      state.audience = b.id;
      if(state.hq) state.hq.rank=2;
      return note(owner+"挑起珠帘，把雨纹印扣在你掌心。“门口风大，进来坐。”",[owner]);
    }
    throw Error("查不到相应的悬赏，或此事已经办过。");
  }
  if (!g || token !== b.id || checkAction(g, g.revision) !== "ok" || names.length < 2)
    throw Error("席面已变，人已经散了。");
  const urgent = g.cue === "clash" || g.cue === "cry";
  const next: Group = { ...g, revision: g.revision + 1 };
  state.group = next;
  const close = () => Object.assign(next, interruptScene(g, { id: "end/" + token, kind: "dispersed" }));
  const hear = (how: "listen" | "overhear" | "join") => {
    const topic = conversation(s, names, g);
    next.talkKey = topic?.key || "";
    next.speakerId = topic ? identity(s, topic.speaker) : undefined;
    if (topic) recordTableTalk(s, names, topic.key, how);
    return topic;
  };
  if (b.op === "tower_overhear" && !urgent && !g.overheard && !g.hidden && !g.joined && !g.heard) {
    const topic = hear("overhear");
    next.overheard = true;
    next.response = "“" + (topic?.first || "这茶凉了，添些热水吧。") + "”";
    return note("近处传来半句话，余下的被杯盏声盖住了。");
  }
  if (b.op === "tower_hide" && !urgent && !g.hidden && !g.joined && !g.heard) {
    spend(actor, 1);
    next.hidden = true;
    next.response = undefined;
    return note("你借着过路茶客的身影，藏到了绣帘后。");
  }
  if (b.op === "tower_listen" && !g.heard && !g.joined && !urgent) {
    if (!g.hidden) {
      close();
      for (const n of names) bond(n, -2, "花厅偷听被发觉");
      return note("茶盏停在半空。「朋友，想听就过来坐。」几个人散开了，你的举动已被察觉。", names);
    }
    const topic = hear("listen");
    next.heard = true;
    next.response = topic ? "“" + topic.first + "”\n“" + topic.second + "”" : "“茶还是烫些好。”\n“这一壶我来续。”";
    state.phrase = codes[roll(g.id + "pass") % codes.length];
    return note("绣帘拂过桌角，有人另向邻座递了句口信。");
  }
  if (b.op === "tower_join" && !g.joined) {
    const topic = hear("join");
    next.joined = true;
    next.hidden = false;
    const first = topic?.first || (urgent ? "先把凳子扶起来。" : "新添的茶，喝一盏？");
    next.response = (urgent ? "一人把你拉到灯下。" : "对方腾出一张凳子。") + "“" + first + "”";
    return note(urgent ? "你拦在两人之间。" : "你在旁边坐下。", names);
  }
  if (b.op === "tower_reply" && g.joined && !g.said && b.text?.trim()) {
    next.talkKey ??= "";
    next.said = b.text.trim().slice(0, 160);
    const rude = /闭嘴|滚开|胡扯|蠢货/.test(next.said!);
    // 给没接上话的人一次追问的机会，闲聊不反复刷好感。
    if (
      !rude &&
      !/线索|内情|后来|哪|何|怎么|谁|什么|帮|打听|查查|我来|别急|住手|作证|报官|引荐|证据|细说|说说|然后|来历|缘由|消息/.test(
        next.said!,
      )
    ) {
      recordTableTalk(s, names, "", "reply", next.said);
      if (g.prompted) {
        close();
        return note("几个人见你无意细问，转头招呼小二撤了茶。", names);
      }
      next.prompted = next.said;
      next.said = undefined;
      next.response = "“你想问什么，直说便是。”";
      return note("你应了一声，对面的人在等你开口。", names);
    }
    for (const n of names) bond(n, rude ? -2 : 1, "花厅当面接话");
    if (rude) {
      recordTableTalk(s, names, "", "reply", next.said);
      close();
      return note("你一句话噎住了满桌人。对方拂袖而去。", names);
    }
    if (urgent) next.cue = "murmur";
    const topic = conversation(s, names, g);
    recordTableTalk(s, names, topic?.key || "", "reply", next.said);
    if (!topic) next.speakerId = undefined;
    state.sponsor = faceName(s, topic?.speaker || names[0]);
    next.response = "“" + (topic?.second || "也没什么新鲜事，坐下来喝口茶罢。") + "”";
    return note(state.sponsor + "放下茶盏。“你若有意上楼，我替你引荐。”", names);
  }
  if (b.op === "tower_break") {
    close();
    for (const n of names) bond(n, urgent ? 2 : g.joined ? 0 : -1, urgent ? "花厅解围" : "打断谈话");
    if (urgent) state.sponsor = faceName(s, names[0]);
    return note(
      urgent
        ? "你隔开争执的两人。" + state.sponsor + "低声道谢，答应在侧梯为你引荐。"
        : g.joined
          ? "你起身告辞，众人也各自散去。"
          : "你出声打断了他们。众人止住话头，各归原座。",
      names,
    );
  }
  throw Error("现场已经变化，请重新查看。");
}
