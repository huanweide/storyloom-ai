"use client";

/**
 * 太吾式格子探索地图（v3.32.0）
 *
 *   W A S D  → 移动光标（光标落在哪一格，右边就念哪一格）
 *   Enter    → 确认：落在已有地点 = 前往；落在自己的地点且「内有」 = 进内部；
 *              落在空地 = 试着扩展新区域
 *   E        → 光标在空地 = 扩展；在可进入的地点 = 进入它的内部地图
 *   Esc      → 正在内层地图就先回外层；已在外层就收起（回到故事）
 *
 * 数据：GET/POST /api/game/explore（格子、嵌套层、已尽标记都在服务端存档里）。
 * 前往：onGoto(name, hint) → 由所在页面把「前往…（提示词）」交回正文回合机器（同旧地图约定）。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  EXPLORE_COLS,
  EXPLORE_ROWS,
  exploreCenter,
  exploreLayerTrail,
  moveExploreCursor,
  nodeAtCell,
  type ExploreDir,
  type ExploreMapState,
  type ExploreNode,
} from "@/core/game/explore-map";
import { tierLabel } from "@/core/game/place-hierarchy";
import { shouldPrefetchPlaceImage } from "@/core/game/world-auto-events";

export interface ExploreMapProps {
  open: boolean;
  sessionId: string | null;
  sagaId?: string;
  onClose: () => void;
  onGoto: (name: string, hint?: string) => void;
  /** v3.40.0：打开时若这张图还没梳理过层级（hierarchyBuilt 缺省）且只有 root 一层，就自动按世界观铺一次（独立页传 true；单测 / 窄栏不传） */
  autoHierarchy?: boolean;
}

const DIR_KEYS: Record<string, ExploreDir> = {
  w: "up",
  arrowup: "up",
  s: "down",
  arrowdown: "down",
  a: "left",
  arrowleft: "left",
  d: "right",
  arrowright: "right",
};

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el !== "object") return false;
  const tag = String(el.tagName || "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return !!el.isContentEditable;
}

export function ExploreMap({ open, sessionId, sagaId, onClose, onGoto, autoHierarchy }: ExploreMapProps) {
  const [map, setMap] = useState<ExploreMapState | null>(null);
  const [viewLayerId, setViewLayerId] = useState<string>("root");
  const [cursor, setCursor] = useState<{ x: number; y: number }>(exploreCenter());
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  const [busy, setBusy] = useState<"expand" | null>(null);
  const [hierBusy, setHierBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [hint, setHint] = useState("");
  const mapRef = useRef<ExploreMapState | null>(null);
  mapRef.current = map;
  const hierTriedRef = useRef(false);

  // 地图占满整屏时把全局音乐圆钮收起（它挂在页面之外的 fixed 层，会压在脚注 / 输入区上）；卸载即恢复
  useEffect(() => {
    if (!open) return;
    document.body.classList.add("em-map-open");
    return () => document.body.classList.remove("em-map-open");
  }, [open]);

  const enterLayer = useCallback((childId: string) => {
    const m = mapRef.current;
    const child = m?.layers[childId];
    if (!m || !child) return;
    setViewLayerId(childId);
    const firstId = child.nodeIds[0];
    const first = firstId ? m.nodes[firstId] : undefined;
    setCursor(first ? { x: first.x, y: first.y } : exploreCenter());
    setToast(`进入了「${child.name}」——这里面的格子也可以再探（Esc 回外层）`);
  }, []);

  /** v3.40.0：请服务端按世界观把「界域›洲›域›地标/势力›场所›房间」铺开（只铺一次；放不下 / 没探明的记在回执里） */
  const growHierarchy = useCallback(async () => {
    if (!sessionId || hierBusy) return;
    setHierBusy(true);
    setToast("正在按世界观梳理天地层级：界域 › 洲 › 域 › 势力 › 场所…（只写撑得住的，拿不准的不写）");
    try {
      const res = await fetch("/api/game/explore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, action: "hierarchy" }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.ok) {
        setToast(d?.error || "天地层级没铺成，再试一次");
        return;
      }
      if (d.map) setMap(d.map as ExploreMapState);
      if (d.none) setToast(`按世界观没有更多可写的层级：${d.reason || "设定里没写到的，不编"}`);
      else if (d.already) setToast("天地层级已经梳理过了");
      else setToast(`天地层级已铺开：新添 ${d.added || 0} 处、${d.layersAdded || 0} 层${d.dropped ? `；超出上限没写进去的 ${d.dropped} 处` : ""}${Array.isArray(d.skipped) && d.skipped.length ? `；放不下：${d.skipped.join("；")}` : ""}`);
    } catch {
      setToast("网络断了，天地层级没铺成");
    } finally {
      setHierBusy(false);
    }
  }, [hierBusy, sessionId]);
  const growRef = useRef<() => Promise<void>>(async () => {});
  growRef.current = growHierarchy;
  const hierSessionRef = useRef<string | null>(null);

  // 打开 / 换会话：取这张存档的地图
  useEffect(() => {
    if (!open || !sessionId) return;
    if (hierSessionRef.current !== sessionId) {
      hierSessionRef.current = sessionId;
      hierTriedRef.current = false;
    }
    let alive = true;
    setLoading(true);
    setLoadErr("");
    setToast("");
    (async () => {
      try {
        const res = await fetch(`/api/game/explore?sessionId=${encodeURIComponent(sessionId)}`);
        const d = await res.json().catch(() => null);
        if (!alive) return;
        if (!res.ok || !d?.ok || !d.map) {
          setLoadErr(d?.error || "地图没铺开，再试一次");
          return;
        }
        const m: ExploreMapState = d.map;
        setMap(m);
        const layerId = m.layers[m.layerId] ? m.layerId : m.layers.root ? "root" : Object.keys(m.layers)[0] || "root";
        setViewLayerId(layerId);
        const here = m.hereNodeId ? m.nodes[m.hereNodeId] : undefined;
        if (here && here.layerId === layerId) setCursor({ x: here.x, y: here.y });
        else {
          const firstId = m.layers[layerId]?.nodeIds[0];
          const first = firstId ? m.nodes[firstId] : undefined;
          setCursor(first ? { x: first.x, y: first.y } : exploreCenter());
        }
        if (autoHierarchy && !m.hierarchyBuilt && !hierTriedRef.current) {
          hierTriedRef.current = true;
          void growRef.current();
        }
      } catch {
        if (alive) setLoadErr("网断了，地图没铺开");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [autoHierarchy, open, sessionId]);

  const layer = map?.layers[viewLayerId];
  const here = map && map.hereNodeId ? map.nodes[map.hereNodeId] : undefined;
  const cursorNode: ExploreNode | undefined = map && layer ? nodeAtCell(map, viewLayerId, cursor.x, cursor.y) : undefined;
  const isHere = !!cursorNode && !!map && cursorNode.id === map.hereNodeId;
  const trail = useMemo(() => (map && layer ? exploreLayerTrail(map, viewLayerId) : []), [map, layer, viewLayerId]);

  const expand = useCallback(async () => {
    const m = mapRef.current;
    if (!m || !sessionId) return;
    const lay = m.layers[viewLayerId];
    if (!lay) return;
    if (busy) return;
    if (lay.exhausted) {
      setToast(`此地已尽：${lay.exhaustedNote || "没有新的区域了"}`);
      return;
    }
    setBusy("expand");
    setToast(hint.trim() ? "按你的提示词推演这片未知…" : "正在按世界观推演这片未知…");
    try {
      const res = await fetch("/api/game/explore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, action: "expand", layerId: viewLayerId, x: cursor.x, y: cursor.y, hint: hint.trim() || undefined }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.ok) {
        setToast(d?.error || "这次没探成，再试一次");
        return;
      }
      if (d.map) setMap(d.map as ExploreMapState);
      if (d.none) {
        setToast(`没有了：${d.reason || "按世界观，这一层没有新的区域了"}`);
      } else {
        setToast(`探得新区域：${d.node?.name || ""}${d.childLayer ? `（内有「${d.childLayer.name}」）` : ""}`);
      }
    } catch {
      setToast("网络断了，这次没探成");
    } finally {
      setBusy(null);
    }
  }, [busy, cursor.x, cursor.y, hint, sessionId, viewLayerId]);

  const confirm = useCallback(() => {
    if (!map || !layer || busy) return;
    if (cursorNode) {
      if (cursorNode.id === map.hereNodeId) {
        if (cursorNode.childLayerId) enterLayer(cursorNode.childLayerId);
        else setToast(`你就在${cursorNode.name}——这里没有更深的地方了`);
      } else {
        // 包 3：仅在开启 AI 自动生图且尚无自定义图时异步预热，绝不阻塞前往
        const hasCustomImage = Boolean((cursorNode as { imageVersion?: number }).imageVersion);
        if (shouldPrefetchPlaceImage({ autoPlaceImage: Boolean(autoHierarchy), enteringBlock: true, hasCustomImage })) {
          void fetch("/api/game/places/image", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId, name: cursorNode.name }),
          }).catch(() => {});
        }
        onGoto(cursorNode.name, hint.trim() || undefined);
      }
      return;
    }
    void expand();
  }, [busy, cursorNode, enterLayer, expand, hint, layer, map, onGoto]);

  const backOuter = useCallback(() => {
    const m = mapRef.current;
    if (!m) return;
    const lay = m.layers[viewLayerId];
    if (lay?.parentNodeId) {
      const p = m.nodes[lay.parentNodeId];
      const pl = p ? m.layers[p.layerId] : undefined;
      if (p && pl) {
        setViewLayerId(pl.id);
        setCursor({ x: p.x, y: p.y });
        setToast(`回到「${pl.name}」`);
        return;
      }
    }
    onClose();
  }, [onClose, viewLayerId]);

  // 键盘：WASD 移光标；Enter 确认；E 扩展/进入；Esc/Backspace 回外层或收起
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
      const m = mapRef.current;
      if (!m) return;
      const k = String(e.key || "").toLowerCase();
      const dir = DIR_KEYS[k];
      if (dir) {
        e.preventDefault();
        const mv = moveExploreCursor(cursor, dir);
        if (mv.blocked) setToast("已经到这一层的边界了");
        else {
          setCursor({ x: mv.x, y: mv.y });
          setToast("");
        }
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        confirm();
        return;
      }
      if (k === "e") {
        e.preventDefault();
        const lay = m.layers[viewLayerId];
        if (!lay) return;
        if (cursorNode) {
          if (cursorNode.childLayerId) enterLayer(cursorNode.childLayerId);
          else setToast("这里没有更深的地方");
        } else {
          void expand();
        }
        return;
      }
      if (e.key === "Escape" || e.key === "Backspace") {
        e.preventDefault();
        backOuter();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [backOuter, confirm, cursor, enterLayer, expand, open, viewLayerId]);

  if (!open) return null;

  const rows = Array.from({ length: EXPLORE_ROWS }, (_, i) => i);
  const cols = Array.from({ length: EXPLORE_COLS }, (_, i) => i);
  const hereInView = !!here && here.layerId === viewLayerId;
  const goLabel = cursorNode
    ? isHere
      ? cursorNode.childLayerId
        ? "进入内部"
        : "就在此处"
      : "确认前往"
    : layer?.exhausted
      ? "此地已尽"
      : busy === "expand"
        ? "推演中…"
        : "扩展此地";
  const deepChildId = cursorNode?.childLayerId || here?.childLayerId || "";
  const deepChildName = deepChildId ? map?.layers[deepChildId]?.name || "" : "";

  return (
    <div className="em-root" role="dialog" aria-label="太吾式格子地图" data-open="1" data-saga={sagaId || undefined}>
      <div className="em-sheet">
        <div className="em-top">
          <button type="button" className="em-back" onClick={onClose} aria-label="收起地图，回到故事">
            ‹ 回到故事
          </button>
          <div className="em-heading">
            <h1 className="em-title">{map?.world || "天 下"}</h1>
            <p className="em-trail">
              {layer?.kind === "inner" ? "内部 → " : "外部 → "}
              {trail.length
                ? trail.map((t, i) => {
                    const ty = tierLabel(map?.layers[t.id]?.tier);
                    return (
                      <span key={t.id} className="em-trcrumb">
                        {i > 0 ? " › " : ""}
                        {ty ? <em className="em-tiertag">{ty} · </em> : null}
                        {t.name}
                      </span>
                    );
                  })
                : "地图"}
            </p>
          </div>
          <div className="em-where">
            {here ? (
              <>
                所在 <b>{here.name}</b>
              </>
            ) : (
              "所在未详"
            )}
          </div>
        </div>

        {loading && <p className="em-loading">正在铺开地图…</p>}
        {loadErr && (
          <p className="em-err" role="alert">
            {loadErr}
          </p>
        )}

        {map && layer && (
          <div className="em-main">
            <div className="em-boardwrap">
              <div
                className="em-board"
                role="grid"
                aria-label={`${layer.name} 格子地图`}
                data-view-layer={viewLayerId}
                data-layer-kind={layer.kind}
                style={{ gridTemplateColumns: `repeat(${EXPLORE_COLS}, minmax(0, 1fr))` }}
              >
                {rows.map((yy) =>
                  cols.map((xx) => {
                    const n = nodeAtCell(map, viewLayerId, xx, yy);
                    const cur = cursor.x === xx && cursor.y === yy;
                    const atHere = !!n && n.id === map.hereNodeId;
                    const cls = [
                      "em-cell",
                      n ? "is-node" : "is-empty",
                      cur ? "is-cursor" : "",
                      atHere ? "is-here" : "",
                      n?.childLayerId ? "is-door" : "",
                    ]
                      .filter(Boolean)
                      .join(" ");
                    return (
                      <button
                        type="button"
                        key={`${xx},${yy}`}
                        className={cls}
                        role="gridcell"
                        data-x={xx}
                        data-y={yy}
                        aria-selected={cur}
                        aria-label={n ? `${n.name}（${n.kind}）${atHere ? "，你在这里" : ""}${n.childLayerId ? "，内有地图" : ""}` : `未探明 · 第 ${yy + 1} 行 第 ${xx + 1} 列`}
                        onClick={() => {
                          setCursor({ x: xx, y: yy });
                          setToast("");
                        }}
                      >
                        {n ? (
                          <>
                            <span className="em-kind">{n.kind}</span>
                            <span className="em-name">{n.name}</span>
                            {n.childLayerId && <span className="em-door">内有</span>}
                            {atHere && <span className="em-token">你</span>}
                          </>
                        ) : (
                          <span className="em-unknown">{layer.exhausted ? "已尽" : "未探明"}</span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
              <p className="em-legendline">
                <kbd>W</kbd>
                <kbd>A</kbd>
                <kbd>S</kbd>
                <kbd>D</kbd> 移动光标 · <kbd>Enter</kbd> 确认（前往 / 扩展）· <kbd>E</kbd> 进入内部 / 扩展 · <kbd>Esc</kbd> 回外层
              </p>
            </div>

            <aside className="em-side">
              <div className="em-info">
                <p className="em-coord">
                  {cursorNode ? `${tierLabel(cursorNode.tier) ? `${tierLabel(cursorNode.tier)} · ` : ""}${cursorNode.kind} · ` : ""}第 {cursor.y + 1} 行 · 第 {cursor.x + 1} 列
                  {layer.kind === "inner" ? " · 内部" : " · 外部"}
                </p>
                {cursorNode ? (
                  <>
                    <h2 className="em-nname">
                      {cursorNode.name}
                      {isHere && <span className="em-heretag">你在这里</span>}
                    </h2>
                    <p className="em-nnote">{cursorNode.note || "还没有人细说过这里。"}</p>
                    <p className="em-status">
                      {isHere
                        ? cursorNode.childLayerId
                          ? `你正站在此处，里面有「${map.layers[cursorNode.childLayerId]?.name || "内部地图"}」——按 Enter 走进去。`
                          : "你就在此处。想探新的地方，把光标移到空地上。"
                        : "按 Enter（或点下面的「确认前往」）——正文会接着演你怎么走到这里。"}
                    </p>
                    {cursorNode.childLayerId && (
                      <button type="button" className="em-sub em-enter" onClick={() => enterLayer(cursorNode.childLayerId!)}>
                        进入内部：{map.layers[cursorNode.childLayerId]?.name || "里面"} ›
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <h2 className="em-nname">未探明之地</h2>
                    <p className="em-nnote">
                      {layer.exhausted
                        ? `此地已尽：${layer.exhaustedNote || "按世界观，这一层没有新的区域了"}`
                        : "一块还没有名字的地方。按 Enter 或点「扩展此地」，按世界观推演这里有没有新区域；你可以在下面写一句提示词。"}
                    </p>
                  </>
                )}
              </div>

              {toast && (
                <p className="em-msg" role="status" aria-live="polite">
                  {toast}
                </p>
              )}

              <div className="em-actions">
                <button
                  type="button"
                  className="em-go"
                  disabled={!!busy || (isHere && !cursorNode?.childLayerId) || (!cursorNode && !!layer.exhausted)}
                  onClick={confirm}
                >
                  {goLabel}
                </button>
                {!cursorNode && (
                  <button type="button" className="em-sub em-expand" disabled={!!busy || !!layer.exhausted} onClick={() => void expand()}>
                    {busy === "expand" ? "推演中…" : layer.exhausted ? "已尽" : "扩展此地"}
                  </button>
                )}
                <div className="em-nav">
                  <button type="button" className="em-sub em-outer em-up" disabled={!layer.parentNodeId} onClick={backOuter} title="回到上一级（更大的地方）">
                    ‹ 上一级
                  </button>
                  <button
                    type="button"
                    className="em-sub em-down"
                    disabled={!deepChildId || !!busy}
                    onClick={() => deepChildId && enterLayer(deepChildId)}
                    title={deepChildId ? `进入「${deepChildName}」里面（下一级）` : "这一处还没有探明的下一级"}
                  >
                    {deepChildId ? `下一级 › ${deepChildName}` : "下一级 › （未探明）"}
                  </button>
                </div>
                {map && !map.hierarchyBuilt && (
                  <button type="button" className="em-sub em-hier" disabled={hierBusy} onClick={() => void growHierarchy()}>
                    {hierBusy ? "正在梳理天地层级…" : "按世界观梳理天地层级"}
                  </button>
                )}
                <button type="button" className="em-sub em-close2" onClick={onClose}>
                  收起地图
                </button>
              </div>

              <div className="em-side-note">
                <p className="em-side-t">
                  <b>{layer.name}</b> · {layer.kind === "inner" ? "内部地图" : "外部地图"}
                </p>
                <p className="em-side-sub">
                  {layer.exhausted ? "这一层已探尽——没有新的区域了。" : `这一层有 ${layer.nodeIds.length} 处已知地点，其余格子未探明。`}
                </p>
                {hereInView && (
                  <button type="button" className="em-sub em-lookme" onClick={() => here && setCursor({ x: here.x, y: here.y })}>
                    看向我（{here?.name}）
                  </button>
                )}
              </div>
            </aside>
          </div>
        )}

        <div className="em-bottom">
          <label className="em-hintwrap">
            <span className="em-hintlabel">提示词（可空）</span>
            <input
              className="em-hint"
              type="text"
              value={hint}
              maxLength={120}
              onChange={(e) => setHint(e.target.value)}
              placeholder="给前往或扩展加一点倾向：如「想去一处偏僻的藏经地」；输入时 WASD 不会移动光标"
              aria-label="地图提示词（可空）"
            />
          </label>
          <p className="em-foot-note">
            {busy === "expand"
              ? "正在按世界观推演这块未探明之地…（模型若说没有，这一层就记为已尽）"
              : hint.trim()
                ? "提示词只当倾向：扩展或前往时会带上它，不照抄、不违背世界观。"
                : "按世界观扩展；没有了就记为已尽，不再硬造。"}
          </p>
        </div>
      </div>
    </div>
  );
}
