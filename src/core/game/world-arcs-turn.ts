/**
 * 故事弧 · 推一拍（2026-12-31）——路由和引擎共用这一段纯逻辑。
 *
 * 为什么要有它：以前「世界往前走」只在玩家点「推演一步」时才发生——玩家不开面板，
 * 天下就停着。用户口径是「游戏推着我走」：每个回合收尾也推一拍，走到哪、遇了谁，
 * 都会留下事实，正文下一轮才看得见。
 *
 * 纯函数：不碰 Prisma / fetch（存档由调用方负责）。
 */

import { addPlaceSites, type PlaceState } from "./place-ledger";
import { normalizeFacts, propagateFacts, type WorldFact } from "./world-facts";
import {
  addCaveIfAbsent,
  enterArc,
  mergeArcFacts,
  nextArc,
  readArcs,
  seedArcs,
  tickArcs,
  type WorldArc,
} from "./world-arcs";
import { collideWants, type WantClash } from "./world-wants";

export interface ArcTurnInput {
  arcs: unknown;
  facts: unknown;
  places: PlaceState;
  sessionId: string;
  round: number;
  day?: number;
  /** 玩家名字（事实簿里的知情者） */
  player: string;
  /** 传播用：名单上所有人（缺省只有玩家） */
  people?: string[];
  /** 人物 → 势力名（scope=faction 的事实按势力传播） */
  factionOf?: Record<string, string>;
  /** 本拍是否新起一条随机事件（隐藏，只提醒推演者） */
  spawnSpark?: boolean;
  /** 本拍是否起一条「秘宝洞穴」长期事件（已有在走的不重复起） */
  spawnCave?: boolean;
  /** 指定入局的那条弧（面板上点「入局」） */
  enterId?: string;
  /** 玩家此刻所在：走到弧里写的地方，也算入局 */
  currentPlace?: string;
}

export interface ArcTurnResult {
  arcs: WorldArc[];
  facts: WorldFact[];
  places: PlaceState;
  clashes: WantClash[];
  /** 本拍新入局的弧标题（给日志/测试） */
  entered: string[];
}

export function advanceWorldArcs(input: ArcTurnInput): ArcTurnResult {
  const round = Math.max(1, Math.trunc(input.round) || 1);
  const places0 = input.places;
  let arcs = readArcs(input.arcs);
  if (!arcs.length) {
    arcs = seedArcs({ sessionId: input.sessionId, round, knownPlaces: places0.known });
  }
  if (input.spawnSpark && arcs.length) {
    const grown = nextArc(
      arcs,
      { sessionId: input.sessionId, round, knownPlaces: places0.known },
      arcs.length + round,
    );
    if (!arcs.some((a) => a.id === grown.id)) arcs = [...arcs, grown];
  }
  if (input.spawnCave) {
    arcs = addCaveIfAbsent(arcs, { sessionId: input.sessionId, round, knownPlaces: places0.known });
  }
  if (input.enterId) arcs = enterArc(arcs, input.enterId.trim(), round);

  const entered: string[] = [];
  const here = (input.currentPlace || "").trim();
  if (here) {
    arcs = arcs.map((a) => {
      if (a.hidden || a.place !== here) return a;
      if (a.stage !== "rumor" && a.stage !== "open") return a;
      entered.push(a.title);
      return { ...a, stage: "active", revRound: round } as WorldArc;
    });
  }
  arcs = tickArcs(arcs, round);

  // 弧里提到的地方与内部层级：按需写进地点账（隐藏事件不写，没人知道它）
  let places = places0;
  for (const arc of arcs) {
    if (arc.hidden || arc.stage === "seed") continue;
    places = addPlaceSites(
      places,
      arc.place,
      arc.sites.map((s) => ({
        name: s.name,
        tier: s.tier,
        intro: s.intro,
        ...(s.gate ? { gate: s.gate } : {}),
        purpose: s.purpose,
      })),
    );
  }

  let facts = normalizeFacts(input.facts);
  facts = mergeArcFacts(facts, arcs, {
    round,
    ...(typeof input.day === "number" ? { day: input.day } : {}),
    player: input.player,
  });
  const people = Array.from(new Set([...(input.people || []), input.player].filter(Boolean)));
  facts = propagateFacts(facts, {
    round,
    ...(typeof input.day === "number" ? { day: input.day } : {}),
    people,
    ...(input.factionOf ? { factionOf: input.factionOf } : {}),
  });

  return { arcs, facts, places, clashes: collideWants(arcs), entered };
}
