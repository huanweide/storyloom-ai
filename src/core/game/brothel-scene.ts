/**
 * brothel-scene.ts —— 听雨楼并账接口：语义 → 场地 + 青楼分区（v3.105.0）
 *
 * 按协作台「千惠·听雨楼」并账分工（批注 m_qmwith）：
 *   「语义切景：travel/venue intent → { venue: "brothel" | "dungeon" | "courtyard" | "street",
 *     room: "hall" | "chamber" | "loft" | "yard" | …, present: [...] } 纯函数。」
 *
 * 复用 scene-switch 的场地词表（听雨楼/暗牢/庭院/街），再往下一层认青楼分区（花厅/雅间/花阁/后院/账房…）。
 * 纯函数，零 IO；不写库。
 */
import { detectSceneSwitch, scenePresentNames, SCENE_VENUES, type ScenePerson } from "./scene-switch";

export type BrothelSceneVenue = "brothel" | "dungeon" | "courtyard" | "street";
export type BrothelRoom = "hall" | "chamber" | "loft" | "yard" | "bath" | "room" | "ledger" | "alley" | "quiet" | "";

export interface BrothelSceneIntent {
  venue: BrothelSceneVenue;
  room: BrothelRoom;
  roomLabel: string;
  /** 此刻该处在场的人（在押只在暗牢；同行/本地人按场地） */
  present: string[];
  /** 文本里命中的词 */
  matched: string;
  leaving: boolean;
  /** 舞台背景图：青楼分区用分区图，其余用场地默认图 */
  bgUrl: string;
}

const ROOM_RULES: ReadonlyArray<{ room: BrothelRoom; label: string; re: RegExp; bg: string }> = [
  { room: "chamber", label: "雅间", re: /雅间|听雨阁|留香|藏月|醉春|包间|私房/, bg: "/game/ward/brothel-chamber.jpg" },
  { room: "loft", label: "花阁", re: /花阁|闺房|三层|头牌房|花魁房/, bg: "/game/ward/brothel-loft.jpg" },
  { room: "bath", label: "梳妆浴房", re: /梳妆|浴房|沐浴|更衣|上妆/, bg: "/game/ward/brothel-yard.jpg" },
  { room: "room", label: "厢房", re: /厢房|卧房|住屋|歇息|宿处/, bg: "/game/ward/brothel-yard.jpg" },
  { room: "ledger", label: "账房", re: /账房|账本|算账|对账/, bg: "/game/ward/brothel-ledger.jpg" },
  { room: "alley", label: "后门暗巷", re: /后门|暗巷|后巷/, bg: "/game/ward/blackmarket-alley.jpg" },
  { room: "quiet", label: "静室", re: /静室|规矩房|禁闭室/, bg: "/game/ward/brothel-yard.jpg" },
  { room: "yard", label: "后院·教习院", re: /后院|教习|训练|调教/, bg: "/game/ward/brothel-yard.jpg" },
  { room: "hall", label: "花厅", re: /花厅|大堂|前厅/, bg: "/game/ward/brothel-hall.jpg" },
];

const HALL_BG = "/game/ward/brothel-hall.jpg";

/** 只提青楼分区名（没提「听雨楼」三个字）也能认出是在楼里；弱词（后院/账房/后门）不算，免得误伤普通院落。 */
const BROTHEL_CUE_RE = /雅间|花阁|花厅|教习院|梳妆间|厢房|静室|听雨阁|留香|藏月|醉春/;

export function resolveBrothelScene(
  text: string,
  people: ScenePerson[] = [],
  opts?: { currentVenue?: string | null },
): BrothelSceneIntent | null {
  let scene = detectSceneSwitch(text, opts);
  if (!scene && BROTHEL_CUE_RE.test(String(text || ""))) {
    const def = SCENE_VENUES.find((v) => v.id === "brothel")!;
    scene = {
      venue: "brothel", name: def.name, glyph: def.glyph, bgUrl: def.bgUrl,
      matched: String(text).match(BROTHEL_CUE_RE)![0], confidence: 0.85, leaving: false,
    };
  }
  if (!scene) return null;
  const venue: BrothelSceneVenue =
    scene.venue === "brothel" ? "brothel"
      : scene.venue === "dungeon" ? "dungeon"
        : scene.venue === "courtyard" ? "courtyard"
          : "street";

  let room: BrothelRoom = "";
  let roomLabel = "";
  let bgUrl = scene.bgUrl;
  if (venue === "brothel") {
    const hit = ROOM_RULES.find((r) => r.re.test(String(text || "")));
    const rule = hit || ROOM_RULES[ROOM_RULES.length - 1]; // 只说「听雨楼」= 进楼落花厅
    room = rule.room;
    roomLabel = rule.label;
    bgUrl = rule.bg;
    if (!hit) bgUrl = HALL_BG;
  }

  const present = scenePresentNames(scene.venue, people);
  return { venue, room, roomLabel, present, matched: scene.matched, leaving: scene.leaving, bgUrl };
}
