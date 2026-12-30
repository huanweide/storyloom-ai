"use client";
/**
 * 心事 · 后台（v3.39.0；v3.41.0 大修；v3.42.0 势力档案册）
 * v3.42.0：势力不再是几行字——世界卡（设定：山门、门规、秘闻、主事人、被点到的人）与人物卡（此刻的门中人）融合成一本档案册；
 *    点门中人或世界卡里点到的人，就地翻开他的角色卡（头衔、身份、所属、来历、认不认得、是否主事）。
 * v3.41.0：
 *  · 因果账只读（清不清由真事说了算，界面上不再能手标状态）；
 *  · 势力独立页签：势力认知卡（门内自述、传闻、门规、风闻）+ 在场商议入门 + 真实功绩；
 *    不再有一键投效、一键记功的按钮；
 *  · 闭关：可填 年 + 个月；三样准备要看「真的备没备得齐」（接口查真人真物），没备齐的勾不了；结果显示真实成长与外界大事。
 */
import { useCallback, useEffect, useState } from "react";
import { onLedgerChanged } from "@/core/game/ledger-bus";
import { ScenePlayBar } from "./ScenePlayBar";

interface Milestone { id: string; text: string; done: boolean; doneRound?: number }
interface Wish { id: string; text: string; milestones: Milestone[]; status: "active" | "done" | "paused"; dueDay?: number; note?: string; createdRound: number }
interface KarmaEntry { id: string; kind: string; from: string; to: string; what: string; round: number; dueRound?: number; status: string; weight: number }
interface Plot { id: string; owner: string; allies: string[]; target: string; goal: string; status: string; progress: number; note?: string }
interface Aura { id: string; name: string; desc?: string; stacks: number; maxStacks: number; source?: string }
interface FactionFact { id: string; text: string; kind: string; round?: number }
interface FactionApp { round: number; decision: "accepted" | "trial" | "rejected"; rank?: string; reason: string; task?: string; note?: string }
interface FactionDeed { round: number; line: string; points: number }
interface FactionWorldEntry { title: string; content: string; category: string; categoryLabel: string; role: "seat" | "rule" | "lore" }
interface FactionWorldFigure { name: string; role: string; note: string; isLeader: boolean }
interface FactionWorldDossier { name: string; aliases: string[]; leader: string; seat?: string; brief: string; entries: FactionWorldEntry[]; figures: FactionWorldFigure[] }
interface FactionMemberCard {
  name: string; title: string; role: string; faction: string; background: string;
  known: boolean; hasSheet: boolean; alive: boolean; isMainLeader: boolean; isLeader: boolean; worldNote: string;
}
interface FactionCard {
  name: string; leader: string; members: string[]; knownMembers: string[]; memberCount: number;
  selfImage: string; outsiderView: string; creed: string; facts: FactionFact[]; lorePct: number;
  applications: FactionApp[]; standing: "none" | "trial" | "rejected" | "member";
  member?: { name: string; contribution: number; rank: string; joinedRound: number };
  contribution: number; rank?: string; deeds: FactionDeed[];
  /** v3.42.0：世界卡里关于此势力的档案 */
  world?: FactionWorldDossier | null;
  /** v3.42.0：门中人的角色卡摘要 */
  memberCards?: FactionMemberCard[];
}
interface Outcome {
  kind: string; yearsElapsed?: number; monthsElapsed?: number; extraMonths?: number; requestedYears?: number; requestedMonths?: number;
  years?: number; ageAfter?: number; reason: string; diary: string[]; cultivationGain?: number; fullyPrepared?: boolean;
  realm?: string; previousRealm?: string; breakthrough?: string; points?: number;
}
interface ChronicleDraft { kind: string; title: string; detail: string; place?: string; faction?: string }
interface SeclAvail { guards: { ok: boolean; names: string[]; reason: string }; wards: { ok: boolean; source: string; reason: string }; pills: { ok: boolean; items: Array<{ name: string; quantity: number }>; reason: string } }
interface Cultivation { points: number; realm: string; min: number; nextAt: number | null; nextName: string | null; progressPct: number }
interface SeclInfo {
  playerName: string; ageYears: number; lifespanYears: number; remainingYears: number; remainingMonths?: number; day: number;
  threats: Array<{ label: string; weight?: number }>; last: Outcome | null; maxYears: number;
  availability?: SeclAvail; cultivation?: Cultivation;
}

const KARMA_KIND: Record<string, string> = { promise: "约定", debt: "欠债", favor: "人情", grudge: "仇怨", betrayal: "背叛" };
const KARMA_STATUS: Record<string, string> = { open: "未了", settled: "已清", broken: "失信", festering: "结怨" };
const PLOT_STATUS: Record<string, string> = { lurking: "暗中酝酿", watching: "已盯上", closing_in: "快收网", done: "已了结", abandoned: "已收手" };
const OUTCOME_LABEL: Record<string, string> = { completed: "闭满出关", interrupted: "被人打断", died: "坐化于洞府" };
const FACT_KIND: Record<string, string> = { self: "门内自述", outsider: "外人眼里", deed: "亲历", event: "大事" };
interface OrderMemberView {
  name: string; realm: string; rank: string; role: string; onGuard: boolean; leader: boolean;
  dead: boolean; injured: boolean; location: string; merit: number; nextRankAt: number | null;
  gear: Array<{ slot: "held" | "accessory"; itemName: string; status: string; voucherId?: string; ready: boolean }>;
}
interface OrderSiteView {
  id: string; name: string; kind: "main" | "branch" | "outpost" | "secret";
  purpose: string; guardCount: number | null; here: boolean;
}
interface OrderKnownPerson {
  name: string; rank: string; roleLabel: string;
}
interface OrderMeetingView {
  id: string; round: number; siteName: string; attendees: string[]; guardsKept: string[];
  topic: string; decision: string; outcome: string;
}
interface OrderView {
  id?: string; name: string; base: string; creed: string; style?: string; ranks: string[];
  phase?: string; memberCount?: number | null; sizeTier?: Exclude<FactionTierKey, "all">; sizeRumor?: string;
  knownPeople?: OrderKnownPerson[];
  news: string; team: string[]; inside: boolean;
  sitesKnown?: OrderSiteView[]; canNegotiateHere?: boolean; negotiateSite?: string; hostsHere?: string[];
  mission?: string; destination?: string;
  recruitPolicy?: { minRealm?: string; requiredSkill?: string; openRecruit?: boolean };
  treasury?: { silver: number; materials: Record<string, number>; source: string };
  shortages?: Array<{ member: string; itemName: string; slot: "held" | "accessory"; reason: string }>;
  members?: OrderMemberView[];
  applications?: Array<{ name: string; round: number; decision: string; reason: string; rank?: string }>;
  vouchers?: Array<{ id: string; craftId: string; itemName: string; slot: string; issuedTo: string; status: string; actualOwner?: string }>;
  ledger?: Array<{ id: string; round: number; kind: string; actor: string; note: string; silverDelta: number }>;
  ledgerSummary?: { issuedCount: number; activeCount: number; lostCount: number; transferredCount: number; revokedCount: number; physicalCount: number; wornCount: number; spentSilver: number; balanced: boolean; anomalies: string[] };
  expedition?: { mission: string; destination: string; team: string[]; stage: string; returnRound: number; outcome?: string; summary?: string } | null;
  meetings?: OrderMeetingView[];
  canRecall?: boolean; canDispatch?: boolean;
}
const SITE_KIND_LABEL: Record<string, string> = { main: "总舵", branch: "分舵", outpost: "哨所", secret: "暗桩" };
const ORDER_VOUCHER_LABEL: Record<string, string> = { issued: "待领", claimed: "已领", lost: "遗失", revoked: "已撤", transferred: "已转手", missing: "未造" };
const STANDING_LABEL: Record<string, string> = { none: "未入", trial: "待核", rejected: "已拒", member: "门中" };
type FactionTierKey = "all" | "major" | "medium" | "minor" | "unknown";
const FACTION_TIERS: Array<{ key: Exclude<FactionTierKey, "all">; label: string }> = [
  { key: "major", label: "大宗" },
  { key: "medium", label: "中门" },
  { key: "minor", label: "小派" },
  { key: "unknown", label: "未详" },
];
function rumorTierOf(f: FactionCard, ord?: OrderView | null): { tier: Exclude<FactionTierKey, "all">; label: string } {
  if (ord?.sizeTier) return { tier: ord.sizeTier, label: ord.sizeRumor || "未详" };
  return { tier: "unknown", label: "未详" };
}
const CHRONICLE_KIND: Record<string, string> = { leader: "宗主更替", war: "战事", omen: "气运", realm: "秘境现世", other: "大事" };
const APPLY_LABEL: Record<string, string> = { accepted: "收下了", trial: "给了差事考核", rejected: "不收" };
const WORLD_ROLE_LABEL: Record<string, string> = { seat: "舆图 · 山门", rule: "门规 · 禁令", lore: "设定 · 秘闻" };

function fmtDur(months: number | undefined): string {
  const m = Math.max(0, Math.trunc(Number(months) || 0));
  const y = Math.floor(m / 12); const r = m % 12;
  if (y && r) return `${y} 年 ${r} 个月`;
  if (y) return `${y} 年`;
  return `${r} 个月`;
}

export function PlaybookPanel({ sessionId, disabled, onChanged }: { sessionId: string | null; disabled?: boolean; onChanged?: () => void }) {
  const [tab, setTab] = useState<"wish" | "karma" | "board" | "faction" | "secl">("wish");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [day, setDay] = useState(1);
  const [round, setRound] = useState(0);
  const [ledger, setLedger] = useState<KarmaEntry[]>([]);
  const [due, setDue] = useState<string[]>([]);
  const [karmaNote, setKarmaNote] = useState("");
  const [plots, setPlots] = useState<Plot[]>([]);
  const [auras, setAuras] = useState<Aura[]>([]);
  const [factions, setFactions] = useState<FactionCard[]>([]);
  const [idea, setIdea] = useState("");
  const [pickedTeam, setPickedTeam] = useState<string[]>([]);
  const [dispatchDest, setDispatchDest] = useState("");
  const [dispatchNote, setDispatchNote] = useState("");
  const [factionTier, setFactionTier] = useState<FactionTierKey>("all");
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [factionNote, setFactionNote] = useState("");
  const [selFaction, setSelFaction] = useState("");
  /** v3.42.0：在势力档案册里点开的那位门中人（角色卡）；空 = 正在看势力本身 */
  const [cardWho, setCardWho] = useState("");
  const [applyNote, setApplyNote] = useState("");
  const [factionMsg, setFactionMsg] = useState("");
  const [newWish, setNewWish] = useState("");
  const [newDue, setNewDue] = useState("");
  const [seclInfo, setSeclInfo] = useState<SeclInfo | null>(null);
  const [years, setYears] = useState("10");
  const [months, setMonths] = useState("0");
  const [focus, setFocus] = useState("");
  const [guards, setGuards] = useState(false);
  const [wards, setWards] = useState(false);
  const [pills, setPills] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<Outcome | null>(null);
  const [chronicle, setChronicle] = useState<ChronicleDraft[]>([]);
  const [linkedTasks, setLinkedTasks] = useState<Array<{ id: string; title: string; giver: string; pay: number; currency: string; stage: string; location?: string }>>([]);
  const [linkedContracts, setLinkedContracts] = useState<Array<{ id: string; withNpc: string; terms: string; status: string; round: number }>>([]);
  /** v3.92.0（P2）：统一约定视图（对话承诺 + 商铺/任务契约镜像，active / fulfilled / broken） */
  const [unifiedPromises, setUnifiedPromises] = useState<
    Array<{ id: string; source?: string; title: string; from: string; to: string; status: "active" | "fulfilled" | "broken"; round: number; knownBy?: string[] }>
  >([]);

  const getJson = useCallback(async (url: string) => {
    const r = await fetch(url, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) throw new Error(String(j.error || `请求失败 ${r.status}`));
    return j;
  }, []);

  const loadWish = useCallback(async () => {
    if (!sessionId) return;
    const j = await getJson(`/api/game/world/wish?sessionId=${encodeURIComponent(sessionId)}`);
    setWishes(j.wishes || []); setDay(j.day || 1); setRound(j.round || 0);
  }, [getJson, sessionId]);
  const loadLinked = useCallback(async () => {
    if (!sessionId) return;
    try {
      const [tj, twj] = await Promise.all([
        fetch(`/api/game/world/tasks?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null),
        fetch(`/api/game/world/town?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null),
      ]);
      if (tj?.ok) setLinkedTasks(Array.isArray(tj.active) ? tj.active : []);
      if (twj?.ok) setLinkedContracts(Array.isArray(twj.tradeContracts) ? twj.tradeContracts : []);
    } catch { /* 保持静默 */ }
  }, [sessionId]);
  useEffect(() => onLedgerChanged(() => { void loadLinked(); }), [loadLinked]);
  const loadKarma = useCallback(async () => {
    if (!sessionId) return;
    const j = await getJson(`/api/game/world/karma?sessionId=${encodeURIComponent(sessionId)}`);
    setLedger(j.ledger || []); setDue(j.due || []); setRound(j.round || 0); setKarmaNote(String(j.note || ""));
    setUnifiedPromises(Array.isArray(j.promises) ? j.promises : []);
  }, [getJson, sessionId]);
  useEffect(() => onLedgerChanged(() => { void loadKarma(); }), [loadKarma]);
  const loadBoard = useCallback(async () => {
    if (!sessionId) return;
    const j = await getJson(`/api/game/world/board?sessionId=${encodeURIComponent(sessionId)}`);
    setPlots(j.plots || []); setAuras(j.auras || []);
  }, [getJson, sessionId]);
  const loadFactions = useCallback(async () => {
    if (!sessionId) return;
    const j = await getJson(`/api/game/world/faction?sessionId=${encodeURIComponent(sessionId)}`);
    setOrders(j.orders||[]);setFactions(j.factions || []); setFactionNote(String(j.note || ""));
  }, [getJson, sessionId]);
  const loadSecl = useCallback(async () => {
    if (!sessionId) return;
    const j = await getJson(`/api/game/world/seclusion?sessionId=${encodeURIComponent(sessionId)}`);
    setSeclInfo({
      playerName: j.playerName || "", ageYears: j.ageYears || 0, lifespanYears: j.lifespanYears || 100,
      remainingYears: j.remainingYears || 0, remainingMonths: j.remainingMonths, day: j.day || 1,
      threats: j.threats || [], last: j.last || null, maxYears: j.maxYears || 300,
      availability: j.availability, cultivation: j.cultivation,
    });
  }, [getJson, sessionId]);

  const refresh = useCallback(async () => {
    if (!sessionId) return;
    setErr("");
    try {
      await Promise.all([loadWish(), loadKarma(), loadBoard(), loadFactions(), loadSecl(), loadLinked()]);
    } catch (e: any) {
      setErr(String(e?.message || e));
    }
  }, [loadWish, loadKarma, loadBoard, loadFactions, loadSecl, sessionId]);

  useEffect(() => { setLastOutcome(null); setChronicle([]); setFactionMsg(""); void refresh(); }, [refresh]);

  const post = useCallback(async (url: string, body: any) => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) throw new Error(String(j.error || `请求失败 ${r.status}`));
      return j;
    } catch (e: any) {
      setErr(String(e?.message || e));
      return null;
    } finally { setBusy(false); }
  }, [sessionId]);

  if (!sessionId) return <div className="pb-root"><div className="pb-empty">还没有进行中的故事——先开一局再来。</div></div>;

  const activeFaction = factions.find((f) => f.name === selFaction) || factions[0] || null;
  const activeOrder = activeFaction ? orders.find((o) => o.name === activeFaction.name) || null : null;
  const orderByName = new Map(orders.map((o) => [o.name, o]));
  const factionRows = factions.map((f) => {
    const info = rumorTierOf(f, orderByName.get(f.name) || null);
    return { faction: f, tier: info.tier, rumorLabel: info.label };
  });
  const tierGroups = FACTION_TIERS.map((t) => ({
    ...t,
    rows: factionRows
      .filter((r) => r.tier === t.key)
      .sort((a, b) => a.faction.name.localeCompare(b.faction.name, "zh-CN")),
  })).filter((g) => g.rows.length > 0);
  const visibleGroups = factionTier === "all" ? tierGroups : tierGroups.filter((g) => g.key === factionTier);
  const activeRumor = activeFaction ? rumorTierOf(activeFaction, activeOrder) : { tier: "unknown" as const, label: "未详" };
  const activeTierMeta = FACTION_TIERS.find((t) => t.key === activeRumor.tier);
  const av = seclInfo?.availability;
  const activeMembers = activeFaction?.memberCards || [];
  const activeWorld = activeFaction?.world || null;
  const cardMember = activeFaction && cardWho ? activeMembers.find((m) => m.name === cardWho) || null : null;
  /** 点一个人名：是本势力的人就在本页翻卡；只是被世界卡点到（如闯进宫的外人）就跳去他所属的势力再翻卡 */
  const openCharacter = (name: string) => {
    if (activeMembers.some((m) => m.name === name)) { setCardWho(name); return; }
    const host = factions.find((f) => (f.memberCards || []).some((m) => m.name === name));
    if (host) { setSelFaction(host.name); setCardWho(name); setFactionMsg(""); }
  };

  return (
    <div className="pb-root" data-testid="playbook-panel">
      <div className="pb-tabs" role="tablist">
        {([["wish", "心愿"], ["karma", "因果账"], ["board", "幕后台"], ["faction", "势力"], ["secl", "洞府"]] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`pb-tab${tab === k ? " is-on" : ""}`} onClick={() => setTab(k)}>{label}</button>
        ))}
        <span className="pb-meta">第 {round} 拍 · 故事第 {day} 日</span>
      </div>
      {err ? <div className="pb-err" role="alert">{err}</div> : null}

      {tab === "wish" && (
        <div className="pb-pane">
          <div className="pb-form">
            <input className="pb-input" aria-label="心愿" placeholder="心愿" value={newWish} onChange={(e) => setNewWish(e.target.value)} disabled={disabled || busy} />
            <input className="pb-input pb-input-sm" aria-label="期限" placeholder="日" inputMode="numeric" value={newDue} onChange={(e) => setNewDue(e.target.value.replace(/[^\d]/g, ""))} disabled={disabled || busy} />
            <button className="pb-btn" disabled={disabled || busy || !newWish.trim()} onClick={async () => {
              const j = await post("/api/game/world/wish", { action: "add", text: newWish, dueDay: Number(newDue) || undefined });
              if (j) { setNewWish(""); setNewDue(""); await loadWish(); onChanged?.(); }
            }}>立愿</button>
          </div>
          {!wishes.length ? <div className="pb-empty">暂无</div> : null}
          <div className="pb-list">
            {wishes.map((w) => {
              const doneN = w.milestones.filter((m) => m.done).length;
              const pct = w.milestones.length ? Math.round((doneN / w.milestones.length) * 100) : (w.status === "done" ? 100 : 0);
              const overdue = w.status === "active" && w.dueDay && day > w.dueDay;
              return (
                <div key={w.id} className={`pb-card${w.status === "done" ? " is-done" : ""}`}>
                  <div className="pb-card-top">
                    <b>{w.text}</b>
                    <span className={`pb-chip${overdue ? " is-bad" : ""}`}>{w.status === "done" ? "已了结" : w.status === "paused" ? "暂歇" : overdue ? "已过期" : "进行中"}</span>
                    {w.dueDay ? <span className="pb-sub">期限 第{w.dueDay}日</span> : null}
                    <button className="pb-x" aria-label={`删除心愿 ${w.text}`} disabled={disabled || busy} onClick={async () => { const j = await post("/api/game/world/wish", { action: "remove", wishId: w.id }); if (j) { await loadWish(); onChanged?.(); } }}>删</button>
                  </div>
                  <div className="pb-bar"><i style={{ width: `${pct}%` }} /></div>
                  <div className="pb-ms-list">
                    {w.milestones.map((m) => (
                      <button key={m.id} className={`pb-ms${m.done ? " is-done" : ""}`} aria-pressed={m.done} disabled={disabled || busy}
                        onClick={async () => { const j = await post("/api/game/world/wish", { action: "toggle", wishId: w.id, milestoneId: m.id }); if (j) { await loadWish(); onChanged?.(); } }}>
                        {m.done ? "✓" : "○"} {m.text}
                      </button>
                    ))}
                  </div>
                  {w.note ? <div className="pb-note">近况：{w.note}</div> : null}
                </div>
              );
            })}
          </div>

          <div style={{ marginTop: 14, paddingTop: 10, borderTop: "1px dashed rgba(120,98,66,0.28)", display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="pb-cap" style={{ fontWeight: 700, color: "#5e4933" }}>当前委托</div>
            {linkedTasks.length === 0 ? (
              <div className="pb-empty" style={{ padding: "8px 0" }}>暂无</div>
            ) : (
              linkedTasks.map((t) => (
                <div key={t.id} className="pb-card">
                  <div className="pb-card-top">
                    <b>{t.title}</b>
                    <span className="pb-chip">{t.stage === "active" ? "进行中" : "已接下"}</span>
                    <span className="pb-sub">{t.giver} · {t.pay} {t.currency}</span>
                  </div>
                </div>
              ))
            )}

            <div className="pb-cap" style={{ fontWeight: 700, color: "#5e4933", marginTop: 4 }}>已立约定</div>
            {unifiedPromises.length === 0 ? (
              <div className="pb-empty" style={{ padding: "8px 0" }}>暂无</div>
            ) : (
              [...unifiedPromises].reverse().slice(0, 8).map((c) => (
                <div key={c.id} className="pb-card" data-promise-id={c.id} data-promise-source={c.source || "chat"}>
                  <div className="pb-card-top">
                    <b>{c.title}</b>
                    <span className={`pb-chip${c.status === "broken" ? " is-bad" : ""}`}>
                      {c.status === "fulfilled" ? "已履约" : c.status === "broken" ? "已失信" : "生效中"}
                    </span>
                    <span className="pb-sub">{c.source === "trade" ? "契约 · " : ""}第 {c.round} 轮</span>
                  </div>
                  <div className="pb-note">{c.from} ⇄ {c.to}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "karma" && (
        <div className="pb-pane">
          {!ledger.length ? <div className="pb-empty">暂无</div> : null}
          <div className="pb-list">
            {ledger.map((e) => (
              <div key={e.id} className={`pb-card${e.status === "settled" ? " is-done" : ""}`}>
                <div className="pb-card-top">
                  <span className="pb-chip">{KARMA_KIND[e.kind] || e.kind}</span>
                  <span className={`pb-chip${e.status === "festering" || e.status === "broken" ? " is-bad" : ""}`}>{KARMA_STATUS[e.status] || e.status}{due.includes(e.id) ? " · 到期" : ""}</span>
                  <b>{e.from} → {e.to}</b>
                  <span className="pb-sub">第{e.round}拍{e.dueRound ? ` · 第${e.dueRound}轮` : ""}</span>
                </div>
                <div className="pb-line">{e.what}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "board" && (
        <div className="pb-pane">
          <div className="pb-sect">暗中图谋</div>
          {!plots.length ? <div className="pb-empty">暂无</div> : null}
          <div className="pb-list">
            {plots.map((p) => (
              <div key={p.id} className="pb-card">
                <div className="pb-card-top">
                  <span className={`pb-chip${p.status === "closing_in" ? " is-bad" : ""}`}>{PLOT_STATUS[p.status] || p.status}</span>
                  <b>{p.owner}{p.allies.length ? ` · ${p.allies.join("、")}` : ""}</b>
                  <span className="pb-sub">→ {p.target}</span>
                </div>
                <div className="pb-line">{p.goal}</div>
                {p.note ? <div className="pb-sub">{p.note}</div> : null}
              </div>
            ))}
          </div>

          <div className="pb-sect">气运</div>
          {!auras.length ? <div className="pb-empty">暂无</div> : (
            <div className="pb-list">
              {auras.map((a) => (
                <div key={a.id} className="pb-card">
                  <div className="pb-card-top"><b>{a.name}</b><span className="pb-chip">× {a.stacks} / {a.maxStacks}</span><span className="pb-sub">{a.source || ""}</span></div>
                  {a.desc ? <div className="pb-line">{a.desc}</div> : null}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "faction" && (
        <div className="pb-pane">
          <details className="pb-ord-create" open={!factions.length}>
            <summary>立新门</summary>
            <div className="pb-ord-create-body">
              <textarea
                className="pb-ord-textarea"
                aria-label="新门构想"
                maxLength={320}
                value={idea}
                onChange={(e) => setIdea(e.target.value)}
                placeholder="门名、理念、行事"
              />
              <div className="pb-row">
                <button className="pb-btn" disabled={busy || disabled || !idea.trim()} onClick={async () => {
                  const j = await post("/api/game/world/faction", { action: "organize", name: idea.trim() });
                  if (j?.ok) {
                    setIdea("");
                    await loadFactions();
                    setFactionTier("all");
                    setSelFaction(j.name);
                    setPickedTeam([]);
                    setFactionMsg(`${j.name}已立。`);
                  }
                }}>创立</button>
              </div>
            </div>
          </details>

          {!factions.length ? <div className="pb-empty">暂无</div> : (
            <>
              <div className="pb-fac-tierbar" role="group" aria-label="规模">
                <button type="button" className={`pb-tier-btn${factionTier === "all" ? " is-on" : ""}`} aria-pressed={factionTier === "all"} onClick={() => setFactionTier("all")}>
                  全部 <em>{factionRows.length}</em>
                </button>
                {tierGroups.map((g) => (
                  <button
                    key={g.key}
                    type="button"
                    className={`pb-tier-btn${factionTier === g.key ? " is-on" : ""}`}
                    aria-pressed={factionTier === g.key}
                    onClick={() => setFactionTier(g.key)}
                  >
                    {g.label} <em>{g.rows.length}</em>
                  </button>
                ))}
              </div>

              <div className="pb-fac-groups">
                {visibleGroups.map((g) => (
                  <section key={g.key} className={`pb-fac-group is-${g.key}`} aria-label={g.label}>
                    <div className="pb-fac-group-h">
                      <span className="pb-fac-group-dot" aria-hidden="true" />
                      <span>{g.label}</span>
                      <span className="pb-fac-group-count">{g.rows.length}</span>
                    </div>
                    <div className="pb-fac-list">
                      {g.rows.map(({ faction: f, rumorLabel }) => (
                        <button
                          key={f.name}
                          type="button"
                          className={`pb-fac-chip${activeFaction?.name === f.name ? " is-on" : ""}`}
                          aria-pressed={activeFaction?.name === f.name}
                          onClick={() => { setSelFaction(f.name); setFactionMsg(""); setCardWho(""); setPickedTeam([]); setDispatchDest(""); setDispatchNote(""); }}
                        >
                          {f.name}
                          <span className="pb-fac-chip-n"> · {f.standing === "member" ? (f.rank || "门中") : rumorLabel}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>

              {activeFaction ? (
                <div className={`pb-card pb-fac-card${cardMember ? " is-charcard" : ""}`} data-faction={activeFaction.name}>
                  {cardMember ? (
                    <div className="pb-charcard" data-character={cardMember.name}>
                      <div className="pb-charcard-top">
                        <button className="pb-btn pb-btn-sm pb-btn-ghost" onClick={() => setCardWho("")}>← {activeFaction.name}</button>
                      </div>
                      <div className="pb-charcard-id">
                        <div className="pb-charcard-seal" aria-hidden="true">{cardMember.name.slice(0, 1)}</div>
                        <div className="pb-charcard-who">
                          <b>{cardMember.name}</b>
                          <div className="pb-charcard-tags">
                            {cardMember.isMainLeader ? <span className="pb-chip is-gold">首领</span> : cardMember.isLeader ? <span className="pb-chip is-gold">核心</span> : <span className="pb-chip">门人</span>}
                            {cardMember.alive ? null : <span className="pb-chip is-bad">已故</span>}
                          </div>
                          <div className="pb-sub">{[cardMember.title, cardMember.role].filter(Boolean).join(" · ")}</div>
                        </div>
                      </div>
                      {cardMember.background ? <div className="pb-fac-row"><span className="pb-fac-k">来历</span><span className="pb-charcard-bg">{cardMember.background}</span></div> : null}
                      {cardMember.worldNote ? <div className="pb-fac-row"><span className="pb-fac-k">记闻</span><span>{cardMember.worldNote}</span></div> : null}
                    </div>
                  ) : (
                  <>
                  <div className="pb-fac-head">
                    <div className="pb-fac-seal" aria-hidden="true">{activeFaction.name.slice(0, 1)}</div>
                    <div className="pb-fac-title">
                      <b>{activeFaction.name}{activeOrder?.base ? ` · ${activeOrder.base}` : ""}</b>
                      {activeWorld && activeWorld.aliases.length > 1 ? <span className="pb-fac-alias">{activeWorld.aliases.slice(1).join(" · ")}</span> : null}
                      <div className="pb-fac-tags">
                        <span className="pb-chip">{STANDING_LABEL[activeFaction.standing] || activeFaction.standing}</span>
                        {activeFaction.rank ? <span className="pb-chip is-gold">{activeFaction.rank}</span> : null}
                        {activeTierMeta ? <span className="pb-chip pb-chip-dim">{activeRumor.label}</span> : null}
                        {activeOrder && !activeOrder.sitesKnown?.length ? <span className="pb-chip pb-chip-dim">据点未详</span> : null}
                        {activeOrder?.inside && activeOrder.phase ? <span className={`pb-chip${activeOrder.phase === "在外" || activeOrder.phase === "交锋" ? " is-bad" : " pb-chip-world"}`}>{activeOrder.phase}</span> : null}
                      </div>
                    </div>
                  </div>
                  {activeFaction.leader ? <div className="pb-fac-row"><span className="pb-fac-k">首领</span><span>{activeFaction.leader}</span></div> : null}
                  {activeOrder?.style ? <div className="pb-fac-row"><span className="pb-fac-k">行事</span><span>{activeOrder.style}</span></div> : null}
                  {activeOrder?.inside && activeOrder.ranks?.length ? (
                    <div className="pb-fac-row">
                      <span className="pb-fac-k">位阶</span>
                      <span className="pb-ord-ranks">
                        {activeOrder.ranks.map((rk, i) => (
                          <span key={"rk-" + rk} className="pb-ord-rank-step">
                            {i > 0 ? <span className="pb-ord-rank-sep" aria-hidden="true">→</span> : null}
                            <span>{rk}</span>
                          </span>
                        ))}
                      </span>
                    </div>
                  ) : null}

                  {activeOrder ? (
                    <section className="pb-ord-section" aria-label="堂口">
                      <div className="pb-ord-head">
                        <div className="pb-sect">{activeOrder.inside ? "堂口" : "据点"}</div>
                        {activeOrder.inside ? (
                          <button type="button" className="pb-btn pb-btn-sm pb-btn-ghost" disabled={busy || disabled} onClick={async () => {
                            const j = await post("/api/game/world/faction", { action: "recruit", name: activeOrder.name });
                            if (j?.ok) {
                              await loadFactions();
                              setFactionMsg(`${j.candidate?.name || "新人"}：${j.preview?.accepted ? "合意" : "拒收"}`);
                            }
                          }}>招人</button>
                        ) : null}
                      </div>

                      {activeOrder.sitesKnown?.length ? (
                        <div className="pb-wentries">
                          {activeOrder.sitesKnown.map((site) => (
                            <article key={"site-" + site.id} className={`pb-wentry${site.kind === "main" ? " is-rule" : " is-lore"}`}>
                              <div className="pb-wentry-h">
                                <span className={`pb-wentry-tag${site.kind === "main" ? " is-rule" : " is-lore"}`}>{SITE_KIND_LABEL[site.kind] || "据点"}</span>
                                <b>{site.name}</b>
                                {activeOrder.inside && site.guardCount != null ? <span className="pb-sub">把守 {site.guardCount}</span> : null}
                                {site.here ? <span className="pb-chip is-gold">在此</span> : null}
                              </div>
                            </article>
                          ))}
                        </div>
                      ) : (
                        <div className="pb-sub">据点未详</div>
                      )}

                      {activeOrder.inside && activeOrder.expedition && activeOrder.expedition.stage !== "done" ? (
                        <div className="pb-ord-banner">
                          <div className="pb-ord-banner-main">
                            <b>出勤</b> · {activeOrder.expedition.team.join("、")} → {activeOrder.expedition.destination}（{activeOrder.expedition.mission}）
                          </div>
                          {activeOrder.canRecall ? (
                            <button type="button" className="pb-btn pb-btn-sm" disabled={busy || disabled} onClick={async () => {
                              const j = await post("/api/game/world/faction", { action: "recall", name: activeOrder.name, note: dispatchNote.trim() || "撤回" });
                              if (j?.ok) { await loadFactions(); setFactionMsg("已撤回。"); }
                            }}>撤回</button>
                          ) : null}
                        </div>
                      ) : null}

                      {activeOrder.inside && activeOrder.treasury ? (
                        <>
                          <div className="pb-ord-stats">
                            <div className="pb-ord-stat">
                              <span className="pb-ord-stat-k">库银</span>
                              <span className="pb-ord-stat-v">{activeOrder.treasury.silver.toLocaleString("zh-CN")} 两</span>
                            </div>
                            <div className="pb-ord-stat">
                              <span className="pb-ord-stat-k">工料</span>
                              <span className="pb-ord-stat-v">{Object.entries(activeOrder.treasury.materials).map(([k, v]) => `${k}×${v}`).join("、") || "无"}</span>
                            </div>
                            {activeOrder.ledgerSummary ? (
                              <div className="pb-ord-stat">
                                <span className="pb-ord-stat-k">核账</span>
                                <span className={`pb-ord-stat-v${activeOrder.ledgerSummary.balanced ? " is-ok" : " is-warn"}`}>
                                  {activeOrder.ledgerSummary.balanced ? "相符" : "异常"}
                                </span>
                              </div>
                            ) : null}
                          </div>

                          {activeOrder.shortages?.length ? (
                            <div className="pb-ord-banner is-warn" role="status">
                              <div className="pb-ord-banner-main">
                                {activeOrder.shortages.slice(0, 3).map((s) => `${s.itemName}·${s.reason}`).join("；")}
                              </div>
                            </div>
                          ) : null}

                          {activeOrder.members?.length ? (
                            <>
                              <div className="pb-sect">名册</div>
                              <div className="pb-ord-roster">
                                {activeOrder.members.map((m) => {
                                  const canPick = !m.dead && !m.injured && m.location === activeOrder.base && m.gear.every((g) => g.ready);
                                  const checked = pickedTeam.includes(m.name);
                                  const away = !m.dead && m.location !== activeOrder.base;
                                  return (
                                    <div key={"om-" + activeOrder.name + "-" + m.name} className={`pb-ord-member${checked ? " is-picked" : ""}${m.dead ? " is-dead" : away ? " is-away" : ""}`}>
                                      <div className="pb-ord-m-top">
                                        <label className="pb-ord-check">
                                          <input
                                            type="checkbox"
                                            aria-label={m.name}
                                            disabled={!canPick || busy || disabled || activeOrder.canRecall}
                                            checked={checked}
                                            onChange={(e) => setPickedTeam((prev) => e.target.checked ? [...prev, m.name] : prev.filter((x) => x !== m.name))}
                                          />
                                          <span className="pb-member-seal" aria-hidden="true">{m.name.slice(0, 1)}</span>
                                          <span className="pb-ord-m-info">
                                            <span className="pb-ord-m-name">
                                              {m.name}
                                              {m.leader ? <em className="pb-member-flag">首领</em> : m.onGuard ? <em className="pb-member-flag">把守</em> : null}
                                              {m.dead ? <em className="pb-member-flag is-dead">故</em> : m.injured ? <em className="pb-member-flag is-dead">伤</em> : null}
                                            </span>
                                            <span className="pb-ord-m-meta">{m.rank} · {m.realm} · {m.location}</span>
                                          </span>
                                        </label>
                                      </div>
                                      {m.gear.length ? (
                                        <div className="pb-ord-gear">
                                          {m.gear.map((g) => (
                                            <span key={"og-" + m.name + "-" + g.slot} className={`pb-ord-gear-chip is-${g.status}`}>
                                              {g.itemName}·{ORDER_VOUCHER_LABEL[g.status] || g.status}
                                              {(g.status === "missing" || g.status === "revoked" || g.status === "lost") ? (
                                                <button type="button" className="pb-ord-gear-act" disabled={busy || disabled} onClick={async () => {
                                                  const j = await post("/api/game/world/faction", { action: "craft", name: activeOrder.name, member: m.name, slot: g.slot, requestId: `ui-${activeOrder.name}-${m.name}-${g.slot}-${Date.now()}` });
                                                  if (j?.ok) { await loadFactions(); setFactionMsg(`${m.name}已领${g.itemName}。`); }
                                                }}>造领</button>
                                              ) : null}
                                              {g.voucherId && (g.status === "claimed" || g.status === "transferred") ? (
                                                <button type="button" className="pb-ord-gear-act" disabled={busy || disabled} onClick={async () => {
                                                  const j = await post("/api/game/world/faction", { action: "revoke", name: activeOrder.name, voucherId: g.voucherId, reason: "挂失" });
                                                  if (j?.ok) { await loadFactions(); setFactionMsg(`已挂失。`); }
                                                }}>挂失</button>
                                              ) : null}
                                            </span>
                                          ))}
                                        </div>
                                      ) : null}
                                    </div>
                                  );
                                })}
                              </div>
                            </>
                          ) : null}

                          {!activeOrder.canRecall ? (
                            <div className="pb-ord-dispatch">
                              <input className="pb-input" aria-label="出队目的地" placeholder={activeOrder.destination || "目的地"} value={dispatchDest} onChange={(e) => setDispatchDest(e.target.value)} disabled={busy || disabled} />
                              <input className="pb-input" aria-label="组队目的" placeholder="事由" value={dispatchNote} onChange={(e) => setDispatchNote(e.target.value)} disabled={busy || disabled} />
                              <button type="button" className="pb-btn" disabled={busy || disabled || !dispatchNote.trim()} onClick={async () => {
                                const j = await post("/api/game/world/faction", {
                                  action: "dispatch",
                                  name: activeOrder.name,
                                  note: dispatchNote.trim(),
                                  destination: dispatchDest.trim() || undefined,
                                  members: pickedTeam.length ? pickedTeam : undefined,
                                });
                                if (j?.ok) {
                                  setDispatchNote(""); setDispatchDest(""); setPickedTeam([]);
                                  await loadFactions();
                                  setFactionMsg("已出队。");
                                }
                              }}>出队{pickedTeam.length ? ` (${pickedTeam.length})` : ""}</button>
                            </div>
                          ) : null}

                          {activeOrder.ledgerSummary ? (
                            <details className="pb-ord-drawer">
                              <summary>账册 · 支出 {activeOrder.ledgerSummary.spentSilver.toLocaleString("zh-CN")} 两</summary>
                              <div className="pb-ord-drawer-body">
                                {activeOrder.ledgerSummary.anomalies.map((a, idx) => (
                                  <div key={"an-" + idx} className="pb-ord-ledger-row"><span>{a}</span></div>
                                ))}
                                {(activeOrder.ledger || []).slice(-10).map((l) => (
                                  <div key={"lg-" + l.id} className="pb-ord-ledger-row">
                                    <span>第{l.round}拍 · {l.note}</span>
                                    {l.silverDelta ? (
                                      <span className={`pb-ord-ledger-amt${l.silverDelta < 0 ? " is-neg" : ""}`}>
                                        {l.silverDelta > 0 ? "+" : ""}{l.silverDelta.toLocaleString("zh-CN")} 两
                                      </span>
                                    ) : null}
                                  </div>
                                ))}
                              </div>
                            </details>
                          ) : null}

                          {activeOrder.meetings?.length ? (
                            <details className="pb-ord-drawer">
                              <summary>议事 · {activeOrder.meetings.length}</summary>
                              <div className="pb-ord-drawer-body">
                                {activeOrder.meetings.slice(-6).reverse().map((mt) => (
                                  <div key={"mt-" + mt.id} className="pb-ord-ledger-row">
                                    <span>第{mt.round}拍 · {mt.siteName} · {mt.topic}：{mt.decision}</span>
                                  </div>
                                ))}
                              </div>
                            </details>
                          ) : null}

                          {activeOrder.applications?.length ? (
                            <details className="pb-ord-drawer">
                              <summary>录拒 · {activeOrder.applications.length}</summary>
                              <div className="pb-ord-drawer-body">
                                {activeOrder.applications.slice(-8).map((a, idx) => (
                                  <div key={"ap-" + idx} className="pb-ord-ledger-row">
                                    <span>第{a.round}拍 · {a.name} · {a.decision === "accepted" ? "录" : a.decision === "rejected" ? "拒" : "缓"} · {a.reason}</span>
                                  </div>
                                ))}
                              </div>
                            </details>
                          ) : null}
                        </>
                      ) : null}
                    </section>
                  ) : null}

                  {activeWorld && (activeWorld.entries.length || activeWorld.seat) ? (
                    <section className="pb-fac-world" aria-label="旧录">
                      <div className="pb-sect">旧录</div>
                      {activeWorld.seat ? <div className="pb-fac-row"><span className="pb-fac-k">所在</span><span>{activeWorld.seat}</span></div> : null}
                      {activeWorld.entries.length ? (
                        <div className="pb-wentries">
                          {activeWorld.entries.map((e, i) => (
                            <article key={i} className={`pb-wentry is-${e.role}`}>
                              <div className="pb-wentry-h">
                                <span className={`pb-wentry-tag is-${e.role}`}>{WORLD_ROLE_LABEL[e.role] || e.categoryLabel}</span>
                                <b>{e.title}</b>
                              </div>
                              <p className="pb-wentry-c">{e.content}</p>
                            </article>
                          ))}
                        </div>
                      ) : null}
                    </section>
                  ) : null}

                  {/* 冰山原则：只显示真正认识的真人 + 职位 */}
                  {activeOrder?.inside ? null : (
                    (activeOrder?.knownPeople?.length || activeMembers.length) ? (
                      <section className="pb-fac-members" aria-label="已知门人">
                        <div className="pb-sect">已知门人</div>
                        <div className="pb-members">
                          {activeOrder?.knownPeople?.length
                            ? activeOrder.knownPeople.map((p) => {
                                const mc = activeMembers.find((m) => m.name === p.name);
                                return (
                                  <button key={p.name} type="button" className="pb-member" data-member={p.name} onClick={() => mc && setCardWho(p.name)}>
                                    <span className="pb-member-seal" aria-hidden="true">{p.name.slice(0, 1)}</span>
                                    <span className="pb-member-main">
                                      <span className="pb-member-name">{p.name}</span>
                                      <span className="pb-member-sub">{p.roleLabel}</span>
                                    </span>
                                  </button>
                                );
                              })
                            : activeMembers.map((m) => (
                                <button key={m.name} type="button" className="pb-member" data-member={m.name} onClick={() => setCardWho(m.name)}>
                                  <span className="pb-member-seal" aria-hidden="true">{m.name.slice(0, 1)}</span>
                                  <span className="pb-member-main">
                                    <span className="pb-member-name">{m.name}{m.alive ? null : <em className="pb-member-flag is-dead">故</em>}</span>
                                    <span className="pb-member-sub">{[m.title, m.role].filter(Boolean).join(" · ") || "门人"}</span>
                                  </span>
                                </button>
                              ))}
                        </div>
                      </section>
                    ) : null
                  )}

                  {(activeFaction.selfImage || activeFaction.outsiderView || activeFaction.creed || activeFaction.facts.length) ? (
                    <section className="pb-fac-known" aria-label="风闻">
                      <div className="pb-sect">风闻</div>
                      {activeFaction.selfImage ? <div className="pb-fac-row"><span className="pb-fac-k">自称</span><span>{activeFaction.selfImage}</span></div> : null}
                      {activeFaction.outsiderView ? <div className="pb-fac-row"><span className="pb-fac-k">传闻</span><span>{activeFaction.outsiderView}</span></div> : null}
                      {activeFaction.creed ? <div className="pb-fac-row"><span className="pb-fac-k">门规</span><span>{activeFaction.creed}</span></div> : null}
                      {activeFaction.facts.length ? (
                        <div className="pb-fac-facts">
                          {activeFaction.facts.map((fa) => (
                            <div key={fa.id} className="pb-line"><span className="pb-chip">{FACT_KIND[fa.kind] || fa.kind}</span> {fa.text}</div>
                          ))}
                        </div>
                      ) : null}
                    </section>
                  ) : null}

                  {activeFaction.standing === "member" && activeFaction.deeds.length ? (
                    <div className="pb-fac-deeds">
                      <div className="pb-card-top"><b>功绩</b><span className="pb-sub">{activeFaction.contribution} 点 · {activeFaction.rank}</span></div>
                      {activeFaction.deeds.slice(0, 6).map((d, i) => (
                        <div key={i} className="pb-line">第{d.round}拍 · {d.line}（+{d.points}）</div>
                      ))}
                    </div>
                  ) : null}
                  </>
                  )}

                  {cardMember ? null : (
                  <>
                  {activeFaction.standing !== "member" && activeOrder?.canNegotiateHere ? (
                    <div className="pb-form">
                      <input className="pb-input" aria-label="当面商议入门的话" placeholder={activeOrder.hostsHere?.join("、") || "来意"} value={applyNote} onChange={(e) => setApplyNote(e.target.value)} disabled={disabled || busy} />
                      <button className="pb-btn" disabled={disabled || busy} onClick={async () => {
                        const j = await post("/api/game/world/faction", { action: "apply", name: activeFaction.name, note: applyNote });
                        if (j) {
                          if (j.view) setFactions((list) => list.map((f) => f.name === j.view.name ? j.view : f));
                          const d = j.decision || {};
                          setFactionMsg(d.decision === "accepted" ? `已入「${d.rank || "外门"}」。` : d.decision === "trial" ? `待核：${d.task || ""}` : `未收：${d.reason || ""}`);
                          setApplyNote(""); await loadFactions(); onChanged?.();
                        }
                      }}>商议入门</button>
                    </div>
                  ) : null}
                  {factionMsg ? <div className="pb-result" role="status">{factionMsg}</div> : null}

                  <div className="pb-row">
                    <button className="pb-btn pb-btn-sm pb-btn-ghost" disabled={disabled || busy} onClick={async () => {
                      const j = await post("/api/game/world/faction", { action: "scout", name: activeFaction.name });
                      if (j) {
                        if (j.view) setFactions((list) => list.map((f) => f.name === j.view.name ? j.view : f));
                        await loadFactions();
                        setFactionMsg((j.facts || []).length ? `新闻 ${(j.facts || []).length} 条` : (j.reason || "无所得"));
                      }
                    }}>打听</button>
                  </div>
                  </>
                  )}
                </div>
              ) : null}
            </>
          )}
        </div>
      )}

      {tab === "secl" && (
        <div className="pb-pane" data-testid="cave-dwelling-panel">
          {!seclInfo ? <div className="pb-empty">正在读取洞府与修为…</div> : (
            <>
              <div className="pb-card">
                <div className="pb-card-top">
                  <b>{seclInfo.playerName || "—"} · 洞府</b>
                  <span className="pb-sub">{seclInfo.ageYears} 岁 · 寿元 {seclInfo.lifespanYears} 岁 · 余 {seclInfo.remainingYears} 年 · 故事第 {seclInfo.day} 日</span>
                </div>
                {seclInfo.cultivation ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
                    <div className="pb-card-top">
                      <span className="pb-chip is-gold">{seclInfo.cultivation.realm}</span>
                      <span className="pb-sub">
                        功力 {seclInfo.cultivation.points}
                        {seclInfo.cultivation.nextAt ? ` / ${seclInfo.cultivation.nextAt}` : "（已至顶）"}
                        {seclInfo.cultivation.nextName ? ` · 下一境 ${seclInfo.cultivation.nextName} · ${seclInfo.cultivation.progressPct}%` : " · 前路已尽"}
                      </span>
                    </div>
                    <div style={{ height: 7, borderRadius: 999, background: "rgba(140,108,68,0.18)", overflow: "hidden" }} aria-label={`修为进度 ${seclInfo.cultivation.progressPct}%`}>
                      <div style={{ height: "100%", width: `${Math.max(2, Math.min(100, seclInfo.cultivation.progressPct || 0))}%`, background: "linear-gradient(90deg, #b87b35, #d9a452)", transition: "width 0.3s ease" }} />
                    </div>
                  </div>
                ) : null}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                  <span
                    title={av?.guards.reason || ""}
                    style={{ fontSize: 11.5, padding: "2px 8px", borderRadius: 999, border: `1px solid ${av?.guards.ok ? "#5f9d7e" : "#cbb79a"}`, background: av?.guards.ok ? "rgba(63,128,96,0.12)" : "rgba(120,100,75,0.08)", color: av?.guards.ok ? "#2e6448" : "#78634a" }}
                  >
                    护法：{av ? (av.guards.ok ? av.guards.names.join("、") : "暂无") : "—"}
                  </span>
                  <span
                    title={av?.wards.reason || ""}
                    style={{ fontSize: 11.5, padding: "2px 8px", borderRadius: 999, border: `1px solid ${av?.wards.ok ? "#5f9d7e" : "#cbb79a"}`, background: av?.wards.ok ? "rgba(63,128,96,0.12)" : "rgba(120,100,75,0.08)", color: av?.wards.ok ? "#2e6448" : "#78634a" }}
                  >
                    阵法：{av ? (av.wards.ok ? av.wards.source : "未备") : "—"}
                  </span>
                  <span
                    title={av?.pills.reason || ""}
                    style={{ fontSize: 11.5, padding: "2px 8px", borderRadius: 999, border: `1px solid ${av?.pills.ok ? "#5f9d7e" : "#cbb79a"}`, background: av?.pills.ok ? "rgba(63,128,96,0.12)" : "rgba(120,100,75,0.08)", color: av?.pills.ok ? "#2e6448" : "#78634a" }}
                  >
                    丹药：{av ? (av.pills.ok ? av.pills.reason : "未备") : "—"}
                  </span>
                  <span
                    style={{ fontSize: 11.5, padding: "2px 8px", borderRadius: 999, border: `1px solid ${seclInfo.threats.length ? "#c27a66" : "#cbb79a"}`, background: seclInfo.threats.length ? "rgba(165,68,50,0.1)" : "rgba(120,100,75,0.08)", color: seclInfo.threats.length ? "#8f3326" : "#78634a" }}
                  >
                    {seclInfo.threats.length ? `外界盯梢：${seclInfo.threats.length} 桩` : "眼下清静"}
                  </span>
                </div>
                {seclInfo.threats.length ? (
                  <div className="pb-sub" style={{ marginTop: 4 }}>
                    {seclInfo.threats.map((t) => t.label).join("；")}
                  </div>
                ) : null}
              </div>

              <ScenePlayBar
                sessionId={sessionId}
                tone="paper"
                sceneLabel="洞府"
                quickPrompts={[
                  "闭目调息休息，养足精神",
                  "练习功法，沉淀修为求精进",
                  "研习技艺心得，琢磨提升",
                  "静心潜修数日，看外界有何变化",
                  "清点洞府阵法、丹药与随身之物",
                ]}
                placeholder="在洞府中休息、练功、研习或闭关冲境（直连主正文同源推演）…"
                onTurnDone={() => {
                  void loadSecl();
                  void loadWish();
                  onChanged?.();
                }}
              />

              {(lastOutcome || seclInfo.last) ? (() => {
                const o: Outcome = (lastOutcome || seclInfo.last)!;
                const dur = typeof o.monthsElapsed === "number" ? fmtDur(o.monthsElapsed) : `${o.yearsElapsed ?? o.years ?? 0} 年`;
                const gainLine = typeof o.cultivationGain === "number"
                  ? `修为进境：+${o.cultivationGain} 点${o.breakthrough ? ` · 破境：${o.previousRealm} → ${o.breakthrough}` : o.realm ? ` · 当前境界：${o.realm}（功力 ${o.points ?? "—"}）` : ""}`
                  : "";
                return (
                  <details className="pb-card" style={{ cursor: "pointer" }}>
                    <summary className="pb-card-top" style={{ listStyle: "none" }}>
                      <b>过往闭关记录 · {OUTCOME_LABEL[o.kind] || o.kind}</b>
                      <span className="pb-sub">{dur} · 出关时 {o.ageAfter ?? "—"} 岁</span>
                    </summary>
                    <div className="pb-line" style={{ marginTop: 6 }}>{o.reason}</div>
                    {(o.diary || []).map((d, i) => <div key={i} className="pb-diary">{d}</div>)}
                    {gainLine ? <div className="pb-sub">{gainLine}</div> : null}
                    {chronicle.length ? (
                      <div className="pb-chronicle">
                        <div className="pb-sect">那些年外界发生的大事</div>
                        {chronicle.map((c, i) => (
                          <div key={i} className="pb-line">· 〔{CHRONICLE_KIND[c.kind] || c.kind}〕{c.title}：{c.detail}</div>
                        ))}
                      </div>
                    ) : null}
                  </details>
                );
              })() : null}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default PlaybookPanel;
