/**
 * 太吾式格子探索地图 · 接口（v3.32.0）
 *
 *   GET  /api/game/explore?sessionId=xxx
 *        返回这张存档的探索地图（没有就按已知地点/当前所在建一份并存档）。
 *        故事把玩家带到别处（scene.place 变了）时，把「你在这」跟着挪过去。
 *
 *   POST /api/game/explore  { sessionId, action: "expand", layerId, x, y, hint? }
 *        玩家把光标移到一块未探明的格子上按了确认：按世界观推演这里有没有新区域。
 *        · 有 → 在那一格落一个新地点（模型若给了 rooms，就顺手把它的「内部地图」也建出来，内层可再嵌套）
 *        · 没有 → {"none":true}，这一层记为「已尽」（exhausted），之后不再硬造
 *
 * 世界观口径 = 这本游戏本的前传快照（bookName / synopsis / lore / geoChain）+ 前一层的地点。
 * 不碰正文回合机器：这张图只负责「走」与「扩」，正文推演仍在游戏页。
 */
import { NextRequest, NextResponse } from "next/server";
import { classifyError } from "@/lib/api-error";
import { loadScene } from "@/lib/game-scene";
import { prisma } from "@/lib/prisma";
import { parseExtensions, mergeExtensions } from "@/core/game/session-extensions";
import {
  bootstrapExploreMap,
  reconcileExploreHere,
  applyExpansion,
  markExploreLayerExhausted,
  parseExpansion,
  exploreLayerDepth,
  exploreLayerTrail,
  nodeAtCell,
  EXPLORE_MAX_DEPTH,
  inExploreGrid,
  type ExploreMapState,
} from "@/core/game/explore-map";
import { completeText } from "@/core/llm/game-client";
import { applyHierarchy, buildHierarchyPrompt, parseHierarchyAnswer } from "@/core/game/place-hierarchy";

interface Worldview {
  world: string;
  text: string;
  knownPlaces: string[];
}

async function readWorldview(sessionId: string, knownPlaces: string[]): Promise<Worldview> {
  let world = "";
  let text = "";
  try {
    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { saga: { select: { sourceSnapshot: true, title: true } } },
    });
    let snap: any = null;
    try {
      snap = session?.saga?.sourceSnapshot ? JSON.parse(session.saga.sourceSnapshot) : null;
    } catch {
      snap = null;
    }
    world = String(snap?.bookName || session?.saga?.title || "").trim().slice(0, 40);
    const parts: string[] = [];
    if (snap?.synopsis) parts.push(String(snap.synopsis).slice(0, 360));
    if (Array.isArray(snap?.geoChain) && snap.geoChain.length) parts.push("地名链：" + snap.geoChain.join(" › "));
    if (Array.isArray(snap?.lore)) {
      for (const l of snap.lore.slice(0, 8)) {
        const t = String(l?.title || "").trim();
        const c = String(l?.content || "").replace(/\s+/g, " ").trim();
        if (t || c) parts.push(`· ${t}：${c.slice(0, 180)}`);
      }
    }
    text = parts.join("\n").slice(0, 1500);
  } catch {
    /* 读不到设定不挡扩展：还有已有地点可参考 */
  }
  return { world, text, knownPlaces };
}

async function loadMapFor(sessionId: string, scenePlace?: string): Promise<{ map: ExploreMapState; created: boolean; changed: boolean }> {
  const row = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { extensions: true } });
  const ext = parseExtensions(row?.extensions);
  let map = ext.exploreMap;
  let created = false;
  let changed = false;
  if (!map) {
    let knownPlaces: string[] = [];
    let place = scenePlace || "";
    try {
      const { knownPlaces: kp, scene } = await loadScene(sessionId);
      knownPlaces = Array.isArray(kp) ? kp : [];
      place = scene?.place || place;
    } catch {
      /* 场景读不到：至少把「此刻所在」这格建出来 */
    }
    const wv = await readWorldview(sessionId, knownPlaces);
    map = bootstrapExploreMap({ world: wv.world, places: knownPlaces, currentPlace: place, now: Date.now() });
    created = true;
    changed = true;
  }
  if (scenePlace) {
    const next = reconcileExploreHere(map, scenePlace, Date.now());
    if (next !== map) {
      map = next;
      changed = true;
    }
  }
  return { map, created, changed };
}

async function saveMap(sessionId: string, map: ExploreMapState): Promise<void> {
  // 并发安全：重新读最新 extensions 再 merge，只覆盖 exploreMap 这一把钥匙
  const fresh = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { extensions: true } });
  const merged = mergeExtensions(fresh?.extensions ?? null, { exploreMap: map });
  await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: merged as any } });
}

export async function GET(req: NextRequest) {
  try {
    const sessionId = req.nextUrl.searchParams.get("sessionId");
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    let scenePlace = "";
    let present: string[] = [];
    try {
      const { scene } = await loadScene(sessionId);
      scenePlace = scene?.place || "";
      present = Array.isArray(scene?.present) ? scene.present : [];
    } catch {
      /* 场景缺失也能看地图 */
    }
    const { map, changed } = await loadMapFor(sessionId, scenePlace);
    if (changed) await saveMap(sessionId, map);
    return NextResponse.json({ ok: true, map, current: scenePlace, present: present.slice(0, 16) });
  } catch (err) {
    const { error, status } = classifyError(err);
    return NextResponse.json({ ok: false, error }, { status });
  }
}

export async function POST(req: NextRequest) {
  try {
    let body: any = null;
    try {
      body = await req.json();
    } catch {
      body = null;
    }
    const sessionId = String(body?.sessionId || "").trim();
    const action = String(body?.action || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    if (action !== "expand" && action !== "hierarchy") return NextResponse.json({ ok: false, error: "不认识的动作" }, { status: 400 });

    // ── v3.40.0：按世界观把「界域 › 洲 › 域 › 地标/势力 › 场所 › 房间」一层层套进格子地图 ──
    if (action === "hierarchy") {
      let scenePlace0 = "";
      let known0: string[] = [];
      try {
        const { knownPlaces: kp, scene } = await loadScene(sessionId);
        known0 = Array.isArray(kp) ? kp : [];
        scenePlace0 = scene?.place || "";
      } catch {
        /* 场景缺失也能梳理层级：还有世界观与已有地图 */
      }
      const { map: base } = await loadMapFor(sessionId, scenePlace0 || undefined);
      if (base.hierarchyBuilt) {
        return NextResponse.json({ ok: true, already: true, added: 0, layersAdded: 0, skipped: [], map: base });
      }
      const wv = await readWorldview(sessionId, known0);
      const hereName = base.hereNodeId ? base.nodes[base.hereNodeId]?.name || "" : "";
      const knownAll = known0.length ? known0 : Object.values(base.nodes).map((n) => n.name);
      const pr = buildHierarchyPrompt({ world: wv.world, worldview: wv.text, knownPlaces: knownAll, here: hereName });
      let rawH = "";
      try {
        rawH = await completeText(pr.system, pr.user, { temperature: 0.4, maxTokens: 1600, json: true });
      } catch (e: any) {
        return NextResponse.json({ ok: false, error: `层级推演失败：${String(e?.message || e || "模型没有回应").slice(0, 120)}` }, { status: 502 });
      }
      const parsedH = parseHierarchyAnswer(rawH);
      // 模型想的这几秒里存档可能被别处改过：基于最新 exploreMap 落层级
      let freshMap = base;
      try {
        const freshRow = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { extensions: true } });
        const freshExt = parseExtensions(freshRow?.extensions);
        if (freshExt.exploreMap) freshMap = freshExt.exploreMap;
      } catch {
        /* 用刚才那份也行 */
      }
      let next = freshMap;
      let added = 0;
      let layersAdded = 0;
      let skipped: string[] = [];
      if (parsedH.draft) {
        const res = applyHierarchy(freshMap, parsedH.draft, Date.now());
        next = res.state;
        added = res.added;
        layersAdded = res.layersAdded;
        skipped = res.skipped;
      } else {
        // 什么也没推出来（或本来就没有可写的层级）：做个记号，别每回打开都再问一遍
        next = { ...freshMap, hierarchyBuilt: true, updatedAt: Date.now() };
      }
      await saveMap(sessionId, next);
      return NextResponse.json({
        ok: true,
        none: !parsedH.draft,
        reason: parsedH.reason || "",
        dropped: parsedH.dropped || 0,
        added,
        layersAdded,
        skipped: skipped.slice(0, 6),
        map: next,
      });
    }

    const layerId = String(body?.layerId || "");
    const x = Number(body?.x);
    const y = Number(body?.y);
    const hint = String(body?.hint || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!inExploreGrid(x, y)) return NextResponse.json({ ok: false, error: "格子出界了" }, { status: 400 });

    let scenePlace = "";
    let knownPlaces: string[] = [];
    try {
      const { knownPlaces: kp, scene } = await loadScene(sessionId);
      knownPlaces = Array.isArray(kp) ? kp : [];
      scenePlace = scene?.place || "";
    } catch {
      /* 没拿到也不挡 */
    }
    const { map: baseMap } = await loadMapFor(sessionId, scenePlace || undefined);
    let map = baseMap;

    const layer = map.layers[layerId];
    if (!layer) return NextResponse.json({ ok: false, error: "没有这一层地图" }, { status: 400 });
    if (layer.exhausted) {
      return NextResponse.json({
        ok: true,
        none: true,
        reason: layer.exhaustedNote || "此地已尽，没有新的区域了",
        map,
      });
    }
    const occupied = nodeAtCell(map, layerId, x, y);
    if (occupied) return NextResponse.json({ ok: false, error: "这一格已经有地方了，换一格试试" }, { status: 409 });
    if (exploreLayerDepth(map, layerId) >= EXPLORE_MAX_DEPTH) {
      const next = markExploreLayerExhausted(map, layerId, "已经探到最深处，不能再往下嵌套了", Date.now());
      await saveMap(sessionId, next);
      return NextResponse.json({ ok: true, none: true, reason: "已经探到最深处，不能再往下嵌套了", map: next });
    }

    const wv = await readWorldview(sessionId, knownPlaces);
    const trail = exploreLayerTrail(map, layerId).map((t) => t.name).join(" › ");
    const parentNode = layer.parentNodeId ? map.nodes[layer.parentNodeId] : undefined;
    const layerNodes = layer.nodeIds.map((id) => map.nodes[id]).filter(Boolean);
    const existing = layerNodes.map((n) => `${n.name}（${n.kind}）`).join("、") || "（这一层还空着）";
    const allNames = Object.values(map.nodes).map((n) => n.name);

    const system = [
      "你是这场文字冒险游戏的世界地图裁判。玩家正在一张格子地图上试探一块尚未探明的格子，想知道按这个世界观这里有没有新的区域。",
      "硬规矩：",
      "1. 只能依据下面给出的世界观（境界、门派、地理、力量体系、风气）合理推演；不要引入现代词、别的作品设定或现实地名。",
      "2. 新区域必须与「当前层」的地理尺度一致：外层是大的地域 / 城 / 宗门 / 山川；内层是这一处建筑或洞府里的具体房间、院落、楼层。",
      "3. 不要与已有地点重名或近义重复；不要硬造玩家不可能此刻发现的东西（如另一个世界、上界）。",
      "4. 若按世界观这里不该再有可发现的新区域（已穷尽、无路可走、荒芜到无一处可去），就如实返回 {\"none\":true,\"reason\":\"…\"}，不要凑数。",
      "5. 只返回一个 JSON 对象，不要解释：",
      '{"name":"新区域名（≤10字）","kind":"类型（城/殿/宗门/藏书院/秘境/院落…≤4字）","note":"一句有画面感的描述（≤40字，玩家第一眼看到的）","rooms":[{"name":"内部地点名","kind":"…","note":"…"}],"interiorName":"内部地图名"}',
      "- rooms 可选：仅当这个新地点值得走进去（殿宇、院落、洞府、楼阁、塔）才给 2–6 个内部地点；荒野、路口、大河等可以不给。",
      "- 没有时只返回 {\"none\":true,\"reason\":\"…\"}。",
    ].join("\n");

    const user = [
      `【世界】${wv.world || "（未命名）"}`,
      `【世界观摘录】\n${wv.text || "（无更多设定，按世界名与已有地点推演）"}`,
      `【已知地名（全书）】${knownPlaces.slice(0, 40).join("、") || allNames.slice(0, 40).join("、")}`,
      `【当前层】${trail || layer.name}（${layer.kind === "inner" ? `「${parentNode?.name || "某处"}」的内部` : "外部大地图"}）`,
      `【这一层已有】${existing}`,
      hint ? `【玩家提示词（只是倾向，不要照抄，不要违背世界观）】${hint}` : "",
      `【要试探的格子】第 ${x + 1} 列 · 第 ${y + 1} 行（这一层里一块尚未探明的地方）。`,
      "请按世界观推演：这里可能藏着什么新区域？给出名字、类型、一句描述，以及（若值得进去）它的内部地点；若确实没有，返回 none。",
    ]
      .filter(Boolean)
      .join("\n");

    let raw = "";
    try {
      raw = await completeText(system, user, { temperature: 0.85, maxTokens: 480, json: true });
    } catch (e: any) {
      return NextResponse.json(
        { ok: false, error: `推演失败：${String(e?.message || e || "模型没有回应").slice(0, 120)}` },
        { status: 502 }
      );
    }
    const parsed = parseExpansion(raw);

    // 模型思考的这几秒里存档可能被别处改过：重新读最新，基于最新的 exploreMap 落子
    try {
      const freshRow = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { extensions: true } });
      const freshExt = parseExtensions(freshRow?.extensions);
      if (freshExt.exploreMap) map = freshExt.exploreMap;
    } catch {
      /* 用刚才那份也行 */
    }
    const freshLayer = map.layers[layerId];
    if (!freshLayer) return NextResponse.json({ ok: false, error: "这一层地图已经不存在了" }, { status: 409 });
    if (freshLayer.exhausted) {
      return NextResponse.json({ ok: true, none: true, reason: freshLayer.exhaustedNote || "此地已尽，没有新的区域了", map });
    }

    if (parsed.none || !parsed.draft) {
      const reason = parsed.reason || "按世界观，这里没有新的区域了";
      const next = markExploreLayerExhausted(map, layerId, reason, Date.now());
      await saveMap(sessionId, next);
      return NextResponse.json({ ok: true, none: true, reason, map: next });
    }

    if (nodeAtCell(map, layerId, x, y)) {
      return NextResponse.json({ ok: false, error: "这一格刚刚已经有地方了，换一格试试" }, { status: 409 });
    }
    const res = applyExpansion(map, { layerId, x, y, draft: parsed.draft, now: Date.now() });
    if (res.error || !res.node) {
      return NextResponse.json({ ok: false, error: res.error || "没能放进地图", map }, { status: 409 });
    }
    await saveMap(sessionId, res.state);
    return NextResponse.json({
      ok: true,
      none: false,
      node: res.node,
      childLayer: res.childLayer || null,
      hintUsed: hint || "",
      map: res.state,
    });
  } catch (err) {
    const { error, status } = classifyError(err);
    return NextResponse.json({ ok: false, error }, { status });
  }
}
