"use client";

/**
 * 全屏嵌套地图（方案 A 重构 · 2026-12-24）——原版嵌套树单组件统一入口。
 *
 * 与右栏窄栏的分工：窄栏只回答「我在哪 + 这儿有什么」，浏览整棵树、看层级、
 * 看地点图、发起「前往」都在这里。
 *
 * 相比旧版 / 太吾格子图的四项核心改进：
 *   1. 单数据源（/api/game/map）：不再读平行 exploreMap，首屏 0 LLM，毫秒级秒开；
 *   2. 容器保护：界/域级且有下级（如「九霄修仙界」）只能「进入」，禁止直接「前往」破坏空间锚点；
 *   3. 语义路程 + 加载/错误态：选中节点直接显示「一重门就到 / 出远门」，读失败可重试；
 *   4. 可选慢操作：「补全层级」仅玩家手点才调 POST /api/game/map，写回同一个 extensions.places。
 */

import { SectLand } from "./SectLand";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { indexPactPins, journeyDeadline, type PactPin } from "@/core/game/pact-map";
import { describeClock, formatCalendarDay, type WorldClock } from "@/core/game/world-clock";
import { resolveScene } from "@/core/game/scene-catalog";
import { onLedgerChanged } from "@/core/game/ledger-bus";
import type { JourneyState } from "@/core/game/scene-coherence";
import "./pact-map.css";
import {
  MAP_W,
  MAP_H,
  MAP_PAGE,
  FOCUS_FILL_ENTER,
  FOCUS_FILL_SELECT,
  focusTransform,
  fitTransform,
  layoutMap,
  type MapNodeLite,
} from "@/core/game/map-view";

export interface MapNodeDto extends MapNodeLite {
  tier: number;
  tierLabel: string;
  note: string;
  brief: string;
  loreChars: number;
  avatarVersion: number;
  visits: number;
  isContainer?: boolean;
  travelable?: boolean;
  distance?: { steps: number; far: boolean; phrase: string; legs?: number; via?: string[]; entry?: string };
  /** 三态（2026-12-31）：visited＝亲历；seen＝远远见过没踏进；heard＝只是听说 */
  presence?: "visited" | "seen" | "heard";
  /** 此地出过什么（玩家亲手拿到的记录） */
  finds?: string[];
  /** 玩家给它起的名（空＝没有） */
  alias?: string;
  /** 来源标记：field＝游历走到的 */
  source?: string;
  /** 这一处的内部层级（外层→中层→深层）；没层级没有这个字段 */
  sites?: MapSiteDto[];
}

/** 地点内部的一层（2026-12-31 二轮） */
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

interface MapData {
  world: string;
  current: string;
  suggestedCurrent?: string;
  address: string;
  /** 设置里的「地图地点生图」开关（关掉＝收起画图按钮，与后端 409 同一把闸） */
  imageOn: boolean;
  loadMs?: number;
  nodes: Record<string, MapNodeDto>;
  roots: string[];
  clock?: WorldClock;
  journey?: Pick<JourneyState, "to" | "from" | "legIndex" | "totalLegs" | "remainingLegs" | "waypoint" | "interruption">;
}

export interface GotoMeta {
  far: boolean;
  steps: number;
  phrase: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  sessionId: string;
  /** 独立页回链用（画图中心挂在哪本游戏本下） */
  sagaId?: string;
  /** 后端权威当前位置 */
  currentPlace: string;
  /** 点「前往」→ 发正文判定（真的走一趟） */
  onGoto: (name: string, hint?: string) => void;
  /** 带语义路程信息的「前往」回调（主页用来判断是否触发远行裁定） */
  onGotoWithMeta?: (name: string, hint: string | undefined, meta: GotoMeta) => void;
  /** 轮次变化时重取（正文演算可能长出新地点/更新所在） */
  round: number;
  /** 是否显示「独立页 ↗」链接（游戏页内弹层时显示，独立页本身隐藏） */
  showStandaloneLink?: boolean;
  /** 前往动作后是否由本组件立刻调用 onClose（独立页需要留着看「正在推演」遮罩，传 false） */
  closeOnGoto?: boolean;
  /** 外部前往正在进行中时锁按钮 */
  gotoBusy?: boolean;
  /** 点「进入此处」→ 已写进地点账，由父级打开现场（游历）落地 */
  onEnterSite?: (place: string, site?: string) => void;
}

export function SagaMapFull({
  open,
  onClose,
  sessionId,
  sagaId,
  currentPlace,
  onGoto,
  onGotoWithMeta,
  round,
  showStandaloneLink = false,
  closeOnGoto = true,
  gotoBusy = false,
  onEnterSite,
}: Props) {
  const [data, setData] = useState<MapData | null>(null);
  const [pins, setPins] = useState<PactPin[]>([]);
  const [pinError, setPinError] = useState(false);
  const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set());
  const request = useRef(0);
  const groups = useMemo(() => indexPactPins(pins, data?.nodes || {}), [pins, data]);
  const [loadState, setLoadState] = useState<"idle" | "loading" | "error">("idle");
  const [loadErr, setLoadErr] = useState("");
  const [focusId, setFocusId] = useState(""); // ""＝世界根层
  const [lodDepth, setLodDepth] = useState(1);
  const [selId, setSelId] = useState<string | null>(null);
  const [hint, setHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [entering, setEntering] = useState(false);
  const [pickedSite, setPickedSite] = useState("");
  const [enrichBusy, setEnrichBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [pages, setPages] = useState<Record<string, number>>({});
  const [stageSize, setStageSize] = useState({ w: 1600, h: 800 });
  // 新长出来的块（一次性视觉态，2026-12-31）：对比上一次的节点名，差出来的那一批做入场
  const knownNamesRef = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const stageRef = useRef<HTMLDivElement | null>(null);
  const fitElRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((t: string) => {
    setMsg(t);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setMsg(""), 3000);
  }, []);

  const load = useCallback(async () => {
    if (!sessionId) return;
    const seq = ++request.current;
    setLoadState("loading");
    setLoadErr("");
    // 榜单与地图并行读。暂时无法读取约定时，普通地图仍可导航。
    void fetch(`/api/game/world/pacts?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" })
      .then(async r => {
        const result = r.ok ? await r.json() : null;
        if (!Array.isArray(result?.view?.pins)) throw new Error("任务地点未就绪");
        if (seq !== request.current) return;
        setPins(result.view.pins);
        setPinError(false);
      })
      .catch(() => {
        if (seq !== request.current) return;
        setPins([]);
        setPinError(true);
      });
    try {
      const r = await fetch(`/api/game/map?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const d = await r.json().catch(() => null);
      if (seq !== request.current) return;
      if (!r.ok || !d?.ok) {
        setLoadState("error");
        setLoadErr(String(d?.error || `地图加载失败（${r.status}）`));
        return;
      }
      const freshNodes: string[] = [];
      {
        const names = Object.keys(d.nodes || {});
        const prev = knownNamesRef.current;
        if (prev) for (const n of names) if (!prev.has(n)) freshNodes.push(n);
        knownNamesRef.current = new Set(names);
      }
      if (freshNodes.length) {
        setFresh(new Set(freshNodes));
        window.setTimeout(() => setFresh(new Set()), 900);
      }
      setData({
        world: d.world || "",
        current: d.current || "",
        suggestedCurrent: d.suggestedCurrent || "",
        address: d.address || "",
        imageOn: d.imageOn !== false,
        loadMs: typeof d.loadMs === "number" ? d.loadMs : undefined,
        nodes: d.nodes || {},
        roots: d.roots || [],
        clock: d.clock,
        journey: d.journey,
      });
      setLoadState("idle");
    } catch (e: any) {
      if (seq !== request.current) return;
      setLoadState("error");
      setLoadErr(e?.message || "网络异常，地图没能铺开");
    }
  }, [sessionId]);

  useEffect(() => {
    setData(null);
    setPins([]);
    setFailedImages(new Set());
    knownNamesRef.current = null;
    setFresh(new Set());
    setFocusId("");
    setSelId(null);
    setPickedSite("");
    setHint("");
    setPages({});
    setLodDepth(1);
  }, [sessionId]);

  useEffect(() => {
    if (!open) return;
    void load();
    const off = onLedgerChanged(({ source }) => {
      if (/pact|place|commission|quest|task/.test(source || "")) void load();
    });
    return () => { request.current++; off(); };
  }, [open, load, round]);

  // 舞台实测尺寸（fit 的基准）
  useEffect(() => {
    if (!open) return;
    const measure = () => {
      const el = stageRef.current;
      if (el) setStageSize({ w: el.clientWidth, h: el.clientHeight });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open]);

  // fit 层：整画布适配（恒定基准）
  useEffect(() => {
    if (!open) return;
    const f = fitTransform(stageSize.w, stageSize.h);
    fitElRef.current?.style.setProperty("transform", `translate(${f.tx}px, ${f.ty}px) scale(${f.s})`);
  }, [open, stageSize]);

  // 进入某层时：视距 = 焦点层 + 1（进到哪层哪层才摊开）；选定清空
  const enter = useCallback(
    (name: string) => {
      setFocusId((prev) => {
        if (prev === name) return prev;
        const depth = name ? data?.nodes[name]?.depth ?? 0 : -1;
        setLodDepth(depth + 2);
        setSelId(null);
        setPickedSite("");
        setHint("");
        return name;
      });
    },
    [data]
  );

  const breadcrumb = useMemo(() => {
    if (!data) return [];
    const out: Array<{ name: string; label: string }> = [];
    let cursor = focusId;
    const guard = new Set<string>();
    while (cursor && data.nodes[cursor] && !guard.has(cursor)) {
      guard.add(cursor);
      out.unshift({ name: cursor, label: cursor });
      cursor = data.nodes[cursor].parent;
    }
    out.unshift({ name: "", label: data.world || "世界" });
    return out;
  }, [data, focusId]);

  // 布局（纯函数）：焦点层的网格
  const tiles = useMemo(() => {
    if (!data) return [];
    const lite: Record<string, MapNodeLite> = {};
    for (const [name, n] of Object.entries(data.nodes)) {
      lite[name] = { name, parent: n.parent, depth: n.depth, children: n.children, tierLabel: n.tierLabel };
    }
    return layoutMap({ nodes: lite, roots: data.roots, focusId, lodDepth, pages });
  }, [data, focusId, lodDepth, pages]);

  // 取景：fit 层已做整画布适配；根层 world 原样；焦点层用 focusTransform 聚焦
  useEffect(() => {
    if (!open || !data) return;
    const el = worldRef.current;
    if (!el) return;
    const fit = fitTransform(stageSize.w, stageSize.h);
    if (!focusId) {
      el.style.transform = "";
      return;
    }
    const xs = tiles.map((t) => t.x);
    if (!xs.length) return;
    const minX = Math.min(...xs);
    const minY = Math.min(...tiles.map((t) => t.y));
    const maxX = Math.max(...tiles.map((t) => t.x + t.w));
    const maxY = Math.max(...tiles.map((t) => t.y + t.h));
    const { tx, ty, s } = focusTransform(
      { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
      stageSize.w,
      stageSize.h,
      fit.s,
      FOCUS_FILL_ENTER
    );
    el.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
  }, [open, data, focusId, tiles, stageSize]);

  // 选定某块：顺势聚焦到它
  const select = useCallback(
    (name: string) => {
      setSelId(name);
      setPickedSite("");
      setHint("");
      const el = worldRef.current;
      const tile = tiles.find((t) => t.name === name);
      if (!el || !tile || !data) return;
      const fit = fitTransform(stageSize.w, stageSize.h);
      const { tx, ty, s } = focusTransform(tile, stageSize.w, stageSize.h, fit.s, FOCUS_FILL_SELECT);
      el.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
    },
    [tiles, data, stageSize]
  );

  const clearSel = useCallback(() => {
    setSelId(null);
    setPickedSite("");
    setHint("");
    const el = worldRef.current;
    if (!el || !data) return;
    if (focusId) {
      const xs = tiles.map((t) => t.x);
      if (xs.length) {
        const fit = fitTransform(stageSize.w, stageSize.h);
        const minX = Math.min(...xs);
        const minY = Math.min(...tiles.map((t) => t.y));
        const maxX = Math.max(...tiles.map((t) => t.x + t.w));
        const maxY = Math.max(...tiles.map((t) => t.y + t.h));
        const { tx, ty, s } = focusTransform(
          { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
          stageSize.w,
          stageSize.h,
          fit.s,
          FOCUS_FILL_ENTER
        );
        el.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
        return;
      }
    }
    el.style.transform = "";
  }, [data, focusId, tiles, stageSize]);

  // Esc：取消选定 → 回上一层 → 关闭
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (selId) return clearSel();
      if (focusId) {
        const parent = data?.nodes[focusId]?.parent || "";
        return enter(parent);
      }
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, selId, focusId, data, enter, clearSel, onClose]);

  /** 手动可选：按世界观补全地点父子归属（写入同一个 extensions.places，绝不首屏自动触发） */
  const enrichHierarchy = useCallback(async () => {
    if (!sessionId || enrichBusy) return;
    setEnrichBusy(true);
    try {
      const r = await fetch("/api/game/map", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, action: "enrich" }),
      });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d?.ok) {
        showToast(d?.error || "层级整理失败，稍后再试");
        return;
      }
      await load();
      showToast(d.addedCount > 0 ? `已梳理 ${d.addedCount} 处归属` : "当前层级已经很清楚了");
    } catch (e: any) {
      showToast(e?.message || "网络异常，层级整理没成");
    } finally {
      setEnrichBusy(false);
    }
  }, [sessionId, enrichBusy, load, showToast]);

  /** 生图：走设置里的生图后端（与角色/物品同一管线），成功只更新这一个节点的版本号 */
  const genImage = useCallback(
    async (name: string, roll?: number) => {
      setBusy(true);
      try {
        const r = await fetch("/api/game/places/image", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, name, ...(roll !== undefined ? { roll } : {}) }),
        });
        const d = await r.json();
        if (!r.ok || !d?.ok) {
          showToast(d?.error || "生成失败——生图后端没连上");
          return;
        }
        setData((prev) =>
          prev ? { ...prev, nodes: { ...prev.nodes, [name]: { ...prev.nodes[name], avatarVersion: Number(d.avatarVersion || 1) } } } : prev
        );
        showToast(`「${name}」的图画好了`);
      } catch (e: any) {
        showToast(e?.message || "生成失败");
      } finally {
        setBusy(false);
      }
    },
    [sessionId, showToast]
  );

  /** 进入一处地方（2026-12-31 二轮）：写地点账（当前位置/到访/踏进哪一层）→ 交给父级开现场落地 */
  const enterSite = useCallback(
    async (place: string, site?: string) => {
      if (!sessionId || entering) return;
      setEntering(true);
      try {
        const r = await fetch("/api/game/map", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, action: "enter", place, ...(site ? { site } : {}) }),
        });
        const d = await r.json().catch(() => null);
        if (!r.ok || !d?.ok) {
          showToast(d?.error || "这会儿进不去");
          return;
        }
        showToast(`踏入「${place}」${site ? " · " + site : ""}`);
        if (onEnterSite) onEnterSite(place, site);
        else void load();
      } catch (e: any) {
        showToast(e?.message || "网络异常，没能进去");
      } finally {
        setEntering(false);
      }
    },
    [sessionId, entering, showToast, onEnterSite, load]
  );

  if (!open) return null;

  const sel = selId ? data?.nodes[selId] : null;
  const current = data?.current || currentPlace || "";
  const onRoad = !!data?.journey && !data.journey.waypoint;
  const isHere = (name: string) => !!current && name === current && !onRoad;
  const focusNode = focusId ? data?.nodes[focusId] : null;
  const backdropImg = focusNode && focusNode.avatarVersion > 0 ? focusNode.avatarVersion : 0;
  const backdrop = focusNode ? (backdropImg
    ? `/api/game/places/image?sessionId=${encodeURIComponent(sessionId)}&place=${encodeURIComponent(focusId)}&v=${backdropImg}`
    : resolveScene(focusId, focusNode.parent).url) : "";
  const selIsContainer = !!sel && !!sel.isContainer && sel.children.length > 0;
  const journey = data?.journey;
  const continuing = !!journey && sel?.name === journey.to;
  const selectedPins = sel ? groups.get(sel.name) || [] : [];
  const returning = onRoad && !!sel && sel.name === current;
  const remaining = continuing ? journey?.remainingLegs || 0 : returning ? journey?.legIndex || 1 : sel?.distance?.legs || 0;
  const eta = data?.clock && remaining > 0 ? journeyDeadline(data.clock, remaining, pins) : null;
  const stops = sel?.distance?.via?.slice(-Math.max(1, remaining - 1)) || [];
  const showRoute = (name: string) => {
    const node = data?.nodes[name];
    if (!node || !data) { showToast("目的地尚未登记，尝试重新读取。"); void load(); return; }
    const parent = node.parent;
    const index = (data.nodes[parent]?.children || data.roots).indexOf(name);
    setPages(p => ({ ...p, ["p:" + (parent || "world")]: Math.max(0, Math.floor(index / MAP_PAGE)) }));
    setFocusId(parent);
    setLodDepth((data.nodes[parent]?.depth ?? -1) + 2);
    setSelId(name);
    setHint("");
  };
  const triggerGoto = () => {
    if (!sel || !selId || selIsContainer || isHere(selId) || busy || gotoBusy) return;
    if (continuing && journey?.interruption && !hint.trim()) {
      showToast("路上遇到了变故。先选一种应对，或写下打算。");
      return;
    }
    if (onGotoWithMeta) {
      onGotoWithMeta(sel.name, hint.trim() || undefined, {
        far: !!sel.distance?.far,
        steps: sel.distance?.steps ?? 1,
        phrase: sel.distance?.phrase || "",
      });
    } else {
      onGoto(sel.name, hint.trim() || undefined);
    }
    if (closeOnGoto) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col items-center overflow-auto"
      style={{ background: "linear-gradient(#ede2c9cc,#ede2c9cc), url(/weaver/ward/74.webp) center/cover", backdropFilter: "blur(2px)" }}
      role="dialog"
      aria-label="世界嵌套地图"
      data-map-open="1"
    >
      <div
        className="pact-atlas flex min-h-0 flex-col"
        style={{
          width: "min(96vw, 1160px)",
          height: "min(94dvh, 890px)",
          margin: "auto",
          background: "#F2EAD9",
          border: "1px solid rgba(126,104,72,.42)",
          boxShadow: "0 18px 60px rgba(60,45,25,.24)",
        }}
      >
        {/* ── 顶栏：面包屑（精简不重复书名） + 所在 + 可选整理 + 独立页 + 关闭 ── */}
        <header className="flex shrink-0 flex-col border-b" style={{ borderColor: "rgba(126,104,72,.3)", background: "rgba(242,234,217,.97)" }}>
          <div className="atlas-head flex items-center gap-2.5 px-5" style={{ minHeight: 48 }}>
            <span className="shrink-0 text-[12px] font-semibold tracking-[0.22em]" style={{ color: "#9B3A2C" }}>
              地图
            </span>
            <span className="shrink-0 text-[11px]" style={{ color: "rgba(126,104,72,.4)" }}>|</span>
            <nav className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto">
              {breadcrumb.map((b, i) => {
                const last = i === breadcrumb.length - 1;
                return (
                  <span key={`${b.name || "world"}-${i}`} className="flex shrink-0 items-center gap-1">
                    {i > 0 && <span style={{ color: "#7C7161", opacity: 0.45 }}>›</span>}
                    <button
                      onClick={() => enter(b.name)}
                      disabled={last}
                      title={last ? `正在看${b.label}这一层` : `回到${b.label}`}
                      className="max-w-[14em] truncate whitespace-nowrap border-b border-transparent pb-px font-serif text-[14px] transition-colors"
                      style={{
                        color: last ? "#1F1B15" : "#7C7161",
                        fontWeight: last ? 600 : 400,
                        borderBottomColor: last ? "#1F1B15" : "transparent",
                      }}
                    >
                      {b.label}
                    </button>
                  </span>
                );
              })}
            </nav>
            {data?.address && (
              <span className="shrink-0 font-serif text-[12px]" style={{ color: "#4A4238" }} title={data.address}>
                {onRoad ? "离开" : "身在"} <b style={{ color: "#9B3A2C" }}>{current}</b>
              </span>
            )}
            <button
              onClick={() => void enrichHierarchy()}
              disabled={enrichBusy || loadState === "loading"}
              className="shrink-0 border px-2.5 py-1 text-[11.5px] disabled:opacity-50"
              style={{ borderColor: "rgba(126,104,72,.35)", color: "#5C5142" }}
              title="按世界观梳理现有地点的父子归属（手动触发，不自动调大模型）"
            >
              {enrichBusy ? "整理中…" : "补全层级"}
            </button>
            {sagaId && (
              <a
                href={`/gamesaga/${sagaId}/images`}
                className="shrink-0 border px-2.5 py-1 text-[11.5px]"
                style={{ borderColor: "rgba(155,58,44,.4)", color: "#9B3A2C" }}
                title="画图中心：地点/角色/物品批量补图、重画"
              >
                画图中心
              </a>
            )}
            {showStandaloneLink && sagaId && (
              <a
                href={`/gamesaga/${sagaId}/map${sessionId ? `?session=${encodeURIComponent(sessionId)}` : ""}`}
                className="shrink-0 border px-2.5 py-1 text-[11.5px]"
                style={{ borderColor: "rgba(126,104,72,.35)", color: "#4A4238" }}
                title="在独立地图页打开"
              >
                独立页 ↗
              </a>
            )}
            <button
              onClick={onClose}
              className="shrink-0 border px-3 py-1 text-[12px]"
              style={{ borderColor: "rgba(126,104,72,.35)", color: "#4A4238" }}
              title="收起地图（Esc）"
            >
              收起
            </button>
          </div>
          {(pins.length > 0 || pinError) && <nav className="atlas-pins" aria-label="约定地点">
            <b>约定</b>
            {pinError && <button onClick={() => void load()}>地点暂未读到 · 重试</button>}
            {Array.from(new Set(pins.map(p => p.name))).map(name => {
              const jobs = pins.filter(pin => pin.name === name);
              return <button key={name} onClick={() => showRoute(name)} aria-pressed={name === selId}
                title={jobs.map(j => j.title).join("、")}>
                <span>{name}</span>
                <small>{jobs.length > 1 ? jobs.length + " 桩" : jobs[0]?.title}</small>
              </button>;
            })}
          </nav>}
          {journey && <div className="atlas-journey" data-stopped={!!journey.interruption}>
            <button onClick={() => showRoute(journey.to)}>往 {journey.to} ›</button>
            {journey.from && journey.from !== journey.to && <button onClick={() => showRoute(journey.from)}>折返 {journey.from}</button>}
            <progress value={journey.legIndex} max={journey.totalLegs} aria-label="行程" />
            <span>余 {journey.remainingLegs} 程</span>
            {journey.interruption && <strong>{journey.interruption}</strong>}
          </div>}
          {focusNode && (focusNode.brief || focusNode.note) && (
            <div
              className="flex items-center gap-2 border-t px-5 py-1.5 font-serif text-[11.5px]"
              style={{ borderColor: "rgba(126,104,72,.18)", background: "rgba(251,245,232,.7)", color: "#5C5142" }}
            >
              <span className="shrink-0 border px-1.5 py-0.5 text-[10px]" style={{ borderColor: "rgba(126,104,72,.3)", color: "#7C7161" }}>
                {focusNode.tierLabel} · {focusId}
              </span>
              <span className="min-w-0 truncate" title={focusNode.brief || focusNode.note}>
                {focusNode.brief || focusNode.note}
              </span>
            </div>
          )}
          {data?.suggestedCurrent && (
            <div
              className="flex items-center justify-between border-t px-5 py-1 text-[11.5px]"
              style={{ borderColor: "rgba(155,58,44,.18)", background: "rgba(155,58,44,.06)", color: "#7E3226" }}
            >
              <span>
                当前落脚点记在「{current}」（大界域）。可进入下层点选具体地点重新锚定（旧记录参考：{data.suggestedCurrent}）。
              </span>
              {data.nodes[data.suggestedCurrent] && (
                <button
                  type="button"
                  onClick={() => {
                    const target = data.suggestedCurrent!;
                    const parent = data.nodes[target]?.parent || "";
                    if (parent) enter(parent);
                    setTimeout(() => select(target), 60);
                  }}
                  className="shrink-0 underline"
                >
                  定位到「{data.suggestedCurrent}」
                </button>
              )}
            </div>
          )}
        </header>

        {/* ── 舞台 ── */}
        <div
          ref={stageRef}
          className="atlas-stage relative min-h-0 flex-1 overflow-hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget && focusId && !selId) enter(data?.nodes[focusId]?.parent || "");
          }}
        >
          {loadState === "loading" && !data && (
            <div className="flex h-full items-center justify-center font-serif text-[13px]" style={{ color: "#7C7161" }}>
              正在铺开地图…
            </div>
          )}
          {loadState === "error" && !data && (
            <div className="flex h-full flex-col items-center justify-center gap-3 font-serif text-[13px]" style={{ color: "#9B3A2C" }}>
              <p>{loadErr || "地图加载失败"}</p>
              <button
                type="button"
                onClick={() => void load()}
                className="border px-4 py-1 text-[12.5px]"
                style={{ borderColor: "rgba(155,58,44,.45)", color: "#9B3A2C", background: "#FBF5E8" }}
              >
                重试
              </button>
            </div>
          )}
          {data && tiles.length === 0 && loadState === "idle" && (
            <div className="flex h-full flex-col items-center justify-center gap-2 font-serif text-[13px]" style={{ color: "#7C7161" }}>
              <p>这一局还没有登记具体地名——随着正文推进，走过的地方会自动长在图上。</p>
            </div>
          )}

          <div ref={fitElRef} className="atlas-fit" style={{ position: "absolute", left: 0, top: 0, transformOrigin: "0 0" }}>
            <div
              ref={worldRef}
              className="atlas-world"
              style={{
                position: "relative",
                width: MAP_W,
                height: MAP_H,
                transformOrigin: "0 0",
                transition: "transform .55s cubic-bezier(.22,.72,.18,1)",
                backgroundImage: "radial-gradient(rgba(126,104,72,.14) .5px, transparent .5px)",
                backgroundSize: "3px 3px",
              }}
            >
              {focusNode && (
                <div className="nvmap-backdrop" style={{ pointerEvents: "none" }}>
                  {backdrop && !failedImages.has(backdrop) && (
                    <>
                      <img
                        className="nvmap-bimg"
                        src={backdrop}
                        alt=""
                        draggable={false}
                        onError={() => setFailedImages(prev => new Set(prev).add(backdrop))}
                      />
                      <span className="nvmap-bmask" />
                    </>
                  )}
                  {/* 文字信息已移至顶栏下方横幅，舞台只留极淡水印/底图，避免与首行子卡片重叠 */}
                  {backdropImg === 0 && (
                    <span className="nvmap-bglyph" style={{ opacity: 0.08 }}>
                      {(focusId || "地").replace(/\s/g, "").charAt(0) || "地"}
                    </span>
                  )}
                </div>
              )}
              {tiles.map((t) => {
                if (t.kind === "zone") {
                  return (
                    <div
                      key={`zone-${t.name}-${t.y}`}
                      className="nvmap-zoneband"
                      style={{ left: t.x, top: t.y, width: t.w, height: t.h }}
                    >
                      <span className="nvmap-zoneband-name">{t.name}</span>
                      <span className="nvmap-zoneband-count">{t.count} 处</span>
                    </div>
                  );
                }
                const node = data?.nodes[t.name];
                if (!node) return null;
                const here = isHere(t.name);
                const selected = selId === t.name;
                const marked = groups.get(t.name);
                // 玩家自己的地点图优先；其余地点复用常驻场景，不向模型发请求。
                const ownImage = node.avatarVersion > 0
                  ? `/api/game/places/image?sessionId=${encodeURIComponent(sessionId)}&place=${encodeURIComponent(t.name)}&v=${node.avatarVersion}`
                  : "";
                const tileImage = ownImage && !failedImages.has(ownImage)
                  ? ownImage : resolveScene(t.name, node.parent).url;
                const hasImage = !failedImages.has(tileImage) && t.w >= 150 && t.h >= 90;
                const glyphSize = Math.round(Math.max(34, Math.min(140, Math.min(t.w, t.h) * 0.5)));
                const glyphChar = (t.name || "地").replace(/\s/g, "").charAt(0) || "地";
                return (
                  <button
                    key={t.name}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (selected) return;
                      select(t.name);
                    }}
                    className={`nvmap-tile${hasImage ? " has-img" : ""}`}
                    data-depth={t.depth}
                    data-node-name={t.name}
                    data-marked={!!marked?.length}
                    data-presence={node.presence || "heard"}
                    data-fresh={fresh.has(t.name) ? "1" : undefined}
                    aria-pressed={selected}
                    style={{
                      left: t.x,
                      top: t.y,
                      width: t.w,
                      height: t.h,
                      borderColor: selected || here ? "rgba(155,58,44,.75)" : "rgba(126,104,72,.4)",
                      boxShadow: selected || here ? "0 0 0 3px rgba(155,58,44,.12)" : undefined,
                    }}
                    title={node.note || node.brief || t.name}
                  >
                    {hasImage && (
                      <img
                        className="nvmap-ph"
                        src={tileImage}
                        loading="lazy"
                        alt=""
                        draggable={false}
                        onError={() => setFailedImages(prev => new Set(prev).add(tileImage))}
                      />
                    )}
                    {hasImage && <span className="nvmap-mask" />}
                    {!hasImage && (
                      <span className="nvmap-glyph" style={{ fontSize: glyphSize }}>
                        {glyphChar}
                      </span>
                    )}
                    <span className="nvmap-meta" style={{ position: "absolute", left: 10, top: 8 }}>
                      {marked?.length ? <span className="atlas-seal">约 {marked.length}</span> : node.tierLabel}
                      {node.visits > 0 && !here ? " · 熟路" : ""}
                      {node.presence === "seen" ? " · 见过" : ""}
                    </span>
                    {!!node.finds?.length && (
                      <span
                        className="nvmap-find"
                        title={`此地出过：${node.finds.join("、")}`}
                        aria-label={`此地出过：${node.finds.join("、")}`}
                      >
                        ●
                      </span>
                    )}
                    {here && <span className="nvmap-here">所在</span>}
                    {t.childCount > 0 && (
                      <span
                        className="nvmap-lv"
                        onClick={(e) => {
                          e.stopPropagation();
                          enter(t.name);
                        }}
                        title={`进入${t.name}（${t.childCount} 处）`}
                      >
                        <i className="nvmap-lvt">{t.childCount}</i>
                        <i className="nvmap-lvh">进入 ›</i>
                      </span>
                    )}
                    {t.pageCount && t.pageCount > 1 && t.pageKey && (
                      <span className="nvmap-pager">
                        <span
                          data-d="-1"
                          onClick={(e) => {
                            e.stopPropagation();
                            const key = t.pageKey!;
                            setPages((p) => ({ ...p, [key]: Math.max(0, (p[key] || 0) - 1) }));
                          }}
                        >
                          ‹
                        </span>
                        <b>
                          {(t.pageCur || 0) + 1}/{t.pageCount}
                        </b>
                        <span
                          data-d="1"
                          onClick={(e) => {
                            e.stopPropagation();
                            const key = t.pageKey!;
                            setPages((p) => ({ ...p, [key]: (p[key] || 0) + 1 }));
                          }}
                        >
                          ›
                        </span>
                      </span>
                    )}
                    {t.kids && t.kids.length > 0 && (
                      <span className="nvmap-kids">
                        {t.kids.map((k) => (
                          <span
                            key={k}
                            className={`nvmap-kid${isHere(k) ? " here" : ""}${selId === k ? " sel" : ""}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (selId !== k) select(k);
                            }}
                            title={`选定${k}`}
                          >
                            {groups.has(k) ? "约 · " : ""}{k}
                          </span>
                        ))}
                      </span>
                    )}
                    <span className="nvmap-name">{node.alias || t.name}</span>
                    {(node.brief || node.note) && !t.kids?.length && (
                      <span className="nvmap-note">{node.brief || node.note}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* ── 内部层梯（2026-12-31 二轮）：这一处里面几层、门槛是什么、哪层踏进过 ── */}
        {sel && (sel.sites?.length || 0) > 0 && (() => {
          const sites = sel.sites!;
          const picked = sites.find((s) => s.name === pickedSite) || sites[0];
          const walked = sites.filter((s) => s.entered).length;
          return (
            <div className="atlas-interior" data-atlas-interior="1">
              <div className="atlas-interior-head">
                <b>{sel.name} · 内里 {sites.length} 层</b>
                <span>已踏足 {walked}/{sites.length}</span>
              </div>
              <div className="atlas-interior-ladder" role="tablist" aria-label={`${sel.name}内部层级`}>
                {sites.map((s) => (
                  <button
                    key={s.name}
                    type="button"
                    role="tab"
                    aria-selected={picked.name === s.name}
                    data-entered={s.entered ? "1" : "0"}
                    className={`atlas-interior-step${picked.name === s.name ? " picked" : ""}${s.entered ? " walked" : ""}`}
                    onClick={() => setPickedSite(s.name)}
                    title={s.intro || s.purpose || s.name}
                  >
                    <i>{s.tierLabel}</i>
                    <b>{s.name}</b>
                    <em>{s.entered ? `已踏入 · ${s.visits}` : s.gate ? "有门槛" : "未至"}</em>
                  </button>
                ))}
              </div>
              <div className="atlas-interior-detail">
                <p>
                  {picked.intro || picked.purpose || "这一层的具体样子，要亲自走一趟才知道。"}
                  {picked.purpose ? <span>可做：{picked.purpose}</span> : null}
                  {picked.gate ? <span>门槛：{picked.gate}</span> : null}
                </p>
                <button
                  type="button"
                  data-enter-site={picked.name}
                  disabled={entering || busy || gotoBusy}
                  onClick={() => void enterSite(sel.name, picked.name)}
                  title="走进这一处，现场在游历里展开"
                >
                  {entering ? "进门中…" : `进入 · ${picked.name}`}
                </button>
              </div>
            </div>
          );
        })()}

        {/* ── 底栏 ── */}
        {sel && <div className="atlas-route" aria-live="polite">
          <div>
            {isHere(sel.name) ? <b>身在 {sel.name}</b> : selIsContainer ?
              <b>{sel.name} · 展开查看内部地点</b> :
              <><b>{onRoad ? "途中" : current || "此地"}</b>{stops.map(stop => <span key={stop}> → {stop}</span>)} → <b>{sel.name}</b>
                {eta && <span>　{remaining} 程 · 最早 {describeClock(eta.earliest)}</span>}
              </>}
          </div>
          {continuing && journey?.interruption && <div className="atlas-route-orders">
            {(journey.interruption.includes("通报") ? ["请人通报", "说明来意", "请熟人引见"] : ["问清情况", "另寻绕路", "等候时机"]).map(text =>
              <button type="button" key={text} onClick={() => setHint(text)}>{text}</button>
            )}
          </div>}
          {selectedPins.length > 0 && <div className="atlas-route-orders">{selectedPins.map(pin =>
            <button key={pin.id} onClick={() => showRoute(pin.name)}>
              {pin.title}{pin.name !== sel.name ? " · " + pin.name + " ›" : ""}
              {pin.until != null && <small> 最迟 {formatCalendarDay(pin.until)}</small>}
            </button>
          )}</div>}
          {!!eta?.late.length && <strong>按此行程可能误期 · {eta.late.map(pin => pin.title).join("、")}</strong>}
        </div>}
        <footer
          className="atlas-actions flex shrink-0 items-center gap-3 border-t px-5"
          style={{
            minHeight: 54,
            borderColor: "rgba(126,104,72,.25)",
            background: "linear-gradient(to top, rgba(242,234,217,.99), rgba(242,234,217,.92))",
          }}
        >
          {current && !journey && <SectLand sessionId={sessionId} place={current} round={round} disabled={busy || gotoBusy}/>}
          {sel && selId ? (
            <>
              <div className="flex min-w-0 flex-col leading-tight">
                <span className="text-[9px] tracking-[0.18em]" style={{ color: "#7C7161" }}>
                  当前所在
                </span>
                <span className="max-w-[9.5em] truncate text-[13.5px] font-semibold" style={{ color: "#1F1B15" }}>
                  {current || "—"}
                </span>
              </div>
              <span style={{ color: "#9B3A2C", fontSize: 15 }}>➜</span>
              <div className="flex min-w-0 flex-col leading-tight">
                <span className="text-[9px] tracking-[0.18em]" style={{ color: "#7C7161" }}>
                  {selIsContainer ? `${sel.tierLabel}（先进入选具体地点）` : sel.distance?.phrase || "目的地"}
                </span>
                <span className="max-w-[10.5em] truncate text-[13.5px] font-semibold" style={{ color: "#1F1B15" }}>
                  {sel.name}
                </span>
              </div>
              {!selIsContainer ? (
                <input
                  value={hint}
                  onChange={(e) => setHint(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      triggerGoto();
                    }
                  }}
                  placeholder={continuing && journey?.interruption ? "先写应对，例如请人通报或绕路" : "可补充行程安排"}
                  aria-label="行程安排"
                  className="min-w-0 flex-1 border px-3 py-1.5 font-serif text-[12.5px] outline-none"
                  style={{ borderColor: "rgba(126,104,72,.35)", background: "rgba(251,245,232,.75)", color: "#1F1B15" }}
                />
              ) : (
                <div className="min-w-0 flex-1 font-serif text-[12px]" style={{ color: "#7C7161" }}>
                  这是一片{sel.tierLabel}，内含 {sel.children.length} 处——请先点「进入」挑具体去处，避免直接落在大范围上。
                </div>
              )}
              <div className="flex shrink-0 gap-2">
                {selIsContainer ? (
                  <button
                    onClick={() => enter(selId!)}
                    className="px-3.5 py-1.5 text-[13px] tracking-wide"
                    style={{ border: "1px solid rgba(155,58,44,.55)", background: "rgba(155,58,44,.08)", color: "#9B3A2C" }}
                    title="进入这一层挑选具体地点"
                  >
                    进入看内部 ›
                  </button>
                ) : (
                  <button
                    onClick={triggerGoto}
                    data-travel-confirm
                    disabled={busy || gotoBusy || isHere(selId!)}
                    className="px-3.5 py-1.5 text-[13px] tracking-wide disabled:opacity-50"
                    style={{ border: "1px solid rgba(155,58,44,.5)", background: "rgba(155,58,44,.06)", color: "#9B3A2C" }}
                    title="显式携带目的地发一趟正文判定——到不到由世界回合演算判"
                  >
                    {gotoBusy ? "前往中…" : isHere(selId!) ? "就在脚下" : continuing ? "继续赶路" : returning ? "原路折返" : journey ? "改道前往" : "前往"}
                  </button>
                )}
                {!selIsContainer && sel.children.length > 0 && (
                  <button
                    onClick={() => enter(selId!)}
                    className="px-3 py-1.5 text-[13px]"
                    style={{ border: "1px solid rgba(126,104,72,.4)", color: "#4A4238" }}
                    title="换角度看这一层（不动人）"
                  >
                    进入
                  </button>
                )}
                {data?.imageOn !== false && (
                  <button
                    onClick={() => void genImage(selId!, nodeRoll(selId!))}
                    disabled={busy}
                    className="px-3 py-1.5 text-[13px]"
                    style={{ border: "1px solid rgba(126,104,72,.4)", color: "#4A4238" }}
                    title="画这处地方的场景图（走设置里的生图后端）"
                  >
                    {busy ? "画着…" : sel.avatarVersion > 0 ? "重画" : "画一张图"}
                  </button>
                )}
                <button
                  onClick={clearSel}
                  className="px-2.5 py-1.5 text-[13px]"
                  style={{ border: "1px solid rgba(126,104,72,.4)", color: "#7C7161" }}
                >
                  取消
                </button>
              </div>
            </>
          ) : (
            <div className="flex w-full flex-wrap items-center gap-x-4 font-serif text-[12.5px]" style={{ color: "#7C7161" }}>
              <span>选地点看路线，点「前往」才动身。</span>
              {selId === null && focusId && (
                <span>
                  点空白处回上一层 · <kbd style={kbdStyle}>Esc</kbd> 逐级退
                </span>
              )}
              {!focusId && (
                <span>
                  点右上角数字进入下一层 · <kbd style={kbdStyle}>Esc</kbd> 收起地图
                </span>
              )}
            </div>
          )}
        </footer>

        {/* toast */}
        {msg && (
          <div
            className="pointer-events-none fixed left-1/2 z-[90] -translate-x-1/2 px-4 py-2 text-[12.5px] tracking-wide"
            style={{ bottom: 60, background: "#1F1B15", color: "#F6EFE1", opacity: 0.94 }}
          >
            {msg}
          </div>
        )}
      </div>
    </div>
  );
}

/** 重画的变体序号：同一提示词换构图 */
function nodeRoll(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i += 1) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h + Date.now()) % 6;
}

const kbdStyle: React.CSSProperties = {
  fontFamily: "ui-monospace, Menlo, Consolas, monospace",
  fontSize: 10.5,
  border: "1px solid rgba(126,104,72,.35)",
  padding: "1px 5px",
  background: "rgba(251,245,232,.7)",
  margin: "0 2px",
};
