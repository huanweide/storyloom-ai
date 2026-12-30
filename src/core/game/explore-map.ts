/**
 * 太吾式格子探索地图（v3.32.0）
 *
 * 玩家的心思：一张像《太吾绘卷》那样的格子地图——
 *   · W A S D 移动光标；Enter 确认 = 前往（光标落在空地上时 = 试着扩展新区域）
 *   · 地图上的地点有「内部 / 外部」的层层嵌套：外层是天下地域，
 *     进到一处殿宇/宗门里，又是它自己的格子图（内层），内层还能再套下一层
 *   · 扩展按世界观推演（服务端调模型，见 app/api/game/explore/route.ts）；
 *     模型说这里没有了（"none"）就把这一层记成「已尽」，之后不再硬造
 *
 * 本文件**纯函数、零 IO、零模型**：格子怎么移、光标落在哪、新区域能不能放进这一格、
 * 内层怎么生，都能对着单测念。
 */

import { placeKind, PLACE_LABEL } from "./place-tier";

/** 一层格子数：7 列 × 5 行 = 35 格（小屏也摆得下，一屏看完整层） */
export const EXPLORE_COLS = 7;
export const EXPLORE_ROWS = 5;
/** 最多往下嵌几层（外层=0；v3.40.0 从 5 放到 8：界域›洲›域›地标/势力›场所›房间 够用，仍防无限套娃） */
export const EXPLORE_MAX_DEPTH = 8;

export type ExploreDir = "up" | "down" | "left" | "right";
export type ExploreLayerKind = "outer" | "inner";

/** 格子上的一个地点 */
export interface ExploreNode {
  id: string;
  name: string;
  /** 城 / 殿 / 藏书院 / 院落…（模型给的，或由地名尾字推） */
  kind: string;
  /** 一句有画面的说明（光标选中时展示） */
  note: string;
  x: number;
  y: number;
  /** 属于哪一层 */
  layerId: string;
  /** 进去后的那一层（内部地图）；没有就不能进 */
  childLayerId?: string;
  /** 天地层级里的档位（界域/洲/域/地标/势力/场所/房间 的英文码；v3.40.0，可缺省） */
  tier?: string;
}

/** 一层地图（外部大地图 / 某处的内部地图，形状完全一样） */
export interface ExploreLayer {
  id: string;
  name: string;
  kind: ExploreLayerKind;
  /** 内层：由哪个地点进来（外层没有） */
  parentNodeId?: string;
  /** 这一层里的地点 id */
  nodeIds: string[];
  /** 模型说过「这里没有了」：之后不再尝试扩展这一层 */
  exhausted?: boolean;
  /** 为什么没有了（模型给的一句话，或达到层级上限） */
  exhaustedNote?: string;
  /** 这一层代表的那个地方在天地层级里的档位（v3.40.0，可缺省：旧存档 / 扩展生成的内层没有） */
  tier?: string;
}

/** 整张地图（一个存档一份，存在 GameSession.extensions.exploreMap） */
export interface ExploreMapState {
  version: 1;
  /** 世界 / 书名（最外面那一层的称呼） */
  world: string;
  /** 玩家此刻所在的节点 id（'' = 还不知道 / 出生点不在图上） */
  hereNodeId: string;
  /** 玩家所在地点所在的那一层（通常 "root"） */
  layerId: string;
  /** 是否已按世界观梳理过「界域→洲→域→势力→场所」的层级（v3.40.0；旧存档缺省当作没梳理过） */
  hierarchyBuilt?: boolean;
  layers: Record<string, ExploreLayer>;
  nodes: Record<string, ExploreNode>;
  updatedAt: number;
}

export interface ExploreCursor {
  x: number;
  y: number;
}

export const EXPLORE_DIR_DELTA: Record<ExploreDir, { dx: number; dy: number }> = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

export function inExploreGrid(x: number, y: number, cols = EXPLORE_COLS, rows = EXPLORE_ROWS): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < cols && y >= 0 && y < rows;
}

/** 光标移动一格（WASD）；到边了 blocked=true，坐标不动 */
export function moveExploreCursor(
  cursor: ExploreCursor,
  dir: ExploreDir,
  cols = EXPLORE_COLS,
  rows = EXPLORE_ROWS
): ExploreCursor & { blocked: boolean } {
  const d = EXPLORE_DIR_DELTA[dir];
  const nx = cursor.x + d.dx;
  const ny = cursor.y + d.dy;
  if (!inExploreGrid(nx, ny, cols, rows)) {
    return { x: Math.max(0, Math.min(cols - 1, nx)), y: Math.max(0, Math.min(rows - 1, ny)), blocked: true };
  }
  return { x: nx, y: ny, blocked: false };
}

/** 格子键（「x,y」）与节点 id（「层:x:y」）——坐标唯一决定 id，打开多少次都在同一格 */
export const exploreCellKey = (x: number, y: number): string => `${x},${y}`;
export const exploreNodeId = (layerId: string, x: number, y: number): string => `${layerId}:${x}:${y}`;

export const exploreCenter = (cols = EXPLORE_COLS, rows = EXPLORE_ROWS): ExploreCursor => ({
  x: Math.floor(cols / 2),
  y: Math.floor(rows / 2),
});

/** 从中心向外的 BFS 格序：中心 → 四周 → 更外一圈（摆地点用，越重要越靠中间） */
export function exploreSpiralOrder(cols = EXPLORE_COLS, rows = EXPLORE_ROWS): ExploreCursor[] {
  const c = exploreCenter(cols, rows);
  const seen = new Set<string>([exploreCellKey(c.x, c.y)]);
  const out: ExploreCursor[] = [{ x: c.x, y: c.y }];
  const queue: ExploreCursor[] = [{ x: c.x, y: c.y }];
  const dirs = [EXPLORE_DIR_DELTA.up, EXPLORE_DIR_DELTA.down, EXPLORE_DIR_DELTA.left, EXPLORE_DIR_DELTA.right];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const d of dirs) {
      const nx = cur.x + d.dx;
      const ny = cur.y + d.dy;
      const key = exploreCellKey(nx, ny);
      if (!inExploreGrid(nx, ny, cols, rows) || seen.has(key)) continue;
      seen.add(key);
      out.push({ x: nx, y: ny });
      queue.push({ x: nx, y: ny });
    }
  }
  return out;
}

/** 由地名推一个类型字（城 / 殿 / 观…）：推不出就给「处」 */
export function exploreKindOfName(name: string): string {
  try {
    const k = placeKind(name);
    return PLACE_LABEL[k] || "处";
  } catch {
    return "处";
  }
}

/**
 * 建档：把已知地点摆进最外层格子，当前所在放正中心（这里就是「你」站的地方）。
 */
export function bootstrapExploreMap(input: {
  world?: string;
  places: string[];
  currentPlace?: string;
  now?: number;
}): ExploreMapState {
  const world = String(input.world || "").trim().slice(0, 40);
  const current = String(input.currentPlace || "").trim();
  const names: string[] = [];
  const seen = new Set<string>();
  for (const raw of [current, ...(input.places || [])]) {
    const n = String(raw || "").trim().replace(/\s+/g, " ");
    if (!n || seen.has(n)) continue;
    seen.add(n);
    names.push(n);
    if (names.length >= EXPLORE_COLS * EXPLORE_ROWS) break;
  }
  const order = exploreSpiralOrder();
  const layerId = "root";
  const nodes: Record<string, ExploreNode> = {};
  const nodeIds: string[] = [];
  let hereNodeId = "";
  names.forEach((name, i) => {
    const cell = order[i];
    if (!cell) return;
    const id = exploreNodeId(layerId, cell.x, cell.y);
    nodes[id] = {
      id,
      name: name.slice(0, 24),
      kind: exploreKindOfName(name),
      note: "",
      x: cell.x,
      y: cell.y,
      layerId,
    };
    nodeIds.push(id);
    if (name === current) hereNodeId = id;
  });
  const layers: Record<string, ExploreLayer> = {
    root: {
      id: "root",
      name: world || "天下",
      kind: "outer",
      nodeIds,
    },
  };
  return {
    version: 1,
    world,
    hereNodeId,
    layerId: "root",
    layers,
    nodes,
    updatedAt: input.now ?? Date.now(),
  };
}

export function nodeAtCell(state: ExploreMapState, layerId: string, x: number, y: number): ExploreNode | undefined {
  const layer = state.layers[layerId];
  if (!layer) return undefined;
  for (const id of layer.nodeIds) {
    const n = state.nodes[id];
    if (n && n.x === x && n.y === y) return n;
  }
  return undefined;
}

export function hereNodeOf(state: ExploreMapState): ExploreNode | undefined {
  return state.hereNodeId ? state.nodes[state.hereNodeId] : undefined;
}

/** 层深：root = 0，每进一层 +1（沿 parentNodeId 往上层走，带环保护） */
export function exploreLayerDepth(state: ExploreMapState, layerId: string): number {
  let depth = 0;
  let cur = state.layers[layerId];
  const guard = new Set<string>();
  while (cur && cur.parentNodeId && !guard.has(cur.id)) {
    guard.add(cur.id);
    const parent = state.nodes[cur.parentNodeId];
    if (!parent) break;
    cur = state.layers[parent.layerId];
    depth += 1;
  }
  return depth;
}

/** 面包屑：世界 › 外层… › 当前内层 */
export function exploreLayerTrail(state: ExploreMapState, layerId: string): Array<{ id: string; name: string }> {
  const trail: Array<{ id: string; name: string }> = [];
  const guard = new Set<string>();
  let cur = state.layers[layerId];
  while (cur && !guard.has(cur.id)) {
    guard.add(cur.id);
    trail.unshift({ id: cur.id, name: cur.name });
    if (!cur.parentNodeId) break;
    const parent = state.nodes[cur.parentNodeId];
    if (!parent) break;
    cur = state.layers[parent.layerId];
  }
  return trail;
}

// ── 扩展：把模型推演的结果落进格子 ──────────────────────────────────────────

export interface ExplorationRoomDraft {
  name: string;
  kind?: string;
  note?: string;
}

export interface ExplorationDraft {
  name: string;
  kind: string;
  note: string;
  /** 内层地图名（可选，缺省「{name}·内」） */
  interiorName?: string;
  /** 进得去的话：里面有哪些地方（2–6 个） */
  rooms?: ExplorationRoomDraft[];
}

export interface ParsedExpansion {
  draft?: ExplorationDraft;
  none?: boolean;
  reason?: string;
}

function cleanLine(v: unknown, max: number): string {
  return String(v ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, max);
}

/** 解析模型返回的扩展 JSON：{"name","kind","note","rooms":[…],"interiorName"} 或 {"none":true,"reason"} */
export function parseExpansion(raw: string): ParsedExpansion {
  let text = String(raw ?? "").trim();
  if (!text) return { none: true, reason: "没有推演结果" };
  // 剥 ```json 围栏
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  let obj: any = null;
  if (a >= 0 && b > a) {
    try {
      obj = JSON.parse(text.slice(a, b + 1));
    } catch {
      obj = null;
    }
  }
  if (!obj || typeof obj !== "object") return { none: true, reason: "推演结果读不懂" };
  if (obj.none === true) return { none: true, reason: cleanLine(obj.reason, 60) || "按世界观，这里没有新的区域" };
  const name = cleanLine(obj.name, 24);
  if (!name) return { none: true, reason: cleanLine(obj.reason, 60) || "按世界观，这里没有新的区域" };
  const roomsRaw = Array.isArray(obj.rooms) ? obj.rooms : [];
  const rooms: ExplorationRoomDraft[] = [];
  const seenRoom = new Set<string>();
  for (const r of roomsRaw) {
    const rn = cleanLine(r && typeof r === "object" ? r.name : r, 20);
    if (!rn || rn === name || seenRoom.has(rn)) continue;
    seenRoom.add(rn);
    rooms.push({
      name: rn,
      ...(r && typeof r === "object" && cleanLine(r.kind, 8) ? { kind: cleanLine(r.kind, 8) } : {}),
      ...(r && typeof r === "object" && cleanLine(r.note, 60) ? { note: cleanLine(r.note, 60) } : {}),
    });
    if (rooms.length >= 6) break;
  }
  const draft: ExplorationDraft = {
    name,
    kind: cleanLine(obj.kind, 8) || exploreKindOfName(name),
    note: cleanLine(obj.note, 120),
    ...(cleanLine(obj.interiorName, 24) ? { interiorName: cleanLine(obj.interiorName, 24) } : {}),
    ...(rooms.length ? { rooms } : {}),
  };
  return { draft };
}

/**
 * 把一次扩展落进存档：在 (x,y) 新增节点；若带了 rooms 就顺手生成它的内层地图（嵌套）。
 * 不合法（层不存在 / 出界 / 已占用 / 层已尽 / 超层深）就不改、返回 error。
 */
export function applyExpansion(
  state: ExploreMapState,
  input: { layerId: string; x: number; y: number; draft: ExplorationDraft; now?: number }
): { state: ExploreMapState; node?: ExploreNode; childLayer?: ExploreLayer; error?: string } {
  const { layerId, x, y, draft } = input;
  const layer = state.layers[layerId];
  if (!layer) return { state, error: "没有这一层地图" };
  if (!inExploreGrid(x, y)) return { state, error: "格子出界了" };
  if (layer.exhausted) return { state, error: "这一层已经探尽，没有新的区域了" };
  if (nodeAtCell(state, layerId, x, y)) return { state, error: "这一格已经有地方了" };
  if (exploreLayerDepth(state, layerId) >= EXPLORE_MAX_DEPTH) return { state, error: "已经探到最深处，不能再往下嵌套了" };
  const name = cleanLine(draft.name, 24);
  if (!name) return { state, error: "新区域没有名字" };

  const id = exploreNodeId(layerId, x, y);
  if (state.nodes[id]) return { state, error: "这一格已经有地方了" };

  const nodes: Record<string, ExploreNode> = { ...state.nodes };
  const layers: Record<string, ExploreLayer> = { ...state.layers };
  const nextLayer: ExploreLayer = { ...layer, nodeIds: [...layer.nodeIds, id] };
  layers[layerId] = nextLayer;

  const node: ExploreNode = {
    id,
    name,
    kind: cleanLine(draft.kind, 8) || exploreKindOfName(name),
    note: cleanLine(draft.note, 120),
    x,
    y,
    layerId,
  };

  let childLayer: ExploreLayer | undefined;
  const rooms = Array.isArray(draft.rooms) ? draft.rooms.map((r) => ({ ...r, name: cleanLine(r.name, 20) })).filter((r) => r.name) : [];
  if (rooms.length) {
    const childId = `inner:${id}`;
    const order = exploreSpiralOrder();
    const childNodeIds: string[] = [];
    const seenNames = new Set<string>([name]);
    rooms.forEach((r, i) => {
      const cell = order[i];
      if (!cell) return;
      let rn = r.name;
      if (seenNames.has(rn)) rn = `${rn}·里`;
      if (seenNames.has(rn)) return;
      seenNames.add(rn);
      const rid = exploreNodeId(childId, cell.x, cell.y);
      nodes[rid] = {
        id: rid,
        name: rn,
        kind: cleanLine(r.kind, 8) || exploreKindOfName(rn),
        note: cleanLine(r.note, 80),
        x: cell.x,
        y: cell.y,
        layerId: childId,
      };
      childNodeIds.push(rid);
    });
    if (childNodeIds.length) {
      childLayer = {
        id: childId,
        name: cleanLine(draft.interiorName, 24) || `${name}·内`,
        kind: "inner",
        parentNodeId: id,
        nodeIds: childNodeIds,
      };
      layers[childId] = childLayer;
      node.childLayerId = childId;
    }
  }
  nodes[id] = node;

  return {
    state: {
      ...state,
      layerId: state.layerId,
      layers,
      nodes,
      updatedAt: input.now ?? Date.now(),
    },
    node,
    childLayer,
  };
}

/** 模型说「没有了」：把这一层记成已尽，之后不再请求扩展 */
export function markExploreLayerExhausted(state: ExploreMapState, layerId: string, note?: string, now?: number): ExploreMapState {
  const layer = state.layers[layerId];
  if (!layer) return state;
  const clean = cleanLine(note, 60);
  return {
    ...state,
    layers: {
      ...state.layers,
      [layerId]: {
        ...layer,
        exhausted: true,
        ...(clean ? { exhaustedNote: clean } : {}),
      },
    },
    updatedAt: now ?? Date.now(),
  };
}

/**
 * 故事把玩家带到别处了（scene.place 变了）：地图上的「你在这」跟着走。
 * 找不到同名节点就**不动**（不猜——故事里的新地名等扩展/下一章再说）。
 */
export function reconcileExploreHere(state: ExploreMapState, scenePlace: string, now?: number): ExploreMapState {
  const name = String(scenePlace || "").trim();
  if (!name) return state;
  const hits = Object.values(state.nodes).filter((n) => n.name === name);
  if (!hits.length) return state;
  // v3.40.0：同名地点可能出现在好几层（两个「后院」）。先认旧 here 所在那一层的；
  // 再认当前看着的那一层的；都没有才取第一个——不瞎猜，但也别因为别处同名就把人挪走。
  const hereNow = state.hereNodeId ? state.nodes[state.hereNodeId] : undefined;
  const hit =
    hits.find((n) => n.id === state.hereNodeId) ||
    (hereNow ? hits.find((n) => n.layerId === hereNow.layerId) : undefined) ||
    hits.find((n) => n.layerId === state.layerId) ||
    hits[0];
  if (hit.id === state.hereNodeId && state.layerId === hit.layerId) return state;
  return { ...state, hereNodeId: hit.id, layerId: hit.layerId, updatedAt: now ?? Date.now() };
}

/** 给 parseExtensions 用：存档里读出来的 exploreMap 必须能被信任（坏数据当没有） */
export function normalizeExploreMap(raw: unknown): ExploreMapState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as any;
  if (!r.layers || typeof r.layers !== "object" || !r.nodes || typeof r.nodes !== "object") return null;
  const layers: Record<string, ExploreLayer> = {};
  for (const [id, l] of Object.entries(r.layers as Record<string, any>)) {
    if (!l || typeof l !== "object") continue;
    const kind: ExploreLayerKind = l.kind === "inner" ? "inner" : "outer";
    const nodeIds = Array.isArray(l.nodeIds) ? (l.nodeIds as unknown[]).filter((x): x is string => typeof x === "string") : [];
    layers[id] = {
      id,
      name: String(l.name || id).slice(0, 40),
      kind,
      ...(typeof l.parentNodeId === "string" && l.parentNodeId ? { parentNodeId: l.parentNodeId } : {}),
      nodeIds,
      ...(l.exhausted ? { exhausted: true } : {}),
      ...(typeof l.exhaustedNote === "string" && l.exhaustedNote ? { exhaustedNote: l.exhaustedNote.slice(0, 80) } : {}),
      ...(typeof l.tier === "string" && l.tier.trim() ? { tier: l.tier.trim().slice(0, 12) } : {}),
    };
  }
  const nodes: Record<string, ExploreNode> = {};
  for (const [id, n] of Object.entries(r.nodes as Record<string, any>)) {
    if (!n || typeof n !== "object") continue;
    const layerId = String(n.layerId || "");
    if (!layers[layerId]) continue;
    const x = Number(n.x);
    const y = Number(n.y);
    if (!inExploreGrid(x, y)) continue;
    const name = String(n.name || "").trim().slice(0, 24);
    if (!name) continue;
    nodes[id] = {
      id,
      name,
      kind: String(n.kind || "处").slice(0, 12),
      note: String(n.note || "").slice(0, 160),
      x,
      y,
      layerId,
      ...(typeof n.childLayerId === "string" && layers[n.childLayerId] ? { childLayerId: n.childLayerId } : {}),
      ...(typeof n.tier === "string" && n.tier.trim() ? { tier: n.tier.trim().slice(0, 12) } : {}),
    };
  }
  for (const l of Object.values(layers)) {
    l.nodeIds = l.nodeIds.filter((nid) => nodes[nid] && nodes[nid].layerId === l.id);
  }
  for (const n of Object.values(nodes)) {
    const l = layers[n.layerId];
    if (l && !l.nodeIds.includes(n.id)) l.nodeIds.push(n.id);
  }
  const layerIds = Object.keys(layers);
  if (!layerIds.length || !Object.keys(nodes).length) return null;
  const hereNodeId = typeof r.hereNodeId === "string" && nodes[r.hereNodeId] ? r.hereNodeId : "";
  let layerId = typeof r.layerId === "string" && layers[r.layerId] ? r.layerId : "";
  if (!layerId) layerId = hereNodeId ? nodes[hereNodeId].layerId : layerIds.includes("root") ? "root" : layerIds[0];
  return {
    version: 1,
    world: String(r.world || "").slice(0, 40),
    hereNodeId,
    layerId,
    ...(r.hierarchyBuilt === true ? { hierarchyBuilt: true } : {}),
    layers,
    nodes,
    updatedAt: Number(r.updatedAt) || 0,
  };
}
