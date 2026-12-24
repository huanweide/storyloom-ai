"use client";

/**
 * TownSandbox —— 城镇沙盒 RPG 主界面（v3.88.0）
 *
 * 复刻经典沙盒 RPG 沉浸式布局（斯瑞拍板）：
 *   1. 全屏真实开源实拍背景（public/game/ward/*.jpg，零 AI 绘图，随地点实时切换）；
 *   2. 顶部细羊皮纸金属铆钉状态栏 + 快捷图标带（衣/缚/律/罚/记）；
 *   3. 左侧浮层 5–6 条质感入口按钮（切子视图或填入底部对话栏）；
 *   4. 右中侧竖列 `前往` 地点切换栏（集/商/黑/斗/牢）；
 *   5. 最右侧真实角色卡头像栏（主角本人 + 当前聚焦真卡 NPC + 同场/城镇名册可切换）；
 *   6. 底部就地对话与封装推演条（**不跳正文页、不爆正文字数上限**，自动蒸馏 ≤80 字记忆胶囊）。
 */
import "@/app/town-sandbox.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { listDistrictBuildings, type DistrictBuildingId } from "@/core/game/district";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import { TownMarketDrawer } from "./TownMarketDrawer";
import { DungeonPanel } from "./DungeonPanel";

export type TownVenueId = "market" | "merchant-street" | "blackmarket" | "erotic-shop" | "arena" | "dungeon";

interface TownCard {
  name: string;
  isSelf: boolean;
  title: string;
  role: string;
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

interface TownCapsule {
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
  capsules: TownCapsule[];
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
  open?: "shop" | "erotic" | "black" | "slave" | "dungeon" | "caps";
  go?: TownVenueId;
}

const VENUE_ACTIONS: Record<TownVenueId, ActBtn[]> = {
  market: [
    { ico: "问", label: "打听街口闲话", sub: "填入对话直接问人", fill: "我靠在街口檐下，向人打听今日坊市与地下擂台的新消息。" },
    { ico: "工", label: "看招工短笺", sub: "问今日活计与工钱", fill: "我查看街边招工短笺，问有没有报酬稳当的差事。" },
    { ico: "商", label: "走进商业街", sub: "买卖双向 · 讲价", go: "merchant-street" },
    { ico: "黑", label: "掀开黑门", sub: "黑市 · 奴隶与道具", go: "blackmarket" },
    { ico: "斗", label: "地下竞技场", sub: "全员真卡可参战", go: "arena" },
  ],
  "merchant-street": [
    { ico: "铺", label: "打开商业街双向货架", sub: "买 / 卖透明 · 收价 40%", open: "shop" },
    { ico: "卖", label: "出手随身旧货", sub: "就地向掌柜询收价", open: "shop" },
    { ico: "议", label: "讲价 / 讨搭头", sub: "按掌柜性子裁定", fill: "我压低声音，问多买两件能不能便宜一成再搭个添头。" },
    { ico: "聊", label: "同掌柜叙旧", sub: "记下熟客往来胶囊", fill: "我与掌柜搭话寒暄，顺便打听近期谁在城里大批收货。" },
    { ico: "黑", label: "转入巷尾黑门", sub: "看禁忌货与活人买卖", go: "blackmarket" },
  ],
  blackmarket: [
    { ico: "幽", label: "转去幽阁情趣铺", sub: "柳姨当家 · 口球/分腿器/试戴", go: "erotic-shop" },
    { ico: "奴", label: "打开奴隶市场", sub: "买入进暗牢 / 烙印出售", open: "slave" },
    { ico: "禁", label: "看禁忌货架", sub: "皮鞭 / 禁制符 / 蚀骨散", open: "black" },
    { ico: "验", label: "验看右侧待售者", sub: "询身世、性子与底价", fill: "我走近仔细验看此人，问陆九爷她识字几许、最低多少肯放。" },
    { ico: "卖", label: "挂牌售卖在押者", sub: "须先热铁烙印", open: "slave" },
  ],
  "erotic-shop": [
    { ico: "铺", label: "打开幽阁情趣货架", sub: "柳姨常驻 · 浮层不遮店长", open: "erotic" },
    { ico: "试", label: "当场试戴器具", sub: "口球 / 分腿器 / 眼罩即刻同步", open: "erotic" },
    { ico: "议", label: "讲价 / 谈条件 / 威压", sub: "真答应就上 Buff 改价", fill: "我压低声音与柳姨谈条件：若能便宜些或给我下次免费，我答应你一个要求。" },
    { ico: "出", label: "带状态出门走街", sub: "裸体/分腿器/口球自由推演", fill: "我保持眼下真实的衣着与束缚状态，掀帘悄悄走向外街暗巷。" },
    { ico: "黑", label: "回黑门暗巷", sub: "找陆九爷看禁忌与奴隶", go: "blackmarket" },
  ],
  arena: [
    { ico: "战", label: "亲自下场迎战", sub: "以真身入铁栅擂台", fill: "我报上名号，自己翻入铁栅擂台挑战今日擂主。" },
    { ico: "派", label: "派右侧人物上场", sub: "全员真卡 NPC 皆可打", fill: "我向铁疤递牌，让眼前此人登上下一场擂台。" },
    { ico: "喊", label: "场边喊话干预", sub: "自由输入左右战局", fill: "我站在铁栅外沉声喝令，提醒场上之人侧身避开重击。" },
    { ico: "注", label: "押注观战", sub: "公开目击与声望结算", fill: "我在台边押上一百灵石，盯着场内双方招式走势。" },
    { ico: "记", label: "看近期战报胶囊", sub: "独立封存不占正文", open: "caps" },
  ],
  dungeon: [
    { ico: "牢", label: "打开 3D 暗牢空间", sub: "姿态 / 束缚 / 留痕", open: "dungeon" },
    { ico: "律", label: "定规则条款", sub: "不许自慰 / 禁高潮 / 回报", fill: "我立下一条持续规矩：今后未得准许，不得自行违背我定下的界限。" },
    { ico: "罚", label: "核对惩罚与阈值", sub: "低阈无效 · 连重麻木", fill: "我冷声斥责并收紧绳结，试探此人此刻能承受几分压力。" },
    { ico: "欢", label: "亲密与安抚", sub: "推依赖防崩溃", fill: "我凑近石壁松开半分束缚，低声安抚并亲吻对方的额角。" },
    { ico: "出", label: "带出门 / 公开露出", sub: "触发目击与信念传播", fill: "我为其披上薄袍，准备带出门走入坊市让人窥见。" },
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
  const [dialogue, setDialogue] = useState<{ who: string; you?: string; reply: string; cap?: string; coherence?: string } | null>(null);
  const [marketTab, setMarketTab] = useState<"shop" | "erotic" | "black" | "slave" | null>(null);
  const [subDungeon, setSubDungeon] = useState(false);
  const [capsOpen, setCapsOpen] = useState(false);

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
      setErr("网络不稳，未能连上城镇。");
    }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    document.body.classList.add("ts-panel-open");
    return () => { document.body.classList.remove("ts-panel-open"); };
  }, []);

  const pcCard = useMemo(() => data?.cards.find((c) => c.isSelf) || null, [data]);

  // 当前场地的推荐真卡 NPC（确保每个场地切进去都能看见对应真人头像！）
  const venueCards = useMemo(() => {
    if (!data) return [];
    const apiV = API_VENUE_MAP[venue];
    if (venue === "dungeon") {
      return data.cards.filter((c) => c.isSelf || c.imprisoned);
    }
    const matched = data.cards.filter((c) => !c.isSelf && !c.dead && c.townVenue === apiV);
    const others = data.cards.filter((c) => !c.isSelf && !c.dead && c.townVenue !== apiV).slice(0, 6);
    return [...matched, ...others];
  }, [data, venue]);

  const activeNpc = useMemo(() => {
    if (!data) return null;
    if (targetName) {
      const found = data.cards.find((c) => c.name === targetName);
      if (found) return found;
    }
    return venueCards[0] || pcCard;
  }, [data, targetName, venueCards, pcCard]);

  // 切换场地时，自动切换聚焦到该场地对应的第一位真卡 NPC（如黑市→苏婉/陆九爷，竞技场→厉行云）
  const switchVenue = (id: DistrictBuildingId) => {
    if (id !== "market" && id !== "merchant-street" && id !== "blackmarket" && id !== "erotic-shop" && id !== "arena" && id !== "dungeon") return;
    setVenue(id);
    setDialogue(null);
    setErr("");
    if (data) {
      const apiV = API_VENUE_MAP[id];
      const nextCard = id === "dungeon"
        ? (data.cards.find((c) => c.imprisoned) || data.cards.find((c) => c.isSelf))
        : (data.cards.find((c) => !c.isSelf && !c.dead && c.townVenue === apiV) || data.cards.find((c) => !c.isSelf));
      if (nextCard) setTargetName(nextCard.name);
    }
  };

  const sendCapsule = async (raw?: string) => {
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
      if (!r.ok || !j?.ok) { setErr(j?.error || "推演未成"); return; }
      setDialogue({
        who: activeNpc.name,
        you: say,
        reply: String(j.reply || ""),
        cap: String(j.capsule?.summary || ""),
        coherence: j.coherence?.requiresLeave ? String(j.coherence.notice || "") : undefined,
      });
      setText("");
      await load();
      notifyLedgerChanged("dungeon");
    } catch {
      setErr("网络不稳，未能完成封装推演。");
    } finally {
      setBusy(false);
    }
  };

  const runAction = (a: ActBtn) => {
    if (a.go) { switchVenue(a.go); return; }
    if (a.open === "shop" || a.open === "erotic" || a.open === "black" || a.open === "slave") { setMarketTab(a.open); return; }
    if (a.open === "dungeon") { setSubDungeon(true); return; }
    if (a.open === "caps") { setCapsOpen(true); return; }
    if (a.fill) setText(a.fill);
  };

  const curBg = curBuilding?.bgUrl || "/game/ward/town-street.jpg";
  const lastCap = data?.capsules?.[0];

  return (
    <div className="ts-overlay" role="dialog" aria-modal="true" aria-label="城镇沙盒">
      {/* 顶部细羊皮纸金属铆钉状态栏 */}
      <header className="ts-top">
        <div className="ts-top-left">
          <span>第 {data?.round ?? "—"} 轮</span>
          <span className="ts-top-sep">|</span>
          <span>钱囊：{data ? `${data.wallet.amount} ${data.wallet.currency}` : "—"}</span>
          <span className="ts-top-sep">|</span>
          <span>执法关注：{data?.attitude.enforcementAttention ?? 0}（{data?.attitude.levelLabel || "平静"}）</span>
          <span className="ts-top-sep">|</span>
          <span className="ts-top-place">城镇 · {curBuilding?.name || "街口"}{data?.currentPlace ? `（主线位于：${data.currentPlace}）` : ""}</span>
          {data?.journey && (
            <span className="ts-journey-pill">
              赶路中：{data.journey.to} {data.journey.legIndex}/{data.journey.totalLegs} 段
            </span>
          )}
        </div>
        <button type="button" className="ts-close" onClick={onClose}>返回正文 ✕</button>
      </header>

      {/* 主舞台：全屏开源实拍背景 */}
      <section className="ts-stage">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="ts-bg-img" src={curBg} alt={`${curBuilding?.name || "城镇"}实景`} />
        <div className="ts-vignette" aria-hidden="true" />

        {/* 顶部快捷图标槽 */}
        <div className="ts-strip">
          <button type="button" className="ts-slot" onClick={() => setSubDungeon(true)} title="打开 3D 暗牢与受缚素体"><b>牢</b><small>3D</small></button>
          <button type="button" className="ts-slot" onClick={() => setMarketTab("shop")} title="打开商业街双向货架"><b>商</b><small>铺子</small></button>
          <button type="button" className="ts-slot" onClick={() => setMarketTab("black")} title="黑市器具与奴隶"><b>具</b><small>道具</small></button>
          <button type="button" className="ts-slot" onClick={() => { switchVenue("dungeon"); setText("我查核她目前受约束的规则条款。"); }} title="规则条款"><b>律</b><small>规则</small></button>
          <button type="button" className="ts-slot" onClick={() => { switchVenue("dungeon"); setText("我核对她此刻的惩罚阈值与承受状态。"); }} title="惩罚阈值"><b>罚</b><small>阈值</small></button>
          <span className="ts-slot-div" aria-hidden="true" />
          <button type="button" className="ts-slot" onClick={() => setCapsOpen(true)} title="查看封装推演记忆胶囊"><b>记</b><small>{data?.capsules.length ?? 0}条</small></button>
        </div>

        {/* 中区：左浮质感按钮条 + 右竖 Travel 切换栏 */}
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
              <button type="button" className="ts-mini-box is-bars" onClick={() => setSubDungeon(true)} title="直接推开暗牢 3D 空间">
                <b>牢</b>
                <span>在押 {data?.prisonerCount ?? 0}</span>
              </button>
              <button type="button" className="ts-mini-box" onClick={() => switchVenue("blackmarket")} title="进入黑市·奴隶市场">
                <b>黑</b>
                <span>道具·奴隶</span>
              </button>
            </div>
            <nav className="ts-travel" aria-label="切换城镇场地">
              <span className="ts-travel-h">前往</span>
              {buildings.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  data-venue={b.id}
                  title={`${b.name} · ${b.blurb}`}
                  className={`ts-tbtn${venue === b.id ? " is-on" : ""}`}
                  onClick={() => switchVenue(b.id)}
                >
                  {b.glyph}
                </button>
              ))}
            </nav>
          </div>
        </div>

        {/* 底部就地对话与封装推演条 */}
        <div className="ts-dialogue">
          <div className="ts-dlg-head">
            <span>
              <b>{curBuilding?.name || "城镇"}</b> · 当前面对：<b>{activeNpc?.name || "—"}</b>
              {activeNpc?.isSelf ? "（本人独处）" : (activeNpc?.title ? `（${activeNpc.title}）` : "")}
            </span>
            <span>封装推演 · 不跳正文 · 不占正文字数上限</span>
          </div>
          {err && <div className="ts-coherence" role="alert">{err}</div>}
          {dialogue?.coherence && <div className="ts-coherence">{dialogue.coherence}</div>}
          <div className="ts-dlg-body" aria-live="polite">
            {dialogue ? (
              <>
                {dialogue.you && <div style={{ color: "#e6c99b", marginBottom: 4 }}>你：{dialogue.you}</div>}
                <div>{dialogue.reply}</div>
              </>
            ) : (
              curBuilding?.blurb || "在此处直接输入对话或行动，系统会按右侧真卡人物与当前场地就地推演。"
            )}
          </div>
          <form
            className="ts-dlg-form"
            onSubmit={(e) => { e.preventDefault(); void sendCapsule(); }}
          >
            <input
              value={text}
              maxLength={200}
              disabled={busy || !activeNpc}
              placeholder={`直接对${activeNpc?.name || "眼前人"}说话或行动（封装在本场地，不跳正文）…`}
              onChange={(e) => setText(e.target.value)}
            />
            <button type="submit" disabled={busy || !text.trim() || !activeNpc}>
              {busy ? "推演中…" : "在此处推演"}
            </button>
          </form>
          <div className="ts-cap-bar">
            <span>
              {dialogue?.cap
                ? `已封存记忆胶囊：${dialogue.cap}`
                : (lastCap ? `最新胶囊：${lastCap.summary}` : "尚无封装记忆胶囊——发起对话/交易/调教后自动蒸馏。")}
            </span>
            <button type="button" onClick={() => setCapsOpen(true)} style={{ background: "none", border: 0, color: "#c9e7d8", cursor: "pointer", fontSize: 11, textDecoration: "underline" }}>
              全部记忆 ({data?.capsules.length ?? 0})
            </button>
          </div>
        </div>
      </section>

      {/* 最右侧真实角色卡头像栏（主角本人 + 当前聚焦 NPC + 场地名册） */}
      <aside className="ts-right" aria-label="人物角色卡">
        {pcCard && (
          <div className="ts-card is-pc">
            <div className="ts-card-top">
              <div className="ts-avatar">
                <AvatarImg url={pcCard.avatarUrl} name={pcCard.name} />
              </div>
            </div>
            <div className="ts-card-meta">
              <strong>{pcCard.name}（本人）</strong>
              <small>主线所在：{data?.currentPlace || "未详"}</small>
            </div>
          </div>
        )}

        {activeNpc && (
          <div className="ts-card">
            <span className="ts-grade">
              {activeNpc.isSelf ? "本人" : activeNpc.forSale ? `待售 ${activeNpc.slavePrice ?? ""}` : activeNpc.arenaRank ? `斗 · ${activeNpc.arenaRank}` : "真卡"}
            </span>
            <div className="ts-card-top">
              <div className="ts-avatar">
                <AvatarImg url={activeNpc.avatarUrl} name={activeNpc.name} />
              </div>
              <div className="ts-axes-col">
                <span className="ts-ax aff" title="好感">{activeNpc.axes.affection}</span>
                <span className="ts-ax tru" title="信任">{activeNpc.axes.trust}</span>
                <span className="ts-ax des" title="情动">{activeNpc.axes.desire}</span>
                <span className="ts-ax fea" title="畏惧">{activeNpc.axes.fear}</span>
                <span className="ts-ax mem" title="胶囊记忆">记</span>
              </div>
            </div>
            <div className="ts-card-meta">
              <strong>{activeNpc.name}</strong>
              <small>{activeNpc.role || activeNpc.title}</small>
            </div>
          </div>
        )}

        <div className="ts-roster">
          <div className="ts-roster-h">本场地真实角色卡（点切换）</div>
          {venueCards.slice(0, 7).map((c) => (
            <button
              key={c.name}
              type="button"
              className={`ts-roster-btn${activeNpc?.name === c.name ? " is-on" : ""}`}
              onClick={() => { setTargetName(c.name); setDialogue(null); }}
            >
              <span className="ts-mini-av"><AvatarImg url={c.avatarUrl} name={c.name} /></span>
              <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                <b>{c.name}</b>
                <small style={{ display: "block", fontSize: 10, opacity: 0.8 }}>
                  {c.isSelf ? "本人自调" : c.imprisoned ? "在押" : c.forSale ? `待售 · ${c.slavePrice ?? ""}` : c.title}
                </small>
              </span>
            </button>
          ))}
        </div>
      </aside>

      {/* 子面板：沙盒真人店长商店（商业街 / 幽阁情趣铺 / 黑市禁忌 / 奴隶市场） */}
      {marketTab && (
        <TownMarketDrawer
          sessionId={sessionId}
          sagaId={data?.sagaId}
          initialTab={marketTab}
          onClose={() => { setMarketTab(null); void load(); }}
          onChanged={() => { void load(); notifyLedgerChanged("market"); }}
        />
      )}

      {/* 子面板：3D 硬核暗牢 */}
      {subDungeon && (
        <DungeonPanel
          sessionId={sessionId}
          meName={data?.me}
          initialTarget={activeNpc?.name || data?.me || ""}
          onClose={() => { setSubDungeon(false); void load(); notifyLedgerChanged("dungeon"); }}
        />
      )}

      {/* 胶囊记忆抽屉 */}
      {capsOpen && (
        <div className="ts-caps-modal" onClick={() => setCapsOpen(false)}>
          <div className="ts-caps-box" onClick={(e) => e.stopPropagation()}>
            <div className="ts-caps-head">
              <span>已封存经历胶囊（共 {data?.capsules.length ?? 0} 条 · 不占主正文）</span>
              <button type="button" className="ts-close" onClick={() => setCapsOpen(false)}>关闭</button>
            </div>
            <div className="ts-caps-list">
              {(data?.capsules || []).length === 0 ? (
                <div style={{ color: "#9c8a75", fontSize: 12.5 }}>还没有封存记录。在城镇各处对话、交易、竞技或暗牢推演后，自动浓缩成一句话记忆保存在此。</div>
              ) : (
                (data?.capsules || []).map((c) => (
                  <div key={c.id} className="ts-cap-item">
                    <div>{c.summary}</div>
                    <small>第 {c.round} 轮 · {c.venue} · 知情范围：{c.visibility === "public" ? "公开目击" : c.visibility === "secret" ? "仅当事双方" : "现场目击"}</small>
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
