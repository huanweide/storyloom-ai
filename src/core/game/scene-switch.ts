/**
 * scene-switch.ts —— 语义推演 → 场景切换（v3.105.0）
 *
 * 斯瑞要的：「聊着聊着语义上自动切换到了地牢背景——自定义语义推演附带真实效果、背景切换、地点切换、角色状态改变。」
 * 这里做的是判定层：从推演文本/玩家发言里认出「要去/正在哪一处」，给出唯一目标场地（含背景图与匾额），
 * 前端与路由照此切舞台背景、换在场名单。**不写库、不改数值**：真正发生什么仍由推演回执决定。
 *
 * 纯函数，零 IO、零 LLM。词表即正本：新增一处场地 = SCENE_VENUES 加一条。
 */

export type SceneVenueId =
  | "market"
  | "merchant-street"
  | "blackmarket"
  | "erotic-shop"
  | "arena"
  | "courtyard"
  | "brothel"
  | "dungeon";

export interface SceneVenueDef {
  id: SceneVenueId;
  name: string;
  glyph: string;
  bgUrl: string;
  /** 触发这处场地的说法（按长度优先匹配；不收单字，避免「楼」「牢」误伤） */
  keywords: ReadonlyArray<string>;
}

export const SCENE_VENUES: ReadonlyArray<SceneVenueDef> = [
  {
    id: "brothel",
    name: "听雨楼",
    glyph: "楼",
    bgUrl: "/game/ward/brothel-hall.jpg",
    keywords: ["听雨楼", "青楼", "花楼", "妓院", "窑子", "红倌楼", "花厅"],
  },
  {
    id: "dungeon",
    name: "暗牢",
    glyph: "牢",
    bgUrl: "/game/ward/dungeon-passage.jpg",
    keywords: ["暗牢", "地牢", "牢房", "囚室", "监牢", "牢里", "大牢"],
  },
  {
    id: "courtyard",
    name: "庭院",
    glyph: "院",
    bgUrl: "/game/ward/town-street.jpg",
    keywords: ["庭院", "小院", "院子", "院里", "院门"],
  },
  {
    id: "arena",
    name: "竞技场",
    glyph: "斗",
    bgUrl: "/game/ward/arena-night.jpg",
    keywords: ["竞技场", "擂台", "斗场", "铁栅", "比武台"],
  },
  {
    id: "blackmarket",
    name: "黑市",
    glyph: "黑",
    bgUrl: "/game/ward/blackmarket-alley.jpg",
    keywords: ["黑市", "黑门", "暗巷", "巷尾"],
  },
  {
    id: "erotic-shop",
    name: "幽阁",
    glyph: "幽",
    bgUrl: "/game/ward/blackmarket-alley.jpg",
    keywords: ["幽阁", "情趣铺", "柳姨的铺子"],
  },
  {
    id: "merchant-street",
    name: "商业街",
    glyph: "商",
    bgUrl: "/game/ward/shop-apothecary.jpg",
    keywords: ["商业街", "行商街", "商街", "回春堂", "铺子", "药店", "布庄"],
  },
  {
    id: "market",
    name: "集市",
    glyph: "集",
    bgUrl: "/game/ward/town-street.jpg",
    keywords: ["集市", "主街", "坊市", "街口", "大街"],
  },
];

export interface SceneSwitchIntent {
  venue: SceneVenueId;
  name: string;
  glyph: string;
  bgUrl: string;
  /** 文本里命中的那个词 */
  matched: string;
  /** 0–1（词越长越肯定；由词长推出，无模型参与） */
  confidence: number;
  /** 文本里是否带「离开/走出」这种反向说法 */
  leaving: boolean;
}

const LEAVE_BEFORE_RE = /(离开|走出|出了|出了那|逃出|从.+?出来|别去|不去|不要进|莫入|绕开|躲开)$/;

function confidenceOf(word: string): number {
  if (word.length >= 4) return 0.95;
  if (word.length === 3) return 0.9;
  return 0.82;
}

function defOf(id: SceneVenueId): SceneVenueDef {
  return SCENE_VENUES.find((v) => v.id === id) || SCENE_VENUES[SCENE_VENUES.length - 1];
}

/**
 * 从一段自由文本里认出「要去的那一处」。
 * - 先提到的那处优先（按文本里最早出现的命中词）；
 * - 「离开听雨楼 / 走出暗牢」不算要去那儿：把那个命中跳过；若没有别的命中且 currentVenue 正好是那儿 → 回集市。
 * - 认不出返回 null（不猜，免得把闲聊强行切景）。
 */
export function detectSceneSwitch(text: string, opts?: { currentVenue?: string | null }): SceneSwitchIntent | null {
  const src = String(text || "");
  if (!src.trim()) return null;

  type Hit = { venue: SceneVenueDef; word: string; index: number; leaving: boolean };
  const hits: Hit[] = [];
  for (const venue of SCENE_VENUES) {
    for (const word of venue.keywords) {
      let from = 0;
      while (from <= src.length) {
        const at = src.indexOf(word, from);
        if (at < 0) break;
        const before = src.slice(Math.max(0, at - 8), at);
        const leaving = LEAVE_BEFORE_RE.test(before);
        hits.push({ venue, word, index: at, leaving });
        from = at + word.length;
        break; // 每个词只取第一次出现
      }
    }
  }
  if (hits.length === 0) return null;

  // 先提到的优先；同位置时词长的优先
  hits.sort((a, b) => a.index - b.index || b.word.length - a.word.length);
  const first = hits[0];

  if (first.leaving) {
    // 离开某处：若还有别的「要去」的命中，按下一个来；否则若此刻就在那儿，回集市
    const next = hits.find((h) => h.index > first.index && !h.leaving);
    if (next) {
      return {
        venue: next.venue.id, name: next.venue.name, glyph: next.venue.glyph, bgUrl: next.venue.bgUrl,
        matched: next.word, confidence: confidenceOf(next.word), leaving: false,
      };
    }
    if (opts?.currentVenue && opts.currentVenue === first.venue.id) {
      const market = defOf("market");
      return {
        venue: market.id, name: market.name, glyph: market.glyph, bgUrl: market.bgUrl,
        matched: `${first.word}·离开`, confidence: 0.8, leaving: true,
      };
    }
    return null;
  }

  return {
    venue: first.venue.id, name: first.venue.name, glyph: first.venue.glyph, bgUrl: first.venue.bgUrl,
    matched: first.word, confidence: confidenceOf(first.word), leaving: false,
  };
}

/** 该场地此刻在场的人：在押者只在暗牢/牢里；其余按 townVenue 或同行/在场名单。 */
export interface ScenePerson {
  name: string;
  townVenue?: string;
  imprisoned?: boolean;
  party?: boolean;
  present?: boolean;
}

export function scenePresentNames(venue: SceneVenueId, people: ScenePerson[]): string[] {
  const out: string[] = [];
  for (const p of people) {
    const vip = p.imprisoned === true;
    if (vip) {
      if (venue === "dungeon") out.push(p.name);
      continue;
    }
    if (p.party || p.present || p.townVenue === venue) out.push(p.name);
  }
  return [...new Set(out)];
}

/** 舞台外观给前端用：场地 + 背景图 + 匾额。 */
export function sceneStageOf(venue: SceneVenueId): { venue: SceneVenueId; name: string; glyph: string; bgUrl: string } {
  const d = defOf(venue);
  return { venue: d.id, name: d.name, glyph: d.glyph, bgUrl: d.bgUrl };
}
