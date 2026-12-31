/**
 * 地点账 —— 纯函数，零依赖
 *
 * 对标 Evennia（2,123★）的对象模型：位置是**字段**，移动就是改字段，
 * 而不是每轮从正文里重新猜一次。
 *
 * 现状（`game-scene.ts` 注释原文）：「项目里没有地图、没有坐标」，
 * 当前地点只能「从最近 8 轮回溯」推出来。玩家随口说的「三更酒馆」
 * 下一轮就忘了，回去也认不得——这是自由度最贵的一处漏。
 *
 * 铁律：只登记**玩家自己的话**和**模型明确声明的地点实体**，
 * 不从正文里猜地名（猜错比留白更伤）。零数据库迁移，全存 extensions Json。
 */

export const MAX_KNOWN_PLACES = 24;

export interface PlaceState {
  /** 此刻所在。空串＝不知道，不硬塞一个地方 */
  current: string;
  /** 已知可去的地方（按首次听到排序，地图据此长格子） */
  known: string[];
  /** 旧版预填的世界地名链已从个人听闻中剥离。 */
  personalKnown?: boolean;
  /** 野外亲历或实际发现的地点及其地区，独立于最近听闻的容量。 */
  fieldRegions?: Record<string, string>;
  /** 已经获知的任务落点，独立于最近 24 处听闻。任务结束只撤标，保留地名。 */
  landmarks?: string[];
  /** 每处去过几次（按地名） */
  visits: Record<string, number>;
  /**
   * 谁在谁里面（2026-11-28）：{ 临江渡: "天临城" }。
   *
   * 大多数父子关系能靠字面包含或世界书正文推出来（见 place-tree），
   * 这里只存**推不出来但玩家/引擎明确指定过**的：比如"这处渡口归青州"。
   * 有了它，嵌套地图的下钻才是玩家认可的那条路，而不是算法猜的。
   */
  parents?: Record<string, string>;
  /**
   * 这一处现在是什么样子（2026-11-30 · 语义同等权重）。
   *
   * 存在的理由：正文写「他放火烧了临江渡，渡口只剩焦木」，如果世界数据里
   * 临江渡还完好，玩家走过去照样有集市——AI 会照着数据写，不照着自己上一轮写。
   * 这是「世界不记得」的最后一层。
   *
   * **值是一句话，不是枚举**：`{ brief: "已成焦土，只剩焦木" }`。
   * 枚举又要回到「代码预设动词」那条老路（用户 2026-11-30 明确否掉）；
   * 一句话可以直接进提示词，不需要翻译表。
   */
  states?: Record<string, PlaceMood>;
  /**
   * 地点图的版本（2026-12-02）：{ 临江渡: 2 }。
   *
   * 与角色/物品同一套策略：图文件按名字哈希落盘，档案只记版本号——
   * 版本号变了前端才不吃缓存。地点没有 id，名字就是身份键（改名才换文件，
   * 与物品「按 cardId」的差异在：地点由玩家/正文随口起名，没有稳定 id 可用）。
   */
  avatars?: Record<string, number>;
  /**
   * 这处地方是哪来的（2026-12-31）：field＝游历里走到的，lore＝世界书作者设定。
   * 只做来源标记，不改归属；缺省当作正文/听闻。
   */
  sources?: Record<string, string>;
  /**
   * 第一次「远远看见 / 踏入」的轮次（2026-12-31）。
   * 只用来分三态：visits>0＝亲历；seen 有值＝见过没进；都没有＝只是听说。
   */
  seen?: Record<string, number>;
  /**
   * 此地出过什么（2026-12-31）：**不是预设物产表**，是玩家亲手拿到之后的记录。
   * 地点 → [{ name, round }]（同一地点最多留 12 条）。
   */
  finds?: Record<string, Array<{ name: string; round: number }>>;
  /** 玩家给它起的名（2026-12-31）：原名 → 别名。键仍是原名，地图显示用别名 */
  aliases?: Record<string, string>;
  /**
   * 这处地方的内部层级（2026-12-31）：地点 → 层级入口（外城 / 内城 / 里城，或洞口 / 石室）。
   * 由事件弧按需种子；玩家走到才展开；不预设全量世界。
   */
  sites?: Record<string, SiteEntry[]>;
  /**
   * 每层踏进去过几回（2026-12-31 二轮）：地点 → 层名 → 次数。
   * 只记「真的踏进过」的层：从地图「进入」或现场走到那一层；只是听说的不记。
   */
  siteVisits?: Record<string, Record<string, number>>;
  /** 最后一次移动的轮次，给「隔几轮回去还认得」做证据 */
  lastRound?: number;
}

/** 地点的一层内部结构（2026-12-31） */
export interface SiteEntry {
  name: string;
  tier: "outer" | "inner" | "core";
  intro?: string;
  /** 进这一层的条件（空＝直接可进） */
  gate?: string;
  purpose?: string;
}

/** 一处地方此刻的样子。由语义层写入，注入下一轮提示词。 */
export interface PlaceMood {
  /** 一句话：现在什么样（"城门换了守军，街上没人敢抬头"） */
  brief: string;
  /** 哪一轮变成这样的 */
  round: number;
  /** 谁做的（玩家 / NPC 名；查不出就空着，不编） */
  by?: string;
}

/** 地点状态最多记这么多处，超出按轮次留最近的 */
export const MAX_PLACE_STATES = 60;

export const EMPTY_PLACES: PlaceState = { current: "", known: [], visits: {}, parents: {} };

/**
 * 书名 / 卷名不是地方（2026-11-28 真机）。
 *
 * 世界书里写着「九域三十六州地理」，引擎把它当成地点写进了 extensions.places，
 * 于是地图第一格成了"一本书"，在场四个人全挤在书里；「这儿有什么」也
 * 顶着一行"这儿有什么（九域三十六州地理）"。
 *
 * 判据放在 cleanPlaceName 里，是因为它是所有地点写入与读取的唯一闸口——
 * 只堵一个入口，下一轮模型再吐一次就复发。
 */
export const BOOKISH_PLACE_NAME = /(地理|方志|志|图|考|略|录|谱|史|传|记|纪要|通鉴|考据)$/;
/**
 * 被硬截出来的“动作宾语”不是地名（2026-12-06 真机）。
 * 例：「去山北废弃矿洞找师父」曾被切成「山北废弃矿洞找师」。
 * 只拦明确的“找/救/送/夺 + 人/物”结尾，避免误伤普通地名。
 */
const ACTION_FRAGMENT_PLACE = /(?:找师|找师父|找师傅|找师尊|救师父|救母亲|找仇人|寻仇人|送丹药|夺筑基丹|取筑基丹)$/;
/**
 * 纯人物头衔不是地名（2026-12-24 实库抓到：「魔尊」进了 places.known 与 exploreMap）。
 * 只拦完整的纯头衔词，不误伤「魔尊殿」「神君府」「长老院」等真地点。
 */
export const TITLE_ONLY_PLACE = /^(?:魔尊|神君|尊上|师尊|宗主|掌门|教主|妖王|鬼王|仙帝|魔帝|仙尊|帝君|皇帝|女帝|圣女|圣子|少主|盟主|帮主|大长老|太上长老|长老|护法|师兄|师姐|师弟|师妹|师父|师傅)$/;

/** 剥离全角/半角括号里的备注提示词（如「前往藏经阁（先不去正殿）」→「前往藏经阁」） */
export function stripPlaceHintParens(raw: string): string {
  return String(raw ?? "").replace(/[（(][^（()）]*[）)]/g, "").trim();
}

/** 地名清洗：去掉「前往/来到/到了」这类动作词和标点，只留名字 */
export function cleanPlaceName(raw: unknown, max = 24): string {
  const name = String(raw ?? "")
    .replace(/^(?:前往|去往|去到|来到|到了|抵达|回到|走进|进入|在)\s*/u, "")
    .replace(/[「」『』《》"'"',，。！？!?；;：:、\s]+$/gu, "")
    .replace(/^[「」『』《》"'"'\s]+/gu, "")
    .trim()
    .slice(0, max);
  // 书名/头衔/动作残片不当地点：直接返回空，调用方会把空值丢掉
  if (name && (BOOKISH_PLACE_NAME.test(name) || ACTION_FRAGMENT_PLACE.test(name) || TITLE_ONLY_PLACE.test(name))) return "";
  return name;
}

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => cleanPlaceName(x)).filter(Boolean) : [];
}

/** 容错解析：脏存档不能让整局打不开（与 session-extensions 同一口径） */
export function normalizePlaces(raw: unknown): PlaceState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...EMPTY_PLACES, known: [], visits: {} };
  const o = raw as Record<string, unknown>;
  const known = Array.from(new Set(asStringArray(o.known))).slice(0, MAX_KNOWN_PLACES);
  const landmarks = Array.from(new Set(asStringArray(o.landmarks))).filter(n => !(n in Object.prototype)).slice(-240);
  const fieldRegions: Record<string, string> = {};
  if (o.fieldRegions && typeof o.fieldRegions === "object" && !Array.isArray(o.fieldRegions)) {
    for (const [key, value] of Object.entries(o.fieldRegions)) {
      const site = cleanPlaceName(key);
      const region = typeof value === "string" ? cleanPlaceName(value) : "";
      if (site && region && !(site in Object.prototype) && !(region in Object.prototype)) fieldRegions[site] = region;
    }
  }
  const visits: Record<string, number> = {};
  if (o.visits && typeof o.visits === "object" && !Array.isArray(o.visits)) {
    for (const [k, v] of Object.entries(o.visits as Record<string, unknown>)) {
      const name = cleanPlaceName(k);
      const n = Number(v);
      if (name && Number.isFinite(n) && n > 0) visits[name] = Math.trunc(n);
    }
  }
  const current = cleanPlaceName(o.current);
  const lastRound = Number(o.lastRound);
  const parents: Record<string, string> = {};
  if (o.parents && typeof o.parents === "object" && !Array.isArray(o.parents)) {
    for (const [k, v] of Object.entries(o.parents as Record<string, unknown>)) {
      const child = cleanPlaceName(k);
      const parent = cleanPlaceName(v);
      // 自己是自己的爹、或者两边有一边是空/书名，一律丢掉（脏存档不能让地图挂死）
      if (child && parent && child !== parent) parents[child] = parent;
    }
  }
  /**
   * 地点状态（2026-11-30）：老存档没有这一栏，读到就补空；
   * 脏值（brief 空、round 非数）逐条丢，不让一条坏数据把整张地图拖死。
   */
  const states: Record<string, PlaceMood> = {};
  if (o.states && typeof o.states === "object" && !Array.isArray(o.states)) {
    for (const [k, v] of Object.entries(o.states as Record<string, unknown>)) {
      const name = cleanPlaceName(k);
      const m = (v && typeof v === "object" ? v : null) as Record<string, unknown> | null;
      const brief = typeof m?.brief === "string" ? m.brief.trim().slice(0, 120) : "";
      const round = Number(m?.round);
      if (!name || !brief) continue;
      const by = typeof m?.by === "string" ? m.by.trim().slice(0, 40) : "";
      states[name] = {
        brief,
        round: Number.isFinite(round) && round > 0 ? Math.trunc(round) : 0,
        ...(by ? { by } : {}),
      };
    }
  }
  // 超上限时留最近的（按 round 倒序，round 相同按名字稳定排序，避免每次 normalize 顺序抖动）
  const stateEntries = Object.entries(states)
    .sort((a, b) => b[1].round - a[1].round || a[0].localeCompare(b[0]))
    .slice(0, MAX_PLACE_STATES);
  const cappedStates: Record<string, PlaceMood> = {};
  for (const [name, mood] of stateEntries) cappedStates[name] = mood;

  // 地点图版本：脏值（非数/≤0）逐条丢，只留正整数版本
  const avatars: Record<string, number> = {};
  if (o.avatars && typeof o.avatars === "object" && !Array.isArray(o.avatars)) {
    for (const [k, v] of Object.entries(o.avatars as Record<string, unknown>)) {
      const name = cleanPlaceName(k);
      const n = Number(v);
      if (name && Number.isFinite(n) && n > 0) avatars[name] = Math.trunc(n);
    }
  }

  // 来源 / 三态 / 拾得记录 / 别名（2026-12-31）：脏值逐条丢，不留半条
  const sources: Record<string, string> = {};
  if (o.sources && typeof o.sources === "object" && !Array.isArray(o.sources)) {
    for (const [k, v] of Object.entries(o.sources as Record<string, unknown>)) {
      const name = cleanPlaceName(k);
      const src = typeof v === "string" ? v.trim().slice(0, 12) : "";
      if (name && src) sources[name] = src;
    }
  }
  const seen: Record<string, number> = {};
  if (o.seen && typeof o.seen === "object" && !Array.isArray(o.seen)) {
    for (const [k, v] of Object.entries(o.seen as Record<string, unknown>)) {
      const name = cleanPlaceName(k);
      const n = Number(v);
      if (name && Number.isFinite(n) && n > 0) seen[name] = Math.trunc(n);
    }
  }
  const finds: Record<string, Array<{ name: string; round: number }>> = {};
  if (o.finds && typeof o.finds === "object" && !Array.isArray(o.finds)) {
    for (const [k, v] of Object.entries(o.finds as Record<string, unknown>)) {
      const name = cleanPlaceName(k);
      if (!name || !Array.isArray(v)) continue;
      const list: Array<{ name: string; round: number }> = [];
      const got = new Set<string>();
      for (const it of v) {
        const rec = it && typeof it === "object" ? (it as Record<string, unknown>) : null;
        const nm = String(rec?.name || "").trim().slice(0, 24);
        if (!nm || got.has(nm)) continue;
        got.add(nm);
        const rd = Number(rec?.round);
        list.push({ name: nm, round: Number.isFinite(rd) && rd > 0 ? Math.trunc(rd) : 0 });
      }
      if (list.length) finds[name] = list.slice(-12);
    }
  }
  const aliases: Record<string, string> = {};
  if (o.aliases && typeof o.aliases === "object" && !Array.isArray(o.aliases)) {
    for (const [k, v] of Object.entries(o.aliases as Record<string, unknown>)) {
      const name = cleanPlaceName(k);
      const alias = cleanPlaceName(v, 12);
      if (name && alias && alias !== name) aliases[name] = alias;
    }
  }
  // 内部层级（2026-12-31）：脏值逐条丢；每处最多留 6 层
  const sites: Record<string, SiteEntry[]> = {};
  if (o.sites && typeof o.sites === "object" && !Array.isArray(o.sites)) {
    for (const [k, v] of Object.entries(o.sites as Record<string, unknown>)) {
      const name = cleanPlaceName(k);
      if (!name || !Array.isArray(v)) continue;
      const list: SiteEntry[] = [];
      for (const it of v) {
        const rec = it && typeof it === "object" ? (it as Record<string, unknown>) : null;
        const nm = String(rec?.name || "").trim().slice(0, 20);
        if (!nm) continue;
        const tier = rec?.tier === "inner" || rec?.tier === "core" ? rec.tier : "outer";
        const intro = typeof rec?.intro === "string" ? rec.intro.trim().slice(0, 100) : "";
        const gate = typeof rec?.gate === "string" ? rec.gate.trim().slice(0, 48) : "";
        const purpose = typeof rec?.purpose === "string" ? rec.purpose.trim().slice(0, 64) : "";
        list.push({ name: nm, tier, ...(intro ? { intro } : {}), ...(gate ? { gate } : {}), ...(purpose ? { purpose } : {}) });
      }
      if (list.length) sites[name] = list.slice(0, 6);
    }
  }
  // 踏入层记录（2026-12-31 二轮）：只认该地确实有的层名；非正数/脏值丢掉
  const siteVisits: Record<string, Record<string, number>> = {};
  if (o.siteVisits && typeof o.siteVisits === "object" && !Array.isArray(o.siteVisits)) {
    for (const [k, v] of Object.entries(o.siteVisits as Record<string, unknown>)) {
      const name = cleanPlaceName(k);
      if (!name || !v || typeof v !== "object" || Array.isArray(v)) continue;
      const allowed = sites[name] ? new Set(sites[name].map((s) => s.name)) : null;
      if (!allowed) continue;
      const one: Record<string, number> = {};
      for (const [sk, sv] of Object.entries(v as Record<string, unknown>)) {
        const sname = String(sk || "").trim();
        const n = Number(sv);
        if (!sname || !allowed.has(sname) || !Number.isFinite(n) || n <= 0) continue;
        one[sname] = Math.trunc(n);
      }
      if (Object.keys(one).length) siteVisits[name] = one;
    }
  }

  return {
    current,
    // 当前所在地必须在「可去」清单里，否则地图会把玩家画到格子里却不给格子
    ...(o.personalKnown === true ? { personalKnown: true } : {}),
    ...(Object.keys(fieldRegions).length ? { fieldRegions } : {}),
    known: current && !known.includes(current) ? [current, ...known].slice(0, MAX_KNOWN_PLACES) : known,
    ...(landmarks.length ? { landmarks } : {}),
    visits,
    parents,
    ...(Object.keys(sources).length ? { sources } : {}),
    ...(Object.keys(seen).length ? { seen } : {}),
    ...(Object.keys(finds).length ? { finds } : {}),
    ...(Object.keys(aliases).length ? { aliases } : {}),
    ...(Object.keys(sites).length ? { sites } : {}),
    ...(Object.keys(siteVisits).length ? { siteVisits } : {}),
    ...(Object.keys(cappedStates).length ? { states: cappedStates } : {}),
    ...(Object.keys(avatars).length ? { avatars } : {}),
    ...(Number.isFinite(lastRound) && lastRound > 0 ? { lastRound: Math.trunc(lastRound) } : {}),
  };
}

/**
 * 记一笔「此地出过这件东西」（2026-12-31）。
 * 不预置物产表：拿到才写；同一地点同名去重；每地最多留 12 条。
 */
export function recordFind(prev: PlaceState | undefined, place: string, name: string, round: number): PlaceState {
  const p = normalizePlaces(prev);
  const site = cleanPlaceName(place);
  const item = String(name || "").trim().slice(0, 24);
  if (!site || !item) return p;
  const cur = p.finds?.[site] || [];
  if (cur.some((f) => f.name === item)) return p;
  const next = [...cur, { name: item, round: Number.isFinite(round) && round > 0 ? Math.trunc(round) : 0 }].slice(-12);
  return { ...p, finds: { ...(p.finds || {}), [site]: next } };
}

/** 玩家给它起的名（2026-12-31）：空别名/同名一律忽略 */
export function setPlaceAlias(prev: PlaceState, name: string, alias: string): PlaceState {
  const p = normalizePlaces(prev);
  const site = cleanPlaceName(name);
  const next = cleanPlaceName(alias, 12);
  if (!site || !next || next === site) return p;
  return { ...p, aliases: { ...(p.aliases || {}), [site]: next } };
}

/**
 * 给一处地点补内部层级（2026-12-31）：按层名合并，已有不改。
 * 同时把该地并进 known（听到/看到），但**不**改 current、不写 visits——去没去过仍由走到的路径决定。
 */
export function addPlaceSites(prev: PlaceState, place: string, entries: SiteEntry[]): PlaceState {
  const p = normalizePlaces(prev);
  const site = cleanPlaceName(place);
  if (!site || !Array.isArray(entries) || entries.length === 0) return p;
  const cur = p.sites?.[site] || [];
  const have = new Set(cur.map((s) => s.name));
  const merged = [...cur];
  for (const e of entries) {
    const nm = String(e?.name || "").trim().slice(0, 20);
    if (!nm || have.has(nm)) continue;
    have.add(nm);
    merged.push({
      name: nm,
      tier: e.tier === "inner" || e.tier === "core" ? e.tier : "outer",
      ...(e.intro ? { intro: String(e.intro).slice(0, 100) } : {}),
      ...(e.gate ? { gate: String(e.gate).slice(0, 48) } : {}),
      ...(e.purpose ? { purpose: String(e.purpose).slice(0, 64) } : {}),
    });
  }
  const known = p.known.includes(site) ? p.known : [site, ...p.known].slice(0, MAX_KNOWN_PLACES);
  return { ...p, known, sites: { ...(p.sites || {}), [site]: merged.slice(0, 6) } };
}

/**
 * 记一次「踏进了这一层」（2026-12-31 二轮）：只在该地确实有这一层时记；不在就原样退回。
 * 走路走到某一层、或从地图直接进这一层，都走这里。
 */
export function recordSiteVisit(prev: PlaceState, place: string, site: string, round = 0): PlaceState {
  const p = normalizePlaces(prev);
  const name = cleanPlaceName(place);
  const key = String(site || "").trim();
  if (!name || !key) return p;
  const list = p.sites?.[name];
  if (!list || !list.some((s) => s.name === key)) return p;
  const cur = p.siteVisits?.[name] || {};
  const next = { ...p.siteVisits, [name]: { ...cur, [key]: (cur[key] || 0) + 1 } };
  return {
    ...p,
    siteVisits: next,
    ...(Number.isFinite(round) && round > 0 ? { lastRound: Math.trunc(round) } : {}),
  };
}

/**
 * 进入一处地方（2026-12-31 二轮）：从地图点「进入」或从别处走进来。
 *   · 当前位置挪到这里；到访 +1；给了层名就顺带记这一刻踏进了哪一层；
 *   · 不改别的账（不写 visits 之外的来源/见闻：那些由真的走到的路径写）。
 */
export function enterPlaceSite(prev: PlaceState, place: string, site?: string, round = 0): PlaceState {
  let p = normalizePlaces(prev);
  const name = cleanPlaceName(place);
  if (!name) return p;
  const known = p.known.includes(name) ? p.known : [name, ...p.known].slice(0, MAX_KNOWN_PLACES);
  p = {
    ...p,
    current: name,
    known,
    visits: { ...p.visits, [name]: (p.visits[name] || 0) + 1 },
    ...(Number.isFinite(round) && round > 0 ? { lastRound: Math.trunc(round) } : {}),
  };
  if (site) p = recordSiteVisit(p, name, site, round);
  return p;
}

/**
 * 同一地方的简写归一（2026-11-27）。
 *
 * 真机：地点流水长成「三更茶楼 → 三更茶楼 → 茶楼」——同一家店，正文先写全名、
 * 后写简称，账上就成了两个地方，地图会多长出一格假的。
 *
 * 判据只用后缀，且**恰有一个候选才认**：
 *   · 已知「三更茶楼」，来「茶楼」→ 认「三更茶楼」（不新增）
 *   · 已知「茶楼」，来「三更茶楼」→ 把旧简称升级成长名（清理 visited 旧键）
 *   · 已知「三更茶楼」「望江茶楼」，来「茶楼」→ 两个候选，不猜，原样登记
 */
export function resolvePlaceName(
  prev: PlaceState,
  rawName: unknown
): { name: string; replace: string | null } {
  const p = normalizePlaces(prev);
  const name = cleanPlaceName(rawName);
  if (!name) return { name: "", replace: null };
  if (p.known.includes(name) || p.landmarks?.includes(name)) return { name, replace: null };
  const longer = p.known.filter((k) => k.length > name.length && k.endsWith(name));
  if (longer.length === 1) return { name: longer[0], replace: null };
  const shorter = p.known.filter((k) => name.length > k.length && name.endsWith(k) && !p.landmarks?.includes(k));
  if (shorter.length === 1) return { name, replace: shorter[0] };
  return { name, replace: null };
}

/** 登记一个「听说了 / 见到了」的地方：只进清单，不改当前位置 */
export function registerPlace(prev: PlaceState, rawName: unknown): PlaceState {
  const p = normalizePlaces(prev);
  const { name, replace } = resolvePlaceName(p, rawName);
  if (!name) return p;
  if (replace) {
    // 旧简称升级：清单只留长名，访问次数累加过去，当前位置也跟着改名
    const known = Array.from(new Set(p.known.map((k) => (k === replace ? name : k))));
    const visits = { ...p.visits };
    if (visits[replace]) {
      visits[name] = (visits[name] || 0) + visits[replace];
      delete visits[replace];
    }
    return {
      ...p,
      known: known.slice(0, MAX_KNOWN_PLACES),
      visits,
      ...(p.current === replace ? { current: name } : {}),
    };
  }
  if (p.known.includes(name)) return p;
  return { ...p, known: [...p.known, name].slice(-MAX_KNOWN_PLACES) };
}

export interface TravelResult {
  next: PlaceState;
  moved: boolean;
  isNew: boolean;
  from: string;
  to: string;
}

/** 走、去、往一类动词（判断"这句话是不是在说移动"） */
const TRAVEL_VERB = /(去|往|到|回|赶|进|赴|返|走进|进了|回到|赶往|动身|启程)/;
/** 否定在先：「我不去茶楼」不是移动。宁可漏判，不许把拒绝当成出发 */
const NEGATED_TRAVEL = /(不|别|没|未|无需|不必)(用|要|想|必|打算)?(去|往|到|回|赶|进|赴|返)/;
/**
 * 计划/意愿不等于已经出发（2026-12-06 QA）。
 * 「等天黑后我要去矿洞」「打算明天回城」只是目标；若直接 travelTo，
 * 玩家还在原地，地图却已经瞬移。只排除明确的未来/意愿语气；
 * 「我往门口走」「动身去码头」仍算出发。
 */
const PLANNED_TRAVEL = /(?:等(?:天黑|天亮|明日|明天|稍后|一会|一会儿)|待会(?:儿)?|稍后|明天|明日|日后|以后|将来|最终|准备|打算|计划|想要)/;

/**
 * 「玩家这句话是不是在往某处去」——是就返回那个地名，否则空串。
 *
 * 真机踩到的坑：玩家写「我出门往**三更茶楼**走，想打听漕帮的事」，
 * `extractDestination` 只认「去 / 前往 / 赶往」几个动词，不认「往 X 走」；
 * 而正文兜底（rescuePlaceFromNarrative）只在 current 空着时才设位置。
 * 结果：明明说了要去，地点账一动不动，一直停在「临江渡」——
 * 开放世界的「我在哪」不跟随，后面所有探索/据点/同地事件都跟着错位。
 *
 * 判据只看三件事，不看正文（不猜）：
 *   ① 有移动动词；② 句子里出现了**已知地名**（最长优先，避免「茶楼」抢「三更茶楼」）；
 *   ③ 不是否定句、且不是当前所在地。
 */
export function detectTravelIntent(text: string, placeNames: unknown[], current = ""): string {
  // 先剥括号备注：避免「前往藏经阁（先不去正殿）」被括号里的否定/计划词误伤
  const raw = stripPlaceHintParens(String(text ?? ""));
  if (!raw) return "";
  if (NEGATED_TRAVEL.test(raw)) return "";
  if (PLANNED_TRAVEL.test(raw)) return "";
  if (!TRAVEL_VERB.test(raw)) return "";
  const here = cleanPlaceName(current);
  const cands = (placeNames || [])
    .map((n) => cleanPlaceName(n))
    .filter((n) => n.length >= 2 && n !== here);
  if (!cands.length) return "";
  // 最长优先：「三更茶楼」先于「茶楼」被认出来，账上才不会留一个同义格子
  const hit = [...new Set(cands)].sort((a, b) => b.length - a.length).find((n) => raw.includes(n));
  return hit || "";
}

/** 移动：改的是字段，不是往输入框里打一行字 */
export function travelTo(prev: PlaceState, rawName: unknown, round = 0): TravelResult {
  const p = normalizePlaces(prev);
  const { name: to, replace } = resolvePlaceName(p, rawName);
  if (!to) return { next: p, moved: false, isNew: false, from: p.current, to: "" };
  // 简称升级：清单里的旧名换成新名，访问次数带着走（否则地图上会留一个同义格子）
  const baseKnown = replace ? p.known.map((k) => (k === replace ? to : k)) : p.known;
  const baseVisits = { ...p.visits };
  if (replace && baseVisits[replace]) {
    baseVisits[to] = (baseVisits[to] || 0) + baseVisits[replace];
    delete baseVisits[replace];
  }
  const isNew = !baseKnown.includes(to);
  const known = isNew ? [...baseKnown, to].slice(-MAX_KNOWN_PLACES) : baseKnown;
  /**
   * 简称升级要**全账改名**（2026-12-02 真机）：states（此刻样子）、avatars（地点图）、
   * parents（显式归属）都按地名做键——只迁 visits 不迁它们，改名那一趟就把
   * 「已成焦土」和画好的图静默丢掉（图还在盘上，但版本号没了 = 前端永不显示）。
   * 同理整个 next 必须**从 p 摊开**再覆盖：2026-11-30 那版在这里整包重建，
   * 每次搬家都把 states/avatars/parents 三栏清零——四个真机症状一个都查不到头上。
   */
  const renameKey = (rec: Record<string, unknown> | undefined): Record<string, unknown> => {
    if (!rec || typeof rec !== "object") return {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      const nk = replace && k === replace ? to : k;
      out[nk] = v;
    }
    return out;
  };
  const states = renameKey(p.states) as PlaceState["states"];
  const avatars = renameKey(p.avatars) as PlaceState["avatars"];
  const parents: Record<string, string> = {};
  if (p.parents) {
    for (const [k, v] of Object.entries(p.parents)) {
      const nk = replace && k === replace ? to : k;
      const nv = replace && v === replace ? to : v;
      parents[nk] = nv;
    }
  }
  return {
    next: {
      ...p,
      current: to,
      known,
      visits: { ...baseVisits, [to]: (baseVisits[to] || 0) + 1 },
      ...(states && Object.keys(states).length ? { states } : {}),
      ...(avatars && Object.keys(avatars).length ? { avatars } : {}),
      ...(Object.keys(parents).length ? { parents } : {}),
      ...(round > 0 ? { lastRound: round } : {}),
    },
    moved: p.current !== to,
    isNew,
    from: p.current,
    to,
  };
}

/** 给提示词用的一句话处境，不写任何世界常识 */
export function describePlaces(p: PlaceState): string {
  const s = normalizePlaces(p);
  const where = s.current ? `此刻在「${s.current}」` : "此刻所在不详";
  const others = s.known.filter((x) => x !== s.current);
  return others.length > 0
    ? `${where}；已知可去：${others.slice(0, 12).map((x) => `「${x}」`).join("、")}`
    : where;
}
