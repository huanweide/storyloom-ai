/**
 * 城镇场景 `!` / `?` 随机事件标记（确定性频率 + 冷却 + 实名角色绑定）
 *
 * 设计要点：
 * - `!`（叹号）：突发/秘闻事件（高张力冲突、偷窥、把柄、意外），有明确频率上限与同段冷却；
 * - `?`（问号）：线索/打听入口（低打扰、可找绑定人物套话或查看细节）；
 * - 任何背景都不是每次必刷：按 venue + room + day + period 确定性掷点，
 *   同一时段看过或忽略后进入冷却，不再虚空重复冒出；
 * - 有已知人物时优先绑定真实角色卡，方便点击查看/交谈/交互。
 */

export type MarkerKind = "!" | "?";

export interface SceneMarker {
  id: string;
  kind: MarkerKind;
  title: string;
  hint: string;
  /** 绑定的真实角色卡姓名（仅限在场或已登记的已知角色） */
  actors: string[];
  /** 点击「触发见闻」时走的场景动作 */
  op: "observe" | "knock";
  /** 点击「带进自由推演」时填入的起手文本 */
  draft: string;
}

export interface MarkerInput {
  venue: string;
  room: string;
  day: number;
  period: number; // 0晨 1午 2暮 3夜
  outside: boolean;
  closed: boolean;
  infiltrated: boolean;
  people: string[];
  /** 已知的住宅人物（如裴宅） */
  residentNames: string[];
  /** 已看过的线索数量（裴宅首访未记过任何秘闻时必出 ! 钩子） */
  clueCount: number;
  /** 当前是否已有打开中的见闻 */
  hasActiveScene: boolean;
  /** 当前是否被巡卫拦查或羁押 */
  restricted: boolean;
  /** 本时段已忽略或已触发的标记 id */
  dismissed?: Set<string> | string[];
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 1000 / 1000; // [0, 1)
}

export function markerCooldownKey(venue: string, room: string, day: number, period: number, kind: MarkerKind) {
  return `${venue}:${room}:${day}:${period}:${kind}`;
}

export function resolveSceneMarkers(input: MarkerInput): SceneMarker[] {
  if (input.hasActiveScene || input.restricted) return [];
  const dismissed = input.dismissed instanceof Set
    ? input.dismissed
    : new Set(input.dismissed || []);
  const markers: SceneMarker[] = [];
  const night = input.period >= 2;
  const known = Array.from(new Set([...input.people, ...input.residentNames])).filter(Boolean);
  const pick = (names: string[]) => names.filter((n) => known.includes(n));

  // ── 裴宅（manor）：首访门前必出 `!` 隔窗春色秘闻；潜入后必出 `!` 抓现行 ──
  if (input.venue === "manor") {
    const couple = pick(["沈照棠", "陆青"]);
    const idBang = markerCooldownKey(input.venue, input.room, input.day, input.period, "!");
    const idAsk = markerCooldownKey(input.venue, input.room, input.day, input.period, "?");
    const rollBang = hashSeed(`!:${idBang}`);
    const rollAsk = hashSeed(`?:${idAsk}`);
    const mustShow = input.infiltrated || (input.outside && input.clueCount === 0);
    if (!dismissed.has(idBang) && (mustShow || rollBang < (night ? 0.55 : 0.35))) {
      markers.push({
        id: idBang,
        kind: "!",
        title: input.infiltrated ? "窗内私情现行" : "隔窗压抑喘息",
        hint: input.infiltrated
          ? "屏息贴近窗缝，沈照棠与侍卫陆青正在偷欢——可暗记秘闻拿捏把柄。"
          : "偏窗传出女人压抑的低喘与男人哄劝，门房值守陆青不在岗。",
        actors: couple,
        op: "observe",
        draft: input.infiltrated
          ? "我屏住呼吸贴近窗缝，把沈照棠与侍卫陆青私通偷欢的一幕看个真切，准备记下把柄："
          : "我压低脚步贴到裴宅偏窗外，偷听里面传来的女人压抑喘息与低语：",
      });
    } else if (!dismissed.has(idAsk) && !input.closed && rollAsk < 0.5) {
      const target = pick(["裴知微", "裴砚庭", "沈照棠", "陆青"]).slice(0, 2);
      markers.push({
        id: idAsk,
        kind: "?",
        title: "府内异样风声",
        hint: "廊下有人压低声音提起昨夜偏房亮到三更的灯。",
        actors: target,
        op: input.outside ? "knock" : "observe",
        draft: "我借故打听昨晚裴宅偏房亮灯与侍卫离岗的缘由：",
      });
    }
    return markers;
  }

  // ── 其他地点：! 与 ? 各自独立掷点（可同屏），仍受频率与冷却控制、保留平静时段 ──
  const idBang = markerCooldownKey(input.venue, input.room, input.day, input.period, "!");
  const idAsk = markerCooldownKey(input.venue, input.room, input.day, input.period, "?");
  const privateSpot = ["homes", "inn", "brothel", "dungeon", "palace"].includes(input.venue);
  const bangChance = privateSpot ? (night ? 0.52 : 0.34) : (night ? 0.42 : 0.28);
  const askChance = privateSpot ? (night ? 0.80 : 0.66) : (night ? 0.72 : 0.58);
  const rollBang = hashSeed(`bang:${idBang}`);
  const rollAsk = hashSeed(`ask:${idAsk}`);

  if (!dismissed.has(idBang) && rollBang < bangChance && known.length > 0) {
    const actors = known.slice(0, 2);
    const title = privateSpot
      ? (night ? "门内隐秘动静" : "突发私下争执")
      : (night ? "暗巷异响" : "街头突发波澜");
    const hint = `${actors.join("、")}似乎正瞒着外人处理一桩见不得光的事。`;
    markers.push({
      id: idBang,
      kind: "!",
      title,
      hint,
      actors,
      op: "observe",
      draft: `我留意到${actors.join("和")}的神色与举动异常，决定暗中贴近看个究竟：`,
    });
  }
  if (!dismissed.has(idAsk) && !input.closed && rollAsk < askChance && known.length > 0) {
    // 尽量与 ! 用不同在场人，避免两个标记都指向同一张脸
    const actors = known.length > 1 && markers.length ? known.slice(1, 3) : known.slice(0, 2);
    markers.push({
      id: idAsk,
      kind: "?",
      title: "可打听的线索",
      hint: `${actors[0]}似乎知道一些此处近来的秘闻或门道。`,
      actors,
      op: "observe",
      draft: `我走近${actors[0]}，试探着打听这里近来有什么反常之事：`,
    });
  }

  return markers;
}
