/**
 * 势力与身份（v3.39.0）
 *
 * 势力从哪来：只从已有的人物卡里认——身份/头衔/背景/所属字段里写着「某某宗 / 门 / 宫 / 阁 / 殿 / 谷 / 派 / 教 / 堂 / 府 / 楼 / 盟 / 帮 / 家」的，
 * 不是凭空编；人物卡上写了 `faction` / `sect` / `affiliation` 的直接认。
 * 主角自己的身份：ext.factions（MyFaction[]）——加入了哪个势力、什么位阶（按贡献升）、攒了多少贡献。
 * 位阶：外门弟子 → 内门弟子 → 亲传弟子 → 执事 → 长老 → 峰主 → 掌门（贡献到了自动升）。
 * 贡献来自什么：玩家在游戏里做成的事（面板里手记，或由章节结束时模型给——本轮先做手记与规则层）。
 *
 * 纯函数、零依赖、可单测。
 */

export interface FactionInfo {
  name: string;
  members: string[];
  /** 人物卡里写着的头衔/职务（用于认掌门/长老） */
  leaders: string[];
  note?: string;
}

export interface MyFaction {
  name: string;
  /** 贡献点 */
  contribution: number;
  rank: string;
  joinedRound: number;
}

export const FACTION_RANKS = ["外门弟子", "内门弟子", "亲传弟子", "执事", "长老", "峰主", "掌门"] as const;

/** 贡献到达这些数 → 对应位阶 */
export const FACTION_RANK_MIN: number[] = [0, 40, 120, 300, 700, 1500, 3000];

export function rankForContribution(contribution: number): string {
  const c = Math.max(0, Math.trunc(Number(contribution) || 0));
  let idx = 0;
  for (let i = 0; i < FACTION_RANK_MIN.length; i++) if (c >= FACTION_RANK_MIN[i]) idx = i;
  return FACTION_RANKS[idx];
}

/**
 * v3.41.1：一个人的位阶 = 门里授的位阶 与 按真实功绩算出的位阶 取高者。
 * 投帖被收下时授了「亲传弟子」，不能因为归一化时按贡献重算就被悄悄降回外门弟子；功绩涨过授的位阶，照样升。
 */
export function resolveFactionRank(granted: string | undefined, contribution: number): string {
  // 客卿是永久礼聘，不参与门内弟子按贡献晋级的序列。
  if (granted === "永久客卿") return granted;
  const derived = rankForContribution(contribution);
  const g = clean(granted, 12);
  const ranks = FACTION_RANKS as readonly string[];
  const gi = ranks.indexOf(g);
  const di = ranks.indexOf(derived);
  return gi > di ? FACTION_RANKS[gi] : derived;
}

function clean(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

const FACTION_NAME_RE = /([\u4e00-\u9fa5]{1,8}(?:宗|门|宫|阁|殿|谷|派|教|堂|府|楼|盟|帮))/;

function factionFromText(text: string): string | null {
  const m = String(text || "").match(FACTION_NAME_RE);
  return m ? m[1] : null;
}

/** 校正门派名，避免把分支或泛称另立成派。 */
export function factionNameOf(value: string): string {
  const name = clean(value, 24).replace(/(外门|内门|亲传弟子|弟子堂|分坛|分舵|别院|旁支)$/, "");
  if (name.length < 2 || /^(无门无派|无门派|无宗无派|散修|江湖|天下|人间|山门|师门|宗门|门派|家族|世家|未知|未详|不详)$/.test(name)) return "";
  return name;
}

/** 从人物卡们里认势力：显式字段优先，其次从 identity/role/title/background 里认。 */
export function deriveFactionsFromSheets(sheets: Record<string, any> | undefined | null): FactionInfo[] {
  const map = new Map<string, FactionInfo>();
  for (const [name, raw] of Object.entries(sheets || {})) {
    if (!raw || typeof raw !== "object") continue;
    const s = raw as Record<string, any>;
    if (s.dead === true || s.alive === false) continue;
    const explicit = [s.faction, s.sect, s.affiliation, s.organization, s.门派]
      .map((x) => clean(x, 20))
      .filter(Boolean);
    const guesses = explicit.length
      ? explicit
      : [
          factionFromText(`${s.title || ""} ${s.role || ""} ${s.identity || ""}`),
          factionFromText(`${s.background || ""}`),
        ].filter((x): x is string => !!x);
    for (const rawF of Array.from(new Set(guesses))) {
      // v3.41.0：别把「无门无派」当势力，也别把「剑阁外门」当另一个门派；「神宫」这类简称稍后并入全称
      const f = factionNameOf(rawF);
      if (!f) continue;
      const info = map.get(f) || { name: f, members: [], leaders: [] };
      info.members.push(clean(name, 30));
      const roleText = `${s.title || ""} ${s.role || ""}`;
      if (/掌门|宗主|宫主|阁主|殿主|谷主|教主|帮主|盟主|家主|主人|峰主|长老/.test(roleText)) info.leaders.push(clean(name, 30));
      map.set(f, info);
    }
  }
  // 简称并入全称：人物卡里只写了「神宫」「剑阁」的，归到「玄天神宫」「天山剑阁」名下（不新造一个势力）
  const names = Array.from(map.keys()).sort((a, b) => b.length - a.length);
  for (const short of names) {
    const info = map.get(short);
    if (!info) continue;
    const host = names.find((n) => n !== short && n.length > short.length && n.endsWith(short));
    if (!host) continue;
    const h = map.get(host)!;
    for (const m of info.members) if (!h.members.includes(m)) h.members.push(m);
    for (const l of info.leaders) if (!h.leaders.includes(l)) h.leaders.push(l);
    map.delete(short);
  }
  return Array.from(map.values()).sort((a, b) => b.members.length - a.members.length).slice(0, 24);
}

export function normalizeMyFactions(raw: unknown): MyFaction[] {
  if (!Array.isArray(raw)) return [];
  const out: MyFaction[] = [];
  for (const x of raw.slice(-12)) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const name = clean(o.name, 24);
    if (!name) continue;
    const contribution = Math.max(0, Math.trunc(Number(o.contribution) || 0));
    out.push({
      name,
      contribution,
      rank: name==="青楼" && /^(粗使|清倌|红倌|头牌|花魁|掌事|大掌事|楼主)$/.test(String(o.rank))
        ? o.rank==="楼主" ? "大掌事" : String(o.rank)
        : name==="听雨楼" && /^(粗使|清倌|红倌|头牌|花魁|掌事|楼主)$/.test(String(o.rank))
        ? String(o.rank) : resolveFactionRank(typeof o.rank === "string" ? o.rank : undefined, contribution),
      joinedRound: Math.max(0, Math.trunc(Number(o.joinedRound) || 0)),
    });
  }
  return out.slice(-6);
}

/** 加入一个势力（已有 → 不变）。给 1 份「见面礼」贡献起底 0。 */
export function joinFaction(mine: MyFaction[] | undefined, name: string, round: number): { mine: MyFaction[]; error?: string } {
  const list = normalizeMyFactions(mine);
  const n = clean(name, 24);
  if (n.length < 2) return { mine: list, error: "势力名太短" };
  if (list.some((f) => f.name === n)) return { mine: list, error: "你已经在这个势力里了" };
  if (list.length >= 5) return { mine: list, error: "最多同时挂着 5 个身份" };
  return { mine: [...list, { name: n, contribution: 0, rank: rankForContribution(0), joinedRound: Math.max(0, Math.trunc(round) || 0) }] };
}

/** 记贡献（正数加、负数扣，不低于 0）；位阶跟着贡献升。 */
export function contributeTo(mine: MyFaction[] | undefined, name: string, amount: number): { mine: MyFaction[]; faction?: MyFaction; error?: string } {
  const list = normalizeMyFactions(mine);
  const n = clean(name, 24);
  const idx = list.findIndex((f) => f.name === n);
  if (idx < 0) return { mine: list, error: "你还没有加入这个势力" };
  const delta = Math.trunc(Number(amount) || 0);
  if (!delta) return { mine: list, error: "贡献变动不能是 0" };
  const old = list[idx];
  const contribution = Math.max(0, old.contribution + delta);
  const next: MyFaction = { ...old, contribution, rank: resolveFactionRank(old.rank, contribution) };
  return { mine: list.map((f, i) => (i === idx ? next : f)), faction: next };
}

export function leaveFaction(mine: MyFaction[] | undefined, name: string): MyFaction[] {
  return normalizeMyFactions(mine).filter((f) => f.name !== clean(name, 24));
}

/** 提示词段：主角的身份与位阶决定别人怎么看她、能调动什么。 */
export function buildFactionsContext(mine: MyFaction[] | undefined, playerName: string): string {
  const list = normalizeMyFactions(mine);
  if (!list.length) return "";
  const me = clean(playerName, 30) || "主角";
  const lines: string[] = [`## ${me}的势力身份（别人眼里她的来头）`];
  for (const f of list) {
    lines.push(`- ${f.name} · ${f.rank}（贡献 ${f.contribution}）`);
  }
  lines.push("（写正文时，位阶真的管用：门内弟子见了要行礼，长老能调人调资源，也会招人眼红；别写成都市里没人认得她这层身份。）");
  return lines.join("\n");
}
