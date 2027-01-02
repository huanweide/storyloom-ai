"use client";

/**
 * BackstageDrawer 承载独立的幕后场景。只在玩家打开后读取，收起即停止轮询。
 * 旧浮栏模式保留联系人和传音记录浏览，嵌入模式仅呈现场景与已知联系人入口。
 *
 * 约束：
 *   · 固定吸附在页面右侧（宽 248px；<1180px 收窄；<900px 变成底部小条/底部面板）
 *   · z-index 45：低于所有抽屉（.zm-drawer 60 / 互动抽屉 70），抽屉打开时它让位
 *   · 样式写在组件内 `<style>`，前缀 .wf-；纸面一律实色（不用半透明水洗色）
 *   · 内层标题栏用 <div>，绝不用 <header>（会被全站深色 header 规则染黑）
 */
import { useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/ui/icons";
import {
  DEFAULT_OFFSCREEN_CONFIG,
  normalizeOffscreenConfig,
  type OffscreenConfig,
  type OffscreenFocus,
  type OffscreenScene,
} from "@/core/game/offscreen-scene";

export interface FeedItem {
  id: string;
  at: number;
  round?: number;
  kind: "transmission" | "npc-transmission" | "trade" | "event";
  from: string;
  to?: string;
  group?: boolean;
  preview: string;
  transcript: { from: string; text: string; at?: number }[];
  unread?: boolean;
}

export interface ContactCard {
  name: string;
  gender?: string;
  relation?: string;
  note?: string;
  places?: string[];
  isNew?: boolean;
  contacts?: string[];
}

interface Props {
  sagaId: string;
  sessionId: string | null;
  refreshKey?: number;
  onOpenChat?: (name: string) => void;
  className?: string;
  /** v3.34.0：别的大抽屉（此身/世情/互动/传音/群像…）开着时，给它们让位——不压、不叠、不混排 */
  hidden?: boolean;
  /** 独立幕后抽屉内占满空间，不改旧浮栏的折叠偏好。 */
  embedded?: boolean;
  onClose?: () => void;
}

const OPEN_KEY = "novel-smith:world-feed-open";
const POLL_MS = 60_000;

/** v3.34.0 分类看：全部 / 传音（对主角）/ 他传（旁人之间）/ 交易 / 世事 */
const KIND_FILTERS: { key: "all" | FeedItem["kind"]; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "transmission", label: "传音" },
  { key: "npc-transmission", label: "他传" },
  { key: "trade", label: "交易" },
  { key: "event", label: "世情" },
];

const KIND_TAG: Record<FeedItem["kind"], string> = {
  transmission: "传音",
  "npc-transmission": "他传",
  trade: "交易",
  event: "世情",
};

function headlineOf(it: FeedItem): string {
  const from = it.from || "某人";
  const to = it.to || "？";
  if (it.kind === "trade") return `${from} ↔ ${to} 交易`;
  if (it.kind === "event") return it.to ? `${from} → ${it.to} · 世情` : `${from} · 世情`;
  if (it.group) return `${from} → 群「${to}」传音了`;
  return `${from} → ${to} 传音了`;
}

function firstChar(name: string): string {
  return Array.from((name || "").trim())[0] || "？";
}

function toItems(raw: unknown): FeedItem[] {
  if (!Array.isArray(raw)) return [];
  const out: FeedItem[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const id = String(o.id ?? "").trim();
    const from = String(o.from ?? "").trim();
    const preview = String(o.preview ?? "").trim();
    if (!id || !from) continue;
    const k = String(o.kind ?? "");
    const kind: FeedItem["kind"] =
      k === "npc-transmission" || k === "trade" || k === "event" ? k : "transmission";
    const transcript: FeedItem["transcript"] = Array.isArray(o.transcript)
      ? (o.transcript as unknown[])
          .map((m) => {
            const mm = (m && typeof m === "object" ? m : {}) as Record<string, unknown>;
            return {
              from: String(mm.from ?? "").trim() || "？",
              text: String(mm.text ?? ""),
              ...(typeof mm.at === "number" ? { at: mm.at } : {}),
            };
          })
          .filter((m) => !!m.text)
      : [];
    out.push({
      id,
      at: typeof o.at === "number" ? o.at : 0,
      kind,
      from,
      ...(typeof o.to === "string" && o.to ? { to: o.to } : {}),
      ...(o.group === true ? { group: true } : {}),
      preview,
      transcript,
      ...(o.unread === true ? { unread: true } : {}),
      ...(typeof o.round === "number" ? { round: o.round } : {}),
    });
  }
  return out;
}

function toContacts(raw: unknown): ContactCard[] {
  if (!Array.isArray(raw)) return [];
  const out: ContactCard[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const name = String(o.name ?? "").trim();
    if (!name) continue;
    out.push({
      name,
      ...(typeof o.gender === "string" && o.gender.trim() ? { gender: o.gender.trim() } : {}),
      ...(typeof o.relation === "string" && o.relation.trim() ? { relation: o.relation.trim() } : {}),
      ...(typeof o.note === "string" && o.note.trim() ? { note: o.note.trim() } : {}),
      ...(Array.isArray(o.places) ? { places: o.places.map((p) => String(p)).filter(Boolean) } : {}),
      ...(o.isNew === true ? { isNew: true } : {}),
      ...(Array.isArray(o.contacts)
        ? { contacts: o.contacts.map((c) => String(c)).filter(Boolean) }
        : {}),
    });
  }
  return out;
}

function Transcript({ item }: { item: FeedItem }) {
  const lines: { from: string; text: string }[] =
    item.transcript && item.transcript.length
      ? item.transcript
      : [{ from: item.from, text: item.preview }];
  return (
    <div className="wf-transcript" data-transcript={item.id}>
      {lines.map((m, i) => (
        <div className="wf-bubble-row" key={i}>
          <span className="wf-bubble-from">{m.from}</span>
          <span className="wf-bubble">{m.text}</span>
        </div>
      ))}
    </div>
  );
}

export function BackstageDrawer({ onClose, ...props }: Pick<Props, "sagaId" | "sessionId" | "refreshKey" | "onOpenChat"> & { onClose: () => void }) {
  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (document.querySelector('[role="alertdialog"]')) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [onClose]);

  return (
    <div className="zc-mask" onClick={onClose}>
      <div className="zc-panel" role="dialog" aria-modal="true" aria-label="幕后" onClick={(e) => e.stopPropagation()}>
        <WorldFeed {...props} embedded onClose={onClose} />
      </div>
    </div>
  );
}

export function WorldFeed({ sagaId, sessionId, refreshKey, onOpenChat, className, hidden, embedded, onClose }: Props) {
  const [open, setOpen] = useState(true);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [contacts, setContacts] = useState<ContactCard[]>([]);
  const [scenes, setScenes] = useState<OffscreenScene[]>([]);
  const [config, setConfig] = useState<OffscreenConfig>({ ...DEFAULT_OFFSCREEN_CONFIG });
  const [showSettings, setShowSettings] = useState(false);
  const [manualFocus, setManualFocus] = useState<"self" | "world">("self");
  const [manualHint, setManualHint] = useState("");
  const [continuingId, setContinuingId] = useState<string | null>(null);
  const [expandedSceneId, setExpandedSceneId] = useState<string | null>(null);
  const [peeking, setPeeking] = useState(false);
  const [peekError, setPeekError] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "ok" | "failed">("idle");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [activeContact, setActiveContact] = useState<string | null>(null);
  /** v3.37.0：「查看完整传音」在本栏内翻开一整页（不再交给只认玩家会话的聊天窗——看一眼 NPC 之间的传音就白点了） */
  const [fullContact, setFullContact] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<"all" | FeedItem["kind"]>("all");

  // 默认展开；只有 localStorage 明确记了 "0" 才收成胶囊
  useEffect(() => {
    if (embedded) { setOpen(true); return; }
    try {
      if (window.localStorage.getItem(OPEN_KEY) === "0") setOpen(false);
    } catch {
      /* 隐私模式等拿不到 localStorage —— 保持默认展开 */
    }
  }, [embedded]);

  const changeOpen = (next: boolean) => {
    setOpen(next);
    try {
      window.localStorage.setItem(OPEN_KEY, next ? "1" : "0");
    } catch {
      /* 记不住就算了，不影响这次展开/收起 */
    }
  };

  useEffect(() => {
    if (!sagaId || !sessionId) {
      setItems([]);
      setContacts([]);
      setState("idle");
      return;
    }
    let alive = true;
    const url = `/api/game/world/feed?sagaId=${encodeURIComponent(sagaId)}&sessionId=${encodeURIComponent(sessionId)}`;
    const load = async () => {
      try {
        const res = await fetch(url, { cache: "no-store" });
        const json = (await res.json()) as { ok?: boolean; items?: unknown; contacts?: unknown; scenes?: unknown; config?: unknown };
        if (!alive) return;
        if (json && json.ok && Array.isArray(json.items)) {
          setItems(toItems(json.items));
          setContacts(toContacts(json.contacts));
          const sc = Array.isArray(json.scenes) ? (json.scenes as OffscreenScene[]) : [];
          setScenes(sc);
          if (json.config) setConfig(normalizeOffscreenConfig(json.config));
          setExpandedSceneId((cur) => cur && sc.some((s) => s.id === cur) ? cur : (sc[0]?.id ?? null));
          setState("ok");
        } else {
          setItems([]);
          setContacts([]);
          setScenes([]);
          setState("failed");
        }
      } catch {
        if (!alive) return;
        setItems([]);
        setContacts([]);
        setState("failed");
      }
    };
    setState("loading");
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [sagaId, sessionId, refreshKey]);

  const active = useMemo(
    () => (activeContact ? contacts.find((c) => c.name === activeContact) ?? null : null),
    [contacts, activeContact]
  );
  const activeLog = useMemo(
    () => (active ? items.filter((it) => it.from === active.name || it.to === active.name) : []),
    [items, active]
  );
  const fullActive = useMemo(
    () => (fullContact ? contacts.find((c) => c.name === fullContact) ?? null : null),
    [contacts, fullContact]
  );
  const fullLog = useMemo(
    () => (fullActive ? items.filter((it) => it.from === fullActive.name || it.to === fullActive.name) : []),
    [items, fullActive]
  );
  const visibleItems = useMemo(
    () => (kindFilter === "all" ? items : items.filter((it) => it.kind === kindFilter)),
    [items, kindFilter]
  );
  const countOf = (key: "all" | FeedItem["kind"]) =>
    key === "all" ? items.length : items.filter((it) => it.kind === key).length;

  const toggle = (key: string) => setExpanded((cur) => (cur === key ? null : key));

  const saveConfig = async (patch: Partial<OffscreenConfig>) => {
    if (!sagaId || !sessionId) return;
    const optimistic = normalizeOffscreenConfig({ ...config, ...patch });
    setConfig(optimistic);
    try {
      const res = await fetch("/api/game/world/feed", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sagaId, sessionId, config: patch }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; config?: unknown };
      if (res.ok && json.ok && json.config) setConfig(normalizeOffscreenConfig(json.config));
    } catch {
      // 静默回退留给下次刷新
    }
  };

  const peekNextScene = async (opts?: { continueSceneId?: string }) => {
    if (!sagaId || !sessionId || peeking || continuingId) return;
    const isContinue = !!opts?.continueSceneId;
    if (isContinue) setContinuingId(opts!.continueSceneId!);
    else setPeeking(true);
    setPeekError("");
    try {
      const res = await fetch("/api/game/world/feed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sagaId,
          sessionId,
          focus: manualFocus,
          ...(manualHint.trim() ? { hint: manualHint.trim() } : {}),
          ...(isContinue ? { continueSceneId: opts!.continueSceneId } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        scene?: OffscreenScene;
        scenes?: OffscreenScene[];
      };
      if (!res.ok || !json.ok || !json.scene) {
        setPeekError(json.error || "此刻四下无声");
        return;
      }
      const nextList = Array.isArray(json.scenes) ? json.scenes : [json.scene, ...scenes];
      setScenes(nextList);
      setExpandedSceneId(json.scene.id);
      if (!isContinue) setManualHint("");
      setState("ok");
    } catch {
      setPeekError("没能窥到动静，请稍后再试");
    } finally {
      if (isContinue) setContinuingId(null);
      else setPeeking(false);
    }
  };

  const isOpen = embedded || open;
  const rootClass = ["wf-rail", isOpen ? "is-open" : "is-closed", embedded ? "wf-embedded" : "", className || ""].filter(Boolean).join(" ");
  // 别的大抽屉开着时整栏让位（钩子都已在上面调过）
  if (hidden && !embedded) return null;

  if (embedded) {
    const freqLabel = config.enabled ? "仅大事" : "自动关";
    const focusLabel = (f?: OffscreenFocus) =>
      f === "self" ? "涉己" : f === "world" ? "江湖" : "智能";

    return (
      <div className={rootClass} data-open="1" data-embedded="1" data-testid="backstage-panel">
        <style>{WF_CSS}</style>
        <div className="wf-panel" role="region" aria-label="幕后">
          <div className="wf-head">
            <div className="wf-head-main">
              <span className="wf-seal" aria-hidden>
                <Icon name="ear" size={18} />
              </span>
              <div className="wf-head-text">
                <div className="wf-title">幕后</div>
                <div className="wf-sub">{scenes.length > 0 ? `${scenes.length} 幕 · ${freqLabel}` : freqLabel}</div>
              </div>
            </div>
            <button
              type="button"
              className={`wf-cfg-btn${showSettings ? " is-on" : ""}`}
              onClick={() => setShowSettings((v) => !v)}
              data-testid="backstage-settings-btn"
              aria-expanded={showSettings}
              title="自动开关与倾向"
            >
              <Icon name="sliders" size={13} />
              <span>{freqLabel}</span>
            </button>
            {onClose && (
              <button type="button" className="zc-x wf-dismiss" aria-label="收起幕后" autoFocus onClick={onClose}>✕</button>
            )}
          </div>

          {showSettings && (
            <div className="wf-cfg-bar" data-testid="backstage-settings-bar">
              <button
                type="button"
                className={`wf-chip-toggle${config.enabled ? " is-on" : ""}`}
                onClick={() => void saveConfig({ enabled: !config.enabled })}
                data-testid="backstage-auto-toggle"
              >
                {config.enabled ? "自动开" : "自动关"}
              </button>
              <span className="wf-cfg-sep" aria-hidden />
              {(["auto", "self", "world"] as OffscreenFocus[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  disabled={!config.enabled}
                  className={`wf-chip-toggle${config.autoFocus === f ? " is-on" : ""}`}
                  onClick={() => void saveConfig({ autoFocus: f })}
                >
                  {focusLabel(f)}
                </button>
              ))}
            </div>
          )}

          <div className="wf-guide-bar">
            <div className="wf-focus-switch" role="group" aria-label="窥听倾向">
              <button
                type="button"
                className={`wf-focus-btn${manualFocus === "self" ? " is-on" : ""}`}
                onClick={() => setManualFocus("self")}
                data-testid="backstage-focus-self"
              >
                涉己
              </button>
              <button
                type="button"
                className={`wf-focus-btn${manualFocus === "world" ? " is-on" : ""}`}
                onClick={() => setManualFocus("world")}
                data-testid="backstage-focus-world"
              >
                江湖
              </button>
            </div>
            <input
              type="text"
              className="wf-hint-input"
              value={manualHint}
              maxLength={120}
              onChange={(e) => setManualHint(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !peeking && !continuingId) void peekNextScene();
              }}
              placeholder={manualFocus === "self" ? "引子（选填） · 她关了门，怎么说我？" : "引子（选填） · 酒楼打烊后，谁在偷吃？"}
              data-testid="backstage-hint-input"
            />
            <button
              type="button"
              className="wf-peek-btn is-primary"
              onClick={() => void peekNextScene()}
              disabled={peeking || !!continuingId || !sessionId}
              data-testid="backstage-peek-btn"
            >
              <Icon name={peeking ? "loader" : "ear"} size={13} className={peeking ? "animate-spin" : ""} />
              <span>{peeking ? "倾听中…" : "再窥一幕"}</span>
            </button>
          </div>

          <div className="wf-body custom-scrollbar">
            {peekError && (
              <div className="wf-peek-err" role="status">{peekError}</div>
            )}
            {scenes.length === 0 ? (
              <div className="wf-backstage-empty" data-testid="backstage-empty">
                <div className="wf-backstage-ear" aria-hidden>
                  <Icon name="ear" size={26} />
                </div>
                <p>此刻四下无声。</p>
                <button
                  type="button"
                  className="wf-peek-btn is-primary"
                  onClick={() => void peekNextScene()}
                  disabled={peeking || !sessionId}
                >
                  {peeking ? "倾听中…" : "侧耳一听"}
                </button>
              </div>
            ) : (
              <div className="wf-scene-list" data-testid="backstage-scene-list">
                {scenes.map((sc, idx) => {
                  const isExp = expandedSceneId === sc.id;
                  const seqNo = sc.seq || (scenes.length - idx);
                  const isCont = continuingId === sc.id;
                  const reachable = isExp && onOpenChat
                    ? [...new Set(sc.cast)].filter((name) => contacts.some((c) => c.name === name))
                    : [];
                  return (
                    <article
                      key={sc.id}
                      className={`wf-scene-card${isExp ? " is-open" : ""}`}
                      data-scene-id={sc.id}
                      data-scene-seq={seqNo}
                    >
                      <button
                        type="button"
                        className="wf-scene-head"
                        aria-expanded={isExp}
                        onClick={() => setExpandedSceneId((cur) => (cur === sc.id ? null : sc.id))}
                      >
                        <div className="wf-scene-top">
                          <span className="wf-scene-seq">{seqNo}</span>
                          <span className="wf-scene-medium">{sc.medium}</span>
                          {sc.focus && sc.focus !== "auto" && (
                            <span className={`wf-scene-focus wf-focus-${sc.focus}`}>
                              {focusLabel(sc.focus)}
                            </span>
                          )}
                          <span className="wf-scene-title">{sc.title}</span>
                          <span className="wf-scene-round">第 {sc.round} 轮</span>
                        </div>
                        <div className="wf-scene-meta">
                          <span>{sc.cast.join(" · ")}</span>
                          {sc.place && <span>· {sc.place}</span>}
                        </div>
                        {sc.hook && <div className="wf-scene-hook">风声：{sc.hook}</div>}
                        {!isExp && <div className="wf-scene-outcome-mini">落定 · {sc.outcome}</div>}
                      </button>
                      {isExp && (
                        <div className="wf-scene-body">
                          {sc.hint && (
                            <div className="wf-scene-hint-tag">引子：{sc.hint}</div>
                          )}
                          {sc.body ? (
                            <div className="wf-prose" data-testid={`scene-prose-${seqNo}`}>
                              {sc.body.split(/\n+/).filter(Boolean).map((para, pi) => (
                                <p key={pi}>{para}</p>
                              ))}
                            </div>
                          ) : (
                            <div className="wf-scene-turns">
                              {sc.turns.map((t, ti) => (
                                <div className="wf-scene-turn" key={ti}>
                                  <span className="wf-avatar" aria-hidden>{firstChar(t.speaker)}</span>
                                  <div className="wf-scene-turn-main">
                                    <div className="wf-scene-speaker">
                                      <b>{t.speaker}</b>
                                      {t.action && <span className="wf-scene-action">{t.action}</span>}
                                    </div>
                                    <p className="wf-scene-line">{t.line}</p>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                          {onOpenChat && reachable.length > 0 && (
                            <div className="wf-scene-contact">
                              {reachable.map((name) => (
                                <button key={name} type="button" className="wf-cfg-btn" aria-label={`传音给${name}`} onClick={() => onOpenChat(name)}>
                                  <Icon name="messageCircle" size={13} />{name}
                                </button>
                              ))}
                            </div>
                          )}
                          <div className="wf-scene-foot">
                            <div className="wf-scene-outcome">
                              <span className="wf-scene-outcome-tag">落定</span>
                              <span>{sc.outcome}</span>
                            </div>
                            <button
                              type="button"
                              className="wf-continue-btn"
                              disabled={peeking || !!continuingId}
                              onClick={() => void peekNextScene({ continueSceneId: sc.id })}
                              data-testid="backstage-continue-btn"
                            >
                              {isCont ? "续写中…" : "接着听"}
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={rootClass} data-open={isOpen ? "1" : "0"} data-embedded={embedded ? "1" : undefined}>
      <style>{WF_CSS}</style>

      {!isOpen ? (
        <button
          type="button"
          className="wf-reopen"
          onClick={() => changeOpen(true)}
          title="展开传音 · 世界动静"
          aria-label="展开传音 · 世界动静"
        >
          <span className="wf-reopen-dot" aria-hidden>传</span>
          <span>传音 · 世界动静</span>
          {items.length > 0 && <span className="wf-reopen-n">{items.length}</span>}
        </button>
      ) : (
        <div className="wf-panel" role="region" aria-label="传音 · 世界动静">
          <div className="wf-head">
            <div className="wf-head-main">
              <span className="wf-seal" aria-hidden>传</span>
              <div className="wf-head-text">
                <div className="wf-title">传音 · 世界动静</div>
                <div className="wf-sub">
                  {items.length > 0
                    ? `${items.length} 条变化 · ${contacts.length} 位联系人`
                    : "传音、交易、世间事 · 记在这里"}
                </div>
              </div>
            </div>
            {!embedded && (
              <button
                type="button"
                className="wf-close"
                onClick={() => changeOpen(false)}
                title="收起"
                aria-label="收起传音 · 世界动静"
              >
                ×
              </button>
            )}
          </div>

          <div className="wf-body custom-scrollbar">
            <section className="wf-sec" aria-label="最近变化">
              <div className="wf-sec-head">
                <div className="wf-sec-title">最近变化</div>
                <div className="wf-filters" role="tablist" aria-label="动静分类">
                  {KIND_FILTERS.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      role="tab"
                      aria-selected={kindFilter === f.key}
                      className={`wf-filter${kindFilter === f.key ? " is-on" : ""}`}
                      onClick={() => setKindFilter(f.key)}
                    >
                      {f.label}
                      {countOf(f.key) > 0 && <span className="wf-filter-n">{countOf(f.key)}</span>}
                    </button>
                  ))}
                </div>
              </div>
              {items.length === 0 ? (
                <div className="wf-empty" data-state={state === "failed" ? "failed" : state === "loading" ? "loading" : "empty"}>
                  {state === "failed"
                    ? "传音路还没接通，暂时没有动静。正文照旧，有了变化这里会亮。"
                    : state === "loading"
                      ? "正在听传音…"
                      : "还没有什么动静。正文里的传音、交易、世间事，会记在这里。"}
                </div>
              ) : visibleItems.length === 0 ? (
                <div className="wf-empty">这一类眼下还没有动静。</div>
              ) : (
                <ul className="wf-list">
                  {visibleItems.map((it) => {
                    const isOpen = expanded === it.id;
                    return (
                      <li
                        key={it.id}
                        className={`wf-item${isOpen ? " is-open" : ""}${it.unread ? " is-unread" : ""}`}
                        data-kind={it.kind}
                      >
                        <button
                          type="button"
                          className="wf-item-btn"
                          onClick={() => toggle(it.id)}
                          aria-expanded={isOpen}
                          title={isOpen ? "收起传音记录" : "展开传音记录"}
                        >
                          <span className="wf-item-line">
                            {it.unread && <i className="wf-dot" aria-hidden />}
                            <span className={`wf-kind wf-kind-${it.kind}`}>{KIND_TAG[it.kind]}</span>
                            <span className="wf-headline">{headlineOf(it)}</span>
                          </span>
                          <span className="wf-preview">{it.preview}</span>
                        </button>
                        {isOpen && <Transcript item={it} />}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="wf-sec" aria-label="联系人卡">
              <div className="wf-sec-title">联系人卡</div>
              {contacts.length === 0 ? (
                <div className="wf-empty-sm">还没有联系人。认识的人、传过音的人，会出现在这里。</div>
              ) : (
                <div className="wf-contacts">
                  {contacts.map((c) => {
                    const on = activeContact === c.name;
                    return (
                      <button
                        key={c.name}
                        type="button"
                        className={`wf-contact${on ? " is-on" : ""}`}
                        data-name={c.name}
                        onClick={() => { setFullContact(null); setActiveContact((cur) => (cur === c.name ? null : c.name)); }}
                        aria-pressed={on}
                        title={`看 ${c.name} 的传音记录`}
                      >
                        <span className="wf-c-top">
                          <span className="wf-avatar" aria-hidden>{firstChar(c.name)}</span>
                          <span className="wf-cname">{c.name}</span>
                          {c.isNew && <span className="wf-new">新</span>}
                          {c.gender && <span className="wf-gender">{c.gender}</span>}
                        </span>
                        {(c.relation || c.note) && (
                          <span className="wf-crel">{c.relation || c.note}</span>
                        )}
                        {c.relation && c.note && <span className="wf-cnote">{c.note}</span>}
                      </button>
                    );
                  })}
                </div>
              )}

              {active && (
                <div className="wf-cdetail" data-contact={active.name}>
                  <div className="wf-cd-head">
                    <span className="wf-cd-name">{active.name}</span>
                    <button
                      type="button"
                      className="wf-cd-open"
                      onClick={() => setFullContact(active.name)}
                      title={`查看 ${active.name} 的完整传音记录`}
                    >
                      查看完整传音
                    </button>
                  </div>
                  {(active.relation || active.note || (active.places && active.places.length > 0)) && (
                    <div className="wf-cd-meta">
                      {[active.relation, active.note, active.places && active.places.length ? `所在：${active.places.join("、")}` : ""]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  )}
                  {active.contacts && active.contacts.length > 0 && (
                    <div className="wf-cd-cc">
                      <span className="wf-cd-cc-label">TA 的联系人</span>
                      {active.contacts.map((n) => (
                        <span className="wf-cd-chip" key={n}>{n}</span>
                      ))}
                    </div>
                  )}
                  {activeLog.length === 0 ? (
                    <div className="wf-empty-sm">还没有 {active.name} 的传音记录。</div>
                  ) : (
                    <ul className="wf-clog">
                      {activeLog.map((it) => {
                        const key = "d:" + it.id;
                        const on = expanded === key;
                        return (
                          <li key={it.id} className={`wf-item${on ? " is-open" : ""}`}>
                            <button
                              type="button"
                              className="wf-cl-item"
                              onClick={() => toggle(key)}
                              aria-expanded={on}
                            >
                              <span className="wf-cl-head">{headlineOf(it)}</span>
                              <span className="wf-preview">{it.preview}</span>
                            </button>
                            {on && <Transcript item={it} />}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </section>
          </div>
          {fullActive && (
            <div className="wf-full" data-contact={fullActive.name} role="dialog" aria-label={`${fullActive.name} 的完整传音`}>
              <div className="wf-full-h">
                <div className="wf-full-title">
                  <span className="wf-seal" aria-hidden>音</span>
                  <div>
                    <b>{fullActive.name} · 完整传音</b>
                    <span>{fullLog.length > 0 ? `共 ${fullLog.length} 段往来与事宜` : "还没有传音记录"}</span>
                  </div>
                </div>
                <button type="button" className="wf-close" onClick={() => setFullContact(null)} title="返回传音栏" aria-label="关闭完整传音">×</button>
              </div>
              <div className="wf-full-body custom-scrollbar">
                {(fullActive.relation || fullActive.note || (fullActive.places && fullActive.places.length > 0)) && (
                  <div className="wf-cd-meta">
                    {[fullActive.relation, fullActive.note, fullActive.places && fullActive.places.length ? `所在：${fullActive.places.join("、")}` : ""]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                )}
                {fullActive.contacts && fullActive.contacts.length > 0 && (
                  <div className="wf-cd-cc">
                    <span className="wf-cd-cc-label">TA 的联系人</span>
                    {fullActive.contacts.map((n) => (<span className="wf-cd-chip" key={n}>{n}</span>))}
                  </div>
                )}
                {fullLog.length === 0 ? (
                  <div className="wf-empty-sm">还没有 {fullActive.name} 的传音记录。</div>
                ) : (
                  <div className="wf-full-list">
                    {fullLog.map((it) => (
                      <article className="wf-full-item" key={"full_" + it.id} data-kind={it.kind}>
                        <div className="wf-full-item-h">
                          <span className={`wf-kind wf-kind-${it.kind}`}>{KIND_TAG[it.kind]}</span>
                          <span className="wf-cl-head">{headlineOf(it)}</span>
                        </div>
                        <Transcript item={it} />
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── 样式：全部内联注入，前缀 .wf-；宣纸实色 + 墨字 + 朱红；不碰 globals.css ── */
const WF_CSS = `
/* v3.34.0 右侧整栏重做：停靠右侧（与 .zm-drawer.right 同槽：right 走 --zm-drawer-offset，窄屏归零），
   顶到顶、底到底；打开时由右侧轻轻放大推入（zoom），不再浮在正文/此身上面 */
.wf-rail{position:fixed;top:0;bottom:0;right:var(--zm-drawer-offset,56px);z-index:58;width:420px;max-width:calc(100vw - var(--zm-drawer-left,66px));color:#2b241c;font-family:"Noto Serif SC","Songti SC","STSong","SimSun",serif;text-align:left;line-height:1.5}
.wf-rail *{box-sizing:border-box}
.wf-rail.is-closed{top:86px;bottom:auto;right:66px;width:auto;max-width:calc(100vw - 20px);z-index:46}
.wf-panel{position:relative;display:flex;flex-direction:column;height:100%;background-color:#FBF6EA;background-image:linear-gradient(180deg,rgba(155,58,44,.07),rgba(155,58,44,0) 140px);border-left:1px solid rgba(120,84,44,.3);box-shadow:-30px 0 70px -36px rgba(40,30,15,.55);overflow:hidden;isolation:isolate;transform-origin:right center;animation:wf-zoom-in .36s cubic-bezier(.22,1,.36,1) both}
@keyframes wf-zoom-in{from{opacity:0;transform:scale(.955) translateX(20px)}to{opacity:1;transform:none}}
@keyframes wf-item-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.wf-panel,.wf-item{animation:none}}
.wf-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:20px 18px 14px 20px;border-bottom:1px solid rgba(155,58,44,.18);flex:0 0 auto}
.wf-head-main{display:flex;align-items:center;gap:12px;min-width:0}
.wf-head-text{min-width:0}
.wf-seal{display:inline-flex;flex:0 0 auto;width:38px;height:38px;align-items:center;justify-content:center;border-radius:8px;background-color:#9B3A2C;color:#FBF6EA;font-size:19px;font-weight:700;line-height:1;box-shadow:0 4px 12px -4px rgba(155,58,44,.5)}
.wf-title{font-size:19px;font-weight:700;letter-spacing:.04em;color:#2b241c;line-height:1.3;white-space:nowrap}
.wf-sub{margin-top:3px;font-size:11.5px;letter-spacing:.02em;color:#7c6b56;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wf-close{flex:0 0 auto;width:30px;height:30px;padding:0;border:1px solid rgba(155,58,44,.28);border-radius:999px;background-color:#FBF6EA;color:#9B3A2C;font:inherit;font-size:17px;line-height:1;cursor:pointer;transition:background-color .15s,color .15s}
.wf-close:hover{background-color:#9B3A2C;color:#FBF6EA}
.wf-body{flex:1 1 auto;min-height:0;overflow-y:auto;padding:14px 16px 22px;scrollbar-width:thin}
.wf-sec+.wf-sec{margin-top:18px;padding-top:14px;border-top:1px dashed rgba(155,58,44,.22)}
.wf-sec-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:0 0 9px 1px}
.wf-sec-title{margin:0;font-size:12.5px;font-weight:700;letter-spacing:.18em;color:#9B3A2C}
.wf-filters{display:flex;flex-wrap:wrap;gap:5px}
.wf-filter{display:inline-flex;align-items:center;gap:4px;margin:0;padding:3px 10px;border:1px solid rgba(120,84,44,.26);border-radius:999px;background-color:#FBF6EA;color:#5f5343;font:inherit;font-size:12px;line-height:1.5;cursor:pointer;transition:all .15s}
.wf-filter:hover{border-color:rgba(155,58,44,.5);color:#9B3A2C}
.wf-filter.is-on{background-color:#9B3A2C;border-color:#9B3A2C;color:#FBF6EA}
.wf-filter-n{font-size:10px;opacity:.75;line-height:1}
.wf-empty{padding:8px 4px 10px;font-size:13px;line-height:1.7;color:#6f6252}
.wf-empty-sm{padding:5px 2px 7px;font-size:12px;line-height:1.6;color:#7c6b56}
.wf-list,.wf-clog{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.wf-item{background-color:#F6EEDC;border:1px solid rgba(120,96,64,.18);border-radius:12px;overflow:hidden;animation:wf-item-in .26s ease both}
.wf-item.is-open{border-color:rgba(155,58,44,.45);background-color:#FBF6EA;box-shadow:0 6px 18px -12px rgba(60,44,24,.4)}
.wf-item.is-unread{border-left:3px solid #9B3A2C}
.wf-item-btn,.wf-cl-item{display:block;width:100%;margin:0;padding:11px 12px;border:0;border-radius:0;background-color:transparent;text-align:left;font:inherit;color:inherit;cursor:pointer}
.wf-item-btn:hover,.wf-cl-item:hover{background-color:rgba(155,58,44,.05)}
.wf-item-line{display:flex;flex-wrap:wrap;align-items:center;gap:3px 7px;font-size:14px;font-weight:700;line-height:1.45;color:#2b241c}
.wf-dot{display:inline-block;flex:0 0 auto;width:7px;height:7px;border-radius:50%;background-color:#9B3A2C}
.wf-kind{flex:0 0 auto;padding:1px 7px;border:1px solid rgba(155,58,44,.3);border-radius:999px;background-color:rgba(155,58,44,.06);font-size:11px;font-weight:700;letter-spacing:.08em;line-height:1.55;color:#9B3A2C}
.wf-kind-npc-transmission{color:#3E5A4B;border-color:rgba(62,90,75,.34);background-color:rgba(62,90,75,.07)}
.wf-kind-trade{color:#8A5A1F;border-color:rgba(138,90,31,.34);background-color:rgba(138,90,31,.07)}
.wf-kind-event{color:#4F6070;border-color:rgba(79,96,112,.32);background-color:rgba(79,96,112,.07)}
.wf-headline{min-width:0;word-break:break-word}
/* v3.36.0：传音/动静全文显示（用户：「显示不全」）——不再两行截断；换行保留，长文自然折行 */
.wf-preview{display:block;overflow:visible;margin-top:4px;font-size:12.5px;line-height:1.7;color:#5f5343;white-space:pre-wrap;word-break:break-word}
.wf-cl-head{display:block;font-size:13.5px;font-weight:700;line-height:1.45;color:#2b241c;word-break:break-word}
.wf-transcript{display:flex;flex-direction:column;gap:8px;padding:6px 12px 13px;border-top:1px dashed rgba(155,58,44,.22);background-color:#FDF9EF}
.wf-bubble-row{display:flex;flex-direction:column;gap:2px}
.wf-bubble-from{font-size:11.5px;font-weight:700;letter-spacing:.05em;color:#9B3A2C}
.wf-bubble{padding:7px 11px;border:1px solid rgba(120,96,64,.16);border-radius:10px;background-color:#F2E8D2;font-size:13px;line-height:1.75;color:#2b241c;white-space:pre-wrap;word-break:break-word}
.wf-contacts{display:flex;flex-wrap:wrap;gap:8px}
.wf-contact{display:flex;flex-direction:column;align-items:flex-start;gap:3px;width:calc(50% - 4px);margin:0;padding:9px 10px;border:1px solid rgba(120,96,64,.2);border-radius:12px;background-color:#F6EEDC;font:inherit;color:inherit;text-align:left;cursor:pointer;transition:border-color .15s,background-color .15s}
.wf-contact:hover{border-color:rgba(155,58,44,.46)}
.wf-contact.is-on{border-color:#9B3A2C;background-color:#FBF6EA;box-shadow:inset 0 0 0 1px rgba(155,58,44,.2)}
.wf-c-top{display:flex;align-items:center;gap:5px;width:100%;min-width:0}
.wf-avatar{display:inline-flex;flex:0 0 auto;width:26px;height:26px;align-items:center;justify-content:center;border-radius:50%;background-color:#9B3A2C;color:#FBF6EA;font-size:12.5px;font-weight:700;line-height:1}
.wf-cname{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13.5px;font-weight:700;color:#2b241c}
.wf-new{flex:0 0 auto;padding:0 5px;border-radius:4px;background-color:#9B3A2C;color:#FBF6EA;font-size:10.5px;font-weight:700;line-height:1.6}
.wf-gender{flex:0 0 auto;padding:0 5px;border:1px solid rgba(62,90,75,.34);border-radius:4px;color:#3E5A4B;font-size:10.5px;line-height:1.6}
.wf-crel{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;width:100%;font-size:11.5px;line-height:1.5;color:#5f5343;word-break:break-all}
.wf-cnote{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;width:100%;font-size:11px;line-height:1.5;color:#7c6b56;word-break:break-all}
.wf-cdetail{margin-top:10px;padding:12px;border:1px solid rgba(155,58,44,.24);border-radius:12px;background-color:#FDF9EF}
.wf-cd-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px}
.wf-cd-name{font-size:15px;font-weight:700;color:#2b241c}
.wf-cd-open{flex:0 0 auto;margin:0;padding:3px 11px;border:1px solid rgba(155,58,44,.32);border-radius:999px;background-color:#FBF6EA;color:#9B3A2C;font:inherit;font-size:11.5px;line-height:1.6;cursor:pointer}
.wf-cd-open:hover{background-color:#9B3A2C;color:#FBF6EA}
.wf-cd-meta{margin-bottom:6px;font-size:12px;line-height:1.65;color:#6f6252;word-break:break-word}
.wf-cd-cc{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin:4px 0 9px;font-size:11.5px;color:#6f6252}
.wf-cd-cc-label{margin-right:2px;color:#9B3A2C;font-weight:700;letter-spacing:.04em}
.wf-cd-chip{padding:1px 8px;border:1px solid rgba(120,96,64,.24);border-radius:999px;background-color:#F2E8D2;color:#3a3026;font-size:11.5px;line-height:1.6}
.wf-reopen{display:inline-flex;align-items:center;gap:7px;margin:0;padding:7px 14px 7px 9px;border:1px solid rgba(155,58,44,.34);border-radius:999px;background-color:#FBF6EA;color:#9B3A2C;font:inherit;font-size:12.5px;font-weight:700;line-height:1.35;white-space:nowrap;cursor:pointer;box-shadow:0 6px 18px rgba(60,44,24,.16)}
.wf-reopen:hover{border-color:#9B3A2C;background-color:#F6EEDC}
.wf-reopen-dot{display:inline-flex;width:22px;height:22px;align-items:center;justify-content:center;border-radius:50%;background-color:#9B3A2C;color:#FBF6EA;font-size:11px;font-weight:700}
.wf-reopen-n{display:inline-flex;min-width:20px;height:18px;padding:0 5px;align-items:center;justify-content:center;border-radius:999px;background-color:rgba(155,58,44,.12);color:#9B3A2C;font-size:11px;font-weight:700}
/* v3.37.0：完整传音整页（本栏内翻开，NPC 之间的往来也看得到） */
.wf-full{position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;background-color:#FBF6EA;background-image:linear-gradient(180deg,rgba(155,58,44,.07),rgba(155,58,44,0) 140px);animation:wf-item-in .22s ease both}
.wf-full-h{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:18px 16px 12px 18px;border-bottom:1px solid rgba(155,58,44,.18)}
.wf-full-title{display:flex;align-items:center;gap:11px;min-width:0}
.wf-full-title b{display:block;font-size:17px;font-weight:700;line-height:1.35;color:#2b241c;word-break:break-word}
.wf-full-title span{display:block;margin-top:2px;font-size:11.5px;line-height:1.5;color:#7c6b56}
.wf-full-body{flex:1 1 auto;min-height:0;overflow-y:auto;padding:12px 16px 24px;scrollbar-width:thin}
.wf-full-list{display:flex;flex-direction:column;gap:12px;margin-top:6px}
.wf-full-item{border:1px solid rgba(155,58,44,.24);border-radius:12px;background-color:#FDF9EF;overflow:hidden}
.wf-full-item-h{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;padding:10px 12px 8px}
.wf-full-item .wf-transcript{border-top:1px dashed rgba(155,58,44,.2);padding:10px 12px 12px}
/* 窄屏：整栏贴边占满，不再留书脊缝 */
@media (max-width:1180px){
  .wf-rail.is-open{right:0;width:min(420px,100vw);max-width:100vw}
}
@media (max-width:640px){
  .wf-rail.is-open{width:100vw;max-width:100vw}
  .wf-title{font-size:17px}
  .wf-contact{width:100%}
}
/* v3.86.0：嵌进传音抽屉内部——不再是右侧外显浮栏/胶囊，填满传音内容区即可 */
.wf-rail.wf-embedded{position:relative;top:auto;bottom:auto;right:auto;width:100%;height:100%;max-width:none;z-index:auto;min-height:0;display:flex;flex-direction:column}
.wf-rail.wf-embedded .wf-panel{height:100%;min-height:0;flex:1 1 auto;border-left:0;border-radius:0;box-shadow:none;animation:none;background-color:#FBF6EA;background-image:linear-gradient(180deg,rgba(155,58,44,.06),rgba(155,58,44,0) 120px)}
.wf-rail.wf-embedded .wf-head{padding:10px 14px;gap:8px}
.wf-embedded .wf-head-main{flex:1}
.wf-embedded .wf-head>.wf-cfg-btn{flex:none}
.wf-embedded .wf-dismiss{width:36px;height:36px;flex:none}
.wf-scene-contact{display:flex;gap:6px;flex-wrap:wrap}
.wf-scene-contact .wf-cfg-btn{max-width:100%;overflow-wrap:anywhere}
@media(max-width:420px){.wf-embedded .wf-head-main{gap:6px}.wf-embedded .wf-seal{display:none}}
.wf-rail.wf-embedded .wf-head-text{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.wf-rail.wf-embedded .wf-title{font-size:17px}
.wf-rail.wf-embedded .wf-body{padding:12px 20px 24px}
.wf-rail.wf-embedded .wf-contact{width:calc(33.333% - 6px)}
@media (max-width:1180px){
  .wf-rail.wf-embedded{width:100%;max-width:none}
}
@media (max-width:820px){
  .wf-rail.wf-embedded .wf-contact{width:calc(50% - 4px)}
}
@media (max-width:640px){
  .wf-rail.wf-embedded{width:100%;max-width:none}
  .wf-rail.wf-embedded .wf-contact{width:100%}
  .wf-rail.wf-embedded .wf-body{padding:10px 14px 20px}
}
/* ── 幕后暗线剧场（.wf-scene-*）── */
.wf-peek-btn{display:inline-flex;align-items:center;gap:6px;flex:0 0 auto;padding:6px 13px;border:1px solid rgba(155,58,44,.34);border-radius:999px;background-color:#FBF6EA;color:#9B3A2C;font:inherit;font-size:12px;font-weight:700;cursor:pointer;transition:all .15s}
.wf-peek-btn:hover:not(:disabled){background-color:#9B3A2C;color:#FBF6EA;border-color:#9B3A2C}
.wf-peek-btn:disabled{opacity:.55;cursor:wait}
.wf-peek-btn.is-primary{background-color:#9B3A2C;color:#FBF6EA;border-color:#9B3A2C;padding:8px 18px}
.wf-peek-btn.is-primary:hover:not(:disabled){background-color:#7E2D22}
.wf-peek-err{margin-bottom:10px;padding:8px 12px;border:1px solid rgba(155,58,44,.28);border-radius:8px;background-color:#F6E6E2;color:#7E2D22;font-size:12.5px}
.wf-backstage-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:56px 20px;text-align:center;color:#7c6b56;font-size:14px}
.wf-backstage-ear{display:inline-flex;width:54px;height:54px;align-items:center;justify-content:center;border-radius:50%;border:1px dashed rgba(155,58,44,.36);color:#9B3A2C;background-color:rgba(155,58,44,.05)}
.wf-scene-list{display:flex;flex-direction:column;gap:12px}
.wf-scene-card{border:1px solid rgba(120,96,64,.22);border-radius:12px;background-color:#F6EEDC;overflow:hidden;animation:wf-item-in .26s ease both}
.wf-scene-card.is-open{border-color:rgba(155,58,44,.42);background-color:#FDF9EF;box-shadow:0 8px 24px -16px rgba(60,44,24,.38)}
.wf-scene-head{display:block;width:100%;padding:13px 16px;border:0;background:transparent;text-align:left;font:inherit;color:inherit;cursor:pointer}
.wf-scene-head:hover{background-color:rgba(155,58,44,.04)}
.wf-scene-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.wf-scene-medium{flex:0 0 auto;padding:1px 8px;border:1px solid rgba(155,58,44,.36);border-radius:999px;background-color:rgba(155,58,44,.08);color:#9B3A2C;font-size:11px;font-weight:700;letter-spacing:.08em}
.wf-scene-title{font-size:15.5px;font-weight:700;color:#2b241c;letter-spacing:.02em}
.wf-scene-round{margin-left:auto;font-size:11.5px;color:#7c6b56}
.wf-scene-meta{margin-top:5px;font-size:12px;color:#5f5343;display:flex;flex-wrap:wrap;gap:4px}
.wf-scene-hook{margin-top:5px;font-size:12px;color:#8A5A1F;background-color:rgba(138,90,31,.07);display:inline-block;padding:1px 8px;border-radius:6px}
.wf-scene-outcome-mini{margin-top:7px;font-size:12.5px;color:#4a3f32;line-height:1.6}
.wf-scene-body{border-top:1px dashed rgba(155,58,44,.22);padding:14px 16px 16px;display:flex;flex-direction:column;gap:14px}
.wf-scene-turns{display:flex;flex-direction:column;gap:12px}
.wf-scene-turn{display:flex;align-items:flex-start;gap:10px}
.wf-scene-turn-main{flex:1 1 auto;min-width:0}
.wf-scene-speaker{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:3px}
.wf-scene-speaker b{font-size:13px;font-weight:700;color:#9B3A2C}
.wf-scene-action{font-size:11.5px;font-style:italic;color:#7c6b56}
.wf-scene-line{margin:0;padding:8px 12px;border:1px solid rgba(120,96,64,.16);border-radius:10px;background-color:#F2E8D2;font-size:13.5px;line-height:1.75;color:#2b241c;white-space:pre-wrap;word-break:break-word}
.wf-scene-outcome{flex:1 1 auto;min-width:0;display:flex;align-items:baseline;gap:8px;padding:10px 12px;border-left:3px solid #9B3A2C;background-color:rgba(155,58,44,.06);border-radius:0 8px 8px 0;font-size:13px;line-height:1.65;color:#2b241c}
.wf-scene-outcome-tag{flex:0 0 auto;font-size:11px;font-weight:700;letter-spacing:.12em;color:#9B3A2C}
.wf-cfg-btn{display:inline-flex;align-items:center;gap:5px;padding:5px 11px;border:1px solid rgba(120,84,44,.28);border-radius:999px;background-color:#FBF6EA;color:#5f5343;font:inherit;font-size:11.5px;cursor:pointer;transition:all .15s}
.wf-cfg-btn:hover,.wf-cfg-btn.is-on{border-color:#9B3A2C;color:#9B3A2C;background-color:rgba(155,58,44,.06)}
.wf-cfg-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 20px;border-bottom:1px solid rgba(155,58,44,.14);background-color:#F5ECDA}
.wf-cfg-sep{width:1px;height:14px;background-color:rgba(120,84,44,.24);margin:0 2px}
.wf-chip-toggle{padding:3px 9px;border:1px solid rgba(120,84,44,.24);border-radius:999px;background-color:#FBF6EA;color:#5f5343;font:inherit;font-size:11.5px;cursor:pointer;transition:all .15s}
.wf-chip-toggle.is-on{background-color:#9B3A2C;border-color:#9B3A2C;color:#FBF6EA}
.wf-chip-toggle:disabled{opacity:.4;cursor:not-allowed}
.wf-guide-bar{display:flex;align-items:center;gap:8px;padding:10px 20px;border-bottom:1px solid rgba(155,58,44,.16);background-color:#FBF6EA;flex-wrap:wrap}
.wf-focus-switch{display:inline-flex;flex:0 0 auto;border:1px solid rgba(155,58,44,.3);border-radius:999px;overflow:hidden;background-color:#F5ECDA}
.wf-focus-btn{padding:4px 11px;border:0;background:transparent;color:#5f5343;font:inherit;font-size:12px;font-weight:700;cursor:pointer;transition:all .15s}
.wf-focus-btn.is-on{background-color:#9B3A2C;color:#FBF6EA}
.wf-hint-input{flex:1 1 200px;min-width:160px;height:32px;padding:0 11px;border:1px solid rgba(120,84,44,.28);border-radius:8px;background-color:#FDF9EF;color:#2b241c;font:inherit;font-size:12.5px;outline:none}
.wf-hint-input:focus{border-color:#9B3A2C}
.wf-scene-seq{display:inline-flex;flex:0 0 auto;min-width:20px;height:20px;padding:0 5px;align-items:center;justify-content:center;border-radius:6px;background-color:#2b241c;color:#FBF6EA;font-size:11px;font-weight:700;line-height:1}
.wf-scene-focus{flex:0 0 auto;padding:1px 7px;border-radius:999px;font-size:10.5px;font-weight:700;border:1px solid rgba(62,90,75,.34);color:#3E5A4B;background-color:rgba(62,90,75,.07)}
.wf-scene-focus.wf-focus-self{border-color:rgba(138,90,31,.38);color:#8A5A1F;background-color:rgba(138,90,31,.08)}
.wf-scene-hint-tag{font-size:11.5px;color:#7c6b56;padding:4px 9px;border-radius:6px;background-color:rgba(120,84,44,.07);align-self:flex-start}
.wf-prose{display:flex;flex-direction:column;gap:10px;padding:2px 4px;font-size:14.5px;line-height:1.88;color:#2b241c;letter-spacing:.01em}
.wf-prose p{margin:0;text-indent:2em;white-space:pre-wrap;word-break:break-word}
.wf-scene-foot{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.wf-continue-btn{flex:0 0 auto;padding:6px 13px;border:1px solid rgba(155,58,44,.38);border-radius:999px;background-color:#FBF6EA;color:#9B3A2C;font:inherit;font-size:12px;font-weight:700;cursor:pointer;transition:all .15s}
.wf-continue-btn:hover:not(:disabled){background-color:#9B3A2C;color:#FBF6EA}
.wf-continue-btn:disabled{opacity:.5;cursor:wait}
`;
