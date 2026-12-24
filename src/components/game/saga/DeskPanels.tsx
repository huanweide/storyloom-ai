"use client";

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

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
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
  ATTIRE_TAG_NOTE,
  attireAdjustments,
  attireCheckModifier,
  attireTagsOf,
  type AttireTag,
} from "@/core/game/attire-tags";
import { signed } from "@/core/game/roll-view";
import { receiptDigest, type TurnReceipt } from "@/core/game/turn-receipt";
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
  if (present.length === 0) return null;
  return (
    <div className="zd-focusrow" role="group" aria-label="在场的人">
      {present.map((n) => (
        <button
          key={n}
          type="button"
          className={`zd-focus-chip${n === focusName ? " is-on" : ""}`}
          aria-pressed={n === focusName}
          onClick={() => onFocus(n)}
          title={`把桌面切到 ${n}`}
        >
          {n}
        </button>
      ))}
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
  state?: RelState;
  view?: RelView;
}

function declTemplates(st: RelState): string[] {
  if (st.imprisoned) {
    return [
      "我放轻声音，问她今天冷不冷",
      "我把外面听来的事，拣一两件讲给她听",
      "我坐下来，陪她把这顿饭吃完，不问别的",
    ];
  }
  if (st.persuaded) {
    return [
      "我牵起她的手，把接下来的打算说给她听",
      "我把今天遇到的事说给她听，看她的神色",
    ];
  }
  return [
    "我把手边的东西递过去，看她的反应",
    "我问她：你眼下最难的是什么",
    "我把话说开，提起她最在意的那件事",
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
  const clocks = ready
    ? clocksFor({
        mode: vw!.mode,
        imprisoned: !!st!.imprisoned,
        persuaded: !!st!.persuaded,
        axes: st!.axes,
        pressure: st!.pressure,
      })
    : [];
  const gates = ready
    ? gateChecklist({
        mode: vw!.mode,
        imprisoned: !!st!.imprisoned,
        persuaded: !!st!.persuaded,
        axes: st!.axes,
      })
    : [];
  const stateChip = st?.imprisoned ? "囚禁中" : st?.persuaded ? "已应下" : "未松动";

  return (
    <div id="zd-panel-npc" role="tabpanel" aria-labelledby="zd-tab-npc" className="zd-panel" data-testid="desk-npc" data-sync={tick}>
      <FocusRow present={present} focusName={focusName} onFocus={onFocus} />

      {!focusName ? (
        <div className="zd-empty">
          <p>此刻身边没有别人。</p>
          <p className="zd-empty-sub">等有人站到你面前，这里会摆出她的钟与条件。</p>
        </div>
      ) : loading && !ready ? (
        <div className="zd-skel" aria-busy="true" aria-label="正在读她的状态">
          <i /><i /><i /><i />
        </div>
      ) : err ? (
        <div className="zd-error" role="alert">
          <p>{err}</p>
          <button type="button" className="zd-btn zd-btn-ghost" onClick={() => setTick((t) => t + 1)}>重读</button>
        </div>
      ) : !ready ? (
        <p className="zd-empty-line">她的关系账还是空的。等你在正文里与她真正有了往来，这里才会亮起来。</p>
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
                  title="打开互动页：推演意图、妆阁换装、布偶都在那扇抽屉里，打开即落在她身上"
                >
                  互动
                </button>
              )}
              {onOpenChat && (
                <button type="button" className="zd-linkbtn" onClick={() => onOpenChat(focusName)}>交谈</button>
              )}
            </div>
          </div>

          {vw!.nextStep && <p className="zd-next">{vw!.nextStep}</p>}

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
              <span>风声</span>{windWords(st!.pressure, true)}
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
              <p className="zd-sec-h">她肯把话听到底的条件</p>
              <ul className="zd-gate">
                {gates.map((g) => (
                  <li key={g.id} className={g.done ? "is-done" : undefined}>
                    <span className="zd-gate-mark" aria-hidden>{g.done ? "✓" : "○"}</span>
                    <span className="zd-gate-label">{g.label}</span>
                    <em className="zd-num">
                      {g.id === "consent" ? (g.done ? "已应下" : "还等她亲口") : `${g.value} / ${g.need}`}
                    </em>
                  </li>
                ))}
              </ul>
              <p className="zd-gate-line">{gateLine(gates)}</p>
            </section>
          )}

          <section className="zd-sec" aria-label="声明模板">
            <p className="zd-sec-h">想做什么 <span>点一下填进行动框，能改，改完自己发</span></p>
            <div className="zd-chips">
              {declTemplates(st!).map((t) => (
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
  const read = ready ? attireTagsOf((data!.target!.attire ?? null) as never) : { tags: [] as AttireTag[], garments: [] };
  const adj = attireAdjustments(read.tags);
  const total = attireCheckModifier(read.tags);

  return (
    <div id="zd-panel-attire" role="tabpanel" aria-labelledby="zd-tab-attire" className="zd-panel" data-testid="desk-attire" data-sync={tick}>
      <FocusRow present={present} focusName={focusName} onFocus={onFocus} />

      {!focusName ? (
        <div className="zd-empty">
          <p>此刻身边没有别人。</p>
          <p className="zd-empty-sub">她穿在身上的衣裳，会在这里读成标签与修正。</p>
        </div>
      ) : loading && !ready ? (
        <div className="zd-skel" aria-busy="true" aria-label="正在读她的衣装">
          <i /><i /><i />
        </div>
      ) : err ? (
        <div className="zd-error" role="alert">
          <p>{err}</p>
          <button type="button" className="zd-btn zd-btn-ghost" onClick={() => setTick((t) => t + 1)}>重读</button>
        </div>
      ) : !ready ? (
        <p className="zd-empty-line">她的衣装册没翻开。等她的角色卡登记了衣裳，这里会读出来。</p>
      ) : (
        <>
          <div className="zd-npc-head">
            <div className="min-w-0">
              <p className="zd-npc-name">{focusName}</p>
              <p className="zd-npc-sub">衣装读到的标签 · 不是皮肤，是检定读得懂的一行</p>
            </div>
          </div>

          {read.tags.length > 0 ? (
            <div className="zd-tagrow zd-tagrow-lg">
              {read.tags.map((t) => (
                <span key={t} className="zd-tag">{t}</span>
              ))}
            </div>
          ) : (
            <p className="zd-empty-line">她此刻身上的衣裳还没读出标签。</p>
          )}

          {read.garments.length > 0 && (
            <section className="zd-sec" aria-label="穿在身上的">
              <p className="zd-sec-h">此刻穿在身上 <span>{read.garments.length} 件</span></p>
              <ul className="zd-garments">
                {read.garments.map((g) => (
                  <li key={g.slot}>
                    <span className="zd-slot">{slotLabel(g.slot)}</span>
                    <span className="zd-garm">{g.name}</span>
                    <span className="zd-gtags">
                      {g.tags.length === 0 ? <i>无标签</i> : g.tags.map((t) => <em key={t}>{t}</em>)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {read.tags.length > 0 && (
            <section className="zd-sec" aria-label="向她的交涉检定修正">
              <p className="zd-sec-h">向她的交涉检定 <span>衣装带来的修正</span></p>
              {adj.length === 0 ? (
                <p className="zd-empty-line">这些标签此消彼长，合计不偏向哪一边。</p>
              ) : (
                <>
                  <ul className="zd-mods">
                    {adj.map((a) => (
                      <li key={a.reason}>
                        <span>{a.reason}</span>
                        <em className={`zd-num ${a.value >= 0 ? "is-up" : "is-down"}`}>{signed(a.value)}</em>
                      </li>
                    ))}
                  </ul>
                  <p className="zd-modtotal">
                    合计 <b className="zd-num">{signed(total)}</b>
                    <span>（上限 ±10，与检定官读到的是同一份）</span>
                  </p>
                </>
              )}
            </section>
          )}

          {read.tags.length > 0 && (
            <section className="zd-sec" aria-label="标签释义">
              <ul className="zd-tagnotes">
                {read.tags.map((t) => (
                  <li key={t}>
                    <span className="zd-tag-sm">{t}</span>
                    <span>{ATTIRE_TAG_NOTE[t]}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="zd-garment-door">
            {onOpenAttire ? (
              <button type="button" className="zd-btn zd-btn-line" onClick={() => onOpenAttire(focusName)}>
                去互动页 · 妆阁换装 →
              </button>
            ) : null}
            <p className="zd-foot-note">这里只读，不改她的衣裳。妆阁里换完回来，这页会自己跟着变。</p>
          </div>
        </>
      )}
    </div>
  );
}

/* ────────────────────────────── 记录页 ────────────────────────────── */

export function DeskRecordsPanel({
  rollLog,
  turns,
  onOpenWorld,
}: {
  rollLog: RollLogEntry[];
  turns: TurnForLog[];
  /** v3.81.0：去「世情」看世界推演（大事记 / 牵引）；记录页只摘这一拍落在场上的一条 */
  onOpenWorld?: () => void;
}) {
  const rolls = [...rollLog].slice(-8).reverse();
  const receipts = [...turns]
    .filter((t) => t.turnReceipt)
    .slice(-8)
    .reverse();
  return (
    <div id="zd-panel-log" role="tabpanel" aria-labelledby="zd-tab-log" className="zd-panel" data-testid="desk-records">
      {onOpenWorld && (
        <div className="zd-log-links">
          <span>规则层记下的都在这里。</span>
          <button type="button" className="zd-linkbtn" onClick={onOpenWorld} title="打开世界推演面板：大事记、牵引、节奏">
            世情推演 →
          </button>
        </div>
      )}
      <section className="zd-sec zd-sec-first" aria-label="最近掷骰">
        <p className="zd-sec-h">最近掷骰 <span>{rollLog.length > 0 ? `共 ${rollLog.length} 次` : "还没掷过"}</span></p>
        {rolls.length === 0 ? (
          <p className="zd-empty-line">需要检定的事还没发生。写下你的声明，裁定会先摆在你面前。</p>
        ) : (
          <ul className="zd-rolls">
            {rolls.map((r, i) => (
              <li key={`${r.round}-${r.d100}-${i}`} title={r.eventGist || undefined}>
                <em className="zd-num">第 {r.round} 轮</em>
                <b className="zd-num zd-roll-d">{r.d100}</b>
                <span className="zd-roll-l">{r.label}</span>
                <i className="zd-num">{r.successRate}%</i>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="zd-sec" aria-label="回合回执">
        <p className="zd-sec-h">回合回执 <span>{receipts.length > 0 ? `最近 ${receipts.length} 条` : "还没有"}</span></p>
        {receipts.length === 0 ? (
          <p className="zd-empty-line">规则层还没记下任何一拍的改动。走完一回合，这里会出现第一条。</p>
        ) : (
          <ul className="zd-receipts-mini">
            {receipts.map((t) => {
              const d = receiptDigest(t.turnReceipt);
              return (
                <li key={t.round}>
                  <em className="zd-num">第 {t.round} 回合</em>
                  <p>{d || "这一拍只落了正文，桌上没有可记的增减。"}</p>
                  {t.worldBeat && t.worldBeat.length > 0 && (
                    <p className="zd-receipt-world"><span>世情</span>{t.worldBeat.join(" ")}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
