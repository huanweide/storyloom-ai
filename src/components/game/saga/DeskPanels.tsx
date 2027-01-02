"use client";

import { RainDesk } from "./RainDesk";
import { deskAvatar, type DeskPerson } from "@/core/game/desk-projection";
import { Figure } from "@/components/game/NameGlyph";
import ui from "./DeskRealtime.module.css";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { slotLabel } from "@/core/game/attire";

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
import { onLedgerChanged, notifyLedgerChanged } from "@/core/game/ledger-bus";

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

type RelState = Pick<DeskPerson,"imprisoned"|"persuaded">;
function declTemplates(st: RelState, p: string): string[] {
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

interface DeskProps {
  sagaId: string;
  sessionId: string;
  people: Record<string, DeskPerson>;
  present: string[];
  allNames?: string[];
  focusName: string;
  onFocus: (name:string)=>void;
  onOpenCard: (name:string)=>void;
  onOpenInteract?: (name:string)=>void;
  onOpenChat?: (name:string)=>void;
}

// 同一套衣装的请求跨页签复用。完成后只通知重读，绝不把旧人的图直接写到当前选中者。
const drawings = new Map<string,Promise<void>>();
function DrawOutfit({person, sessionId}:{person:DeskPerson; sessionId:string}) {
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const draw = async () => {
    if (busy) return;
    const key = JSON.stringify([sessionId,person.name,person.drawKeys]);
    setError(""); setBusy(true);
    try {
      let style:"real"|"art"="art";
      try { if (localStorage.getItem("storyloom_shot_style")==="real") style="real"; } catch { /* 沿用默认画风 */ }
      let pending=drawings.get(key);
      if (!pending) {
        pending=fetch("/api/game/world/attire/shot",{
          method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({sessionId,with:person.name,style,expectedKey:person.drawKeys?.[style]}),
        }).then(async r=>{
          const data=await r.json();
          if (!r.ok || !data?.ok || !data.url) {
            if (r.status===409) notifyLedgerChanged("attire",person.name);
            throw new Error(data?.error || "绘制失败");
          }
          notifyLedgerChanged("attire",person.name);
        }).finally(()=>drawings.delete(key));
        drawings.set(key,pending);
      }
      await pending;
    } catch(e) { setError(e instanceof Error ? e.message : "绘制失败"); }
    finally { setBusy(false); }
  };
  return <>
    <button type="button" aria-label="绘制当前衣装" title="绘制当前衣装" disabled={busy || !sessionId}
      onClick={()=>void draw()}>{busy?"绘制中…":"绘制衣装"}</button>
    {error && <small role="alert">{error}</small>}
  </>;
}

function PersonHeader({sagaId,sessionId,people,present,allNames=present,focusName,onFocus,onOpenCard,onOpenInteract,onOpenChat}:DeskProps) {
  const person=people[focusName];
  const strip=useRef<HTMLDivElement>(null);
  const [search,setSearch]=useState(false);
  const [query,setQuery]=useState("");
  const matches=search ? allNames.filter(n=>n.includes(query.trim())) : present;
  const searchable=allNames.length>7 || allNames.length>present.length;
  const choose=(name:string)=>{onFocus(name);setSearch(false);setQuery("");};
  useEffect(()=>{
    strip.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView?.({inline:"nearest",block:"nearest"});
  },[focusName,present]);
  if (!person) return <p className="zd-empty-line">此刻身边没有别人。</p>;
  return <>
    <div className={ui.roster}>
    {search && <input type="search" placeholder="查找人物" aria-label="查找人物" value={query} autoFocus
      onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();setSearch(false);setQuery("");}}}/>}
    <div ref={strip} role="group" aria-label="按好感从高到低" className={ui.faces} data-search={search}>
      {matches.length===0 && <span>未找到</span>}
      {matches.map(name=>(
        <button type="button" key={name} aria-label={name} title={name} aria-pressed={focusName===name} onClick={()=>choose(name)}>
          <span data-outfit={!!people[name]?.latestOutfitShot}>
            <Figure src={deskAvatar(sagaId,name,people[name])} name={name} shape="circle" size={12} imgClassName={ui.face}/>
          </span>
          <b>{name}</b>
        </button>
      ))}
    </div>
    {searchable && <button type="button" className={ui.find} aria-label={search?"收起查找":"查找人物"} aria-expanded={search}
      onClick={()=>{setSearch(!search);setQuery("");}}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
        {search ? <path d="M5 5l14 14M19 5L5 19"/> : <><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></>}
      </svg>
    </button>}
    </div>
    <div className={ui.bio}>
      <button type="button" className={ui.plate} aria-label={`查看${focusName}的角色卡`} onClick={()=>onOpenCard(focusName)}>
        <Figure src={deskAvatar(sagaId,focusName,person)} name={focusName} size={42}
          imgClassName={person.latestOutfitShot?ui.costume:ui.portrait}/>
      </button>
      <div className={ui.identity}>
        <strong>{focusName}</strong>
        <p>{[person.realm,person.mood,person.imprisoned?"囚禁中":person.persuaded?"已应下":null].filter(Boolean).join(" · ")}</p>
        <div className={ui.actions}>
          <button type="button" onClick={()=>onOpenCard(focusName)}>角色卡</button>
          {person.latestOutfitShot
            ? <span>当前衣装</span>
            : person.saved===false ? null : <DrawOutfit key={sessionId+focusName+person.drawKeys?.art} sessionId={sessionId} person={person}/>}
          {onOpenInteract && <button type="button" onClick={()=>onOpenInteract(focusName)}>互动</button>}
          {onOpenChat && <button type="button" onClick={()=>onOpenChat(focusName)}>交谈</button>}
        </div>
      </div>
    </div>
  </>;
}

const attributes = [["affection","好感"],["trust","信任"],["desire","对你的欲望"],["fear","畏惧"]] as const;

export function DeskNpcCard(props:DeskProps & {onFill:(text:string,name:string)=>void;items?:Array<{name:string}>}) {
  const {people,focusName,items=[],onFill}=props;
  const person=people[focusName];

  return <div id="zd-panel-npc" role="tabpanel" aria-labelledby="zd-tab-npc" className="zd-panel" data-testid="desk-npc">
    <PersonHeader {...props}/>
    {person && <>
      <section aria-label="对你的态度" className={ui.meters}>
        {attributes.map(([axis,label])=>{
          const value=person.axes[axis];
          return <div key={axis} data-axis={axis}>
            <span>{label}</span>
            <span role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
              <i style={{width:value+"%"}}/>
            </span>
            <b>{value}</b>
          </div>;
        })}
        {person.imprisoned && <p>风声 · {person.pressure}</p>}
      </section>
      <details className={ui.more} key={focusName}>
        <summary>行动</summary>
        <div className="zd-chips">
          {declTemplates(person,focusName).map(line=><button type="button" className="zd-chip" key={line} onClick={()=>onFill(line,focusName)}>{line}</button>)}
          {items.slice(0,6).map((item,i)=><button key={i} type="button" className="zd-chip zd-chip-item"
            onClick={()=>onFill(`我把「${item.name}」递给${focusName}，看对方的反应`,focusName)}>{item.name}</button>)}
        </div>
      </details>
    </>}
  </div>;
}

export function DeskAttirePanel(props:DeskProps) {
  const person=props.people[props.focusName];
  const vis=classifyAttireVisibility(person?.attire);
  return <div id="zd-panel-attire" role="tabpanel" aria-labelledby="zd-tab-attire" className="zd-panel" data-testid="desk-attire">
    <PersonHeader {...props}/>
    {person && <>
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
                      {g.state !== "worn" ? <em>{g.state === "half" ? "半褪" : "松开"}</em> : null}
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
              <p className="zd-sec-h">贴身仅自知 <span>{vis.hidden.length} 件</span></p>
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

    </>}
  </div>;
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
