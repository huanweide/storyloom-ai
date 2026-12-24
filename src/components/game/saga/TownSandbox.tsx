"use client";

/**
 * TownSandbox —— 正常烟火城镇主界面（v3.91.0）
 *
 * 秩序回归正常城镇：
 *   - 顶栏与浮卡优先「告示 / 回春堂 / 行商街」公开去处；
 *   - 黑市 / 幽阁 / 擂台 / 暗牢收在右侧暗处分隔后，不喧宾夺主；
 *   - 完整保留原版 MerchantPanel（行商街 8 类铺子）与 TaskPanel（告示栏谈价接活）；
 *   - 彻底去除工程黑话与多余括号，留白克制。
 */
import "@/styles/town-sandbox.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { listDistrictBuildings, type DistrictBuildingId } from "@/core/game/district";
import { notifyLedgerChanged, onLedgerChanged } from "@/core/game/ledger-bus";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { TownMarketDrawer, type MarketTab } from "./TownMarketDrawer";
import { TaskPanel } from "./TaskPanel";
import { ArenaDrawer } from "./ArenaDrawer";
import { DungeonPanel } from "./DungeonPanel";

export type TownVenueId = "market" | "merchant-street" | "blackmarket" | "erotic-shop" | "arena" | "dungeon";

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

const API_VENUE_MAP: Record<TownVenueId, string> = {
  market: "market",
  "merchant-street": "shop",
  blackmarket: "blackmarket",
  "erotic-shop": "erotic",
  arena: "arena",
  dungeon: "dungeon",
};

interface ActBtn {
  ico: string;
  label: string;
  sub: string;
  fill?: string;
  open?: "shop" | "erotic" | "black" | "slave" | "merchant" | "tasks" | "arena" | "dungeon" | "caps";
  go?: TownVenueId;
}

const VENUE_ACTIONS: Record<TownVenueId, ActBtn[]> = {
  market: [
    { ico: "榜", label: "任务告示栏", sub: "短工与悬赏", open: "tasks" },
    { ico: "行", label: "行商街", sub: "药铺、布庄、茶寮与兵刃", open: "merchant" },
    { ico: "商", label: "回春堂", sub: "买卖、讲价与盘铺", open: "shop" },
    { ico: "问", label: "打听街口闲话", sub: "听听近日风声", fill: "我靠在街口檐下，向人打听今日坊市的新鲜事。" },
    { ico: "暗", label: "拐入巷尾暗处", sub: "黑市与地下去处", go: "blackmarket" },
  ],
  "merchant-street": [
    { ico: "铺", label: "回春堂货架", sub: "买卖与盘铺经营", open: "shop" },
    { ico: "行", label: "逛整条行商街", sub: "各色掌柜铺子", open: "merchant" },
    { ico: "议", label: "讲价讨搭头", sub: "凭交情谈条件", fill: "我压低声音，问多买两件能不能便宜些。" },
    { ico: "聊", label: "同掌柜叙旧", sub: "熟客往来", fill: "我与掌柜搭话寒暄，顺便打听近期谁在收货。" },
    { ico: "街", label: "回集市主街", sub: "灯火集市", go: "market" },
  ],
  blackmarket: [
    { ico: "幽", label: "幽阁", sub: "器具与试戴", open: "erotic" },
    { ico: "奴", label: "奴隶市场", sub: "买入或烙印转卖", open: "slave" },
    { ico: "禁", label: "黑门暗铺", sub: "禁制与毒散", open: "black" },
    { ico: "验", label: "验看眼前人", sub: "询身世与底价", fill: "我走近仔细验看此人，问底价多少。" },
    { ico: "街", label: "返回主街", sub: "灯火集市", go: "market" },
  ],
  "erotic-shop": [
    { ico: "幽", label: "幽阁货架", sub: "柳姨坐堂", open: "erotic" },
    { ico: "议", label: "议价立约", sub: "谈价或换条件", fill: "我与柳姨谈条件：若肯便宜些，我答应你一件事。" },
    { ico: "出", label: "带状走街", sub: "照此刻状态出门", fill: "我照此刻真实的衣着与束缚状态，掀帘走出外街。" },
    { ico: "黑", label: "回黑门暗巷", sub: "禁忌与奴隶", go: "blackmarket" },
  ],
  arena: [
    { ico: "斗", label: "进铁栅擂台", sub: "押注、观战或上台", open: "arena" },
    { ico: "喊", label: "场边喊话", sub: "插手战局", fill: "我站在铁栅外沉声喝令，提醒场上之人留神侧面。" },
    { ico: "记", label: "近期战事", sub: "既往目击", open: "caps" },
    { ico: "街", label: "返回主街", sub: "灯火集市", go: "market" },
  ],
  dungeon: [
    { ico: "牢", label: "推开暗牢门", sub: "看守与静室", open: "dungeon" },
    { ico: "律", label: "立下规矩", sub: "持续约束", fill: "我立下一条规矩：未得准许，不得自行违背我的界限。" },
    { ico: "安", label: "安抚近身", sub: "松开半分", fill: "我凑近石壁松开半分束缚，低声安抚。" },
    { ico: "街", label: "返回主街", sub: "灯火集市", go: "market" },
  ],
};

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
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [dialogue, setDialogue] = useState<{ who: string; you?: string; reply: string; note?: string; coherence?: string } | null>(null);
  const [marketTab, setMarketTab] = useState<MarketTab | null>(null);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [arenaOpen, setArenaOpen] = useState(false);
  const [subDungeon, setSubDungeon] = useState(false);
  const [capsOpen, setCapsOpen] = useState(false);
  const [awayOpen, setAwayOpen] = useState(false);

  const buildings = useMemo(() => listDistrictBuildings().filter((b) => b.status === "open"), []);
  const curBuilding = useMemo(() => buildings.find((b) => b.id === venue) || buildings[0], [buildings, venue]);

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

  // v3.94：城镇面板与角色卡联动——在角色卡里改了关系四轴/声望/衣装后，
  // 页面 onClose 会广播一次账本变化；这里保持挂载并重读 /api/game/world/town，
  // 右侧数字不用退出城镇就能刷新。窗口重新聚焦/回到标签页也走同一订阅。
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

    if (venue === "dungeon") {
      const local = data.cards.filter((c) => c.isSelf || c.imprisoned);
      const away = data.cards.filter((c) => !c.isSelf && !c.dead && !c.imprisoned && c.isTownNpc);
      return { localCards: local, awayCards: away };
    }

    const others = data.cards.filter((c) => !c.isSelf && !c.dead);
    const inVenue = others.filter((c) => c.townVenue === apiV);
    const partyAndPresent = others.filter((c) => c.townVenue !== apiV && (partySet.has(c.name) || presentSet.has(c.name)));
    // 集市主街：只把城镇常驻掌柜/熟人放在本城，远方男主与异地人物一律收进「不在本城」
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

  const switchVenue = (id: DistrictBuildingId) => {
    if (id !== "market" && id !== "merchant-street" && id !== "blackmarket" && id !== "erotic-shop" && id !== "arena" && id !== "dungeon") return;
    setVenue(id);
    setDialogue(null);
    setErr("");
    if (data) {
      const apiV = API_VENUE_MAP[id];
      const nextCard = id === "dungeon"
        ? (data.cards.find((c) => c.imprisoned) || data.cards.find((c) => c.isSelf))
        : (data.cards.find((c) => !c.isSelf && !c.dead && c.townVenue === apiV)
          || data.cards.find((c) => !c.isSelf && !c.dead && (c.isTownNpc || c.townVenue === "shop"))
          || data.cards.find((c) => c.isSelf));
      if (nextCard) setTargetName(nextCard.name);
    }
  };

  const sendSay = async (raw?: string) => {
    const say = String(raw ?? text).trim();
    if (!say || busy || !activeNpc) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/game/world/town", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          venue: API_VENUE_MAP[venue],
          target: activeNpc.name,
          text: say,
        }),
      });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setErr(j?.error || "未应声"); return; }
      setDialogue({
        who: activeNpc.name,
        you: say,
        reply: String(j.reply || ""),
        note: Array.isArray(j.appliedNotes) && j.appliedNotes.length ? j.appliedNotes.join(" · ") : undefined,
        coherence: j.coherence?.requiresLeave ? String(j.coherence.notice || "") : undefined,
      });
      setText("");
      await load();
      notifyLedgerChanged("dungeon");
    } catch {
      setErr("网络不稳");
    } finally {
      setBusy(false);
    }
  };

  const runAction = (a: ActBtn) => {
    if (a.go) { switchVenue(a.go); return; }
    if (a.open === "shop" || a.open === "erotic" || a.open === "black" || a.open === "slave") { setMarketTab(a.open); return; }
    if (a.open === "merchant") { setMarketTab("merchant"); return; }
    if (a.open === "tasks") { setTasksOpen(true); return; }
    if (a.open === "arena") { setArenaOpen(true); return; }
    if (a.open === "dungeon") { setSubDungeon(true); return; }
    if (a.open === "caps") { setCapsOpen(true); return; }
    if (a.fill) setText(a.fill);
  };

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

        {/* 快捷栏：公开城镇秩序在前，隐秘暗处收后 */}
        <div className="ts-strip">
          <button type="button" className="ts-slot" onClick={() => setTasksOpen(true)} title="任务告示栏"><b>榜</b><small>告示</small></button>
          <button type="button" className="ts-slot" onClick={() => setMarketTab("shop")} title="回春堂"><b>商</b><small>铺子</small></button>
          <button type="button" className="ts-slot" onClick={() => setMarketTab("merchant")} title="行商百货"><b>行</b><small>行商</small></button>
          <button type="button" className="ts-slot" onClick={() => setCapsOpen(true)} title="往事记录"><b>记</b><small>{data?.capsules.length ?? 0}</small></button>
          <span className="ts-slot-div" aria-hidden="true" />
          <button type="button" className="ts-slot is-dim" onClick={() => setMarketTab("black")} title="黑市"><b>黑</b><small>黑市</small></button>
          <button type="button" className="ts-slot is-dim" onClick={() => setMarketTab("erotic")} title="幽阁"><b>幽</b><small>幽阁</small></button>
          <button type="button" className="ts-slot is-dim" onClick={() => setArenaOpen(true)} title="地下竞技场"><b>斗</b><small>擂台</small></button>
          <button type="button" className="ts-slot is-dim" onClick={() => setSubDungeon(true)} title="暗牢"><b>牢</b><small>暗牢</small></button>
        </div>

        <div className="ts-mid">
          <div className="ts-actions">
            {VENUE_ACTIONS[venue].map((a) => (
              <button key={a.label} type="button" className="ts-act-btn" onClick={() => runAction(a)}>
                <span className="ts-act-ico" aria-hidden="true">{a.ico}</span>
                <span>{a.label}<small>{a.sub}</small></span>
              </button>
            ))}
          </div>

          <div className="ts-travel-wrap">
            <div className="ts-mini-col">
              <button type="button" className="ts-mini-box" onClick={() => setTasksOpen(true)} title="查看今日委托">
                <b>榜</b>
                <span>告示栏</span>
              </button>
              <button type="button" className="ts-mini-box" onClick={() => setMarketTab("merchant")} title="逛行商街">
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

        <div className="ts-dialogue">
          <div className="ts-dlg-head">
            <span><b>{curBuilding?.name || "集市"}</b>　面对：<b>{activeNpc?.name || "—"}</b></span>
          </div>
          {err && <div className="ts-coherence" role="alert">{err}</div>}
          {dialogue?.coherence && <div className="ts-coherence">{dialogue.coherence}</div>}
          <div className="ts-dlg-body" aria-live="polite">
            {dialogue ? (
              <>
                {dialogue.you && <div style={{ color: "#e6c99b", marginBottom: 4 }}>你：{dialogue.you}</div>}
                <div>
                  {dialogue.reply}
                  {dialogue.note && <span style={{ marginLeft: 8, fontSize: 11.5, color: "#9fe2c2" }}>{dialogue.note}</span>}
                </div>
              </>
            ) : (
              curBuilding?.blurb || "在此处直接开口即可。"
            )}
          </div>
          <form className="ts-dlg-form" onSubmit={(e) => { e.preventDefault(); void sendSay(); }}>
            <input
              value={text}
              maxLength={200}
              disabled={busy || !activeNpc}
              placeholder={data?.meStatus?.gagged
                ? "口球堵着嘴，只能唔唔地示意…"
                : `对${activeNpc?.name || "眼前人"}说话或行动…`}
              onChange={(e) => setText(e.target.value)}
            />
            <button type="submit" disabled={busy || !text.trim() || !activeNpc}>
              {busy ? "应声中…" : "发送"}
            </button>
          </form>
          {lastLog && (
            <div className="ts-cap-bar">
              <span>近事：{lastLog.summary}</span>
              <button type="button" onClick={() => setCapsOpen(true)} style={{ background: "none", border: 0, color: "#c9e7d8", cursor: "pointer", fontSize: 11, textDecoration: "underline" }}>全部</button>
            </div>
          )}
        </div>
      </section>

      <aside className="ts-right" aria-label="人物">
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
          {venueCards.map((c) => (
            <button
              key={c.name}
              type="button"
              className={`ts-roster-btn${activeNpc?.name === c.name ? " is-on" : ""}`}
              onClick={() => { setTargetName(c.name); setDialogue(null); }}
            >
              <span className="ts-mini-av"><AvatarImg url={c.avatarUrl} name={c.name} /></span>
              <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                <b>{c.name}</b>
                <small style={{ display: "block", fontSize: 11.5, opacity: 0.85 }}>{c.imprisoned ? "在押" : (c.title || c.role)}</small>
              </span>
            </button>
          ))}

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
                      onClick={() => { setTargetName(c.name); setDialogue(null); }}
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
