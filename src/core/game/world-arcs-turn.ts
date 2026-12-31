/**
 * 故事弧 · 推一拍（2026-12-31）——路由和引擎共用这一段纯逻辑。
 *
 * 为什么要有它：以前「世界往前走」只在玩家点「推演一步」时才发生——玩家不开面板，
 * 天下就停着。用户口径是「游戏推着我走」：每个回合收尾也推一拍，走到哪、遇了谁，
 * 都会留下事实，正文下一轮才看得见。
 *
 * 纯函数：不碰 Prisma / fetch（存档由调用方负责）。
 */

import { addPlaceSites, type PlaceState, type SiteEntry } from "./place-ledger";
import { arcsWithSequel, nestsToSiteEntries, sequelCandidates } from "./world-arcs-chain";
import { normalizeFacts, propagateFacts, type WorldFact } from "./world-facts";
import {
  addCaveIfAbsent,
  enterArc,
  mergeArcFacts,
  nextArc,
  readArcs,
  seedArcs,
  tickArcs,
  type HeavenSecret,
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
  /** 本拍是否沿后续钩子续接一条后续弧（默认无条件自动续接，此开关仅作显式声明） */
  spawnSequel?: boolean;
  /** 已有的底层天机（透出到 result，不丢；只给推演者） */
  heavenSecret?: HeavenSecret | null;
  /** 本拍是否起一条底层天机（尚无时生成；只给推演者） */
  spawnHeavenSecret?: boolean;
  /** 指定入局的那条弧（面板上点「入局」） */
  enterId?: string;
  /** 玩家此刻所在：走到弧里写的地方，也算入局 */
  currentPlace?: string;
  /** LLM 生成的弧（优先；没给或不合格才降级到确定性模板，不把模板冒充 LLM 生成） */
  generated?: {
    seed?: WorldArc[];
    spark?: WorldArc;
    cave?: WorldArc;
    sequels?: WorldArc[];
  };
}

export interface ArcTurnResult {
  arcs: WorldArc[];
  facts: WorldFact[];
  places: PlaceState;
  clashes: WantClash[];
  /** 本拍新入局的弧标题（给日志/测试） */
  entered: string[];
  /** 底层天机（只给推演者；玩家视图永不出现） */
  heavenSecret?: HeavenSecret;
}

/** 入局回执：玩家这回合走进了某条弧的地方，给正文后的一句可见回声（最多一条；没入局就不说话）。 */
export function enteredArcBeat(entered: string[]): string[] {
  const title = (entered || []).map((t) => String(t || "").trim()).filter(Boolean)[0];
  return title ? [`你已踏进「${title}」的局里。`] : [];
}

export function advanceWorldArcs(input: ArcTurnInput): ArcTurnResult {
  const round = Math.max(1, Math.trunc(input.round) || 1);
  const places0 = input.places;
  let arcs = readArcs(input.arcs);
  if (!arcs.length) {
    arcs = input.generated?.seed?.length
      ? input.generated.seed
      : seedArcs({ sessionId: input.sessionId, round, knownPlaces: places0.known });
  }
  if (input.spawnSpark && arcs.length) {
    const grown = input.generated?.spark ?? nextArc(
      arcs,
      { sessionId: input.sessionId, round, knownPlaces: places0.known },
      arcs.length + round,
    );
    if (!arcs.some((a) => a.id === grown.id)) arcs = [...arcs, grown];
  }
  if (input.spawnCave) {
    arcs = input.generated?.cave
      ? (arcs.some((a) => a.theme === "dungeon" && a.title.endsWith("秘宝洞穴"))
          ? arcs
          : [...arcs, input.generated.cave])
      : addCaveIfAbsent(arcs, { sessionId: input.sessionId, round, knownPlaces: places0.known });
  }
  if (input.enterId) arcs = enterArc(arcs, input.enterId.trim(), round);
  for (const sequel of input.generated?.sequels || []) {
    arcs = arcsWithSequel(arcs, sequel);
  }

  const entered: string[] = [];
  const here = (input.currentPlace || "").trim();
  if (here) {
    // 玩家站在弧里那一处的「某一层」上（山门/看台/擂台…），也算走到了这处地方＝入局
    const atArcPlace = (a: WorldArc) =>
      a.place === here || (places0.sites?.[a.place] || []).some((s) => s.name === here);
    arcs = arcs.map((a) => {
      if (a.hidden || !atArcPlace(a)) return a;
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
    const ownSites: SiteEntry[] = arc.sites.map((s) => ({
      name: s.name,
      tier: s.tier,
      intro: s.intro,
      ...(s.gate ? { gate: s.gate } : {}),
      purpose: s.purpose,
    }));
    const hereSites = places.sites?.[arc.place] || [];
    places = addPlaceSites(
      places,
      arc.place,
      nestsToSiteEntries(arc.nests ?? [], [...hereSites, ...ownSites]),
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

  return {
    arcs,
    facts,
    places,
    clashes: collideWants(arcs),
    entered,
    ...(input.heavenSecret ? { heavenSecret: input.heavenSecret } : {}),
  };
}

/**
 * 异步版：内容交给 LLM 生成，再交给纯函数推进。
 * 调用方（路由 / 引擎回合收尾）走这里；纯函数 advanceWorldArcs 仍可单测、可确定性回放。
 * LLM 不可用或产出不合格时 generated 为空，自动降级到模板——不崩、不卡。
 */
export async function advanceWorldArcsLLM(
  input: ArcTurnInput & {
    context?: {
      bookName?: string;
      synopsis?: string;
      worldviewText?: string;
      existingPeople?: string[];
    };
  },
): Promise<ArcTurnResult> {
  const round = Math.max(1, Math.trunc(input.round) || 1);
  const arcs = readArcs(input.arcs);
  const ctx = {
    sessionId: input.sessionId,
    round,
    knownPlaces: input.places.known,
    existingTitles: arcs.filter((a) => a.stage !== "expired" && a.stage !== "resolved").map((a) => a.title),
    existingPeople: input.context?.existingPeople ?? input.people ?? [],
    player: input.player,
    ...(input.context?.bookName ? { bookName: input.context.bookName } : {}),
    ...(input.context?.synopsis ? { synopsis: input.context.synopsis } : {}),
    ...(input.context?.worldviewText ? { worldviewText: input.context.worldviewText } : {}),
  };
  const { generateArc, generateSeedArcs, generateHeavenSecret } = await import("./world-arcs-llm");
  const generated: NonNullable<ArcTurnInput["generated"]> = {};
  if (!arcs.length) {
    generated.seed = await generateSeedArcs(ctx);
  }
  if (input.spawnSpark && arcs.length) {
    const spark = await generateArc("spark", ctx);
    if (spark) generated.spark = spark;
  }
  if (input.spawnCave && !arcs.some((a) => a.theme === "dungeon" && a.title.endsWith("秘宝洞穴"))) {
    const cave = await generateArc("channel", { ...ctx, existingTitles: [...ctx.existingTitles, "秘宝洞穴"] });
    if (cave) generated.cave = cave;
  }
  // 底层天机（只给推演者）：缺时才生成一次，失败就不带、不崩；已有则沿用
  let heavenSecret = input.heavenSecret ?? undefined;
  if (input.spawnHeavenSecret && !heavenSecret) {
    try {
      heavenSecret = (await generateHeavenSecret(ctx)) ?? undefined;
    } catch {
      // LLM 失败就不带，不崩
    }
  }
  // 智展开（2026-12-31 二轮）：不等玩家点「续接」按钮——每次推进都检查后续候选，
  // 有就沿 opening / sequelHook 自动往下长一条（sequelCandidates 限 4 拍、不重复 parent，MAX_ARCS 控上限）。
  {
    const first = sequelCandidates(arcs, round)[0];
    if (first) {
      try {
        const hook = first.hook || first.parent.opening || first.parent.autoBeat || first.parent.premise;
        const openingLine = first.parent.opening ? `天然展开口子：${first.parent.opening}。` : "";
        const clue = `【后续钩子·本次必须沿它往下长】本源弧「${first.parent.title}」（${first.place}，第 ${first.episode} 拍）的后续钩子：${hook}。${openingLine}请生成接住这条钩子、回响本源且不重复已有弧的后续事件。`;
        const sequel = await generateArc("long", {
          ...ctx,
          synopsis: [ctx.synopsis, clue].filter(Boolean).join("\n"),
          knownPlaces: Array.from(new Set([first.place, ...(ctx.knownPlaces || [])])),
          existingTitles: Array.from(new Set([...ctx.existingTitles, ...arcs.map((a) => a.title)])),
        });
        if (sequel) {
          generated.sequels = [{ ...sequel, parentArcId: first.parent.id, episode: first.episode + 1 }];
        }
      } catch {
        // LLM 失败就不续，不崩
      }
    }
  }
  return advanceWorldArcs({ ...input, generated, heavenSecret });
}
