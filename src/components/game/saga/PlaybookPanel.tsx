"use client";
/**
 * 心事 · 后台（v3.39.0；v3.41.0 大修；v3.42.0 势力档案册）
 * v3.42.0：势力不再是几行字——世界卡（设定：山门、门规、秘闻、主事人、被点到的人）与人物卡（此刻的门中人）融合成一本档案册；
 *    点门中人或世界卡里点到的人，就地翻开他的角色卡（头衔、身份、所属、来历、认不认得、是否主事）。
 * v3.41.0：
 *  · 因果账只读（清不清由真事说了算，界面上不再能手标状态）；
 *  · 势力独立页签：势力认知卡（自称、外人眼里、门规、见闻——慢慢打听才丰满）+ 投帖自荐（由对方裁断）+ 真实功绩；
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
const STANDING_LABEL: Record<string, string> = { none: "尚未入门", trial: "考核中", rejected: "投过帖·被拒", member: "门中人" };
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
    setFactions(j.factions || []); setFactionNote(String(j.note || ""));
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
          <div className="pb-cap">心愿是你自己想做成的事——写进提示词后会自然多出相关的路，但不会替你宣布已经做成。到期没做成只会变成变数。</div>
          <div className="pb-form">
            <input className="pb-input" aria-label="新的心愿" placeholder="想做什么？例如：先活下去；再查清太阴炉鼎的来历；最后逃出圣殿" value={newWish} onChange={(e) => setNewWish(e.target.value)} disabled={disabled || busy} />
            <input className="pb-input pb-input-sm" aria-label="期限（第几个故事日，可不填）" placeholder="期限·日" inputMode="numeric" value={newDue} onChange={(e) => setNewDue(e.target.value.replace(/[^\d]/g, ""))} disabled={disabled || busy} />
            <button className="pb-btn" disabled={disabled || busy || !newWish.trim()} onClick={async () => {
              const j = await post("/api/game/world/wish", { action: "add", text: newWish, dueDay: Number(newDue) || undefined });
              if (j) { setNewWish(""); setNewDue(""); await loadWish(); onChanged?.(); }
            }}>立愿</button>
          </div>
          {!wishes.length ? <div className="pb-empty">还没有心愿。写一句你最想在这故事里做成的事。</div> : null}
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
              <div className="pb-empty" style={{ padding: "8px 0" }}>暂无进行中的委托。可在城镇「告示栏」接取并谈价。</div>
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
              <div className="pb-empty" style={{ padding: "8px 0" }}>暂无约定。与掌柜、雇主谈妥的条件，或你亲口应下的承诺，都会统一记在这里。</div>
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
          <div className="pb-cap">{karmaNote || "这本账是别人记在心里的：恩、怨、应下的、欠下的、背弃的——都由真事记上，也由真事了清。这里只给你看，不能手改。"}</div>
          {!ledger.length ? <div className="pb-empty">还没有旧账。答应过什么、被谁救过、跟谁翻过脸，都会记在这里。</div> : null}
          <div className="pb-list">
            {ledger.map((e) => (
              <div key={e.id} className={`pb-card${e.status === "settled" ? " is-done" : ""}`}>
                <div className="pb-card-top">
                  <span className="pb-chip">{KARMA_KIND[e.kind] || e.kind}</span>
                  <span className={`pb-chip${e.status === "festering" || e.status === "broken" ? " is-bad" : ""}`}>{KARMA_STATUS[e.status] || e.status}{due.includes(e.id) ? " · 已到期" : ""}</span>
                  <b>{e.from} → {e.to}</b>
                  <span className="pb-sub">第{e.round}拍{e.dueRound ? ` · 第${e.dueRound}轮到期` : ""}</span>
                </div>
                <div className="pb-line">{e.what}</div>
              </div>
            ))}
          </div>
          <div className="pb-sub">想清账？去故事里把欠的还上、把应下的做到、把结了怨的去解开——账自然会变。点按钮是清不掉的。</div>
        </div>
      )}

      {tab === "board" && (
        <div className="pb-pane">
          <div className="pb-sect">暗中图谋</div>
          <div className="pb-cap">有人背着你定下了事，而且会真的做：你逃跑、离开、去某处时，他们会出手。只有图谋里点到的人知道。</div>
          {!plots.length ? <div className="pb-empty">还没有人暗中图谋什么。日子久了、话传多了，自然会有。</div> : null}
          <div className="pb-list">
            {plots.map((p) => (
              <div key={p.id} className="pb-card">
                <div className="pb-card-top">
                  <span className={`pb-chip${p.status === "closing_in" ? " is-bad" : ""}`}>{PLOT_STATUS[p.status] || p.status}</span>
                  <b>{p.owner}{p.allies.length ? `（同伙：${p.allies.join("、")}）` : ""}</b>
                  <span className="pb-sub">→ 对着 {p.target}</span>
                </div>
                <div className="pb-line">{p.goal}</div>
                <div className="pb-bar pb-bar-red"><i style={{ width: `${p.progress}%` }} /></div>
                <div className="pb-sub">推进到 {p.progress}%{p.note ? ` · 缘由：${p.note}` : ""}</div>
              </div>
            ))}
          </div>

          <div className="pb-sect">气运 · 叠层</div>
          {!auras.length ? <div className="pb-empty">身上还没有挂着什么气运。</div> : (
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
          <div className="pb-cap">{factionNote || "这些都是别人门里的事：你只知道你听过的、见过的。想多知道一些，要么在故事里跟门中人打交道，要么托人打听。"}</div>
          {!factions.length ? <div className="pb-empty">故事里还没听说过什么成形的势力。</div> : (
            <>
              <div className="pb-fac-list">
                {factions.map((f) => (
                  <button key={f.name} className={`pb-fac-chip${activeFaction?.name === f.name ? " is-on" : ""}`} aria-pressed={activeFaction?.name === f.name} onClick={() => { setSelFaction(f.name); setFactionMsg(""); setCardWho(""); }}>
                    {f.name}<span className="pb-sub"> {f.standing === "member" ? (f.rank || "门中人") : STANDING_LABEL[f.standing]}</span>
                  </button>
                ))}
              </div>
              {activeFaction ? (
                <div className={`pb-card pb-fac-card${cardMember ? " is-charcard" : ""}`} data-faction={activeFaction.name}>
                  {cardMember ? (
                    /* ── v3.42.0：角色卡 —— 从势力档案册里点开的那位门中人 ── */
                    <div className="pb-charcard" data-character={cardMember.name}>
                      <div className="pb-charcard-top">
                        <button className="pb-btn pb-btn-sm pb-btn-ghost" onClick={() => setCardWho("")}>← 返回「{activeFaction.name}」</button>
                        <span className="pb-sub">角色卡</span>
                      </div>
                      <div className="pb-charcard-id">
                        <div className="pb-charcard-seal" aria-hidden="true">{cardMember.name.slice(0, 1)}</div>
                        <div className="pb-charcard-who">
                          <b>{cardMember.name}</b>
                          <div className="pb-charcard-tags">
                            {cardMember.isMainLeader ? <span className="pb-chip is-gold">首领</span> : cardMember.isLeader ? <span className="pb-chip is-gold">核心人物</span> : <span className="pb-chip">门中人</span>}
                            {cardMember.known ? <span className="pb-chip">你认得</span> : <span className="pb-chip pb-chip-dim">尚未谋面</span>}
                            {cardMember.alive ? null : <span className="pb-chip is-bad">已故</span>}
                            {cardMember.hasSheet ? null : <span className="pb-chip pb-chip-dim">仅见于世界卡</span>}
                          </div>
                          <div className="pb-sub">{[cardMember.title, cardMember.role].filter(Boolean).join(" · ") || "人物卡上还没写头衔与身份"}</div>
                        </div>
                      </div>
                      <div className="pb-fac-row"><span className="pb-fac-k">所属</span><span>{cardMember.faction === activeFaction.name ? cardMember.faction : `${activeFaction.name}${cardMember.faction ? `（人物卡自述：${cardMember.faction}）` : ""}`}</span></div>
                      <div className="pb-fac-row"><span className="pb-fac-k">来历</span><span className="pb-charcard-bg">{cardMember.background || (cardMember.hasSheet ? "人物卡上还没写来历。" : "还没有这个人的详细人物卡——只在世界卡里见过这个名字。")}</span></div>
                      {cardMember.worldNote ? <div className="pb-fac-row"><span className="pb-fac-k">世界卡</span><span>{cardMember.worldNote}</span></div> : null}
                      <div className="pb-sub">这是「{activeFaction.name}」里的一员。这里只读；人物卡的来历与头衔会在故事里慢慢补全。</div>
                    </div>
                  ) : (
                  <>
                  <div className="pb-fac-head">
                    <div className="pb-fac-seal" aria-hidden="true">{activeFaction.name.slice(0, 1)}</div>
                    <div className="pb-fac-title">
                      <b>{activeFaction.name}</b>
                      {activeWorld && activeWorld.aliases.length > 1 ? <span className="pb-fac-alias">亦称「{activeWorld.aliases.slice(1).join("」「")}」</span> : null}
                      <div className="pb-fac-tags">
                        <span className="pb-chip">{STANDING_LABEL[activeFaction.standing] || activeFaction.standing}</span>
                        {activeFaction.rank ? <span className="pb-chip is-gold">{activeFaction.rank}</span> : null}
                        {activeWorld && (activeWorld.entries.length || activeWorld.figures.length) ? <span className="pb-chip pb-chip-world">世界卡 · 有载</span> : null}
                        <span className="pb-sub">认知丰满度 {activeFaction.lorePct}%</span>
                      </div>
                    </div>
                  </div>
                  <div className="pb-fac-row"><span className="pb-fac-k">首领</span><span>{activeFaction.leader || "尚未探明"}{activeWorld && activeWorld.leader && activeWorld.leader === activeFaction.leader ? <span className="pb-sub">（世界卡所载）</span> : null}</span></div>

                  {activeWorld && (activeWorld.entries.length || activeWorld.seat || activeWorld.figures.length) ? (
                    <section className="pb-fac-world" aria-label="世界卡 · 设定">
                      <div className="pb-sect">世界卡 · 设定</div>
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
                      ) : <div className="pb-sub">世界卡里没有给这股势力单独立条。</div>}
                      {activeWorld.figures.length ? (
                        <div className="pb-wfigs">
                          <div className="pb-sub">世界卡里点到的人（点名字翻他的角色卡）</div>
                          <div className="pb-wfigs-row">
                            {activeWorld.figures.map((f) => (
                              <button key={f.name} type="button" className="pb-wfig" title={f.note} onClick={() => openCharacter(f.name)}>
                                {f.name}{f.isLeader ? " · 主事" : ""}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </section>
                  ) : null}

                  <section className="pb-fac-members" aria-label="门中人">
                    <div className="pb-sect">门中人 · 点开看角色卡 <span className="pb-sub">（共 {activeFaction.memberCount} 人{activeFaction.knownMembers.length ? ` · 你认得 ${activeFaction.knownMembers.length} 人` : " · 你谁也不认得"}）</span></div>
                    <div className="pb-members">
                      {activeMembers.map((m) => (
                        <button key={m.name} type="button" className="pb-member" data-member={m.name} onClick={() => setCardWho(m.name)}>
                          <span className="pb-member-seal" aria-hidden="true">{m.name.slice(0, 1)}</span>
                          <span className="pb-member-main">
                            <span className="pb-member-name">{m.name}{m.isMainLeader ? <em className="pb-member-flag">首领</em> : m.isLeader ? <em className="pb-member-flag">核心</em> : null}{m.alive ? null : <em className="pb-member-flag is-dead">已故</em>}</span>
                            <span className="pb-member-sub">{[m.title, m.role].filter(Boolean).join(" · ") || "人物卡未详"}{m.hasSheet ? (m.known ? " · 你认得" : " · 尚未熟识") : " · 只在世界卡里见过"}</span>
                          </span>
                          <span className="pb-member-go" aria-hidden="true">角色卡 ›</span>
                        </button>
                      ))}
                    </div>
                    {!activeMembers.length ? <div className="pb-sub">世界卡与人物卡里都还没点到这股势力的门中人。</div> : null}
                  </section>

                  <section className="pb-fac-known" aria-label="你打听到的">
                    <div className="pb-sect">你打听到的</div>
                    <div className="pb-fac-row"><span className="pb-fac-k">门内自述</span><span>{activeFaction.selfImage || "尚未探明——入了门，或在门内听人讲起，才知道他们怎么看自己。"}</span></div>
                    <div className="pb-fac-row"><span className="pb-fac-k">外人眼里</span><span>{activeFaction.outsiderView || "尚未探明——打听打听，或跟外人聊起它。"}</span></div>
                    <div className="pb-fac-row"><span className="pb-fac-k">宗旨门规</span><span>{activeFaction.creed || "尚未探明。"}</span></div>
                    {activeFaction.facts.length ? (
                      <div className="pb-fac-facts">
                        {activeFaction.facts.map((fa) => (
                          <div key={fa.id} className="pb-line"><span className="pb-chip">{FACT_KIND[fa.kind] || fa.kind}</span> {fa.text}</div>
                        ))}
                      </div>
                    ) : null}
                  </section>
                  {activeFaction.standing === "member" ? (
                    <div className="pb-fac-deeds">
                      <div className="pb-card-top"><b>我的功绩</b><span className="pb-sub">真实功绩 {activeFaction.contribution} 点 · 现授 {activeFaction.rank}</span></div>
                      {activeFaction.deeds.length ? activeFaction.deeds.slice(0, 6).map((d, i) => (
                        <div key={i} className="pb-line">· 第{d.round}拍 {d.line}（+{d.points}）</div>
                      )) : <div className="pb-sub">还没为门里真做过什么。帮门中人、守诺、交易、救急才算数——按钮加不出来。</div>}
                    </div>
                  ) : null}
                  {activeFaction.applications.length ? (
                    <div className="pb-fac-apps">
                      <div className="pb-sect">投帖记录</div>
                      {activeFaction.applications.slice(-4).map((a, i) => (
                        <div key={i} className="pb-line">第{a.round}拍 · {APPLY_LABEL[a.decision] || a.decision}{a.rank ? `（${a.rank}）` : ""}：{a.reason}{a.task ? ` 差事：${a.task}` : ""}</div>
                      ))}
                    </div>
                  ) : null}
                  </>
                  )}

                  {cardMember ? null : (
                  <>
                  <div className="pb-form">
                    <input className="pb-input" aria-label="向势力自荐的话" placeholder="投帖自荐：说说你的来历、本事、为何想入此门（对方不一定收）" value={applyNote} onChange={(e) => setApplyNote(e.target.value)} disabled={disabled || busy} />
                    <button className="pb-btn" disabled={disabled || busy || activeFaction.standing === "member"} onClick={async () => {
                      const j = await post("/api/game/world/faction", { action: "apply", name: activeFaction.name, note: applyNote });
                      if (j) {
                        if (j.view) setFactions((list) => list.map((f) => f.name === j.view.name ? j.view : f));
                        const d = j.decision || {};
                        setFactionMsg(d.decision === "accepted" ? `对方收下了帖子：授你「${d.rank || "外门弟子"}」。${d.reason || ""}` : d.decision === "trial" ? `对方没当场收：给了你一件差事——${d.task || ""}。${d.reason || ""}` : `对方不收：${d.reason || ""}`);
                        setApplyNote(""); onChanged?.();
                      }
                    }}>投帖自荐</button>
                  </div>
                  <div className="pb-sub">加入不由你说了算——对方按门规、你的成色与渊源裁断：可能当场收，可能给差事考核，也可能不收。</div>
                  {factionMsg ? <div className="pb-result" role="status">{factionMsg}</div> : null}

                  <div className="pb-row">
                    <button className="pb-btn pb-btn-sm pb-btn-ghost" disabled={disabled || busy} onClick={async () => {
                      const j = await post("/api/game/world/faction", { action: "scout", name: activeFaction.name });
                      if (j) {
                        if (j.view) setFactions((list) => list.map((f) => f.name === j.view.name ? j.view : f));
                        setFactionMsg((j.facts || []).length ? `打听到 ${j.facts.length} 条新消息。` : "这一趟没打听到新东西。");
                      }
                    }}>打听消息</button>
                    <span className="pb-sub">一拍只能打听一次。不是门里人，只打听得到外头的风评；入了门才渐渐知道门内的规矩与秘辛。</span>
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
