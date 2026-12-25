"use client";

/**
 * TownSandbox —— 城镇主界面（v3.104.0 · 可点性/延展性重做）
 *
 * 设计要点：
 *   - 每个按钮都挂在一张显式动作表（VENUE_ACTIONS）上：go=换场地、open=开铺面/面板、fill=填话推演；
 *     新增场地 = district 名录加一条 + 这里加一组动作，不用再改 switchVenue 白名单。
 *   - 动作执行一定给可见回执（notice）：切换场地、打开面板、填入话框都有提示，不存在点了没动静的按钮。
 *   - 新增「庭院」：暗牢上方的掩身之所（CourtyardPanel）。
 *   - 新增「听雨楼」：街尾红灯青楼（BrothelPanel · 听雨楼 M1 骨架，可进可出、九区可走）。
 *   - 顶栏快捷槽与原版铺面 / 告示 / 擂台 / 暗牢 / 幽阁 / 黑市 全部可点。
 */
import "@/styles/town-sandbox.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { listDistrictBuildings, type DistrictBuildingId } from "@/core/game/district";
import { notifyLedgerChanged, onLedgerChanged } from "@/core/game/ledger-bus";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { TownMarketDrawer } from "./TownMarketDrawer";
import { TaskPanel } from "./TaskPanel";
import { ArenaDrawer } from "./ArenaDrawer";
import { DungeonPanel } from "./DungeonPanel";
import { CourtyardPanel } from "./CourtyardPanel";
import { BrothelPanel } from "./BrothelPanel";
import { TownLifePanel } from "./TownLifePanel";
import { ScenePlayBar } from "./ScenePlayBar";

interface TownCard {
  name: string;
  isSelf: boolean;
  title: string;
  role: string;
  faction?: string;
  gender: "female" | "male";
  bio: string;
  townVenue?: string;
  isTownNpc: boolean;
  forSale: boolean;
  slavePrice?: number;
  arenaRank?: string;
  imprisoned: boolean;
  dead: boolean;
  axes: { affection: number; trust: number; desire: number; fear: number };
  avatarUrl: string;
}

interface TownLogItem {
  id: string;
  venue: string;
  round: number;
  actor: string;
  target: string;
  summary: string;
  visibility: "secret" | "witnessed" | "public";
  at: string;
}

interface TownData {
  sagaId: string;
  me: string;
  round: number;
  currentPlace: string;
  presentNames: string[];
  journey: { from: string; to: string; totalLegs: number; remainingLegs: number; legIndex: number; phrase: string } | null;
  wallet: { amount: number; currency: string };
  attitude: { enforcementAttention: number; levelLabel: string; fearSpread: number };
  prisonerCount: number;
  prisonerNames: string[];
  cards: TownCard[];
  capsules: TownLogItem[];
  partyMembers?: string[];
  partyBuffs?: Array<{ id: string; label: string; uses: number }>;
  meStatus?: {
    tags: string[];
    stats: { corruption: number; sexPartners: number; exposureCount: number };
    nude: boolean;
    gagged: boolean;
    spreader: boolean;
    clothing?: string[];
    restraints?: string[];
    hp?: number | null;
    spirit?: number | null;
    mood?: string;
  };
  meRepute?: { fame: number; fameTier: string; corruption: number; corruptionTier: string };
}

function AvatarImg({ url, name }: { url: string; name: string }) {
  const [bad, setBad] = useState(false);
  useEffect(() => { setBad(false); }, [url]);
  return (
    <>
      <span>{(name || "?").slice(0, 1)}</span>
      {!bad && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={name} onError={() => setBad(true)} />
      )}
    </>
  );
}

import {
  API_VENUE_MAP,
  MARKET_TABS,
  VENUE_ACTIONS,
  resolveTownAction,
  type MarketTab,
  type TownAction,
  type TownActionTarget,
  type TownPanelId,
  type TownVenueId,
} from "@/core/game/town-actions";

export type { MarketTab, TownAction, TownPanelId, TownActionTarget, TownVenueId } from "@/core/game/town-actions";


export function TownSandbox({
  sessionId,
  initialVenue = "market",
  initialTarget,
  onClose,
}: {
  sessionId: string;
  initialVenue?: TownVenueId;
  initialTarget?: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<TownData | null>(null);
  const [venue, setVenue] = useState<TownVenueId>(initialVenue);
  const [targetName, setTargetName] = useState<string>(initialTarget || "");
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [draftSeed, setDraftSeed] = useState("");
  const [marketTab, setMarketTab] = useState<MarketTab | null>(null);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [arenaOpen, setArenaOpen] = useState(false);
  const [subDungeon, setSubDungeon] = useState(false);
  const [courtyardOpen, setCourtyardOpen] = useState(false);
  const [brothelOpen, setBrothelOpen] = useState(false);
  const [shopsOpen, setShopsOpen] = useState(false);
  const [arenaLifeOpen, setArenaLifeOpen] = useState(false);
  const [capsOpen, setCapsOpen] = useState(false);
  const [awayOpen, setAwayOpen] = useState(false);
  const [talkTarget, setTalkTarget] = useState<string | null>(null);
  const [rightPinned, setRightPinned] = useState(false);

  const buildings = useMemo(() => listDistrictBuildings().filter((b) => b.status === "open"), []);
  const openIds = useMemo(() => new Set(buildings.map((b) => b.id)), [buildings]);
  const curBuilding = useMemo(() => buildings.find((b) => b.id === venue) || buildings[0], [buildings, venue]);

  const flash = useCallback((text: string) => {
    setNotice(text);
    setErr("");
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/town?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setErr(j?.error || "打不开城镇"); return; }
      setData(j as TownData);
      setErr("");
    } catch {
      setErr("网络不稳");
    }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => onLedgerChanged(() => { void load(); }), [load]);

  useEffect(() => {
    document.body.classList.add("ts-panel-open");
    return () => { document.body.classList.remove("ts-panel-open"); };
  }, []);

  const pcCard = useMemo(() => data?.cards.find((c) => c.isSelf) || null, [data]);

  const { localCards, awayCards } = useMemo(() => {
    if (!data) return { localCards: [] as TownCard[], awayCards: [] as TownCard[] };
    const apiV = API_VENUE_MAP[venue];
    const partySet = new Set(data.partyMembers || []);
    const presentSet = new Set(data.presentNames || []);

    if (venue === "dungeon" || venue === "courtyard") {
      const local = data.cards.filter((c) => c.isSelf || c.imprisoned);
      const away = data.cards.filter((c) => !c.isSelf && !c.dead && !c.imprisoned && (c.isTownNpc || Boolean(c.townVenue)));
      return { localCards: local, awayCards: away };
    }

    const others = data.cards.filter((c) => !c.isSelf && !c.dead);
    const inVenue = others.filter((c) => c.townVenue === apiV);
    const partyAndPresent = others.filter((c) => c.townVenue !== apiV && (partySet.has(c.name) || presentSet.has(c.name)));
    const townRegulars = others.filter(
      (c) => c.townVenue !== apiV && !partySet.has(c.name) && !presentSet.has(c.name) && (c.isTownNpc || Boolean(c.townVenue)),
    );
    const local = venue === "market"
      ? [...partyAndPresent, ...townRegulars.filter((c) => c.townVenue === "shop" || c.townVenue === "market"), ...townRegulars.filter((c) => c.townVenue !== "shop" && c.townVenue !== "market")]
      : [...inVenue, ...partyAndPresent, ...townRegulars];
    const localSet = new Set(local.map((c) => c.name));
    const away = others.filter((c) => !localSet.has(c.name));
    return { localCards: local, awayCards: away };
  }, [data, venue]);

  const venueCards = localCards;

  const activeNpc = useMemo(() => {
    if (!data) return null;
    if (targetName) {
      const found = data.cards.find((c) => c.name === targetName);
      if (found) return found;
    }
    return localCards[0] || pcCard;
  }, [data, targetName, localCards, pcCard]);

  const switchVenue = useCallback((id: string) => {
    if (!openIds.has(id as DistrictBuildingId)) return;
    const next = id as TownVenueId;
    setVenue(next);
    setErr("");
    const b = buildings.find((x) => x.id === next);
    flash(`已到${b?.name || next}。`);
    if (data) {
      const apiV = API_VENUE_MAP[next];
      const nextCard = next === "dungeon" || next === "courtyard"
        ? (data.cards.find((c) => c.imprisoned) || data.cards.find((c) => c.isSelf))
        : (data.cards.find((c) => !c.isSelf && !c.dead && c.townVenue === apiV)
          || data.cards.find((c) => !c.isSelf && !c.dead && (c.isTownNpc || c.townVenue === "shop"))
          || data.cards.find((c) => c.isSelf));
      if (nextCard) setTargetName(nextCard.name);
    }
  }, [buildings, data, flash, openIds]);

  const runAction = useCallback((a: TownAction) => {
    const r = resolveTownAction(a);
    if (r.kind === "go") { switchVenue(r.venue); return; }
    if (r.kind === "open") {
      const p = r.panel;
      if ((MARKET_TABS as ReadonlyArray<string>).includes(p)) { setMarketTab(p as MarketTab); flash(`已打开「${a.label}」。`); return; }
      if (p === "tasks") { setTasksOpen(true); flash("已展开任务告示栏。"); return; }
      if (p === "arena") { setArenaOpen(true); flash("已推开竞技场铁栅。"); return; }
      if (p === "dungeon") { setSubDungeon(true); flash("已推开暗牢门。"); return; }
      if (p === "courtyard") { setCourtyardOpen(true); flash("已推开庭院的门。"); return; }
      if (p === "brothel") { setBrothelOpen(true); flash("已推开听雨楼的门。"); return; }
      if (p === "shops") { setShopsOpen(true); flash("已翻开百业铺面。"); return; }
      if (p === "arena-life") { setArenaLifeOpen(true); flash("已掀帘进了斗兽场看台。"); return; }
      if (p === "caps") { setCapsOpen(true); flash("已翻开往事记录。"); return; }
      flash(`未找到去处：${String(p)}`);
      return;
    }
    // fill：把玩家动作填进推演话框
    if (r.text) {
      setDraftSeed(r.text);
      flash("已把这句填入下方推演话框，可改后发送。");
    } else {
      flash(`「${a.label}」暂时没有可执行的动作。`);
    }
  }, [flash, switchVenue]);


  const curBg = curBuilding?.bgUrl || "/game/ward/town-street.jpg";
  const lastLog = data?.capsules?.[0];

  return (
    <div className="ts-overlay" role="dialog" aria-modal="true" aria-label="城镇">
      <header className="ts-top">
        <div className="ts-top-left">
          <span>第 {data?.round ?? "—"} 轮</span>
          <span className="ts-top-sep">|</span>
          <span>钱囊：{data ? `${data.wallet.amount} ${data.wallet.currency}` : "—"}</span>
          <span className="ts-top-sep">|</span>
          <span>关注：{data?.attitude.enforcementAttention ?? 0}</span>
          <span className="ts-top-sep">|</span>
          <span className="ts-top-place">{curBuilding?.name || "集市"}</span>
          {data?.journey && (
            <span className="ts-journey-pill">赶往{data.journey.to} {data.journey.legIndex}/{data.journey.totalLegs}</span>
          )}
        </div>
        <button type="button" className="ts-close" onClick={onClose}>返回正文 ✕</button>
      </header>

      <section className="ts-stage">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="ts-bg-img" src={curBg} alt={`${curBuilding?.name || "城镇"}`} />
        <div className="ts-vignette" aria-hidden="true" />

        {/* 快捷栏：公开城镇秩序在前，隐秘暗处收后；每个槽都是真按钮 */}
        <div className="ts-strip">
          <button type="button" className="ts-slot" data-action="tasks" onClick={() => runAction({ ico: "榜", label: "任务告示栏", sub: "短工与悬赏", open: "tasks" })} title="任务告示栏"><b>榜</b><small>告示</small></button>
          <button type="button" className="ts-slot" data-action="shop" onClick={() => runAction({ ico: "商", label: "回春堂", sub: "买卖、讲价与盘铺", open: "shop" })} title="回春堂"><b>商</b><small>铺子</small></button>
          <button type="button" className="ts-slot" data-action="merchant" onClick={() => runAction({ ico: "行", label: "行商百货", sub: "各色掌柜", open: "merchant" })} title="行商百货"><b>行</b><small>行商</small></button>
          <button type="button" className="ts-slot" data-action="caps" onClick={() => runAction({ ico: "记", label: "往事记录", sub: "近期见闻", open: "caps" })} title="往事记录"><b>记</b><small>{data?.capsules.length ?? 0}</small></button>
          <button type="button" className="ts-slot" data-action="courtyard" onClick={() => runAction({ ico: "院", label: "庭院", sub: "暗牢上方的掩身小院", open: "courtyard" })} title="庭院"><b>院</b><small>庭院</small></button>
          <span className="ts-slot-div" aria-hidden="true" />
          <button type="button" className="ts-slot is-dim" data-action="black" onClick={() => runAction({ ico: "黑", label: "黑市", sub: "黑门暗铺", open: "black" })} title="黑市"><b>黑</b><small>黑市</small></button>
          <button type="button" className="ts-slot is-dim" data-action="erotic" onClick={() => runAction({ ico: "幽", label: "幽阁", sub: "器具与试戴", open: "erotic" })} title="幽阁"><b>幽</b><small>幽阁</small></button>
          <button type="button" className="ts-slot is-dim" data-action="arena" onClick={() => runAction({ ico: "斗", label: "进铁栅擂台", sub: "押注、选招或上台", open: "arena" })} title="地下竞技场"><b>斗</b><small>擂台</small></button>
          <button type="button" className="ts-slot is-dim" data-action="dungeon" onClick={() => runAction({ ico: "牢", label: "推开暗牢门", sub: "看守与静室", open: "dungeon" })} title="暗牢"><b>牢</b><small>暗牢</small></button>
        </div>

        <div className="ts-mid">
          <div className="ts-actions">
            {(VENUE_ACTIONS[venue] || VENUE_ACTIONS.market).map((a) => (
              <button key={a.label} type="button" className="ts-act-btn" data-action={a.label} onClick={() => runAction(a)}>
                <span className="ts-act-ico" aria-hidden="true">{a.ico}</span>
                <span>{a.label}<small>{a.sub}</small></span>
              </button>
            ))}
          </div>

          <div className="ts-travel-wrap">
            <div className="ts-mini-col">
              <button type="button" className="ts-mini-box" onClick={() => runAction({ ico: "榜", label: "任务告示栏", sub: "短工与悬赏", open: "tasks" })} title="查看今日委托">
                <b>榜</b>
                <span>告示栏</span>
              </button>
              <button type="button" className="ts-mini-box" onClick={() => runAction({ ico: "行", label: "行商百货", sub: "各色掌柜", open: "merchant" })} title="逛行商街">
                <b>行</b>
                <span>行商街</span>
              </button>
            </div>
            <nav className="ts-travel" aria-label="前往">
              <span className="ts-travel-h">前往</span>
              {buildings.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  data-venue={b.id}
                  title={b.name}
                  className={`ts-tbtn${venue === b.id ? " is-on" : ""}`}
                  onClick={() => switchVenue(b.id)}
                >
                  {b.glyph}
                </button>
              ))}
            </nav>
          </div>
        </div>

        {(notice || err) && (
          <div
            role={err ? "alert" : "status"}
            style={{
              position: "relative", zIndex: 5, margin: "0 14px 4px", padding: "6px 12px",
              background: err ? "rgba(120, 36, 28, 0.92)" : "rgba(20, 15, 11, 0.86)",
              border: `1px solid ${err ? "#e07a66" : "#9e7848"}`, color: err ? "#ffe3dc" : "#f3dfc2",
              fontSize: 12.5, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
            }}
          >
            <span>{err || notice}</span>
            {!err && notice && (
              <button type="button" onClick={() => setNotice("")} style={{ background: "none", border: 0, color: "#c9b193", cursor: "pointer", fontSize: 12 }}>收起</button>
            )}
          </div>
        )}

        {/* GalGame 大画幅无边框浮字舞台：文字直接浮在背景图上；点头像切偏向对话，再点切回自由推演 */}
        <ScenePlayBar
          sessionId={sessionId}
          variant="stage"
          tone="dark"
          backdropImage={curBg}
          sceneLabel={curBuilding?.name || "集市"}
          quickPeople={venueCards.map((c) => ({ name: c.name, avatarUrl: c.avatarUrl, title: c.title || c.role }))}
          talkTarget={talkTarget}
          onTalkTargetChange={(name) => {
            setTalkTarget(name);
            if (name) setTargetName(name);
          }}
          quickPrompts={["四处闲逛看看有什么奇遇", "打听近期城里风声", "伺机行动或开口搭话"]}
          placeholder="承接上文直接推演，或点上方头像偏向与她对话…"
          defaultDraft={draftSeed}
          onTurnDone={() => {
            void load();
            notifyLedgerChanged("dungeon");
          }}
        />
      </section>

      <div className={`ts-right-dock${rightPinned ? " is-pinned" : ""}`}>
        <button
          type="button"
          className="ts-right-handle"
          onClick={() => setRightPinned((v) => !v)}
          title={rightPinned ? "收起人物栏" : "展开/固定人物栏（靠近也会自动滑出）"}
        >
          人物 · {venueCards.length}
        </button>
        <aside className="ts-right is-autohide" aria-label="人物">
          <button
            type="button"
            className="ts-pin-btn"
            onClick={() => setRightPinned((v) => !v)}
            title={rightPinned ? "取消固定（恢复靠近展开）" : "固定展开人物栏"}
          >
            {rightPinned ? "已固定 · 点收起" : "固定人物栏"}
          </button>
        {pcCard && (
          <div className="ts-card is-pc" style={{ cursor: "pointer" }} onClick={() => requestCharacterCard(pcCard.name)} title="点开角色卡查看声望、堕落与记忆">
            <div className="ts-card-top">
              <div className="ts-avatar"><AvatarImg url={pcCard.avatarUrl} name={pcCard.name} /></div>
            </div>
            <div className="ts-card-meta">
              <strong>{pcCard.name}</strong>
              <small>{data?.currentPlace || "坊市"}</small>
            </div>
            <div className="ts-self-brief">
              <div className="ts-self-chips">
                {((data?.meStatus?.tags?.length ? data.meStatus.tags : ["衣冠齐整"])).map((t) => (
                  <span key={t} className={`ts-self-chip${t === "衣冠齐整" ? " is-ok" : ""}`}>{t}</span>
                ))}
              </div>
              {data?.partyMembers && data.partyMembers.length > 0 && (
                <div className="ts-self-line">同行：{data.partyMembers.join("、")}</div>
              )}
              {data?.partyBuffs && data.partyBuffs.map((b) => (
                <div key={b.id} className="ts-self-line is-buff">{b.label}</div>
              ))}
              {data?.meStatus?.clothing && data.meStatus.clothing.length > 0 && (
                <div className="ts-self-line is-dim">{data.meStatus.clothing.slice(0, 2).join(" · ")}</div>
              )}
              <div className="ts-self-hint">点开看角色卡</div>
            </div>
          </div>
        )}

        {activeNpc && (
          <div className="ts-card" style={{ cursor: "pointer" }} onClick={() => requestCharacterCard(activeNpc.name)} title="查看档案">
            {activeNpc.forSale && <span className="ts-grade">待售 {activeNpc.slavePrice ?? ""}</span>}
            {!activeNpc.forSale && activeNpc.arenaRank && <span className="ts-grade">斗 · {activeNpc.arenaRank}</span>}
            <div className="ts-card-top">
              <div className="ts-avatar"><AvatarImg url={activeNpc.avatarUrl} name={activeNpc.name} /></div>
              <div className="ts-axes-col" aria-label={`${activeNpc.name}的关系四轴（0–100，来自角色卡）`}>
                <span className="ts-ax aff" title={`好感 ${activeNpc.axes.affection}：${activeNpc.name}对你的喜欢与亲近程度（0–100，来自角色卡）`}>
                  <em>好感</em><b>{activeNpc.axes.affection}</b>
                </span>
                <span className="ts-ax tru" title={`信任 ${activeNpc.axes.trust}：${activeNpc.name}对你的信任与托付意愿（0–100，来自角色卡）`}>
                  <em>信任</em><b>{activeNpc.axes.trust}</b>
                </span>
                <span className="ts-ax des" title={`情动 ${activeNpc.axes.desire}：${activeNpc.name}对你的心动与欲望（0–100，来自角色卡）`}>
                  <em>情动</em><b>{activeNpc.axes.desire}</b>
                </span>
                <span className="ts-ax fea" title={`畏惧 ${activeNpc.axes.fear}：${activeNpc.name}对你的害怕与压迫感（0–100，来自角色卡）`}>
                  <em>畏惧</em><b>{activeNpc.axes.fear}</b>
                </span>
              </div>
            </div>
            <div className="ts-card-meta">
              <strong>{activeNpc.name}</strong>
              <small>{activeNpc.role || activeNpc.title}</small>
            </div>
            <div className="ts-ax-src" title="数值直接取自角色卡的关系四轴（0–100）；点开角色卡修改后，关闭时这里会同步刷新">
              四轴来自角色卡 · 0–100 · 点卡查看/修改
            </div>
          </div>
        )}

        <div className="ts-roster">
          <div className="ts-roster-h">本城与同行</div>
          {venueCards.map((c) => {
            const isTalkLocked = talkTarget === c.name;
            return (
              <button
                key={c.name}
                type="button"
                className={`ts-roster-btn${isTalkLocked ? " is-on" : ""}`}
                title={isTalkLocked ? `再点一下切回自由推演` : `点一下偏向与${c.name}对话`}
                onClick={() => {
                  const next = isTalkLocked ? null : c.name;
                  setTalkTarget(next);
                  setTargetName(c.name);
                  flash(next ? `偏向与${c.name}对话；再点一次切回自由推演。` : "已切回自由推演。");
                }}
              >
                <span className="ts-mini-av"><AvatarImg url={c.avatarUrl} name={c.name} /></span>
                <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  <b>{c.name}{isTalkLocked ? " · 对话中" : ""}</b>
                  <small style={{ display: "block", fontSize: 11.5, opacity: 0.85 }}>{c.imprisoned ? "在押" : (c.title || c.role)}</small>
                </span>
              </button>
            );
          })}

          {awayCards.length > 0 && (
            <div className="ts-away-wrap">
              <button type="button" className="ts-away-toggle" onClick={() => setAwayOpen((v) => !v)}>
                <span>不在本城 · {awayCards.length}</span>
                <span>{awayOpen ? "收起" : "展开"}</span>
              </button>
              {awayOpen && (
                <div className="ts-away-list">
                  {awayCards.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      className={`ts-roster-btn is-away${activeNpc?.name === c.name ? " is-on" : ""}`}
                      onClick={() => { setTargetName(c.name); flash(`已选看${c.name}。`); }}
                    >
                      <span className="ts-mini-av"><AvatarImg url={c.avatarUrl} name={c.name} /></span>
                      <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        <b>{c.name}</b>
                        <small style={{ display: "block", fontSize: 11, opacity: 0.78 }}>{c.faction || c.role || "远方"}</small>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
      </div>

      {marketTab && (
        <TownMarketDrawer
          sessionId={sessionId}
          sagaId={data?.sagaId}
          initialTab={marketTab}
          onClose={() => { setMarketTab(null); void load(); }}
          onChanged={() => { void load(); notifyLedgerChanged("market"); }}
          onOpenNpc={(name) => requestCharacterCard(name)}
        />
      )}

      {tasksOpen && (
        <div className="ts-sub-layer" style={{ backgroundColor: "#14100d", display: "flex", alignItems: "center", justifyContent: "center", padding: 18 }}>
          <div style={{ width: "min(1080px, 95vw)", maxHeight: "90vh", display: "flex", flexDirection: "column", backgroundColor: "#f3eadb", border: "2px solid #7a5c3c", overflow: "hidden", color: "#2b1e14" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 18px", backgroundColor: "#e2cda8", borderBottom: "1px solid #9f7948", fontWeight: 700, fontSize: 15 }}>
              <span>任务告示栏</span>
              <button type="button" className="ts-close" aria-label="关闭任务告示栏" onClick={() => { setTasksOpen(false); void load(); }}>返回 ✕</button>
            </div>
            <div style={{ flex: 1, overflowY: "auto", padding: 16 }}>
              <TaskPanel
                sessionId={sessionId}
                sagaId={data?.sagaId}
                onClose={() => { setTasksOpen(false); void load(); }}
                onAct={() => { setTasksOpen(false); void load(); }}
              />
            </div>
          </div>
        </div>
      )}

      {arenaOpen && (
        <ArenaDrawer
          sessionId={sessionId}
          onClose={() => { setArenaOpen(false); void load(); }}
        />
      )}

      {subDungeon && (
        <DungeonPanel
          sessionId={sessionId}
          meName={data?.me}
          initialTarget={activeNpc?.name || data?.me || ""}
          onClose={() => { setSubDungeon(false); void load(); notifyLedgerChanged("dungeon"); }}
        />
      )}

      {courtyardOpen && (
        <CourtyardPanel
          sessionId={sessionId}
          onClose={() => { setCourtyardOpen(false); void load(); notifyLedgerChanged("courtyard"); }}
        />
      )}

      {brothelOpen && (
        <BrothelPanel
          sessionId={sessionId}
          onClose={() => { setBrothelOpen(false); void load(); notifyLedgerChanged("brothel"); }}
        />
      )}

      {shopsOpen && (
        <TownLifePanel
          sessionId={sessionId}
          initialTab="shops"
          onClose={() => { setShopsOpen(false); void load(); notifyLedgerChanged("shops"); }}
          onDraft={(text) => {
            setShopsOpen(false);
            setDraftSeed(text);
            flash("已把这句带回下方推演话框——改不改都随你，发出去由正文接。");
          }}
        />
      )}

      {arenaLifeOpen && (
        <TownLifePanel
          sessionId={sessionId}
          initialTab="arena"
          onClose={() => { setArenaLifeOpen(false); void load(); notifyLedgerChanged("arena"); }}
          onDraft={(text) => {
            setArenaLifeOpen(false);
            setDraftSeed(text);
            flash("已把这句带回下方推演话框——改不改都随你，发出去由正文接。");
          }}
        />
      )}

      {capsOpen && (
        <div className="ts-caps-modal" onClick={() => setCapsOpen(false)}>
          <div className="ts-caps-box" onClick={(e) => e.stopPropagation()}>
            <div className="ts-caps-head">
              <span>往事记录</span>
              <button type="button" className="ts-close" onClick={() => setCapsOpen(false)}>关闭</button>
            </div>
            <div className="ts-caps-list">
              {(data?.capsules || []).length === 0 ? (
                <div style={{ color: "#9c8a75", fontSize: 12.5 }}>暂无记录。</div>
              ) : (
                (data?.capsules || []).map((c) => (
                  <div key={c.id} className="ts-cap-item">
                    <div>{c.summary}</div>
                    <small>第 {c.round} 轮 · {c.visibility === "public" ? "众人可见" : c.visibility === "secret" ? "秘事" : "现场"}</small>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
