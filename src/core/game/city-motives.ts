// 日常只推进动机与可观察的行为。钱、产权、任务的真值仍归原账本。
type Row = Record<string, any>;
const bound = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const value = (n: unknown, f: number) =>
  Number.isFinite(n) ? bound(Number(n)) : f;
export function needs(raw: Row = {}) {
  return {
    strain: value(raw?.strain, 30),
    fatigue: value(raw?.fatigue, 20),
    isolation: value(raw?.isolation, 20),
    ambition: value(raw?.ambition, 35),
    risk: value(raw?.risk, 10),
    since: value(raw?.since, 0),
    attention: Number.isSafeInteger(raw?.attention) ? Number(raw.attention) : 0,
    action: String(raw?.action || "").slice(0, 24),
  };
}
export type Needs = ReturnType<typeof needs>;
function score(s: string) {
  let n = 2166136261;
  for (const c of s) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return n >>> 0;
}
const label = {
  rest: "休整",
  work: "找活",
  visit: "访友",
  learn: "精进",
  avoid: "避险",
  reach: "托人搭话",
} as const;
export function liveDay(
  name: string,
  sheet: Row,
  p: {
    needs: Needs;
    ties: Record<string, number>;
    progress: number;
    stage: number;
    trust: number;
  },
  day: number,
  home: boolean,
) {
  const q = p.needs,
    personality = String(sheet.personality || sheet.profile || "");
  const salt = score(name + sheet.role + personality),
    j = score(salt + "#" + day);
  const proud = /自尊|倔|要强|好胜|独来独往/.test(personality);
  const bold = /直率|好胜|果断|豪爽/.test(personality);
  const network = Object.values(p.ties),
    allies = network.filter((t) => t >= 3).length,
    foes = network.filter((t) => t < 0).length;
  q.fatigue = bound(q.fatigue + 3 + (j % 7) - (home ? 3 : 0));
  q.strain = bound(
    q.strain + 5 + (j % 11) + (salt % 4) - Math.min(allies, 4) - (home ? 3 : 0),
  );
  q.isolation = bound(q.isolation + 4 + (j % 9) - Math.min(4, allies));
  q.ambition = bound(q.ambition + 5 + ((salt >>> 4) % 8) + (bold ? 3 : 0));
  q.risk = bound(q.risk - 5 + Math.min(foes, 4) + (j % 13 === 0 ? 28 : 0));
  const urgency = Math.max(q.strain, q.isolation, q.risk);
  const scores = {
    rest: q.fatigue * 1.15,
    work: q.strain,
    learn: q.ambition,
    visit: q.isolation + (allies ? 5 : 0),
    avoid: q.risk + (bold ? -12 : 4),
    reach:
      p.trust > 0 && q.attention < day - 2
        ? urgency + 4 * p.trust - (proud ? 22 : 6)
        : 0,
  };
  const action = (Object.keys(scores) as (keyof typeof scores)[]).sort(
    (a, b) => scores[b] - scores[a],
  )[0];
  const prev = q.action;
  q.action = label[action];
  q.since = prev === q.action ? bound(q.since + 1) : 1;
  if (action === "rest") {
    q.fatigue = bound(q.fatigue - 48);
    q.risk = bound(q.risk - 9);
  }
  if (action === "work") {
    q.strain = bound(q.strain - 30 - Math.min(9, p.stage));
    q.fatigue = bound(q.fatigue + 9);
    p.progress++;
  }
  if (action === "visit") {
    q.isolation = bound(q.isolation - 36);
    q.risk = bound(q.risk - allies * 4);
  }
  if (action === "avoid") q.risk = bound(q.risk - 35);
  if (action === "learn") {
    q.ambition = bound(q.ambition - 38);
    p.progress += 2;
  }
  if (action === "reach") {
    q.attention = day;
    q.isolation = bound(q.isolation - 16);
  }
  const milestone = p.progress >= 8 + (salt % 5);
  if (milestone) {
    p.progress -= 8 + (salt % 5);
    p.stage++;
  }
  // 只记录明显变化，日常不预写剧情、对白、金钱得失或人生结局。
  if (
    !milestone &&
    action !== "reach" &&
    !(prev !== q.action && scores[action] >= 76)
  )
    return "";
  const role = String(sheet.role || "行旅").slice(0, 16);
  return milestone
    ? role + "的手艺有了长进，近来在" + q.action
    : action === "reach"
      ? "想找你谈件事"
      : q.action +
        " · " +
        (q.risk > 60
          ? "担心卷入是非"
          : q.strain > 62
            ? "生计吃紧"
            : q.fatigue > 60
              ? "近来劳累"
              : q.isolation > 60
                ? "想见故交"
                : "另有打算");
}
export function interaction(
  a: Needs,
  b: Needs,
  roll: number,
  previous: number,
) {
  const pressure = Math.max(a.strain, b.strain, a.risk, b.risk);
  const unwanted = previous >= 3 ? 1 : previous < 0 ? 5 : 2;
  const conflict = roll < unwanted + (pressure >= 70 ? 2 : 0);
  for (const need of [a, b]) {
    need.risk = bound(need.risk + (conflict ? 23 : -8));
    need.isolation = bound(need.isolation + (conflict ? 8 : -12));
    if (!conflict) need.strain = bound(need.strain - 5);
  }
  return {
    change: conflict ? -2 : previous < 0 ? 2 : 1,
    action: conflict
      ? "发生争执"
      : previous < 0
        ? "重修旧好"
        : previous >= 2
          ? "再次合作"
          : "有了往来",
  };
}
export function socialSignal(q: Needs, day: number) {
  if (q.attention === day) return "有事找你";
  if (q.risk > 64) return "留意着周围";
  if (q.fatigue > 65) return "面带倦色";
  return q.action;
}
