import { lessonsOf, originOf, type School } from "./study-catalog";
// 角色卡只接受定性增量。数值结算、原始回合号与显示文本彼此隔离。
type Row = Record<string, any>;
type Trait = { name: string; level: string; desc: string };
type Art = { selfCreated?:boolean; reverse?:boolean; defect?:string; category?:School; teacher?:string; name: string; grade: string; mastery: string; desc: string; source: string };
type Ultimate = { name: string; trigger: string; cost: string; effect: string; desc: string };
export type PowerPanel = {
  name: string;
  title: string;
  realm: string;
  styleTags: string[];
  overview: string;
  traits: Trait[];
  arts: Art[];
  defects?: string[];
  madness?: string;
  ultimate: Ultimate | null;
  equipment: string[];
  currentState: string;
  growth: { trend: string; nextHint: string; pendingUpgrade: string | null };
  unknowns: string[];
  history: { round: string; event: string; change: string }[];
};
export function word(value: unknown, n = 72) {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFKC")
    .replace(
      /(?:力量|敏捷|智力|体质|魅力|等级|战力|经验|熟练度|修为|攻击力?|防御力?|生命值?|气血|耐力|精神|灵力|HP|MP|LV\.?)\s*[:：]?\s*[+−-]?\s*(?:\d+(?:[.,/]\d+)*|[零一二三四五六七八九十百千万]+)\s*[%‰点级分层阶]?/gi,
      "",
    )
    .replace(
      /百分之[零一二三四五六七八九十百千万]+|[+−-]?\s*\d+(?:[.,/]\d+)*\s*[%‰点级分层阶倍]?|[%‰]|\p{N}/gu,
      "",
    )
    .replace(/[\u0000-\u001f]/g, " ")
    .trim()
    .slice(0, n);
}
const list = (x: unknown, n = 6): string[] =>
  Array.isArray(x) ? [...new Set(x.map((v) => word(v, 32)).filter(Boolean))].slice(0, n) : [];
const obj = (x: any): Row => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
export type Basis = {
  event: string;
  change?: string;
  stage?: string;
  realms?: string[];
  grades?: string[];
  anchors?: string;
  adult?: boolean;
  advance?: boolean;
  expose?: boolean;
  practice?: boolean;
};
export function patchPower(sheet: Row, raw: unknown, b: Basis): PowerPanel {
  const old = obj(sheet.powerPanel),
    d = obj(raw);
  const allow = (v: any, n = 72) => {
    const s = word(v, n);
    return !b.adult && /性交|性事|房中|双修|欢爱|情欲|足交|口交|性爱|床笫|交欢|亲密技/.test(s) ? "" : s;
  };
  const value = (a: any, c: any, n = 72) => allow(a, n) || allow(c, n);
  const previous = word(old.realm || sheet.realm, 40);
  const proposed = allow(d.realm, 40);
  const next = (before: string, after: string, order?: string[]) => {
    if (!after || before === after) return before;
    if (order?.length) {
      const i = order.indexOf(after);
      return i >= 0 && (!before || (i === order.indexOf(before) + 1 && order.includes(before)))
        ? after
        : before;
    }
    return after;
  };
  let realm = previous;
  if (!old.name && !previous) realm = next("", proposed, b.realms);
  else if (
    b.advance &&
    (b.realms?.length || (proposed && b.event.includes(proposed))) &&
    !/连破|直升|跨越|连升/.test(b.event)
  )
    realm = next(previous, proposed, b.realms);
  // 首张卡允许列出多项已有本事。纯手动复核不能反复刷出新招。
  let budget = old.name ? (b.event === "根据已知经历复核" ? 0 : 1) : 8;
  // 已进入修习记录的招式，只认回合结算。未掌握前不能用于游历或检定。
  const lessons = lessonsOf(sheet);
  const traits: Trait[] = [],
    arts: Art[] = [];
  function rows(kind: "arts" | "traits", target: (Trait | Art)[]) {
    for (const initial of [true, false]) {
      const source = initial ? old[kind] : d[kind];
      for (const rawRow of Array.isArray(source) ? source.slice(0, 16) : []) {
        const v = obj(rawRow),
          name = allow(v.name, 26);
        if (!name) continue;
        if (kind === "arts" && lessons.some((l: Row) => l?.name === name)) continue;
        const i = target.findIndex((x) => x.name === name);
        if (i < 0 && (target.length >= 8 || (!initial && budget <= 0))) continue;
        if (i < 0 && !initial) budget--;
        const was: Row = target[i] || {};
        const grade = allow(v.grade, 20);
        const item =
          kind === "arts"
            ? {
                name,
                desc: value(v.desc, was.desc),
                source: value(was.source, v.source, 36),
                grade:
                  was.grade && !b.advance && !b.practice
                    ? was.grade
                    : next(was.grade || "", grade, b.grades),
                mastery:
                  was.mastery && !b.practice && !b.advance
                    ? was.mastery
                    : value(v.mastery, was.mastery, 20),
              }
            : {
                name,
                level:
                  was.level && !b.practice && !b.advance ? was.level : value(v.level, was.level, 20),
                desc: value(v.desc, was.desc),
              };
        if (i < 0) target.push(item);
        else target[i] = item;
      }
    }
  }
  for (const lesson of lessons) {
    if (lesson?.xp >= lesson?.need && allow(lesson.name, 40)) {
      const existing = Array.isArray(old.arts) && old.arts.find((art: Row) => art?.name === lesson.name);
      arts.push({
        name: allow(lesson.name, 40), mastery: allow(lesson.stage, 20), source: allow(originOf(lesson), 40),
        category:lesson.category,teacher:lesson.teacher,defect:lesson.defect,selfCreated:lesson.selfCreated,reverse:lesson.reverse,
        grade: allow(existing?.grade, 20), desc: allow(existing?.desc || lesson.style),
      });
    }
  }
  rows("arts", arts);
  rows("traits", traits);
  let unknowns = list(old.unknowns, 5).filter((x) => allow(x));
  if (b.expose && allow(d.resolvedUnknown))
    unknowns = unknowns.filter((u) => u !== allow(d.resolvedUnknown));
  for (const t of list(d.unknowns))
    if (allow(t) && !unknowns.includes(t) && budget > 0 && unknowns.length < 5) {
      unknowns.push(t);
      budget--;
    }
  const u = obj(old.ultimate),
    v = obj(d.ultimate),
    secret = allow(v.name, 26);
  const reveal =
    !!secret && ((b.expose && b.event.includes(secret)) || (!old.name && !!b.anchors?.includes(secret)));
  const name = allow(u.name, 26) || (reveal ? secret : "");
  const update = name === secret && reveal ? v : {};
  const ultimate = name
    ? {
        name,
        trigger: value(update.trigger, u.trigger),
        cost: value(update.cost, u.cost),
        effect: value(update.effect, u.effect),
        desc: value(update.desc, u.desc),
      }
    : null;
  const g = obj(d.growth),
    was = obj(old.growth);
  const trend = allow(g.trend, 12);
  const history = (Array.isArray(old.history) ? old.history.slice(-5) : []).map((h: any) => ({
    round: word(h?.round, 16),
    event: allow(h?.event),
    change: allow(h?.change),
  }));
  const panel: PowerPanel = {
    name: word(sheet.name, 40),
    title: value(d.title, old.title || sheet.title || sheet.role, 36),
    realm,
    styleTags: list(d.styleTags ?? old.styleTags, 5).filter((t) => allow(t)),
    overview: value(d.overview, old.overview, 96),
    traits,
    arts,
    madness: old.madness,
    defects: old.defects,
    ultimate,
    equipment: list(d.equipment ?? old.equipment).filter((t) => allow(t)),
    currentState: value(d.currentState, old.currentState || sheet.status?.injury),
    growth: {
      trend: ["平稳", "松动", "破境边缘", "停滞", "走偏"].includes(trend)
        ? trend
        : word(was.trend, 12) || "平稳",
      nextHint: value(g.nextHint, was.nextHint),
      pendingUpgrade:
        g.pendingUpgrade === null ? null : value(g.pendingUpgrade, was.pendingUpgrade) || null,
    },
    unknowns,
    history,
  };
  if (
    !old.name ||
    JSON.stringify({ ...panel, history: [] }) !== JSON.stringify({ ...old, history: [] })
  ) {
    const changed =
      realm !== previous && previous
        ? "层次变为" + realm
        : arts.find((a) => !old.arts?.some((p: Art) => p.name === a.name))?.name;
    history.push({
      round: word(b.stage, 16) || "近日",
      event: allow(b.event) || "初识",
      change: changed || allow(d.change) || panel.currentState || panel.overview || "初识",
    });
  }
  return panel;
}
export function powerCue(sheet: Row) {
  const p = sheet?.powerPanel as PowerPanel | undefined;
  if (!p) return "";
  return [
    p.realm,
    p.currentState,
    p.madness,
    ...(p.defects || []),
    ...(p.arts || []).slice(0, 3).map((a) => a.name + "·" + a.mastery),
    p.ultimate?.name,
    p.growth?.nextHint,
  ]
    .map((x) => word(x, 24))
    .filter(Boolean)
    .join("，")
    .slice(0, 98);
}
export function powerEvent(action: string, prose: string, outcome: string, loot = false) {
  const ask = /看.{0,6}本事|擅长|会什么|细看|藏了什么|有何绝技|拿手|露一手/.test(action);
  const confirmed = outcome === "gained" || outcome === "costly";
  const fact = prose
    .split(/[。！？\n]/)
    .filter((s) => !/如果|或许|尚未|没有|未能|差点|没能|险些|假如|想要|未曾|无法|并未/.test(s));
  const advance =
    confirmed && fact.some((s) => /突破(?:了|至|到)|破境|晋升|晋级|迈入|跨入|升入/.test(s));
  const expose = confirmed && fact.some((s) => /施展|使出|揭开|显露|祭出|动用|亮出|解锁/.test(s));
  const practice =
    confirmed &&
    fact.some((s) =>
      /交手|交锋|挥剑|接招|出刀|击退|练习|习得|顿悟|领悟|实战|学会|挡住|修习|双修/.test(s),
    );
  const evidence = fact.filter((s) =>
    /伤|突破|破境|晋升|晋级|迈入|跨入|升入|施展|使出|揭开|显露|祭出|动用|亮出|解锁|交手|交锋|挥剑|接招|出刀|击退|练习|习得|顿悟|领悟|实战|学会|挡住|修习|双修|契约|背叛|决裂|结婚|结盟|定情|结为|康复|痊愈/.test(
      s,
    ),
  );
  if (
    !ask &&
    !loot &&
    !advance &&
    !expose &&
    !practice &&
    !evidence.some((s) =>
      /受伤|负伤|伤势|重伤|流血|契约|背叛|决裂|结婚|结盟|定情|结为|康复|痊愈/.test(s),
    )
  )
    return;
  return {
    advance,
    expose,
    practice,
    event: word(
      ask
        ? "询问本事 · " + prose.slice(0, 110)
        : evidence.slice(-2).join("。") || (loot ? "得宝 · " + prose.slice(-72) : "交手"),
      148,
    ),
  };
}
