/**
 * 天地层级（v3.40.0）—— 把「界域 › 洲 › 域 › 地标/势力 › 场所 › 房间」一层层套进格子地图。
 *
 * 背景：格子地图（explore-map.ts）本来就能一层套一层（内层地图），但旧地图只按「已知地名」
 * 在 root 摆了一格，看上去是平的、也很小；世界大了装不下、也看不出谁在谁里面。
 *
 * 这里补三件事（纯函数、零 IO）：
 *   1. parseHierarchyAnswer —— 读模型给的嵌套纲目（只收世界观撑得住的；没有就 none，不编）。
 *   2. buildHierarchyPrompt —— 让模型按「最外层→最内层」给出一棵嵌套树；拿不准的宁可不写；
 *      人物卡正文里出现过的已知地名要挂到最合理的父级下，挂不准就挂根上，不硬安一个爹。
 *   3. applyHierarchy —— 把纲目搭到现有 ExploreMapState 上：已存在的同名地点只补层级、不搬家；
 *      root 上原本平铺的同名地点（比如旧地图里孤零零的「丹房」）会被收进它真正的父级里；
 *      每一层仍用 7×5 的格子（形式不变），放不下的记进 skipped。
 *
 * 自纠错：applyHierarchy 结束时按「旧 here 的名字」重新认一次 here（优先原层、其次同名），
 * 不会因为重建层级把人丢掉；故事里到的地方若压根不在图上（没探明），就保持原样不瞎写。
 */

import {
  EXPLORE_COLS,
  EXPLORE_ROWS,
  EXPLORE_MAX_DEPTH,
  exploreKindOfName,
  exploreSpiralOrder,
  type ExploreLayer,
  type ExploreMapState,
  type ExploreNode,
} from "./explore-map";

export type PlaceTier = "realm" | "continent" | "region" | "landmark" | "power" | "site" | "room";

/** 由外到内（只是显示与提示用，父子关系以树为准，允许跳级：宗门下面直接是丹房） */
export const HIERARCHY_TIERS: PlaceTier[] = ["realm", "continent", "region", "landmark", "power", "site", "room"];

export const TIER_LABEL: Record<PlaceTier, string> = {
  realm: "界域",
  continent: "洲",
  region: "域",
  landmark: "地标",
  power: "势力",
  site: "场所",
  room: "房间",
};

export const HIERARCHY_MAX_NODES = 220;
export const HIERARCHY_MAX_CHILDREN = EXPLORE_COLS * EXPLORE_ROWS;

export function tierLabel(t?: string | null): string {
  return TIER_LABEL[String(t || "") as PlaceTier] || "";
}

function cleanLine(v: unknown, max: number): string {
  return String(v ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, max);
}

/** 把模型给的层级名/类型字样归一到七档之一；给不出就按地名里的字推（推不出给「场所」） */
export function normalizeTier(raw: unknown, name = "", kind = ""): PlaceTier {
  const s = String(raw ?? "").trim().toLowerCase();
  const table: Array<[PlaceTier, RegExp]> = [
    ["realm", /^(realm|界域|界|位面|world|世界)$|界域|位面/],
    ["continent", /^(continent|洲|大陆|州)$|大陆|大洲|九州/],
    ["region", /^(region|域|地区|地)$|东域|西域|中州|北朝|南园|疆/],
    ["landmark", /^(landmark|地标|地貌|geography)$|峡谷|悬崖|秘境|山脉|河|湖|海|林|谷|渊/],
    ["power", /^(power|faction|势力|宗门|皇朝|王朝|国|门派|帮派)$|宗$|门$|派$|教$|皇朝|王朝|帝国|王国|帮$|盟$/],
    ["room", /^(room|房间|屋|室)$|房$|室$|殿$|堂$|牢$|狱$|阁$|楼$|院$|厅$|库$/],
    ["site", /^(site|place|场所|地点|建筑)$/],
  ];
  for (const [tier, re] of table) if (re.test(s)) return tier;
  if (s && /^[a-z]+$/.test(s)) return "site";
  const probe = `${name} ${kind}`;
  if (/界$|界域|凡界|灵界|地狱|冥界|天界|神界|魔界|人界|妖界/.test(probe)) return "realm";
  if (/洲|大陆|九州|四海/.test(probe)) return "continent";
  if (/域$|中州|西域|东域|北朝|南园|疆/.test(probe)) return "region";
  if (/峡谷|悬崖|秘境|山|峰|谷|河|江|湖|海|渊|泽|漠|原|林/.test(probe)) return "landmark";
  if (/宗$|门$|派$|教$|皇朝|王朝|帝国|王国|帮$|盟$|城$|镇$|村$/.test(probe)) return "power";
  if (/房$|室$|殿$|堂$|牢$|狱$|阁$|楼$|院$|厅$|库$|府$/.test(probe)) return "room";
  return "site";
}

export interface HierarchyDraft {
  name: string;
  tier: PlaceTier;
  kind: string;
  note: string;
  children: HierarchyDraft[];
}

export interface ParsedHierarchy {
  draft?: HierarchyDraft;
  none?: boolean;
  reason?: string;
  /** 超深、超数被截掉的节点数（如实告诉玩家，不假装全写进去了） */
  dropped?: number;
}

/** 解析模型给的嵌套纲目：{"root":{name,tier,kind,note,children:[…]}} 或直接给节点；{"none":true,"reason"} */
export function parseHierarchyAnswer(raw: string): ParsedHierarchy {
  let text = String(raw ?? "").trim();
  if (!text) return { none: true, reason: "没有推演结果" };
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return { none: true, reason: "推演结果读不懂" };
  let obj: any = null;
  try {
    obj = JSON.parse(text.slice(a, b + 1));
  } catch {
    return { none: true, reason: "推演结果读不懂" };
  }
  if (!obj || typeof obj !== "object") return { none: true, reason: "推演结果读不懂" };
  if (obj.none === true) return { none: true, reason: cleanLine(obj.reason, 60) || "按世界观，这里没有更多可写的层级" };
  const root = obj.root && typeof obj.root === "object" ? obj.root : obj;
  let count = 0;
  let dropped = 0;
  const seenPath = new Set<string>();
  const walk = (n: any, depth: number, path: string): HierarchyDraft | null => {
    if (!n || typeof n !== "object") return null;
    const name = cleanLine(n.name, 24);
    if (!name) return null;
    if (count >= HIERARCHY_MAX_NODES) {
      dropped++;
      return null;
    }
    const p = `${path}/${name}`;
    if (seenPath.has(p)) return null;
    const kind = cleanLine(n.kind, 8) || exploreKindOfName(name);
    const out: HierarchyDraft = {
      name,
      tier: normalizeTier(n.tier ?? n.level, name, kind),
      kind,
      note: cleanLine(n.note, 80),
      children: [],
    };
    count++;
    seenPath.add(p);
    if (depth >= EXPLORE_MAX_DEPTH) {
      const wouldDrop = Array.isArray(n.children) ? n.children.length : 0;
      dropped += wouldDrop;
      return out;
    }
    const kids = Array.isArray(n.children) ? n.children : [];
    for (const k of kids) {
      if (out.children.length >= HIERARCHY_MAX_CHILDREN) {
        dropped++;
        continue;
      }
      const c = walk(k, depth + 1, p);
      if (c) out.children.push(c);
    }
    return out;
  };
  const draft = walk(root, 0, "");
  if (!draft) return { none: true, reason: "推演结果里没有可用的地点" };
  return { draft, ...(dropped ? { dropped } : {}) };
}

export function buildHierarchyPrompt(input: { world: string; worldview: string; knownPlaces: string[]; here?: string }): { system: string; user: string } {
  const system = [
    "你是这场文字冒险游戏的世界地理志编修。玩家要一张「层层嵌套」的地图：最外面是界域，往里是洲、域、地标与势力（宗门/皇朝/城/镇/村），再往里是场所与房间（丹房/洗浴房/地牢/小渔村/悬崖/秘境/传承地）。",
    "硬规矩：",
    "1. 只能写下面「世界观摘录」与「已知地名」里明说、或能直接推出的地方。不确定的一律不写，绝不编造地名、不凑数。",
    "2. 嵌套要成树：root 是最外层（界域，如 人间/九州/灵界/地狱——按世界观给的名字写），children 是它里面的地方，以此类推。允许跳级（宗门下直接是丹房、皇朝下直接是皇都）。",
    "3. 父级必须是子级真在的地方：例如 雷神宗 ⊃ 丹房/洗浴房/地牢；东域 ⊃ 雷神宗、深秋峡谷；深秋峡谷 ⊃ 无上悬崖/死亡秘境/雷神传承；雷霆皇朝 ⊃ 皇都/大盐城；大盐城 ⊃ 小渔村。",
    "4. 「已知地名」是故事里出现过的地名，必须全部收进树里：挂到最合理的父级下；实在拿不准它属于谁，就直接挂到 root 下，不要硬安一个爹。",
    "5. 每一层最多 20 个子项；整棵树最多 120 个节点；最深 8 层。写不下或说不清的宁可不写。",
    "6. 每个节点只返回：name（≤10字）、tier（只能是 界域/洲/域/地标/势力/场所/房间 之一）、kind（≤4字，如 宗门/皇朝/城/镇/村/峡谷/殿/楼/牢房）、note（≤40字，一句有画面感的话，可空）、children（数组，可空）。",
    "7. 只返回一个 JSON 对象，不要解释、不要 markdown 围栏：",
    '{"root":{"name":"最外层名","tier":"界域","kind":"界域","note":"…","children":[{"name":"…","tier":"洲","kind":"…","children":[…]}]}}',
    '8. 如果世界观里压根没有任何地理层级可写，只返回 {"none":true,"reason":"…"}。',
  ].join("\n");
  const known = (input.knownPlaces || []).map((s) => String(s || "").trim()).filter(Boolean).slice(0, 40);
  const user = [
    `【世界】${input.world || "（未命名）"}`,
    `【世界观摘录】\n${input.worldview || "（没有更多设定，按世界名与已知地名谨慎推演；拿不准就不写）"}`,
    `【已知地名（故事里出现过，必须收进树里）】${known.join("、") || "（暂无）"}`,
    input.here ? `【主角此刻所在】${input.here}` : "",
    "请按上面的规矩，给出从最外层到最内层的嵌套纲目（JSON）。",
  ]
    .filter(Boolean)
    .join("\n");
  return { system, user };
}

function cellFree(nodes: Record<string, ExploreNode>, layerId: string, x: number, y: number): boolean {
  for (const n of Object.values(nodes)) if (n.layerId === layerId && n.x === x && n.y === y) return false;
  return true;
}

export interface ApplyHierarchyResult {
  state: ExploreMapState;
  added: number;
  layersAdded: number;
  skipped: string[];
}

/** 把纲目搭到现有地图上（见文件头）。不删已有地点；同层同名只补层级不搬家；root 上平铺的同名地点会被收进父级。 */
export function applyHierarchy(state: ExploreMapState, draft: HierarchyDraft, now = Date.now()): ApplyHierarchyResult {
  const layers: Record<string, ExploreLayer> = {};
  for (const [id, l] of Object.entries(state.layers)) layers[id] = { ...l, nodeIds: [...l.nodeIds] };
  const nodes: Record<string, ExploreNode> = {};
  for (const [id, n] of Object.entries(state.nodes)) nodes[id] = { ...n };
  const oldHereLayerId = state.hereNodeId && state.nodes[state.hereNodeId] ? state.nodes[state.hereNodeId].layerId : "";
  let added = 0;
  let layersAdded = 0;
  const skipped: string[] = [];
  const rootId = layers.root ? "root" : Object.values(layers).find((l) => !l.parentNodeId)?.id || "root";
  const order = exploreSpiralOrder();
  const norm = (s: string) => String(s || "").replace(/\s+/g, "").trim();
  const rootLayer = layers[rootId];
  if (!rootLayer) return { state, added: 0, layersAdded: 0, skipped: ["没有最外层地图"] };
  if (!rootLayer.tier) layers[rootId] = { ...rootLayer, tier: draft.tier };
  else rootLayer.tier = rootLayer.tier || draft.tier;

  /** 把 root 上平铺的、还没开过内部的同名地点从 root 摘下来，好把它安进真正的父级里 */
  const takeFlat = (name: string): ExploreNode | undefined => {
    const nn = norm(name);
    for (const id of [...layers[rootId].nodeIds]) {
      const n = nodes[id];
      if (!n || n.layerId !== rootId) continue;
      if (norm(n.name) !== nn) continue;
      if (n.childLayerId) continue;
      // 主角正踩着的那一格也可以搬：搬完会按名字重新认一次 here（见文件尾）
      layers[rootId] = { ...layers[rootId], nodeIds: layers[rootId].nodeIds.filter((x) => x !== id) };
      delete nodes[id];
      return n;
    }
    return undefined;
  };

  const graft = (layerId: string, items: HierarchyDraft[], depth: number) => {
    for (const item of items) {
      const lay = layers[layerId];
      if (!lay) continue;
      if (lay.exhausted) {
        skipped.push(`「${lay.name}」已探尽，放不下：${item.name}`);
        continue;
      }
      const nn = norm(item.name);
      let node = lay.nodeIds.map((id) => nodes[id]).find((n) => n && norm(n.name) === nn);
      if (!node) {
        const flat = depth > 0 ? takeFlat(item.name) : undefined;
        const cell = order.find((c) => cellFree(nodes, layerId, c.x, c.y));
        if (!cell) {
          skipped.push(`「${lay.name}」这一层格子满了，放不下：${item.name}`);
          continue;
        }
        const id = `${layerId}:${cell.x}:${cell.y}`;
        node = {
          id,
          name: item.name,
          kind: item.kind || exploreKindOfName(item.name),
          note: item.note || flat?.note || "",
          x: cell.x,
          y: cell.y,
          layerId,
          tier: item.tier,
        };
        nodes[id] = node;
        layers[layerId] = { ...layers[layerId], nodeIds: [...layers[layerId].nodeIds, id] };
        added++;
      } else {
        const patched: ExploreNode = {
          ...node,
          ...(node.tier ? {} : { tier: item.tier }),
          ...(!node.note && item.note ? { note: item.note } : {}),
          ...(node.kind === "处" && item.kind ? { kind: item.kind } : {}),
        };
        nodes[node.id] = patched;
        node = patched;
      }

      const kids = Array.isArray(item.children) ? item.children : [];
      if (!kids.length || depth >= EXPLORE_MAX_DEPTH) {
        if (kids.length && depth >= EXPLORE_MAX_DEPTH) skipped.push(`已到最深 ${EXPLORE_MAX_DEPTH} 层，未再往下：${item.name}`);
        continue;
      }
      let childLayerId = node.childLayerId && layers[node.childLayerId] ? node.childLayerId : "";
      if (!childLayerId) {
        childLayerId = `inner:${node.id}`;
        layers[childLayerId] = {
          id: childLayerId,
          name: item.name,
          kind: "inner",
          parentNodeId: node.id,
          nodeIds: [],
          tier: item.tier,
        };
        layersAdded++;
        nodes[node.id] = { ...nodes[node.id], childLayerId };
      } else if (!layers[childLayerId].tier) {
        layers[childLayerId] = { ...layers[childLayerId], tier: item.tier };
      }
      graft(childLayerId, kids, depth + 1);
    }
  };

  graft(rootId, draft.children, 0);

  // 自纠错：按旧 here 的名字重新认一次（优先原层；其次原来那一层的祖先链里的同名）
  const oldHere = state.hereNodeId ? state.nodes[state.hereNodeId] : undefined;
  let hereNodeId = state.hereNodeId && nodes[state.hereNodeId] ? state.hereNodeId : "";
  let layerId = state.layerId && layers[state.layerId] ? state.layerId : rootId;
  if (oldHere) {
    let pick = hereNodeId ? nodes[hereNodeId] : undefined;
    if (!pick || pick.name !== oldHere.name) {
      const cands = Object.values(nodes).filter((n) => n.name === oldHere.name);
      const oldAncestors = new Set<string>();
      let cur: ExploreLayer | undefined = state.layers[oldHereLayerId];
      const guard = new Set<string>();
      while (cur && !guard.has(cur.id)) {
        guard.add(cur.id);
        oldAncestors.add(cur.name);
        if (!cur.parentNodeId) break;
        const pn: ExploreNode | undefined = state.nodes[cur.parentNodeId];
        if (!pn) break;
        cur = state.layers[pn.layerId];
      }
      pick =
        cands.find((n) => n.layerId === oldHereLayerId) ||
        cands.find((n) => oldAncestors.has(layers[n.layerId]?.name || "")) ||
        cands[0];
    }
    if (pick) {
      hereNodeId = pick.id;
      layerId = pick.layerId;
    }
  }
  if (hereNodeId && nodes[hereNodeId]) layerId = nodes[hereNodeId].layerId;

  return {
    state: {
      ...state,
      layers,
      nodes,
      hereNodeId,
      layerId,
      hierarchyBuilt: true,
      updatedAt: now,
    },
    added,
    layersAdded,
    skipped,
  };
}
