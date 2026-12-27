/* 城中生活 */
import { INN_CAST, innCard, rooms, roomName } from "./inn-cast";
type Row = Record<string, any>;
const clamp = (n: unknown, max = 1e6, min = 0) =>
  Math.min(max, Math.max(min, Math.trunc(Number(n) || 0)));
const text = (s: unknown) =>
  typeof s === "string" ? s.trim().slice(0, 180) : "";
function relation(x: Row = {}) {
  return {
    trust: clamp(x.trust, 8, -6),
    served: clamp(x.served),
    date: clamp(x.date),
    invite: clamp(x.invite),
    stay: clamp(x.stay),
    finished: clamp(x.finished),
    jobs: clamp(x.jobs),
    work: ["help", "sample", "done", "delegated", "quit"].includes(x.work)
      ? String(x.work)
      : "",
    practice: clamp(x.practice, 10),
    visits: clamp(x.visits),
    lastDay: clamp(x.lastDay),
    favor: clamp(x.favor),
    memory: Array.isArray(x.memory)
      ? (x.memory.map(text).filter(Boolean).slice(-8) as string[])
      : ([] as string[]),
  };
}
export function innState(raw: unknown) {
  const o = (raw || {}) as Row;
  const people: Record<string, ReturnType<typeof relation>> = Object.create(
    null,
  );
  for (const [name, r] of Object.entries(o.people || {}).slice(-80))
    if (
      name &&
      name.length <= 80 &&
      !["__proto__", "constructor", "prototype"].includes(name)
    )
      people[name] = relation((r || {}) as Row);
  return {
    people,
    wine: clamp(o.wine, 5),
    beat: clamp(o.beat, 2),
    rentals: rooms.filter(
      (id) => Array.isArray(o.rentals) && o.rentals.includes(id),
    ),
    focus: text(o.focus),
    last: text(o.last),
    day: clamp(o.day),
    seed: clamp(o.seed, 1),
  };
}
type Life = ReturnType<typeof innState>;
export function advanceInn(s: Life, day: number) {
  if (s.day && s.day !== day) {
    s.wine = 0;
    s.beat = 0;
    s.rentals = [];
    s.focus = "";
  }
  for (const [name, r] of Object.entries(s.people)) {
    if (r.date > 0 && r.date < day) {
      r.memory = [
        ...r.memory,
        "第" + r.date + "日 · 在大堂等到散席，没能见面。",
      ].slice(-8);
      r.date = 0;
      r.trust = Math.max(-6, r.trust - 1);
      r.invite = 0;
    }
    if (r.finished && day >= r.finished + 3) {
      r.work = "";
      r.finished = 0;
    }
  }
  s.day = day;
}
export function remember(
  s: Life,
  name: string,
  day: number,
  note: string,
  trust = 0,
) {
  if (!name || ["__proto__", "constructor", "prototype"].includes(name)) return;
  const r = (s.people[name] ??= relation());
  if (day !== r.lastDay) r.visits++;
  r.lastDay = day;
  r.trust = clamp(r.trust + trust, 8, -6);
  if (r.trust < 0) {
    r.invite = 0;
    r.date = 0;
  }
  r.memory = [...r.memory, "第" + day + "日 · " + text(note)].slice(-8);
  s.last = text(note);
  s.focus = name;
}
export const stance = (r: ReturnType<typeof relation>) =>
  r.trust < 0
    ? "戒备"
    : r.trust >= 5
      ? "知交"
      : r.trust >= 2
        ? "熟络"
        : r.visits
          ? "相识"
          : "初见";
export function innRoster(
  s: Life,
  day: number,
  sheets: Row,
  me: string,
  unavailable: string[],
) {
  const names = INN_CAST.slice(0, 6).map((c) => c.name);
  const free = (n: string) =>
    n !== me &&
    !unavailable.includes(n) &&
    !sheets[n]?.dead &&
    sheets[n]?.alive !== false &&
    !sheets[n]?.relationState?.dead &&
    !sheets[n]?.relationState?.imprisoned &&
    !sheets[n]?.manorDeparted &&
    (!sheets[n] || sheets[n]?.origin === "town-night");
  // 住房按日轮换。遇到空缺只替补该房；不借用民居随机种子。
  const slots = Array.from(
    { length: 6 },
    (_, i) => names[(day + i + s.seed) % 6],
  );
  const spare = slots.slice(3).filter(free);
  return Object.fromEntries(
    rooms.map((id, i) => [id, free(slots[i]) ? slots[i] : spare.shift() || ""]),
  );
}
export function innPanel(
  v: Row,
  day: number,
  night: boolean,
  people: string[],
  asleep: string[],
  e: Row,
  sheets: Row,
  me: string,
  roster: Record<string, string>,
) {
  if (v.venue !== "inn") return null;
  const s: Life = v.inn;
  const hall = !e.outside && !rooms.includes(v.room);
  const charm = clamp(
    sheets[me]?.charm ?? sheets[me]?.status?.charm ?? sheets[me]?.魅力 ?? 50,
    100,
  );
  const guests = people.filter(
    (n) =>
      n !== me &&
      n !== "罗掌柜" &&
      (!sheets[n] || sheets[n]?.age == null || Number(sheets[n].age) >= 18),
  );
  const cards = people.map((name) => {
    const r = s.people[name] || relation(),
      c = innCard(name);
    const room =
      rooms.find((id) => roster[id] === name && !s.rentals.includes(id)) || "";
    const sleeping = asleep.includes(name);
    const activity = sleeping
      ? c?.night || "熟睡中"
      : hall
        ? name === "罗掌柜"
          ? "守柜"
          : r.date === day
            ? "在等你赴约"
            : r.work === "help"
              ? "等你一道办事"
              : c?.cares || "同桌"
        : v.awake.includes(name)
          ? "已经醒来，留意房内的动静"
          : night && c && !c.night.includes("睡") && !c.night.includes("合了眼")
            ? c.night
            : "在屋里歇脚";
    const offer =
      hall &&
      guests.includes(name) &&
      r.served !== day &&
      r.trust >= 0 &&
      (r.date === day ||
        r.trust >= 2 ||
        charm + (name === "闻澜" ? 12 : -8) >= 85);
    return {
      name,
      age: c?.age ?? sheets[name]?.age,
      gender:c?.gender||sheets[name]?.gender,
      portrait: c?.portrait || sheets[name]?.portrait,
      role: c?.role || sheets[name]?.role || "同行人",
      bio: c?.background || sheets[name]?.bio || "",
      speech: c?.speech || sheets[name]?.speech || "",
      personality: c?.personality || sheets[name]?.personality || "",
      goal: c ? currentErrand(c, r.jobs).cares : "",
      activity,
      room,
      relation: stance(r),
      sleeping,
      offer,
      ...r,
    };
  });
  return {
    hall,
    cards,
    guests,
    beat: s.beat,
    wine: s.wine,
    night,
    known: cards.filter((c) => c.offer).map((c) => c.name),
    invitations: Object.entries(roster)
      .filter(
        ([id, name]) =>
          s.people[name]?.invite === day && !s.rentals.includes(id),
      )
      .map(([room, name]) => ({ room, name })),
    appointments: Object.entries(s.people)
      .filter(
        ([, p]) => p.date >= day || p.work === "help" || p.work === "sample",
      )
      .map(([name, p]) => ({ name, day: p.date, work: p.work })),
    canVisit:
      e.outside &&
      night &&
      e.type === "inn" &&
      !!s.people[e.guest.name] &&
      s.people[e.guest.name].invite === day,
    last: s.last,
  };
}
type Panel = NonNullable<ReturnType<typeof innPanel>>;
export const innOps = new Set([
  "drink",
  "sober",
  "toast",
  "hostTea",
  "feast",
  "assist",
  "inspectSeal",
  "delegateInn",
  "quitHelp",
  "meet",
  "keepDate",
  "decline",
  "returnVisit",
  "rouse",
  "reveal",
  "apologize",
  "studyRoom",
  "repay",
]);
export function innAct(
  view: Row,
  op: string,
  name: string,
  pay: (delta: number, why: string) => void,
  roll: number,
) {
  const p = view.tavern as Panel | null;
  if (!p || view.v.night.scene) throw Error("请先回到酒楼现场");
  const v = view.v,
    e = view.entry,
    s = v.inn as Life,
    day = view.clock.day,
    n = v.night;
  if (op === "returnVisit") {
    if (!p.canVisit) throw Error("还未得到这间房的邀请");
    n.access = "invited";
    v.awake.push(e.guest.name);
    return { msg: e.guest.name + "听出你的脚步，开门相迎。", cost: 0 };
  }
  if (e.outside) throw Error("人还在门外");
  if (op === "drink" || op === "sober") {
    if (!p.hall) throw Error("请先到大堂");
    if (op === "drink") {
      if (s.wine >= 5) throw Error("掌柜把酒壶收走了。先喝碗醒酒汤。");
      pay(-4, "一碗桂花酿");
      s.wine++;
      s.last = [
        "",
        "掌柜拍开泥封，桂香散开。隔桌有人举杯致意。",
        "杯底磕在桌沿，掌柜给你添了盘花生。",
        "起身时碰歪了凳子。夜里想放轻脚步怕是难了。",
        "邻桌把你的杯子往桌里推了推。",
        "掌柜换了你的酒盏，端来一壶热水。",
      ][s.wine];
    } else {
      if (!s.wine) throw Error("眼下清醒得很");
      pay(-2, "醒酒汤");
      s.wine = Math.max(0, s.wine - 3);
      s.last = "姜汤辣得额头冒汗，脚下稳了些。";
    }
    return { msg: s.last, cost: 1 };
  }
  const a = p.cards.find((c) => c.name === name);
  if (!a || !p.guests.includes(name)) throw Error("此人不在场");
  const c = innCard(name),
    r = (s.people[name] ??= relation({trust:v.city?.people?.[name]?.trust}));
  const note = (msg: string, bond = 0, cost = 1) => {
    remember(s, name, day, msg, bond);
    return { msg, cost };
  };
  if (op === "rouse" || op === "reveal" || op === "studyRoom") {
    if (p.hall || e.paid || name !== e.guest.name)
      throw Error("请先进入这位住客的房间");
    if (op === "studyRoom") {
      if (e.infiltrated && roll < 0.18 + s.wine * 0.08) {
        v.awake.push(name);
        v.hot++;
        n.access = "outside";
        return note(name + "听见了动静，起身把你赶到廊上。", -2);
      }
      const clue = name + " · " + (c?.sample || "一封发黄的家书");
      if (n.clues.includes(clue))
        throw Error("这件东西已经查看过，可以继续观察");
      n.clues.push(clue);
      s.last = "你留意到" + clue + "。没有动它。";
      return { msg: s.last, cost: 1 };
    }
    if (op === "rouse" && !a.sleeping) throw Error("对方已经醒着");
    if (op === "reveal" && (a.sleeping || !e.infiltrated))
      throw Error("眼前无法现身");
    v.awake.push(name);
    if (e.infiltrated && r.invite !== day) {
      v.hot++;
      return note(
        name + "点起灯，把门推开一条缝：“你怎么进来的？先说清楚。”",
        -2,
      );
    }
    return note(name + "坐起身，认出是你，朝椅子指了指。");
  }
  if (a.sleeping) throw Error("对方已睡，可以轻唤或在旁观察");
  if (op === "apologize") {
    if (r.trust >= 0 || v.stolen.includes("客房/" + name))
      throw Error("先归还失物，再谈赔礼");
    if (e.infiltrated) n.access = "outside";
    return note(name + "听完解释，指了指门外：“下次走正门。”", 1);
  }
  if (r.trust < 0)
    return note(name + "侧过身去。上回的事还没说清，先把旧账了结。");
  if (
    [
      "toast",
      "hostTea",
      "feast",
      "meet",
      "keepDate",
      "decline",
      "repay",
    ].includes(op) &&
    !p.hall
  )
    throw Error("这项行动需要回到大堂");
  if (op === "toast" || op === "hostTea" || op === "feast") {
    if (r.served === day) throw Error("今天已同席，换个话题吧");
    if (op === "toast" && (c?.prefer === "tea" || s.wine >= 4))
      return note(
        name + "挡住酒壶：“换茶吧，今天还有正事。” 未开封，掌柜没记账。",
      );
    const price = op === "toast" ? 8 : op === "feast" ? 18 : 6;
    const what =
      op === "toast" ? "敬酒" : op === "feast" ? "请了一桌菜" : "请茶";
    pay(-price, what + " · " + name);
    r.served = day;
    if (op === "toast") s.wine = Math.min(5, s.wine + 1);
    if (a.room) r.invite = day;
    const response =
      r.trust > 0
        ? name + "挪开包袱给你腾出熟悉的位子。"
        : name + "推来一把凳子。";
    return note(
      what +
        "。" +
        response +
        (c?.speech || "“这回你请，下回换我。”") +
        (a.room ? " 今夜可来" + roomName(a.room) + "敲门。" : ""),
      op === "feast" ? 2 : 1,
    );
  }
  if (op === "meet") {
    if (r.date >= day) throw Error("已经有约");
    if (r.trust < 1 && !a.offer)
      return note(name + "还不想单独赴约，提议先在堂里说话。");
    r.date = day + 1;
    return note(name + "答应明日来大堂见面。办事的约定另算。");
  }
  if (op === "keepDate") {
    if (r.date !== day) throw Error("今天没有这场约");
    r.date = 0;
    r.stay = day;
    return note(
      name +
        [
          "已经等在窗边，拿出两张写好谜面的花笺，邀你猜灯谜。",
          "提了两串糖葫芦过来，问你敢不敢跟楼下的棋客下一盘。",
          "替你留了靠河的座位，说想聊聊这几日的打算。",
        ][day % 3],
      2,
    );
  }
  if (op === "decline") {
    if (!a.offer && r.date < day) throw Error("没有待答的邀约");
    r.date = 0;
    r.served = day;
    return note("你婉拒了" + name + "的相邀，对方点点头，各自忙去。", 0, 0);
  }
  if (op === "repay") {
    if (r.favor !== 1) throw Error("尚无人回请");
    r.favor = 0;
    s.wine = Math.max(0, s.wine - 1);
    return note(name + "早把饭钱给过了，连你往常喝的那盏茶也点好了。", 1);
  }
  if (!c) throw Error("先问问对方的近况");
  const errand = currentErrand(c, r.jobs);
  const finish = () => {
    r.finished = day;
    r.jobs++;
  };
  if (op === "assist") {
    if (r.work) throw Error("这件事已有着落");
    r.work = "help";
    return note("你答应陪" + name + errand.cares + "。对方仍自己保管原物。");
  }
  if (op === "quitHelp" && ["help", "sample"].includes(r.work)) {
    r.work = "quit";
    finish();
    return note("你退出了约定，" + name + "收回东西，另找人帮忙。", -1);
  }
  if (op === "delegateInn" && r.work === "help") {
    r.work = "delegated";
    finish();
    return note(
      name + "独自查完，捎给你结果：“" + errand.tell + "” 你没亲手验过。",
    );
  }
  if (op === "inspectSeal" && r.work === "help") {
    const experienced = Object.values(s.people).some((p) => p.practice > 0);
    r.work = experienced ? "done" : "sample";
    r.practice = Math.min(10, r.practice + 1);
    r.favor = 1;
    if (experienced) finish();
    const clue = name + " · " + errand.sample + "，" + errand.tell;
    if (!n.clues.includes(clue)) n.clues.push(clue);
    if (experienced)
      return note(
        "借着上回验样的经验，你一次认出" +
          clue +
          " 省去复核，" +
          name +
          "把下顿饭钱一并结了。",
        1,
      );
    return note(
      "你亲手比对，发现" + clue + " " + name + "留了样本，请你再核一次。",
      1,
    );
  }
  if (op === "inspectSeal" && r.work === "sample") {
    r.work = "done";
    finish();
    return note(
      name +
        "把你的验样和原件收进两个口袋：“记住这处差别。明日换了人，你也能认出来。”",
      1,
    );
  }
  throw Error("这一步已经变化，请重新查看人物卡");
}
function currentErrand(c: (typeof INN_CAST)[number], jobs: number) {
  if (!jobs) return c;
  const next = [
    {
      cares: "找出被人调换的寄存牌",
      sample: "木牌背面的旧钻孔",
      tell: "绳眼朝反了，这块牌是从别的箱子上解下来的。",
    },
    {
      cares: "核实欠条上的见证人",
      sample: "酒楼那日的座次单",
      tell: "落款的客人那天根本没来。",
    },
    {
      cares: "核对渡口当夜的行李",
      sample: "一截沾漆的麻绳",
      tell: "那晚有两个同号的包裹上了船。",
    },
  ];
  return next[(jobs - 1 + INN_CAST.indexOf(c)) % next.length];
}
export function innPrompt(view: Row) {
  const t = view.tavern as Panel | null;
  if (!t) return "";
  return (
    innAnchor(view) +
    "酒楼此刻：" +
    JSON.stringify({
      酒意: t.wine,
      刚才: t.last,
      在场: t.cards.map((a) => ({
        姓名: a.name,
        身份: a.role,
        性别:a.gender==="male"?"男":a.gender==="female"?"女":"未知",
        年龄: a.age,
        眼下: a.activity,
        说话: a.speech,
        性情: a.personality,
        与你: a.relation,
        最近亲历: a.memory.slice(-4),
        事务:
          a.work === "done"
            ? "已协助办妥"
            : a.work === "delegated"
              ? "已自行办妥"
              : a.work === "help"
                ? "已约好一起" + a.goal
                : a.work === "sample"
                  ? "玩家已亲手验过，待核对样本"
                  : a.work === "quit"
                    ? "已退出"
                    : a.goal,
        相约日: a.date || undefined,
        今天已赴约: a.stay === view.clock.day,
      })),
      约定: t.appointments,
    }) +
    "。优先在第一段回应玩家刚才的问题，用人物自己的话推进新情况。不要复述旧回合或反复打断对话。在场者才可回应；睡着的人不会主动搭话。只承接确实发生的动作，喝酒付账、物品、许可与约定按按钮结算。可以对话、离开、拒绝或提出新做法。每人只知道自己亲历的事。"
  );
}

export function innAnchor(view: Row) {
  const t = view.tavern as Panel | null;
  if (!t) return "";
  const where = t.hall
    ? "栖云酒楼一楼大堂。楼上客房已是别处，绝不能把眼前写成梅字房、竹字房或听雨间"
    : view.place;
  const booked = t.appointments
    .filter((a) => a.day >= view.clock.day)
    .map(
      (a) =>
        a.name +
        "与玩家已约定第" +
        a.day +
        "日（" +
        (a.day === view.clock.day ? "今日" : "明日") +
        "）白天在栖云酒楼一楼大堂见面。问到约定必须照此回答，不换地点、不另约茶馆。",
    );
  const arrived = t.cards
    .filter((a) => a.stay === view.clock.day)
    .map((a) => a.name + "今天已来到栖云酒楼大堂赴约。");
  return [
    "此刻只在" + where + "。",
    "当前人物称谓："+t.cards.filter(c=>c.gender==="male"||c.gender==="female").map(c=>c.name+"（"+(c.gender==="female"?"女，用她":"男，用他")+"，"+c.role+"）").join("、")+"。同一人物性别不得随职业或旧文改变。",
    ...booked,
    ...arrived,
    "以上为本轮有效事实。若与旧章节冲突，以此处为准。",
  ].join(" ");
}
