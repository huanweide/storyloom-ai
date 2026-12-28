"use client";
import {RainDesk} from "./RainDesk";

/**
 * 跑团桌面（v3.80.0）：标签页头 + 人物页 + 衣装页 + 记录页。
 *
 * 和主线叙事同屏但不同层：叙事是戏内，这里是戏外桌面。
 *   · 人物：她的四轴/时钟/条件清单（只用 /api/game/world/relation 的真实读数 + 纯派生时钟），
 *           以及「声明模板」——点一下只把话填进行动框，不替玩家执行。
 *   · 衣装：她现在穿在身上的每件衣裳读成什么标签、这些标签给交涉检定添什么修正（与检定官同一份结论）。
 *   · 记录：这一局最近掷过什么骰、每回合规则层改过什么（回执摘要）。
 * 面板只读，不改状态；写操作仍走行动框、妆阁与往来。
 */

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { slotLabel } from "@/core/game/attire";
import {
  clockFill,
  clockGap,
  clocksFor,
  gateChecklist,
  gateLine,
  windWords,
  type DeskClock,
} from "@/core/game/desk-clocks";
import {
  classifyAttireVisibility,
} from "@/core/game/attire-tags";
import { signed } from "@/core/game/roll-view";
import { receiptDigest, type TurnReceipt } from "@/core/game/turn-receipt";
import {
  buildRecordFeed,
  countRecords,
  filterRecords,
  RECORD_CATEGORY_LABEL,
  RECORD_FILTERS,
  type RecordCapsuleInput,
  type RecordFilter,
  type RecordPromiseInput,
} from "@/core/game/record-feed";
import { onLedgerChanged } from "@/core/game/ledger-bus";

export type DeskTab = "body" | "npc" | "attire" | "log";

export interface RollLogEntry {
  round: number;
  d100: number;
  label: string;
  successRate: number;
  eventGist?: string;
}

export interface TurnForLog {
  round: number;
  playerAction: string;
  turnReceipt?: TurnReceipt | null;
  /** 这一拍「与此同时」的世界动静（世情面板挑出来上屏的那条）；没有就不显示 */
  worldBeat?: string[];
}

const TABS: Array<{ id: DeskTab; label: string }> = [
  { id: "body", label: "此身" },
  { id: "npc", label: "人物" },
  { id: "attire", label: "衣装" },
  { id: "log", label: "记录" },
];

/* ────────────────────────────── 页签 ────────────────────────────── */

export function DeskTabs({
  tab,
  onChange,
  npcCount = 0,
  logCount = 0,
}: {
  tab: DeskTab;
  onChange: (t: DeskTab) => void;
  npcCount?: number;
  logCount?: number;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % TABS.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TABS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(TABS[next].id);
    window.setTimeout(() => refs.current[next]?.focus(), 0);
  };
  return (
    <div className="zd-tabs" role="tablist" aria-label="跑团桌面">
      {TABS.map((t, i) => {
        const selected = tab === t.id;
        const count = t.id === "npc" ? npcCount : t.id === "log" ? logCount : 0;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`zd-tab-${t.id}`}
            aria-selected={selected}
            aria-controls={`zd-panel-${t.id}`}
            tabIndex={selected ? 0 : -1}
            className="zd-tab"
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {t.label}
            {count > 0 && (
              <span className="zd-tab-count" aria-label={`${count} 项`}>{count > 99 ? "99+" : count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ──────────────────────── 在场人物选择行 ──────────────────────── */

function FocusRow({
  present,
  focusName,
  onFocus,
}: {
  present: string[];
  focusName: string;
  onFocus: (n: string) => void;
}) {
  const [query, setQuery] = useState("");
  if (present.length === 0) return null;
  const many = present.length > 6;
  const q = query.trim();
  const filtered = q ? present.filter((n) => n.includes(q)) : present;
  const shownChips = many
    ? [focusName, ...filtered.filter((n) => n !== focusName)].filter(Boolean).slice(0, 5)
    : present;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 8 }}>
      {many && (
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`筛人（共 ${present.length} 人）`}
            aria-label="筛选在场人物"
            style={{ flex: 1, minWidth: 0, padding: "4px 8px", border: "1px solid rgba(120,98,66,0.3)", background: "#faf5ea", color: "#2b2116", fontSize: 12 }}
          />
          <select
            aria-label="快速切换人物"
            value={present.includes(focusName) ? focusName : ""}
            onChange={(e) => { if (e.target.value) onFocus(e.target.value); }}
            style={{ maxWidth: 112, padding: "4px 6px", border: "1px solid rgba(120,98,66,0.3)", background: "#faf5ea", color: "#2b2116", fontSize: 12 }}
          >
            {filtered.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </div>
      )}
      <div className="zd-focusrow" role="group" aria-label="在场的人" style={many ? { flexWrap: "nowrap", overflowX: "auto", paddingBottom: 2 } : undefined}>
        {shownChips.map((n) => (
          <button
            key={n}
            type="button"
            className={`zd-focus-chip${n === focusName ? " is-on" : ""}`}
            aria-pressed={n === focusName}
            onClick={() => onFocus(n)}
            title={`把桌面切到 ${n}`}
            style={many ? { flex: "none" } : undefined}
          >
            {n}
          </button>
        ))}
        {many && filtered.length > shownChips.length && (
          <span style={{ flex: "none", fontSize: 11, color: "#7f7363", alignSelf: "center", paddingLeft: 2 }}>
            +{filtered.length - shownChips.length}
          </span>
        )}
      </div>
    </div>
  );
}

/* ────────────────────────────── 人物页 ────────────────────────────── */

interface RelAxes {
  affection: number;
  trust: number;
  desire: number;
  fear: number;
}
interface RelState {
  axes: RelAxes;
  persuaded: boolean;
  imprisoned: boolean;
  pressure: number;
}
interface RelView {
  mode: string | null;
  mood: { label: string; tone: string };
  axes: RelAxes;
  gate: { allowed: boolean; path: string | null; reason: string; missing: string[] };
  nextStep: string;
  pressureLine: string;
  persuaded: boolean;
  imprisoned: boolean;
  persuadeReady: boolean;
  canImprison: boolean;
  /** v3.81.0：最近传音（与「传音」抽屉同一本账，读出来只做摘要） */
  chat?: Array<{ at?: string; role: "you" | "her"; text: string }>;
}
interface RelResp {
  ok: boolean;
  error?: string;
  with?: string;
  isSelf?: boolean;
  gender?: string;
  state?: RelState;
  view?: RelView;
}

function withPronoun(text: string, p: "他" | "她"): string {
  return p === "他" ? text.replace(/她/g, "他") : text;
}

function declTemplates(st: RelState, p: "他" | "她"): string[] {
  if (st.imprisoned) {
    return [
      `我放轻声音，问${p}今天冷不冷`,
      `我把外面听来的事，拣一两件讲给${p}听`,
      `我坐下来，陪${p}把这顿饭吃完，不问别的`,
    ];
  }
  if (st.persuaded) {
    return [
      `我牵起${p}的手，把接下来的打算说给${p}听`,
      `我把今天遇到的事说给${p}听，看${p}的神色`,
    ];
  }
  return [
    `我把手边的东西递过去，看${p}的反应`,
    `我问${p}：你眼下最难的是什么`,
    `我把话说开，提起${p}最在意的那件事`,
  ];
}

function ClockRow({ c }: { c: DeskClock }) {
  const fill = clockFill(c.value);
  const gap = clockGap(c);
  return (
    <div className="zd-clock" data-clock={c.id} data-tone={c.tone} data-met={gap === 0 ? "1" : "0"}>
      <div className="zd-clock-top">
        <span className="zd-clock-k">{c.label}</span>
        <span className="zd-clock-v zd-num">
          {c.value}
          <i> / {c.max}</i>
        </span>
      </div>
      <div
        className="zd-segs"
        role="meter"
        aria-label={`${c.label}钟`}
        aria-valuemin={0}
        aria-valuemax={c.max}
        aria-valuenow={c.value}
        aria-valuetext={`${c.label} ${c.value}，满线 ${c.line}（${c.atLine}）`}
      >
        {Array.from({ length: 10 }).map((_, i) => (
          <i key={i} className={i < fill ? "on" : undefined} />
        ))}
      </div>
      <div className="zd-clock-meta">
        <span>满线 {c.line} · {c.atLine}</span>
        <em className="zd-num">{gap === 0 ? "已到线" : `还差 ${gap}`}</em>
      </div>
      <p className="zd-clock-hint">{c.hint}</p>
    </div>
  );
}

export function DeskNpcCard({
  sessionId,
  focusName,
  present,
  round,
  onFocus,
  onOpenCard,
  onOpenChat,
  onOpenInteract,
  onFill,
  items = [],
}: {
  sessionId: string;
  focusName: string;
  present: string[];
  round: number;
  onFocus: (n: string) => void;
  onOpenCard: (n: string) => void;
  onOpenChat?: (n: string) => void;
  /** v3.81.0：直达互动页（推演意图 / 妆阁 / 布偶都在那扇抽屉里，打开即落在她身上） */
  onOpenInteract?: (n: string) => void;
  onFill: (text: string) => void;
  /** v3.81.0：手边的东西（我身上带得走的物品）→ 起一句「递过去」的声明，只填不发 */
  items?: Array<{ name: string }>;
}) {
  const [rel, setRel] = useState<RelResp | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);

  // v3.81.0 账本同步：右侧任一抽屉改完账（传音、互动、妆阁、角色卡、坊市、纪事、墨灵、世情、行装）都广播一次；
  // 桌面听到就重读接口，不自己改数、不自己猜。另每 20 秒兜底一次（切回标签页时也会听到 visible）。
  useEffect(() => onLedgerChanged(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    const id = window.setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") setTick((t) => t + 1);
    }, 20000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!sessionId || !focusName) {
      setRel(null);
      setErr("");
      return;
    }
    let alive = true;
    const ac = new AbortController();
    setLoading(true);
    setErr("");
    fetch(
      `/api/game/world/relation?sessionId=${encodeURIComponent(sessionId)}&with=${encodeURIComponent(focusName)}`,
      { signal: ac.signal, cache: "no-store" },
    )
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j?.ok) throw new Error(j?.error || "她的关系账没读出来");
        return j as RelResp;
      })
      .then((j) => {
        if (!alive) return;
        setRel(j);
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        const name = (e as { name?: string })?.name;
        if (name === "AbortError") return;
        setErr(String((e as { message?: string })?.message || "她的关系账没读出来"));
        setLoading(false);
      });
    return () => {
      alive = false;
      ac.abort();
    };
  }, [sessionId, focusName, round, tick]);

  const st = rel?.state;
  const vw = rel?.view;
  const ready = !!(rel?.ok && st && vw && rel.with === focusName);
  const pronoun: "他" | "她" = rel?.gender === "male" || rel?.gender === "男" ? "他" : "她";
  const clocks = ready
    ? clocksFor({
        mode: vw!.mode,
        imprisoned: !!st!.imprisoned,
        persuaded: !!st!.persuaded,
        axes: st!.axes,
        pressure: st!.pressure,
      }, pronoun)
    : [];
  const gates = ready
    ? gateChecklist({
        mode: vw!.mode,
        imprisoned: !!st!.imprisoned,
        persuaded: !!st!.persuaded,
        axes: st!.axes,
      }, pronoun)
    : [];
  const stateChip = st?.imprisoned ? "囚禁中" : st?.persuaded ? "已应下" : "未松动";

  return (
    <div id="zd-panel-npc" role="tabpanel" aria-labelledby="zd-tab-npc" className="zd-panel" data-testid="desk-npc" data-sync={tick}>
      <FocusRow present={present} focusName={focusName} onFocus={onFocus} />

      {!focusName ? (
        <div className="zd-empty">
          <p>此刻身边没有别人。</p>
          <p className="zd-empty-sub">等有人站到你面前，这里会摆出对方的钟与条件。</p>
        </div>
      ) : loading && !ready ? (
        <div className="zd-skel" aria-busy="true" aria-label="正在读对方状态">
          <i /><i /><i /><i />
        </div>
      ) : err ? (
        <div className="zd-error" role="alert">
          <p>{err}</p>
          <button type="button" className="zd-btn zd-btn-ghost" onClick={() => setTick((t) => t + 1)}>重读</button>
        </div>
      ) : !ready ? (
        <p className="zd-empty-line">关系账还是空的。等你在正文里与{focusName}真正有了往来，这里才会亮起来。</p>
      ) : (
        <>
          <div className="zd-npc-head">
            <div className="min-w-0">
              <p className="zd-npc-name">{focusName}</p>
              <p className="zd-npc-tags">
                <span className="zd-mood" data-tone={vw!.mood.tone}>{vw!.mood.label}</span>
                <span className="zd-state">{stateChip}</span>
                {vw!.persuadeReady && <span className="zd-state is-ready">可以开口了</span>}
              </p>
            </div>
            <div className="zd-npc-links">
              <button type="button" className="zd-linkbtn" onClick={() => onOpenCard(focusName)}>角色卡</button>
              {onOpenInteract && (
                <button
                  type="button"
                  className="zd-linkbtn"
                  onClick={() => onOpenInteract(focusName)}
                  title={`打开互动页：推演意图、换装与交互，打开即落在${focusName}身上`}
                >
                  互动
                </button>
              )}
              {onOpenChat && (
                <button type="button" className="zd-linkbtn" onClick={() => onOpenChat(focusName)}>交谈</button>
              )}
            </div>
          </div>

          {vw!.nextStep && <p className="zd-next">{withPronoun(vw!.nextStep, pronoun)}</p>}

          {vw!.chat && vw!.chat.length > 0 && (() => {
            const last = vw!.chat![vw!.chat!.length - 1];
            return (
              <div className="zd-lastchat" aria-label="最近说过的话">
                <span className="zd-lastchat-k">最近说过的话 · {last.role === "you" ? "你" : focusName}</span>
                <p>{last.text}</p>
              </div>
            );
          })()}

          {st!.imprisoned && (
            <p className="zd-wind" data-high={st!.pressure >= 70 ? "1" : st!.pressure >= 40 ? "2" : "0"}>
              <span>风声</span>{windWords(st!.pressure, true, pronoun)}
            </p>
          )}

          <section className="zd-sec" aria-label="时钟">
            <p className="zd-sec-h">时钟 <span>十格为满 · 到线才作数</span></p>
            {clocks.map((c) => (
              <ClockRow key={c.id} c={c} />
            ))}
          </section>

          {gates.length > 0 && (
            <section className="zd-sec" aria-label="条件清单">
              <p className="zd-sec-h">{pronoun}肯把话听到底的条件</p>
              <ul className="zd-gate">
                {gates.map((g) => (
                  <li key={g.id} className={g.done ? "is-done" : undefined}>
                    <span className="zd-gate-mark" aria-hidden>{g.done ? "✓" : "○"}</span>
                    <span className="zd-gate-label">{g.label}</span>
                    <em className="zd-num">
                      {g.id === "consent" ? (g.done ? "已应下" : `还等${pronoun}亲口`) : `${g.value} / ${g.need}`}
                    </em>
                  </li>
                ))}
              </ul>
              <p className="zd-gate-line">{gateLine(gates, pronoun)}</p>
            </section>
          )}

          <section className="zd-sec" aria-label="声明模板">
            <p className="zd-sec-h">想做什么 <span>点一下填进行动框，能改，改完自己发</span></p>
            <div className="zd-chips">
              {declTemplates(st!, pronoun).map((t) => (
                <button
                  key={t}
                  type="button"
                  className="zd-chip"
                  onClick={() => onFill(t)}
                  title="只填入行动框，不会直接执行"
                >
                  {t}
                </button>
              ))}
            </div>
          </section>

          {items.length > 0 && (
            <section className="zd-sec" aria-label="手边的东西">
              <p className="zd-sec-h">手边的东西 <span>点一件，把「递过去」的话填进行动框</span></p>
              <div className="zd-chips">
                {items.slice(0, 6).map((it) => (
                  <button
                    key={it.name}
                    type="button"
                    className="zd-chip zd-chip-item"
                    onClick={() => onFill(`我把「${it.name}」递过去，看她的反应`)}
                    title={`把「${it.name}」递过去——只填入行动框，能改，会不会收下由 GM 裁定`}
                  >
                    {it.name}
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

/* ────────────────────────────── 衣装页 ────────────────────────────── */

interface AttireResp {
  ok: boolean;
  error?: string;
  target?: { name?: string; attire?: unknown };
}

export function DeskAttirePanel({
  sessionId,
  focusName,
  present,
  round,
  onFocus,
  onOpenAttire,
}: {
  sessionId: string;
  focusName: string;
  present: string[];
  round: number;
  onFocus: (n: string) => void;
  /** v3.81.0：去妆阁（互动抽屉里的换装台，打开即落在她身上）；这里只读，改衣在那边 */
  onOpenAttire?: (n: string) => void;
}) {
  const [data, setData] = useState<AttireResp | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);

  // v3.81.0 账本同步：妆阁换完装关窗 / 互动抽屉关窗都会广播，这里重读「此刻穿在身上」与标签
  useEffect(() => onLedgerChanged(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    const id = window.setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") setTick((t) => t + 1);
    }, 20000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!sessionId || !focusName) {
      setData(null);
      setErr("");
      return;
    }
    let alive = true;
    const ac = new AbortController();
    setLoading(true);
    setErr("");
    fetch(
      `/api/game/world/attire?sessionId=${encodeURIComponent(sessionId)}&with=${encodeURIComponent(focusName)}`,
      { signal: ac.signal, cache: "no-store" },
    )
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j?.ok) throw new Error(j?.error || "她的衣装册没读出来");
        return j as AttireResp;
      })
      .then((j) => {
        if (!alive) return;
        setData(j);
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        if ((e as { name?: string })?.name === "AbortError") return;
        setErr(String((e as { message?: string })?.message || "她的衣装册没读出来"));
        setLoading(false);
      });
    return () => {
      alive = false;
      ac.abort();
    };
  }, [sessionId, focusName, round, tick]);

  const ready = !!(data?.ok && data.target && (data.target.name || focusName) === focusName);
  const rawTarget = ready ? (data!.target as Record<string, any>) : null;
  const pronoun = rawTarget?.gender === "男" || rawTarget?.gender === "male" ? "他" : "她";
  const vis = ready
    ? classifyAttireVisibility((data!.target!.attire ?? null) as never)
    : { visible: [], hidden: [], visibleNotices: [], secretItems: [], visibleMarks: [] };

  return (
    <div id="zd-panel-attire" role="tabpanel" aria-labelledby="zd-tab-attire" className="zd-panel" data-testid="desk-attire" data-sync={tick}>
      <FocusRow present={present} focusName={focusName} onFocus={onFocus} />

      {!focusName ? (
        <div className="zd-empty">
          <p>此刻身边没有别人。</p>
          <p className="zd-empty-sub">在场人物的衣着与外显状态会列在这里。</p>
        </div>
      ) : loading && !ready ? (
        <div className="zd-skel" aria-busy="true" aria-label={`正在读${pronoun}的衣装`}>
          <i /><i /><i />
        </div>
      ) : err ? (
        <div className="zd-error" role="alert">
          <p>{err}</p>
          <button type="button" className="zd-btn zd-btn-ghost" onClick={() => setTick((t) => t + 1)}>重读</button>
        </div>
      ) : !ready ? (
        <p className="zd-empty-line">衣装册暂未翻开。</p>
      ) : (
        <>
          <div className="zd-npc-head">
            <div className="min-w-0">
              <p className="zd-npc-name">{focusName}</p>
              <p className="zd-npc-sub">只记录实际穿着与遮挡，反应交给正文按身份自然推演</p>
            </div>
          </div>

          <section className="zd-sec" aria-label="外人一眼看到的">
            <p className="zd-sec-h">外人可见 <span>{vis.visible.length} 件</span></p>
            {vis.visible.length === 0 ? (
              <p className="zd-empty-line">外层未着衣裳。</p>
            ) : (
              <ul className="zd-garments">
                {vis.visible.map((g) => (
                  <li key={g.slot}>
                    <span className="zd-slot">{slotLabel(g.slot)}</span>
                    <span className="zd-garm">{g.name}</span>
                    <span className="zd-gtags">
                      {g.state !== "worn" ? <em>{g.state === "half" ? "半褪" : "松开"}</em> : <i>外显</i>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {vis.visibleNotices.length > 0 && (
              <p className="zd-empty-line" style={{ marginTop: 6, color: "#9B3A2C" }}>
                {vis.visibleNotices.join("；")}
              </p>
            )}
          </section>

          {(vis.hidden.length > 0 || vis.secretItems.length > 0) && (
            <section className="zd-sec" aria-label="贴身仅自知">
              <p className="zd-sec-h">贴身仅自知 <span>被外层遮挡，旁人不知</span></p>
              <ul className="zd-garments">
                {vis.hidden.map((g) => (
                  <li key={g.slot}>
                    <span className="zd-slot">{slotLabel(g.slot)}</span>
                    <span className="zd-garm">{g.name}</span>
                    <span className="zd-gtags"><i>遮挡</i></span>
                  </li>
                ))}
                {vis.secretItems.map((it, i) => (
                  <li key={`sec-${i}`}>
                    <span className="zd-slot">体内</span>
                    <span className="zd-garm">{it}</span>
                    <span className="zd-gtags"><i>仅自知</i></span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="zd-garment-door">
            {onOpenAttire ? (
              <button type="button" className="zd-btn zd-btn-line" onClick={() => onOpenAttire(focusName)}>
                去互动页 · 换装 →
              </button>
            ) : null}
            <p className="zd-foot-note">严实外袍底下的里衣与亵裤旁人看不到；高境界或有身份的强者也不容旁人随意宽衣，出门会自行整好衣冠。</p>
          </div>
        </>
      )}
    </div>
  );
}

/* ────────────────────────────── 记录页 ────────────────────────────── */

export interface BattleForRecord {
  id: string;
  title?: string;
  triggerRound?: number;
  createdAt?: number;
  status?: string;
  result?: string;
  left?: string[];
  right?: string[];
}

export function DeskRecordsPanel({
  rollLog,
  turns,
  battles,
  sessionId,
  onOpenWorld,
  onOpenBattle,
  onOpenCardMemory,
  onOpenHeart,
}: {
  rollLog: RollLogEntry[];
  turns: TurnForLog[];
  /** v3.92.0（P3）：战录（BattleRecord）里的真实战斗，每条可一键跳回正文里的战录舞台 */
  battles?: BattleForRecord[];
  /** 用来拉当章「胶囊」（往事）与统一约定视图；不传则只显示掷骰/回执/战斗 */
  sessionId?: string | null;
  /** v3.81.0：去「世情」看世界推演（大事记 / 牵引） */
  onOpenWorld?: () => void;
  onOpenBattle?: (battleId?: string) => void;
  onOpenCardMemory?: (name: string) => void;
  onOpenHeart?: () => void;
}) {
  const [capsules, setCapsules] = useState<RecordCapsuleInput[]>([]);
  const [promises, setPromises] = useState<RecordPromiseInput[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<RecordFilter>("all");
  const [tick, setTick] = useState(0);

  // 账本一变（谈妥/弃单/购货/角色卡记忆写入）就重读；切回标签页也兜底刷新一次（10s 节流防高频切屏冗余请求）
  useEffect(() => onLedgerChanged(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    let lastAt = 0;
    const onVis = () => {
      if (typeof document === "undefined" || document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastAt < 10_000) return;
      lastAt = now;
      setTick((t) => t + 1);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  useEffect(() => {
    if (!sessionId) {
      setCapsules([]);
      setPromises([]);
      return;
    }
    let alive = true;
    setLoading(true);
    // 10x 性能优化：直接由轻量 /world/karma 一并返回 capsules + promises，不再触发重型 /world/town 建卡与派生
    fetch(`/api/game/world/karma?sessionId=${encodeURIComponent(sessionId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((karma) => {
        if (!alive) return;
        setCapsules(karma?.ok && Array.isArray(karma.capsules) ? (karma.capsules as RecordCapsuleInput[]) : []);
        setPromises(karma?.ok && Array.isArray(karma.promises) ? (karma.promises as RecordPromiseInput[]) : []);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [sessionId, tick]);

  const items = useMemo(
    () =>
      buildRecordFeed({
        rollLog,
        turns: (turns || []).map((t) => ({
          round: t.round,
          playerAction: t.playerAction,
          receiptDigest: t.turnReceipt ? receiptDigest(t.turnReceipt) : "",
          worldBeat: t.worldBeat,
        })),
        capsules,
        promises,
        battles: battles || [],
      }),
    [rollLog, turns, capsules, promises, battles],
  );
  const counts = useMemo(() => countRecords(items), [items]);
  const visible = useMemo(() => filterRecords(items, filter), [items, filter]);

  return (
    <div id="zd-panel-log" role="tabpanel" aria-labelledby="zd-tab-log" className="zd-panel" data-testid="desk-records">
      <RainDesk sessionId={sessionId}/>
      <div className="zd-log-links">
        <span>这一局发生过的，都在这一条时间线上。</span>
        {onOpenWorld && (
          <button type="button" className="zd-linkbtn" onClick={onOpenWorld} title="打开世界推演面板：大事记、牵引、节奏">
            世情推演 →
          </button>
        )}
      </div>

      {/* 五个小筛选按钮：全部 / 检定 / 往事 / 战斗 / 约定 */}
      <div className="zd-rec-filters" role="tablist" aria-label="记录筛选">
        {RECORD_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            className={`zd-rec-filter${filter === f.id ? " is-on" : ""}`}
            onClick={() => setFilter(f.id)}
            data-filter={f.id}
          >
            {f.label}
            <i>{counts[f.id]}</i>
          </button>
        ))}
      </div>

      {loading && items.length === 0 ? (
        <p className="zd-empty-line">正在翻这一局的旧账…</p>
      ) : visible.length === 0 ? (
        <p className="zd-empty-line">
          {filter === "all"
            ? "这一局还没有可记下的事。掷一次骰、走一回合，或去城里转转。"
            : `还没有「${RECORD_FILTERS.find((f) => f.id === filter)?.label}」类的记录。`}
        </p>
      ) : (
        <ol className="zd-rec-list" aria-label="记录时间线">
          {visible.map((it) => (
            <li key={it.id} className={`zd-rec-item zd-rec-${it.category}`} data-category={it.category}>
              <div className="zd-rec-top">
                <span className={`zd-rec-kind zd-rec-kind-${it.category}`}>{RECORD_CATEGORY_LABEL[it.category]}</span>
                <span className="zd-rec-t">{it.title}</span>
              </div>
              {it.detail && <p className="zd-rec-d">{it.detail}</p>}
              <div className="zd-rec-bottom">
                <span className="zd-rec-known" title={it.knownBy.join("、")}>
                  已知：{it.knownBy.slice(0, 2).join("、")}
                  {it.knownBy.length > 2 ? ` 等${it.knownBy.length}人` : ""}
                </span>
                {it.jump && (
                  <button
                    type="button"
                    className="zd-linkbtn zd-rec-jump"
                    onClick={() => {
                      const jump = it.jump;
                      if (!jump) return;
                      if (jump.kind === "battle") onOpenBattle?.(jump.target);
                      else if (jump.kind === "memory") {
                        if (jump.target) onOpenCardMemory?.(jump.target);
                      } else onOpenHeart?.();
                    }}
                  >
                    {it.jump.label} →
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="zd-foot-note">
        每条只摘一两行；全本在战录、角色卡记忆与纪事心事里。已知者是这事传到了谁的耳朵里——不一定全城都知道。
      </p>
    </div>
  );
}
