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

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MAP_W,
  MAP_H,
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
  distance?: { steps: number; far: boolean; phrase: string };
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
}: Props) {
  const [data, setData] = useState<MapData | null>(null);
  const [loadState, setLoadState] = useState<"idle" | "loading" | "error">("idle");
  const [loadErr, setLoadErr] = useState("");
  const [focusId, setFocusId] = useState(""); // ""＝世界根层
  const [lodDepth, setLodDepth] = useState(1);
  const [selId, setSelId] = useState<string | null>(null);
  const [hint, setHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [enrichBusy, setEnrichBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [pages, setPages] = useState<Record<string, number>>({});
  const [stageSize, setStageSize] = useState({ w: 1600, h: 800 });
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
    setLoadState("loading");
    setLoadErr("");
    try {
      const r = await fetch(`/api/game/map?sessionId=${encodeURIComponent(sessionId)}`);
      const d = await r.json().catch(() => null);
      if (!r.ok || !d?.ok) {
        setLoadState("error");
        setLoadErr(String(d?.error || `地图加载失败（${r.status}）`));
        return;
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
      });
      setLoadState("idle");
    } catch (e: any) {
      setLoadState("error");
      setLoadErr(e?.message || "网络异常，地图没能铺开");
    }
  }, [sessionId]);

  useEffect(() => {
    if (open) void load();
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

  if (!open) return null;

  const sel = selId ? data?.nodes[selId] : null;
  const current = currentPlace || data?.current || "";
  const isHere = (name: string) => !!current && name === current;
  const focusNode = focusId ? data?.nodes[focusId] : null;
  const backdropImg = focusNode && focusNode.avatarVersion > 0 ? focusNode.avatarVersion : 0;
  const selIsContainer = !!sel && !!sel.isContainer && sel.children.length > 0;
  const triggerGoto = () => {
    if (!sel || !selId || selIsContainer || isHere(selId) || busy || gotoBusy) return;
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
      style={{ background: "rgba(231, 220, 196, 0.94)", backdropFilter: "blur(2px)" }}
      role="dialog"
      aria-label="世界嵌套地图"
      data-map-open="1"
    >
      <div
        className="flex min-h-0 flex-col"
        style={{
          width: "min(96vw, 900px)",
          height: "min(92vh, 700px)",
          margin: "auto",
          background: "#F2EAD9",
          border: "1px solid rgba(126,104,72,.42)",
          boxShadow: "0 18px 60px rgba(60,45,25,.24)",
        }}
      >
        {/* ── 顶栏：面包屑（精简不重复书名） + 所在 + 可选整理 + 独立页 + 关闭 ── */}
        <header className="flex shrink-0 flex-col border-b" style={{ borderColor: "rgba(126,104,72,.3)", background: "rgba(242,234,217,.97)" }}>
          <div className="flex items-center gap-2.5 px-5" style={{ height: 48 }}>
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
                身在 <b style={{ color: "#9B3A2C" }}>{current}</b>
              </span>
            )}
            {typeof data?.loadMs === "number" && (
              <span className="shrink-0 text-[10px]" style={{ color: "#8C7F6D" }} title="本次地图接口加载耗时">
                {data.loadMs}ms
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
          className="relative min-h-0 flex-1 overflow-hidden"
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

          <div ref={fitElRef} style={{ position: "absolute", left: 0, top: 0, transformOrigin: "0 0" }}>
            <div
              ref={worldRef}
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
                  {backdropImg > 0 && (
                    <>
                      <img
                        className="nvmap-bimg"
                        src={`/api/game/places/image?sessionId=${encodeURIComponent(sessionId)}&place=${encodeURIComponent(focusId)}&v=${backdropImg}`}
                        alt=""
                        draggable={false}
                        onError={(e) => {
                          const img = e.currentTarget;
                          img.style.display = "none";
                          const mask = img.nextElementSibling as HTMLElement | null;
                          if (mask) mask.style.display = "none";
                        }}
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
                const hasImage = node.avatarVersion > 0 && t.w >= 150 && t.h >= 90;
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
                        src={`/api/game/places/image?sessionId=${encodeURIComponent(sessionId)}&place=${encodeURIComponent(t.name)}&v=${node.avatarVersion}`}
                        alt=""
                        draggable={false}
                        onError={(e) => {
                          const img = e.currentTarget;
                          img.style.display = "none";
                          const mask = img.nextElementSibling as HTMLElement | null;
                          if (mask) mask.style.display = "none";
                        }}
                      />
                    )}
                    {hasImage && <span className="nvmap-mask" />}
                    {!hasImage && (
                      <span className="nvmap-glyph" style={{ fontSize: glyphSize }}>
                        {glyphChar}
                      </span>
                    )}
                    <span className="nvmap-meta" style={{ position: "absolute", left: 10, top: 8 }}>
                      {node.tierLabel}
                      {node.visits > 0 ? " · 熟路" : ""}
                    </span>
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
                            {k}
                          </span>
                        ))}
                      </span>
                    )}
                    <span className="nvmap-name">{t.name}</span>
                    {(node.brief || node.note) && !t.kids?.length && (
                      <span className="nvmap-note">{node.brief || node.note}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* ── 底栏 ── */}
        <footer
          className="flex shrink-0 items-center gap-3 border-t px-5"
          style={{
            minHeight: 54,
            borderColor: "rgba(126,104,72,.25)",
            background: "linear-gradient(to top, rgba(242,234,217,.99), rgba(242,234,217,.92))",
          }}
        >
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
                  placeholder="怎么去、去干啥——可不填，不影响前往判定"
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
                    disabled={busy || gotoBusy || isHere(selId!)}
                    className="px-3.5 py-1.5 text-[13px] tracking-wide disabled:opacity-50"
                    style={{ border: "1px solid rgba(155,58,44,.5)", background: "rgba(155,58,44,.06)", color: "#9B3A2C" }}
                    title="显式携带目的地发一趟正文判定——到不到由世界回合演算判"
                  >
                    {gotoBusy ? "前往中…" : isHere(selId!) ? "就在脚下" : "前往"}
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
              <span>点一块选定（顺势滑向中心）→ 底栏「前往」走正文判定</span>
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
