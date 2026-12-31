/**
 * /api/game/map —— 单数据源嵌套树地图接口（方案 A 重构 · 2026-12-24）
 *
 * GET  /api/game/map?sessionId=xxx
 *   · 单趟查询（原来串行查 4 遍 gameSession + 3 次 JSON.parse(sourceSnapshot) + 8 轮 gameState）
 *   · 零首屏 LLM（目标 <50ms 秒开）
 *   · 数据源合一：extensions.places + sourceSnapshot.geoChain + 世界书 geography
 *     + saga.knownLocations + 旧存档 extensions.exploreMap 只读迁移（不丢玩家探索记录）
 *   · 清洗闸门：剥「地理据点 ·」前缀、拆「魔域·万骨渊」建立父子、拦人名与头衔（如「魔尊」）
 *   · 语义增强：每个节点带 isContainer / travelable（界/域级容器禁直接落脚）/ distance（路程预估）
 *
 * POST /api/game/map  { sessionId, action: "enrich" }
 *   · 仅玩家手动点「补全层级」时触发的慢操作；
 *   · 根据世界书推演地名归属，直接写回同一个 extensions.places（known + parents），绝不再写 exploreMap。
 */
import { NextRequest, NextResponse } from "next/server";
import { classifyError } from "@/lib/api-error";
import { prisma } from "@/lib/prisma";
import { parseExtensions, mergeExtensions } from "@/core/game/session-extensions";
import { buildPlaceTree, type PlaceTree } from "@/core/game/place-tree";
import { TIER_LABEL } from "@/core/game/place-grammar";
import { acceptPlaceName } from "@/core/game/map-place-admission";
import { placeImageEnabled } from "@/core/game/avatar-service";
import { cleanPlaceName, enterPlaceSite, normalizePlaces, setPlaceAlias } from "@/core/game/place-ledger";
import { buildInterior } from "@/core/game/site-interior";
import { knownDestinations } from "@/core/game/travel-knowledge";
import { parseGeoChain } from "@/core/game/geo-chain";
import { estimateTravel, isContainerOnlyNode } from "@/core/game/travel";
import { normalizeClock } from "@/core/game/world-clock";
import { requiredJourneyLegs } from "@/core/game/scene-coherence";
import { completeText } from "@/core/llm/game-client";

export interface MapNodeDto {
  name: string;
  /** 0 界 / 1 域 / 2 州 / 3 城 / 4 处 / 5 微 */
  tier: number;
  tierLabel: string;
  parent: string;
  depth: number;
  children: string[];
  /** 世界书正文摘一句（前 80 字），空＝玩家只提过名字 */
  note: string;
  /** 此刻的样子（正文演算写入，比世界书新） */
  brief: string;
  /** 世界书这条写了多少字 */
  loreChars: number;
  /** 地点图版本（0 = 还没画过，前端回退字形占位） */
  avatarVersion: number;
  /** 玩家去过的次数 */
  visits: number;
  /** 是否是大容器节点（界/域 且有下级）：只能进入浏览，不能直接前往落脚 */
  isContainer: boolean;
  /** 是否允许直接点击「前往」落脚 */
  travelable: boolean;
  /** 从当前位置出发的语义路程（纯树距，无坐标） */
  distance?: { steps: number; far: boolean; phrase: string; legs: number; via?: string[]; entry?: string };
  /** 三态（2026-12-31）：visited＝亲历；seen＝远远见过没踏进；heard＝只是听说 */
  presence: "visited" | "seen" | "heard";
  /** 此地出过什么（玩家亲手拿到的记录，不预设物产表） */
  finds: string[];
  /** 玩家给它起的名（空＝没有） */
  alias: string;
  /** 来源标记：field＝游历走到的 */
  source: string;
  /** 这一处的内部层级（2026-12-31 二轮）：外层→中层→深层；没层级不出这个字段 */
  sites?: MapSiteDto[];
}

/** 地点内部的一层：叫什么、什么层、门槛、可做、踏进过没有 */
export interface MapSiteDto {
  name: string;
  tier: "outer" | "inner" | "core";
  tierLabel: string;
  intro: string;
  gate: string;
  purpose: string;
  entered: boolean;
  visits: number;
}

function extractRawPlaceNames(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((x) => (typeof x === "string" ? x : x && typeof x === "object" ? String((x as any).name || "") : ""))
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (raw && typeof raw === "object") return Object.keys(raw as Record<string, unknown>);
  return [];
}

/** 把「地理据点 · X」「魔域·万骨渊」规范化，并返回可选的拆出的父子 */
function normalizeEntryName(raw: string): { name: string; inferredParent?: string } {
  const stripped = String(raw || "")
    .replace(/^(?:地理据点|据点)\s*[·:：]?\s*/u, "")
    .trim();
  if (!stripped) return { name: "" };
  // 像「魔域·万骨渊」这种显式复合地名：拆出父「魔域」与子「万骨渊」，不再把带中点的重复条目单独挂根上
  const midDot = stripped.split(/\s*[·・]\s*/);
  if (midDot.length === 2 && midDot[0].length >= 2 && midDot[1].length >= 2) {
    return {
      name: midDot[1].trim(),
      inferredParent: midDot[0].trim(),
    };
  }
  const first = (stripped.split(/\s+/)[0] || "").trim();
  return { name: first };
}

function breadcrumbJoin(tree: PlaceTree, name: string): string {
  const out: string[] = [];
  let cursor = name;
  const guard = new Set<string>();
  while (cursor && tree.nodes[cursor] && !guard.has(cursor)) {
    guard.add(cursor);
    out.unshift(cursor);
    cursor = tree.nodes[cursor].parent;
  }
  return out.join(" › ");
}

/** 一次查库 + 一次 JSON.parse 构建全部地图原料（GET / POST 共用） */
async function loadMapBundle(sessionId: string) {
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      projectId: true,
      extensions: true,
      saga: {
        select: {
          projectId: true,
          title: true,
          knownLocations: true,
          playAsName: true,
          characterSheets: true,
          sourceSnapshot: true,
        },
      },
    },
  });
  if (!session) return null;

  const ext = parseExtensions(session.extensions);
  const places = normalizePlaces(ext.places);
  const projectId = session.projectId || session.saga?.projectId || null;

  let snap: any = null;
  try {
    snap = session.saga?.sourceSnapshot ? JSON.parse(session.saga.sourceSnapshot) : null;
  } catch {
    snap = null;
  }

  const peopleNames = new Set<string>();
  const sheets =
    session.saga?.characterSheets && typeof session.saga.characterSheets === "object"
      ? Object.keys(session.saga.characterSheets as Record<string, unknown>)
      : [];
  for (const n of sheets) if (n && n.trim()) peopleNames.add(n.trim());
  if (Array.isArray(snap?.characters)) {
    for (const c of snap.characters) {
      const n = typeof c === "string" ? c.trim() : String(c?.name || "").trim();
      if (n) peopleNames.add(n);
    }
  }

  const meta: Record<string, { loreChars: number; content?: string }> = {};
  const rawPlaces: string[] = [];
  const derivedParents: Record<string, string> = {};

  // 并行取项目级地理世界书与人物卡 + 开关
  const [loreRows, cardRows, imageOn] = await Promise.all([
    projectId
      ? prisma.lorebookEntry.findMany({
          where: { projectId, category: "geography" },
          select: { title: true, content: true },
          take: 60,
        })
      : Promise.resolve([]),
    projectId
      ? prisma.characterCard.findMany({ where: { projectId }, select: { name: true }, take: 40 })
      : Promise.resolve([]),
    placeImageEnabled(),
  ]);

  for (const c of cardRows) {
    const n = String(c.name || "").trim();
    if (n) peopleNames.add(n);
  }

  const pushRaw = (raw: string, content?: string, forceParent = false) => {
    const { name, inferredParent } = normalizeEntryName(raw);
    if (!name) return;
    if (inferredParent && acceptPlaceName(inferredParent, peopleNames)) {
      rawPlaces.push(inferredParent);
      if (forceParent || !derivedParents[name]) derivedParents[name] = inferredParent;
    }
    rawPlaces.push(name);
    if (content) {
      const prev = meta[name];
      meta[name] = {
        loreChars: Math.max(content.length, prev?.loreChars ?? 0),
        content: prev?.content || content.slice(0, 300),
      };
    }
  };

  // ① 世界书 geography（最硬的作者设定）
  for (const l of loreRows) {
    const t = String(l.title || "").trim();
    if (!t) continue;
    pushRaw(t, String(l.content || ""), true);
  }
  // ② 前传快照 lore
  for (const l of Array.isArray(snap?.lore) ? snap.lore : []) {
    const t = String(l?.title || "").trim();
    if (!t) continue;
    const isGeo = String(l?.category || "") === "geography";
    const c = String(l?.content || "");
    if (isGeo) {
      pushRaw(t, c, true);
    } else {
      const { name } = normalizeEntryName(t);
      if (name && c) {
        meta[name] = {
          loreChars: Math.max(c.length, meta[name]?.loreChars ?? 0),
          content: meta[name]?.content || c.slice(0, 300),
        };
      }
    }
  }
  // ③ geoChain 骨架（老局就算 parents 为空，打开地图也立刻成树）
  const geo = parseGeoChain(snap?.geoChain);
  for (const g of geo.names) rawPlaces.push(g);
  for (const [child, parent] of Object.entries(geo.parents)) {
    if (!derivedParents[child]) derivedParents[child] = parent;
  }
  // ④ saga.knownLocations + ext.places.known
  for (const p of extractRawPlaceNames(session.saga?.knownLocations)) pushRaw(p);
  for (const p of places.known) pushRaw(p);
  const landmarks = new Set(places.landmarks || []);
  // 押送到“某人家”、前往“破碎遗迹”等已核实的终点不一定在普通地名后缀表内。
  for (const p of landmarks) rawPlaces.push(p);

  // ⑤ 旧存档 exploreMap 只读兼容迁移：保留玩家过去探索出来的合理节点，不丢数据
  const legacyMap = ext.exploreMap;
  const legacyHereName =
    legacyMap && legacyMap.hereNodeId ? legacyMap.nodes?.[legacyMap.hereNodeId]?.name || "" : "";
  if (legacyMap?.nodes && legacyMap?.layers) {
    for (const node of Object.values(legacyMap.nodes)) {
      const { name, inferredParent } = normalizeEntryName(node.name);
      if (!acceptPlaceName(name, peopleNames)) continue;
      if (inferredParent && acceptPlaceName(inferredParent, peopleNames)) {
        rawPlaces.push(inferredParent);
        if (!derivedParents[name]) derivedParents[name] = inferredParent;
      }
      rawPlaces.push(name);
      if (node.note && !meta[name]?.content) {
        meta[name] = { loreChars: Math.max(meta[name]?.loreChars ?? 0, node.note.length), content: node.note.slice(0, 300) };
      }
      const layer = legacyMap.layers[node.layerId];
      if (layer?.parentNodeId) {
        const parentNode = legacyMap.nodes[layer.parentNodeId];
        if (parentNode) {
          const pn = normalizeEntryName(parentNode.name).name;
          if (acceptPlaceName(pn, peopleNames) && pn !== name && !derivedParents[name]) {
            derivedParents[name] = pn;
          }
        }
      }
    }
  }

  const known = knownDestinations(ext, session.saga?.playAsName || "主角", session.saga?.sourceSnapshot);
  const current = places.current || legacyHereName;
  rawPlaces.push(...known.keys());

  // 清洗去重
  const cleaned = new Set<string>();
  for (const raw of rawPlaces) {
    if (known.has(raw) && !(raw in Object.prototype) && acceptPlaceName(raw, peopleNames, raw === current || landmarks.has(raw))) {
      cleaned.add(raw);
    }
  }
  // 补一次「同前缀复合地名」归属（如「玄天神宫正殿」→「玄天神宫」），不覆盖显式声明
  const cleanedList = [...cleaned];
  for (const name of cleanedList) {
    if (derivedParents[name] || places.parents?.[name]) continue;
    const prefixHost = cleanedList
      .filter((other) => other !== name && other.length >= 2 && other.length < name.length && name.startsWith(other))
      .sort((a, b) => b.length - a.length)[0];
    if (prefixHost) derivedParents[name] = prefixHost;
  }
  const explicitParents: Record<string, string> = {
    ...derivedParents,
    ...(places.parents || {}),
  };

  // 构建 loreText
  const loreText: Record<string, string> = {};
  for (const [name, m] of Object.entries(meta)) {
    if (typeof m?.content === "string" && m.content) loreText[name] = m.content;
  }

  const tree = buildPlaceTree([...cleaned], explicitParents, loreText);

  // 若 current 不幸落在大容器（如历史局误点「九霄修仙界」），提示前端有更具体的落脚点
  let suggestedCurrent = "";
  if (current && tree.nodes[current] && isContainerOnlyNode(tree.nodes[current].tier, tree.nodes[current].children.length)) {
    const cleanLegacy = normalizeEntryName(legacyHereName).name;
    if (cleanLegacy && tree.nodes[cleanLegacy] && !isContainerOnlyNode(tree.nodes[cleanLegacy].tier, tree.nodes[cleanLegacy].children.length)) {
      suggestedCurrent = cleanLegacy;
    }
  }

  return {
    session,
    ext,
    places,
    world: String(snap?.bookName || session.saga?.title || "").trim().slice(0, 40),
    current,
    suggestedCurrent,
    imageOn,
    tree,
    meta,
    peopleNames,
    hasLegacyExplore: !!legacyMap,
    worldviewText: [
      snap?.synopsis ? String(snap.synopsis).slice(0, 360) : "",
      geo.chains.length ? `地名链：${geo.chains.map((c) => c.join(" › ")).join("；")}` : "",
      ...Object.entries(meta).slice(0, 10).map(([k, v]) => (v.content ? `· ${k}：${v.content.slice(0, 120)}` : "")),
    ].filter(Boolean).join("\n").slice(0, 1500),
  };
}

export async function GET(req: NextRequest) {
  const started = Date.now();
  try {
    const sessionId = req.nextUrl.searchParams.get("sessionId");
    if (!sessionId) {
      return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    }

    const bundle = await loadMapBundle(sessionId);
    if (!bundle) {
      return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    }

    const { tree, meta, places, current, suggestedCurrent, world, imageOn, hasLegacyExplore } = bundle;
    const nodes: Record<string, MapNodeDto> = {};
    for (const name of Object.keys(tree.nodes)) {
      const n = tree.nodes[name];
      const m = meta[name];
      const isContainer = isContainerOnlyNode(n.tier, n.children.length);
      const travelable = !isContainer;
      const interior = buildInterior(name, places);
      const dist = current !== name && travelable
        ? estimateTravel(tree, current, name)
        : undefined;
      nodes[name] = {
        name,
        tier: n.tier,
        tierLabel: TIER_LABEL[n.tier],
        parent: n.parent,
        depth: n.depth,
        children: n.children,
        note: (m?.content || "").slice(0, 80),
        brief: places.states?.[name]?.brief || "",
        loreChars: m?.loreChars ?? 0,
        avatarVersion: Number(places.avatars?.[name] || 0),
        visits: Number(places.visits?.[name] || 0),
        isContainer,
        travelable,
        presence:
          Number(places.visits?.[name] || 0) > 0
            ? "visited"
            : places.seen?.[name]
              ? "seen"
              : "heard",
        finds: (places.finds?.[name] || []).map((f) => f.name),
        alias: places.aliases?.[name] || "",
        source: places.sources?.[name] || "",
        ...(interior
          ? {
              sites: interior.levels.map((l) => ({
                name: l.name,
                tier: l.tier,
                tierLabel: l.tierLabel,
                intro: l.intro,
                gate: l.gate,
                purpose: l.purpose,
                entered: l.entered,
                visits: l.visits,
              })),
            }
          : {}),
        ...(dist ? { distance: {
          steps: dist.steps, far: dist.far, phrase: dist.phrase, legs: requiredJourneyLegs(dist),
          via: dist.via, entry: dist.entry,
        } } : {}),
      };
    }

    return NextResponse.json({
      ok: true,
      world,
      current,
      suggestedCurrent: suggestedCurrent || "",
      clock: normalizeClock(bundle.ext.clock),
      journey: bundle.ext.journey && {
        to: bundle.ext.journey.to, from: bundle.ext.journey.from, legIndex: bundle.ext.journey.legIndex,
        totalLegs: bundle.ext.journey.totalLegs, remainingLegs: bundle.ext.journey.remainingLegs,
        waypoint: bundle.ext.journey.waypoint, interruption: bundle.ext.journey.interruption,
      },
      address: current ? (tree.nodes[current] ? breadcrumbJoin(tree, current) : current) : "",
      // 设置里的「地图地点生图」开关：关掉＝前端收起画图按钮（与 POST image 的 409 同一把闸）
      imageOn,
      hasLegacyExplore,
      loadMs: Date.now() - started,
      nodes,
      roots: tree.roots,
    });
  } catch (err) {
    const { error, status } = classifyError(err);
    return NextResponse.json({ ok: false, error }, { status });
  }
}

/**
 * POST /api/game/map { sessionId, action: "enrich" }
 * 仅玩家手点「补全层级」时调用：按世界观整理已有地点的父子归属，直接写回 extensions.places。
 * 不再创建平行 exploreMap 存档。
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const sessionId = String(body?.sessionId || "").trim();
    let action = String(body?.action || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    if (action === "enter") {
      // 2026-12-31 二轮：从地图「进入」一处地方（可带层名）。写当前位置 / 到访 / 踏入哪一层。
      const place = cleanPlaceName(body?.place);
      const site = typeof body?.site === "string" ? body.site.trim().slice(0, 20) : "";
      if (!place) return NextResponse.json({ ok: false, error: "缺少地名" }, { status: 400 });
      const fresh = await prisma.gameSession.findUnique({
        where: { id: sessionId },
        select: { extensions: true, currentRound: true },
      });
      if (!fresh) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
      const freshExt = parseExtensions(fresh.extensions);
      const freshPlaces = normalizePlaces(freshExt.places);
      const sites = freshPlaces.sites?.[place] || [];
      if (!sites.length && !freshPlaces.known.includes(place)) {
        return NextResponse.json({ ok: false, error: "没有这处地方" }, { status: 404 });
      }
      if (site && !sites.some((s) => s.name === site)) {
        return NextResponse.json({ ok: false, error: "这处地方没有这一层" }, { status: 400 });
      }
      const mergedPlaces = enterPlaceSite(freshPlaces, place, site || undefined, fresh.currentRound);
      const mergedExt = mergeExtensions(fresh.extensions, { places: mergedPlaces });
      await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: mergedExt as any } });
      return NextResponse.json({
        ok: true,
        place,
        site: site || "",
        current: mergedPlaces.current,
        visits: Number(mergedPlaces.visits?.[place] || 0),
        interior: buildInterior(place, mergedPlaces),
      });
    }
    if (action === "claim") {
      // 2026-12-31：玩家自己给这处地方起名（手书）。键仍是原名，地图显示别名。
      const name = cleanPlaceName(body?.name);
      const alias = cleanPlaceName(body?.alias, 12);
      if (!name || !alias) return NextResponse.json({ ok: false, error: "地名或别名不完整" }, { status: 400 });
      if (name === alias) return NextResponse.json({ ok: false, error: "别名和原名相同" }, { status: 400 });
      const fresh = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { extensions: true } });
      const freshExt = parseExtensions(fresh?.extensions ?? null);
      const freshPlaces = normalizePlaces(freshExt.places);
      const mergedPlaces = setPlaceAlias(freshPlaces, name, alias);
      const mergedExt = mergeExtensions(fresh?.extensions ?? null, { places: mergedPlaces });
      await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: mergedExt as any } });
      return NextResponse.json({ ok: true, name, alias, map: mergedPlaces });
    }
    if (action !== "enrich") return NextResponse.json({ ok: false, error: "不认识的动作" }, { status: 400 });

    const bundle = await loadMapBundle(sessionId);
    if (!bundle) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });

    const allNames = Object.keys(bundle.tree.nodes);
    if (allNames.length === 0) {
      return NextResponse.json({ ok: false, error: "还没有可整理的地点" }, { status: 409 });
    }

    const system = [
      "你是互动小说的地理编修。请根据下面的【已知地名】与【世界观】，给出确定无疑的「子地点 → 父地点」归属关系。",
      "硬规矩：",
      "1. 只返回已知地名中明说或能直接推出的归属，不确定就省略，绝不编造人名/头衔（如魔尊、神君）或新地名。",
      "2. 父地点必须是更大的一层（例如 九霄修仙界 > 玄天神宫 > 揽月殿 > 寝殿）。",
      "3. 只返回 JSON：{\"parents\":{\"子地点\":\"父地点\"}}。",
    ].join("\n");
    const user = [
      `【世界】${bundle.world || "（未命名）"}`,
      `【已知地名】${allNames.join("、")}`,
      `【世界观摘录】\n${bundle.worldviewText || "（暂无更多设定）"}`,
      "请输出 {\"parents\":{...}}。",
    ].join("\n");

    let raw = "";
    try {
      raw = await completeText(system, user, { temperature: 0.2, maxTokens: 600, json: true });
    } catch (e: any) {
      return NextResponse.json({ ok: false, error: `层级整理失败：${String(e?.message || e).slice(0, 120)}` }, { status: 502 });
    }

    const cleanedJson = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
    const a = cleanedJson.indexOf("{");
    const b = cleanedJson.lastIndexOf("}");
    let obj: any = null;
    if (a >= 0 && b > a) {
      try { obj = JSON.parse(cleanedJson.slice(a, b + 1)); } catch { obj = null; }
    }
    const rawParents = obj?.parents && typeof obj.parents === "object" ? obj.parents : {};
    const validNames = new Set(allNames);
    const addedParents: Record<string, string> = {};
    let addedCount = 0;

    for (const [ck, pk] of Object.entries(rawParents as Record<string, unknown>)) {
      const child = cleanPlaceName(ck);
      const parent = cleanPlaceName(pk);
      if (!child || !parent || child === parent) continue;
      if (!validNames.has(child) || !validNames.has(parent)) continue;
      if (bundle.peopleNames.has(child) || bundle.peopleNames.has(parent)) continue;
      addedParents[child] = parent;
      addedCount += 1;
    }

    // 写前重读，只 merge places.parents
    const fresh = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { extensions: true } });
    const freshExt = parseExtensions(fresh?.extensions ?? null);
    const freshPlaces = normalizePlaces(freshExt.places);
    const mergedPlaces = normalizePlaces({
      ...freshPlaces,
      // 手动补全层级也不能把已约定的目的地移到另一座城。
      parents: { ...(freshPlaces.parents || {}), ...Object.fromEntries(
        Object.entries(addedParents).filter(([name]) => !freshPlaces.landmarks?.includes(name))
      ) },
    });
    const mergedExt = mergeExtensions(fresh?.extensions ?? null, { places: mergedPlaces });
    await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: mergedExt as any } });

    return NextResponse.json({ ok: true, addedCount, parents: addedParents });
  } catch (err) {
    const { error, status } = classifyError(err);
    return NextResponse.json({ ok: false, error }, { status });
  }
}
