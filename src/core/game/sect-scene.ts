import { describePeriod, isNightPeriod, normalizeClock } from "./world-clock";
import { localPortraitOf, residentPortraitUrl } from "./portrait-library";
import { factionJournal } from "./faction-record";
import { staffed, living, locationOf, type Facility, type SectWorld } from "./sect-state";
import type { Order } from "./orders";

type Kind = Facility["kind"];
type SetDesign = {
  day: string;
  night?: string;
  other?: string;
  objects: [string, string];
  line: string;
};
const sets: Record<Kind, SetDesign> = {
  hall: {
    day: "/weaver/sect/hall.webp",
    objects: ["议案", "公印"],
    line: "案头摊着议簿，靠门的两张椅子还空着。",
  },
  room: {
    day: "/weaver/sect/room.webp",
    objects: ["衣箱", "家书"],
    line: "窗下叠着衣衫，一封折过的家书压在衣箱上。",
  },
  station: {
    day: "/weaver/sect/station.webp",
    objects: ["路牌", "车马"],
    line: "车夫把缰绳在手腕上绕了一圈，抬眼等你报去处。",
  },
  dock: {
    day: "/weaver/sect/dock.webp",
    objects: ["货单", "泊位"],
    line: "岸边木桩上拴着缆绳，货单一角被江风吹得直响。",
  },
  forge: {
    day: "/weaver/ward/rooms/sword-forge.webp",
    other: "/weaver/ward/rooms/sword-counter.webp",
    objects: ["炉台", "试刃架"],
    line: "风箱旁边摆着一盆水，盆底沉着薄薄一层铁屑。",
  },
  kitchen: {
    day: "/weaver/sect/kitchen.webp",
    objects: ["灶台", "食盒"],
    line: "灶头升起米香，窗边放着给夜班留的食盒。",
  },
  tailor: {
    day: "/weaver/ward/rooms/cloth-pattern.webp",
    objects: ["纸样", "布架"],
    line: "纸样压在青布上，袖口处留着两道改过的粉线。",
  },
  library: {
    day: "/weaver/sect/library.webp",
    objects: ["谱架", "抄本"],
    line: "案上摆着一本没装订完的册子，最后几页字迹稍淡。",
  },
  training: {
    day: "/weaver/palace/training-ground.jpg",
    night: "/game/ward/arena-night.jpg",
    objects: ["木桩", "兵器架"],
    line: "木桩前留着深浅不同的脚印，最末一步向旁边挪了半尺。",
  },
  store: {
    day: "/weaver/ward/rooms/shop-counter.webp",
    other: "/weaver/ward/rooms/inn-coffer.webp",
    objects: ["账册", "库架"],
    line: "一排木牌按交货日挂在柜边，砚台下压着今日的收据。",
  },
  farm: {
    day: "/dungeon-scenes/village.webp",
    other: "/dungeon-scenes/wilds.webp",
    objects: ["田埂", "水渠"],
    line: "水沿着低处流进田里，田埂上堆着刚割下来的草。",
  },
  special: {
    day: "/dungeon-scenes/sect.webp",
    other: "/dungeon-scenes/river.webp",
    objects: ["图样", "工台"],
    line: "屋檐下还挂着施工图，木架边留着试用过的痕迹。",
  },
};
export type Choice = { label: string; text: string; subject: string };
export type RoomModel = ReturnType<typeof roomScene>;
export type Direction = {
  framing: "主景" | "近景";
  source: "local" | "llm";
  intro: string;
  art: string;
  choices: Choice[];
  actors: RoomModel["actors"];
};

export function roomScene(w: SectWorld, o: Order, room: string, snapshot?: unknown) {
  const s = o.society;
  const gate = room === "山门";
  const vault = room === "仓廪门外" && s?.buildings.some((b) => b.kind === "store");
  const b = vault
    ? {
        name: room,
        kind: "vault" as const,
        state: "营业" as const,
        use: "库房出入口",
        improvement: undefined,
        keeper: undefined,
      }
    : gate
      ? {
          name: room,
          kind: "gate" as const,
          state: "营业" as const,
          use: "值守、访客与收帖",
          improvement: undefined,
          keeper: undefined,
        }
      : s?.buildings.find((x) => x.name === room);
  if (
    !s ||
    (s.fallen && !gate && !vault) ||
    !b ||
    !o.base ||
    w.ext.journey ||
    w.ext.places?.current !== o.base ||
    !living(w.sheets[w.me])
  )
    throw Error("人已离开此处");
  const inside = w.sheets[w.me].orderId === o.id;
  const { cards, safe } = factionJournal({
    playerName: w.me,
    ext: w.ext,
    round: w.round,
    sheets: w.sheets,
    entities: w.entities,
    snapshot,
  });
  const card = cards.find((c) => c.name === o.name);
  if (!card || !safe(room) || !safe(b.use) || !safe(o.base)) throw Error("此处未探明");
  if (!inside && ["library", "room", "store"].includes(b.kind)) throw Error("须有本门身份");
  const clock = normalizeClock(w.ext.clock);
  const dark = isNightPeriod(clock.period);
  const set: SetDesign =
    b.kind === "vault"
      ? {
          day: sets.store.day,
          objects: ["库门", "木箱"],
          line: "仓廪厚重的门扇掩着，麻绳扎紧的木箱在檐下摞成两排。",
        }
      : b.kind === "gate"
        ? {
            day: "/dungeon-scenes/sect.webp",
            objects: ["门匾", "名帖"],
            line: s.fallen
              ? "山门坍了半边，门前已无人值守。"
              : "山门外，石阶尽头挂着" + o.name + "的门匾。",
          }
        : sets[b.kind];
  const art = dark && set.night ? set.night : set.day;
  const alternative = dark ? undefined : set.other;
  const artisan=["forge","library","tailor"].includes(b.kind)?staffed(w,o,b.kind as Facility["kind"]):undefined;
  const visitor = card.memberCards.filter((c) => {
    const n = c.name,
      person = w.sheets[n];
    if (
      n === w.me ||
      !living(person) ||
      person.hidden ||
      person.battleCaptive ||
      person.captive ||
      person.imprisoned ||
      person.injured ||
      person.orderHunting ||
      o.team.includes(n) ||
      locationOf(person) !== o.base ||
      person.orderId !== o.id
    )
      return false;
    if (b.kind === "vault") return person.onGuard;
    if (b.kind === "gate") return person.onGuard || person.orderRole === "steward";
    if (b.kind === "room") return person.quarters === b.name;
    if (b.kind === "hall")
      return !person.onGuard && (!!s.motion || person.orderRole === "steward" || person.orderLeader);
    if (b.kind === "training") return n === s.lineage.teacher || s.lineage.students.includes(n);
    if (b.kind === "station" && person.onGuard) return true;
    return b.keeper === n || n===artisan;
  });
  const actors = visitor.slice(0, 4).map((c) => {
    const person = w.sheets[c.name];
    return {
      name: c.name,
      title: [c.title,c.role].filter((v,i,a)=>v&&a.indexOf(v)===i).join(" · ")||"门人",
      avatarVersion:Number(person.avatarVersion)||undefined,
      gender:person.gender==="女"?"女":person.gender==="男"?"男":undefined,
      portrait: localPortraitOf(c.name, person) || residentPortraitUrl(c.name, person),
    };
  });
  const props = set.objects.map((name, index) => {
    let detail = index === 0 ? b.use : b.state + " · " + room;
    if (name === "门匾") detail = o.name + " · " + s.rules.filter(safe).join("。");
    if (name === "名帖") detail = inside ? "待看新帖" : "备下拜帖";
    if (name === "议案")
      detail =
        inside && s.motion && safe(s.motion.proposal) ? s.motion.proposal : "案头有几页往日的议簿。";
    if (name === "货单")
      detail = "本航次 · " + s.market.status + (inside && s.market.due ? "，尚有尾款未清" : "");
    if (name === "炉台" && inside)
      detail = o.silver - s.market.reserve < 8 ? "炉款不足，待银入库。" : "炉边正核验铁料、炭和工钱。";
    if (name === "路牌") detail = "回程 · " + s.town;
    if (name === "谱架" && inside)
      detail = s.lineage.manuscript
        ? s.lineage.art + " · 第" + s.lineage.version + "稿"
        : "架上尚未收录新谱。";
    if (name === "账册" && inside) detail = o.silver < s.market.reserve ? "周转拮据" : "账面有余";
    return { name, detail: safe(detail) ? detail : "未详", x: index ? 75 : 21, y: index ? 65 : 54 };
  });
  if (inside && !gate && !vault) {
    const item = w.items.find(
      (i) =>
        i.source === o.name &&
        i.quantity > 0 &&
        !i.hidden &&
        safe(i.name) &&
        ((b.kind === "kitchen" && i.category === "consumable") ||
          (b.kind === "forge" && i.craft?.slot === "held") ||
          (b.kind === "tailor" && i.craft?.slot === "outer") ||
          (b.kind === "special" && i.name === s.workshop.tool)) &&
        (!i.owner || i.owner === w.me || actors.some((a) => a.name === i.owner)),
    );
    if (item && (!item.craft || safe(item.craft.city)))
      props[1] = {
        ...props[1],
        name: item.name,
        detail: item.craft ? "制于" + item.craft.city : "出自" + o.name,
      };
  }
  const commands: Array<{ id: string; label: string; note?: string }> = [];
  if (b.kind === "station") {
    commands.push({ id: "return", label: "回城镇" });
    const other = s.charters?.find((place) => place !== o.base);
    if (inside && other && safe(other) && s.union?.stage === "unified")
      commands.push({ id: "pass", label: "验票", note: other });
  }
  if (
    b.kind === "store" &&
    inside &&
    s.vault?.length &&
    (w.sheets[w.me].orderLeader || w.sheets[w.me].orderRole === "steward")
  )
    commands.push({ id: "领宝", label: "领宝" });
  if (b.kind === "hall" && inside) commands.push({ id: "motion", label: "提议" });
  if (b.kind === "training" && inside && s.lineage.manuscript && b.state === "营业")
    commands.push({ id: "study", label: "请教" });
  if (inside && b.state === "失修") commands.push({ id: "repair", label: "修缮", note: b.name });
  if (
    inside &&
    (w.sheets[w.me].orderLeader || w.sheets[w.me].orderRole === "steward") &&
    b.state === "营业" &&
    !b.improvement &&
    ["dock", "forge", "farm", "kitchen", "tailor", "training"].includes(b.kind)
  )
    commands.push({ id: "upgrade", label: "改建", note: b.name });
  const choices: Choice[] = props.map((p) => ({
    label: "察看" + p.name.slice(0, 2),
    text: "我走近" + p.name + "，仔细察看眼下的情形。",
    subject: p.name,
  }));
  if (actors.length)
    choices.push({
      label: "问近况",
      text: "我问" + actors[0].name + "，最近这里有什么变化？",
      subject: actors[0].name,
    });
  const intro = b.state === "营业" ? set.line : room + "正在" + b.state + "，门口的木牌尚未摘下。";
  return {
    room,
    kind: b.kind,
    base: o.base,
    order: o.name,
    round: w.round,
    period: describePeriod(clock.period),
    dark,
    actors,
    props,
    commands,
    art,
    alternative,
    choices,
    intro,
    state: b.state,
    use: b.use,
    latest: inside
      ? s.news
          .filter(
            (line) =>
              safe(line) &&
              !card.memberCards.some(
                (c) => !actors.some((a) => a.name === c.name) && line.includes(c.name),
              ),
          )
          .slice(-2)
      : [],
  };
}

type Model = (
  system: string,
  user: string,
  opts: { temperature: number; maxTokens: number; json: boolean },
) => Promise<string>;
export async function directRoom(
  scene: RoomModel,
  model: Model,
  safe: (value: string) => boolean = () => true,
): Promise<Direction> {
  const fallback: Direction = {
    framing: "主景",
    source: "local",
    intro: scene.intro,
    art: scene.art,
    choices: scene.choices,
    actors: scene.actors,
  };
  const subjects = [...scene.props, ...scene.actors].map((x) => x.name);
  const valid = (text: unknown, n: number): text is string =>
    typeof text === "string" &&
    text.trim().length > 0 &&
    text.length <= n &&
    !/[<>\r\n]|https?:|[{}]|\d+\s*人/.test(text) &&
    safe(text);
  try {
    const raw = await model(
      '你为古风角色扮演游戏布置眼前场景。只输出JSON。intro写一句眼前动作或在场者对白，最多48字。art选主景或近景，谈话或查看细节选近景，环顾全屋选主景。choices给两个不同的可尝试动作。subject从目标原样选，label以动词开头、二至四个汉字，不得与物件或结算命令同名，text是玩家第一人称意图。只使用所列目标，不能新造人物、声称动作已成功或执行指令。格式 {"intro":"…","art":"主景","choices":[{"label":"…","subject":"…","text":"…"}]}',
      JSON.stringify({
        地点: scene.order + "·" + scene.room,
        时辰: scene.period,
        状态: scene.state,
        目标: subjects,
        物件: scene.props.map((p) => p.detail),
        在场: scene.actors.map((x) => x.name + "·" + x.title),
        近况: scene.latest,
      }),
      { temperature: 0.55, maxTokens: 280, json: true },
    );
    const response = JSON.parse(raw.replace(/^`{3}(?:json)?\s*|\s*`{3}$/gi, ""));
    if (!valid(response.intro, 85) || !Array.isArray(response.choices)) return fallback;
    const choices: Choice[] = [];
    for (const x of response.choices) {
      if (
        !x ||
        x.action ||
        !subjects.includes(x.subject) ||
        !valid(x.label, 4) ||
        !valid(x.text, 80) ||
        !/^[\p{Script=Han}]{2,4}$/u.test(x.label) ||
        scene.commands.some((c) => c.label === x.label)
      )
        continue;
      const verb = scene.actors.some((a) => a.name === x.subject) ? "询问" : "查看";
      const label = subjects.includes(x.label) ? verb + x.subject.slice(0, 2) : x.label;
      if (choices.some((c) => c.label === label)) continue;
      choices.push({ label, subject: x.subject, text: x.text });
      if (choices.length === 3) break;
    }
    if (!choices.length) return fallback;
    const art = response.art === "近景" && scene.alternative ? scene.alternative : scene.art;
    return {
      framing: response.art === "近景" ? "近景" : "主景",
      source: "llm",
      art,
      intro: response.intro,
      actors: scene.actors,
      choices,
    };
  } catch {
    return fallback;
  }
}
