"use client";
/**
 * JusticeStage —— 巡守卫所的一屏融入态（值房·悬赏墙 / 监牢 / 公堂）
 *
 * 公堂采用 AI 生成的真人公堂全景：法官居中高坐、左右真人差役持棍、证人上堂；
 * 案卷与证人席收成底部三栏朱金漆案，不遮堂上法官与众人的脸，可一键收起看全景。
 * 证人绑定城中在世真人卡：证人死了，证人席与人证一起没了。
 * 真实悬赏两条账：
 *   1) 玩家被悬红：每案独立赏格，worldMarks 一案一张告示，销案/收监真撕榜；
 *   2) 玩家揭赏：复用任务区 /api/game/world/tasks 的谈价→接下→动身→交差，赏金真实进钱囊。
 */
import { useCallback, useEffect, useRef, useState } from "react";

import {
  CRIME_DEFS, CRIME_KINDS, EVIDENCE_LABEL, VERDICT_LABEL,
  type CrimeKind, type JusticeCase, type JusticeState,
} from "@/core/game/justice";
import { formatCalendarDay, formatDurationDays } from "@/core/game/world-clock";
import { TownKitPanel } from "./TownKitPanel";
import {
  OfficeBoard, OfficialDetailModal,
  type CareerHolder, type OfficeViewData,
} from "./JusticeOfficeBoard";
import {
  CourtScene, type CourtCast, years, CryJusticeModal, IntakePanel,
} from "./JusticeCourtRoom";
import { PenalCodeBook } from "./PenalCodeBook";
import type { LitigationViewData } from "@/core/game/justice-trial";
import "./JusticeStage.css";

type WitnessItem = { name: string; text: string; weight: number; avatarUrl?: string; role?: string };
type WantedPoster = {
  id: string; label: string; crime: CrimeKind; status: string; severity: number; since: number;
  bounty: number; fine: number; clearCost: number; pros: number; evidenceCount: number; masked: boolean; verdict?: string;
};
type CustodyItem = {
  id: string; label: string; status: string; sentenceDays: number; daysServed: number; daysLeft: number;
  fine: number; verdict?: string; verdictNote?: string; pros: number; bounty: number;
};

type View = {
  courtroom: CourtCast & { clock?: import("@/core/game/world-clock").WorldClock };
  prison: ReturnType<typeof import("@/core/game/justice-prison").prisonView>;
  wanted: string;
  wantedLabel: string;
  attention: number;
  bounty: number;
  masked: boolean;
  activeCount: number;
  case: JusticeCase | null;
  pros: number;
  needFine: number;
  daysLeft: number;
  deathUnderReview: boolean;
  reviewLeft: number;
  note: string;
  witnesses: WitnessItem[];
  wantedList: WantedPoster[];
  custodyList: CustodyItem[];
  office?: OfficeViewData | null;
  litigation?: LitigationViewData | null;
  rumors?: import("@/core/game/rumor-engine").RumorMillState | null;
  maskedAliasCases?: Array<{ id: string; alias: string; label: string; bounty: number; crime: CrimeKind; since: number }>;
};

type TaskOfferView = {
  id: string; kind: string; title: string; giver: string; giverTitle: string; location: string;
  summary: string; basePay: number; info: Array<{ key: string; label: string; known: boolean; text: string }>;
  state: string; currentPay?: number; taskId?: string;
};
type TaskBoardView = {
  ok: boolean;
  offers: TaskOfferView[];
  negotiations: Record<string, { currentPay: number; revealed: string[]; messages: Array<{ role: string; text: string }>; lastMood?: string }>;
  active: Array<{ id: string; title: string; stage: string; pay: number; giver: string; location: string }>;
  history: Array<{ id: string; title: string; outcome?: string; pay: number }>;
};

type Area = "wall" | "cell" | "court";

export type JusticeStageProps = {
  x?: ReturnType<typeof import("@/core/game/night-story-server").publicVisit>;
  act?: (op:string,payload?:Record<string,unknown>)=>void|Promise<void>;
  enter?: (venue:string,room?:string,zone?:string)=>void;
  sessionId: string;
  venue: string;
  room: string;
  busy: boolean;
  wallet: number;
  currency: string;
  party: string[];
  bag: Record<string, number>;
  notice?: string;
  error?: string;
  onDone: () => void;
  onToast: (msg: string, bad?: boolean) => void;
};

const ROOMS: Array<{ id: string; area: Area; name: string; hint: string }> = [
  { id: "duty", area: "wall", name: "值房", hint: "悬赏墙 · 揭榜 · 销案" },
  { id: "cell", area: "cell", name: "监牢", hint: "收押 · 服刑 · 脱身" },
  { id: "court", area: "court", name: "公堂", hint: "升堂 · 证人 · 辩护" },
];

const STATUS_SEAL: Record<string, string> = {
  wanted: "通缉", custody: "在押", trial: "候审", pardoned: "已销", served: "刑满", executed: "已决", escaped: "脱逃",
};

const TASK_STATE_LABEL: Record<string, string> = {
  open: "未揭榜", negotiating: "谈价中", accepted: "已接下", active: "办理中", done: "已了结",
};

export function JusticeStage(p: JusticeStageProps) {
  const [state, setState] = useState<JusticeState | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [wallet, setWallet] = useState(p.wallet);
  const [currency, setCurrency] = useState(p.currency || "灵石");
  const [area, setArea] = useState<Area>("wall");
  const [wallTab, setWallTab] = useState<"wanted" | "bounty" | "office" | "intake" | "report" | "campaign">("wanted");
  const [repKind, setRepKind] = useState<"missing" | "help" | "tip" | "accuse">("missing");
  const [repStmt, setRepStmt] = useState("");
  const [repAccused, setRepAccused] = useState("");
  const [repAnon, setRepAnon] = useState(false);
  const [repTargetPlace, setRepTargetPlace] = useState("");
  const [repOrigin, setRepOrigin] = useState("");
  const [dosCaseRef, setDosCaseRef] = useState("旧案-1");
  const [dosOp, setDosOp] = useState<"ask" | "excerpt" | "borrow">("ask");
  const [dosPost, setDosPost] = useState("penal_registrar");
  const [dosBribe, setDosBribe] = useState(0);
  const [campHeadline, setCampHeadline] = useState("");
  const [campDetail, setCampDetail] = useState("");
  const [campTag, setCampTag] = useState("");
  const [campPost, setCampPost] = useState("judge");
  const [campBribe, setCampBribe] = useState(0);
  const [campEvidence, setCampEvidence] = useState(false);

  const [cryTarget, setCryTarget] = useState<{ label: string; trialId?: string; caseId?: string } | null>(null);
  const [focusTrialId, setFocusTrialId] = useState("");
  const [intakePreset, setIntakePreset] = useState<{ mode?: "report" | "appeal"; caseId?: string }>({});
  const [selectedOfficial, setSelectedOfficial] = useState<{ holder: CareerHolder; rankLabel?: string; postDuty?: string } | null>(null);
  const [focusCaseId, setFocusCaseId] = useState("");
  const [bookOpen, setBookOpen] = useState(false);
  const [visiting,choose]=useState("");
  const [question,ask]=useState("");
  const [crime, setCrime] = useState<CrimeKind>("burglary");
  const [evidence, setEvidence] = useState("巡夜人撞见我从柜房翻出");
  const [defense, setDefense] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);


  // 真实悬赏榜（复用任务区接口，不另立任务账）
  const [taskView, setTaskView] = useState<TaskBoardView | null>(null);
  const [taskBusy, setTaskBusy] = useState(false);
  const [talkFor, setTalkFor] = useState("");
  const [talkLine, setTalkLine] = useState("");

  const revision = useRef(0);
  const load = useCallback(async (caseId?: string, trialId?: string) => {
    const ticket=++revision.current;
    try {
      const qs = new URLSearchParams({ sessionId: p.sessionId });
      if (caseId) qs.set("caseId", caseId);
      if (trialId) qs.set("focusTrialId", trialId);
      const r = await fetch(`/api/game/world/justice?${qs.toString()}`, { cache: "no-store" });
      const d = await r.json();
      if (ticket!==revision.current) return;
      if (d.ok) {
        setState(d.state);
        setView(d.view);

        if (typeof d.wallet === "number") setWallet(d.wallet);
        if (d.currency) setCurrency(d.currency);
      }
    } catch { /* 静默，保留上次 */ }
  }, [p.sessionId]);

  const loadTasks = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/tasks?sessionId=${encodeURIComponent(p.sessionId)}`, { cache: "no-store" });
      const d = await r.json();
      if (d.ok) setTaskView(d as TaskBoardView);
    } catch { /* 静默 */ }
  }, [p.sessionId]);

  // 切房间、切聚焦案卷时重拉案卷：证人若在外界身故，回到堂上立即除名撤证
  useEffect(() => { void load(focusCaseId || undefined, focusTrialId || undefined); }, [load, focusCaseId, area, focusTrialId]);
  useEffect(() => { void loadTasks(); }, [loadTasks]);
  useEffect(() => {
    setArea(p.room === "court" ? "court" : p.room === "cell" ? "cell" : "wall");
  }, [p.room]);
  useEffect(() => { setWallet(p.wallet); }, [p.wallet]);

  const act = async (action: string, payload: Record<string, unknown> = {}) => {
    if (busyRef.current || p.busy) return;
    busyRef.current = true;
    revision.current++;
    setBusy(true);
    try {
      const r = await fetch("/api/game/world/justice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: p.sessionId, action,day:view?.prison?.day,period:view?.prison?.period,
          ...(payload.trialId===view?.litigation?.trial?.id?{lastLine:view?.litigation?.trial?.transcript.at(-1)?.id||""}:{}),
          ...(focusCaseId ? { focusCaseId } : {}),
          ...(focusTrialId ? { focusTrialId } : {}),
          ...payload,
        }),
      });
      const d = await r.json();
      if (!d.ok) { p.onToast(d.error || "办不成这件事", true); void load(focusCaseId,focusTrialId); return false; }
      revision.current++;
      if (d.state) setState(d.state);
      if (d.view) {
        setView(d.view);
        const tid = d.view?.litigation?.trial?.id;
        if (tid) setFocusTrialId(tid);
      }
      if (typeof d.wallet === "number") setWallet(d.wallet);
      if (d.words) setDefense(d.words);
      if (d.note) p.onToast(d.note);
      else if (d.message) p.onToast(d.message);
      p.onDone();
      return true;
    } catch {
      p.onToast("卫所里暂时没回音，稍后再试", true);
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const taskAct = async (action: string, taskId: string, message?: string) => {
    if (taskBusy || busy || p.busy) return;
    setTaskBusy(true);
    try {
      const r = await fetch("/api/game/world/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: p.sessionId, action, taskId, ...(message !== undefined ? { message } : {}) }),
      });
      const d = await r.json();
      if (!d.ok) { p.onToast(d.error || "这一步没走成", true); return; }
      if (d.view) setTaskView(d.view as TaskBoardView);
      else await loadTasks();
      if (d.wallet && typeof d.wallet.amount === "number") setWallet(d.wallet.amount);
      if (d.msg) p.onToast(d.msg);
      else if (action === "accept") p.onToast("契据已立，酬劳写进簿册；动身后去办，回来交差领赏。");
      else if (action === "approach") { setTalkFor(taskId); p.onToast("对接人就在墙根茶摊，有话当面问。"); }
      void load(focusCaseId || undefined);
      p.onDone();
    } catch {
      p.onToast("任务区传话人暂时不在", true);
    } finally {
      setTaskBusy(false);
    }
  };

  const v = view;
  const prison=v?.prison;
  const guest=prison?.cells.find(c=>c.id===visiting)||prison?.cells[0];
  const held=!!v?.custodyList.length;
  const c = v?.case || null;
  const bagItems = Object.entries(p.bag || {}).filter(([, n]) => n > 0);
  const isCourt = area === "court";
  const title = isCourt ? "公堂" : area === "cell" ? "监牢" : "值房 · 悬赏墙";
  const lead = isCourt
    ? "堂鼓三响。推官听两造陈词，书吏把口供与实证分列两册。"
    : area === "cell"
      ? "铁门半掩，狱卒正翻看今日的探视簿。"
      : "北墙贴着官府与苦主的悬红告示：既看得知自己值多少赏钱，也能揭榜替人办事领赏。";

  const locked = busy || p.busy;
  const bountyOffers = (taskView?.offers || []).filter((o) => o.kind === "bounty");
  const activeTask = taskView?.active?.[0] || null;
  const statusText = (status: string) => STATUS_SEAL[status] || status;
  const roomId=area==="wall"?"duty":area;
  const desk=p.act && p.x?.site?.code==="justice/"+roomId && !p.x.watch.held
    ? p.x.choices.filter(d=>d.id.startsWith("local-")) : [];
  const delivery=p.enter && p.x?.site?.code==="justice/"+roomId && !p.x.watch.held
    ? p.x.site.links.filter(l=>l.held&&!l.need) : [];
  const goArea = (next: Area, caseId?: string) => {
    if (caseId !== undefined) setFocusCaseId(caseId);
    if (p.enter) p.enter("justice", next==="wall"?"duty":next);
    else setArea(next);
  };

  return (
    <div className="js-root" data-area={area} data-court-open={isCourt ? "true" : "false"}>
      {/* 专属公堂实景背景：不被城内其它房间的 roomPaintings 覆盖 */}
      <img
        className="js-bg"
        src={area === "cell" ? "/game/ward/dungeon-passage.jpg" : (prison?.period??0)>=2?"/weaver/justice/hall-night.webp":"/weaver/justice/hall-day.webp"}
        alt=""
        aria-hidden="true"
      />
      <div className="js-bg-shade" aria-hidden="true" />

      <fieldset className="js-scene" disabled={locked}>
        <header className="js-head">
          <span className="js-kicker"><i>卫</i> 巡守卫所</span>
          <h1>{title}</h1>
          <p>{lead}</p>
          <div className="js-status">
            <span className="js-wanted-pill" data-wanted={v?.wanted || "clear"}>{v?.wantedLabel || "无事"}</span>
            <span className="js-stat-chip">悬红 <b data-testid="justice-bounty">{v?.bounty || 0}</b> {currency}</span>
            <span className="js-stat-chip">钱囊 <b data-testid="justice-wallet">{wallet}</b> {currency}</span>
            <span className="js-stat-chip">关注 {v?.attention ?? 0}</span>
            <button type="button" className="js-maskbtn" aria-pressed={!!v?.masked} onClick={() => void act("mask", { masked: !v?.masked })}>
              {v?.masked ? "摘下面具" : "戴上面具"}
            </button>
            <button type="button" className="js-maskbtn" onClick={() => setBookOpen(true)} data-testid="btn-stage-penal-code">
              罪名书
            </button>
          </div>
        </header>

        <main className="js-main">
          {isCourt && v?.litigation && v.courtroom && (
            <CourtScene key={v.litigation.trial?.id||"idle"} cast={v.courtroom} lit={v.litigation} clock={v.courtroom.clock || p.x?.clock}
              locked={locked} onAction={act} onPick={id=>{revision.current++;setFocusTrialId(id)}} onOpenCry={setCryTarget}
              own={(state?.cases||[]).filter(x=>!x.verdict&&["wanted","custody","trial"].includes(x.status)&&!v.litigation?.docket.some(d=>d.caseRef===x.id&&d.status==="hearing"))}
              onIntake={()=>{setWallTab("intake");goArea("wall")}} bag={p.bag} />
          )}
          {isCourt&&!v&&<p role="status">书吏正在取卷…</p>}

          {/* ==================== 值房 · 悬赏墙 ==================== */}
          {area === "wall" && (
            <section className={`js-sheet js-wall-sheet${wallTab === "office" ? " js-wall-office" : ""}${wallTab === "intake" ? " js-wall-intake" : ""}`}>
              <div className="js-wall-tabs" role="tablist" aria-label="悬赏墙分榜">
                <button type="button" role="tab" aria-selected={wallTab === "wanted"} onClick={() => setWallTab("wanted")}>
                  缉拿告示 <small>{v?.wantedList.length || 0} 张在墙</small>
                </button>
                <button type="button" role="tab" aria-selected={wallTab === "bounty"} onClick={() => setWallTab("bounty")}>
                  悬红榜 · 揭榜领赏 <small>{bountyOffers.length} 桩真赏</small>
                </button>
                <button type="button" role="tab" aria-selected={wallTab === "office"} onClick={() => setWallTab("office")} data-testid="wall-tab-office">
                  职位与升迁 <small>6 链 18 职 · 自动铨选</small>
                </button>
                <button type="button" role="tab" aria-selected={wallTab === "intake"} onClick={() => { setIntakePreset({}); setWallTab("intake"); }} data-testid="wall-tab-intake">
                  告状 · 申冤 <small>书吏问话 · 录证立状</small>
                </button>
                <button type="button" role="tab" aria-selected={wallTab === "report"} onClick={() => setWallTab("report")} data-testid="wall-tab-report">
                  报事 · 调卷 <small>无被告/匿名 · 协查</small>
                </button>
                <button type="button" role="tab" aria-selected={wallTab === "campaign"} onClick={() => setWallTab("campaign")} data-testid="wall-tab-campaign">
                  游说 · 舆论 <small>{(v?.rumors?.topics?.length || 0)} 条传闻</small>
                </button>
              </div>

              {wallTab === "office" && (
                <OfficeBoard office={v?.office} onRefresh={() => void load(focusCaseId || undefined)} refreshing={busy} />
              )}

              {wallTab === "intake" && v?.litigation && (
                <IntakePanel
                  lit={v.litigation}
                  ownCases={(state?.cases || []).filter((x) => ["wanted", "custody", "trial"].includes(x.status)).map((x) => ({ id: x.id, label: x.label, status: x.status }))}
                  locked={locked}
                  currency={currency}
                  initialMode={intakePreset.mode}
                  initialCaseId={intakePreset.caseId}
                  onAction={act}
                  onGoCourtTrial={(tid) => {
                    void (async () => {
                      setFocusTrialId(tid);
                      await act("trial_open", { trialId: tid });
                      goArea("court");
                      
                    })();
                  }}
                />
              )}

              {wallTab === "report" && (
                <div className="js-extra-pane" data-testid="pane-report">
                  <p className="js-lead">不必硬填被告或罪名：可报失踪、求救、匿名密报或异地协查。同源转述自动合并，不凑多重目击。调卷问询不自动重开旧案。</p>
                  <div className="js-extra-grid">
                    <form className="js-extra-card" onSubmit={(e) => {
                      e.preventDefault();
                      if (!repStmt.trim() || locked) return;
                      void act("report_open", {
                        kind: repKind,
                        statement: repStmt.trim(),
                        accusedName: repAccused.trim(),
                        anonymous: repAnon,
                        targetPlace: repTargetPlace.trim(),
                        sourceOrigin: repOrigin.trim(),
                      });
                      setRepStmt("");
                    }}>
                      <h3>无被告报事 · 异地协查</h3>
                      <div className="js-form-row">
                        <select value={repKind} onChange={(e) => setRepKind(e.target.value as any)} aria-label="报事类型">
                          <option value="missing">失踪寻人</option>
                          <option value="help">紧急求救</option>
                          <option value="tip">匿名/线索密报</option>
                          <option value="accuse">具名控告</option>
                        </select>
                        <input value={repAccused} onChange={(e) => setRepAccused(e.target.value)} placeholder="嫌疑人（可留空）" />
                      </div>
                      <textarea className="js-textarea" value={repStmt} onChange={(e) => setRepStmt(e.target.value)} placeholder="发生了什么？最后露面何处、谁说的？" rows={3} />
                      <div className="js-form-row">
                        <input value={repTargetPlace} onChange={(e) => setRepTargetPlace(e.target.value)} placeholder="异地协查地（留空为本城）" />
                        <input value={repOrigin} onChange={(e) => setRepOrigin(e.target.value)} placeholder="消息源头标签（选填，用于去重）" />
                      </div>
                      <label className="js-check-line"><input type="checkbox" checked={repAnon} onChange={(e) => setRepAnon(e.target.checked)} /> 真匿名（领不记名凭条，不留姓名）</label>
                      <button type="submit" className="js-act js-key" disabled={!repStmt.trim() || locked}>提交报事</button>
                    </form>

                    <div className="js-extra-card">
                      <h3>分权调卷（不自动重审）</h3>
                      <div className="js-form-row">
                        <input value={dosCaseRef} onChange={(e) => setDosCaseRef(e.target.value)} placeholder="案号/案名" />
                        <select value={dosOp} onChange={(e) => setDosOp(e.target.value as any)} aria-label="调卷方式">
                          <option value="ask">口头问询</option>
                          <option value="excerpt">申请节录</option>
                          <option value="borrow">托人借卷</option>
                        </select>
                      </div>
                      <div className="js-form-row">
                        <select value={dosPost} onChange={(e) => setDosPost(e.target.value)} aria-label="经办官员">
                          <option value="penal_registrar">经历主簿（掌卷）</option>
                          <option value="sec_copyist">掌案书办（核卷）</option>
                          <option value="judge">主审推官（断案）</option>
                        </select>
                        <input type="number" min={0} max={200} value={dosBribe} onChange={(e) => setDosBribe(Number(e.target.value) || 0)} placeholder="打点灵石" />
                      </div>
                      <button type="button" className="js-act" disabled={locked} onClick={() => void act("dossier_request", { caseRef: dosCaseRef, op: dosOp, officerPost: dosPost, bribe: dosBribe })}>递交调卷请求</button>
                      {(v?.litigation?.dossierLog || []).slice(-3).reverse().map((d) => (
                        <p key={d.id} className="js-log-line"><b>{d.officerName}</b>：{d.note}</p>
                      ))}
                    </div>
                  </div>
                  {(v?.litigation?.reports || []).length > 0 && (
                    <div className="js-rep-list">
                      {(v?.litigation?.reports || []).slice(-6).reverse().map((r) => (
                        <article key={r.id} className="js-rep-item">
                          <b>{({ open: "待查", investigating: "核查中", resolved: "已结", closed: "已结", rejected: "已驳回" } as Record<string, string>)[r.status] || "已记录"} · {r.anonymousToken ? "匿名报案" : r.reporterName || "报案人"} · {r.targetPlace ? `协查 ${r.targetPlace}` : r.originPlace}</b>
                          <p>{r.statement}{r.corroboratedBy.length > 1 ? `（同源转述 ${r.corroboratedBy.length} 人）` : ""}</p>
                          <small>{r.notes.at(-1)}</small>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {wallTab === "campaign" && (
                <div className="js-extra-pane" data-testid="pane-campaign">
                  <p className="js-lead">可私下在街巷散播风声，也可游说官府盖印联手宣讲（如「炸天帮即将毁灭世界」）。热度与可信度起来后，城中 NPC 会按各自性情真的相信、囤货或避祸。</p>
                  <form className="js-extra-card" onSubmit={(e) => e.preventDefault()}>
                    <div className="js-form-row">
                      <input value={campHeadline} onChange={(e) => setCampHeadline(e.target.value)} placeholder="议题标题（如 炸天帮即将毁灭世界）" maxLength={80} />
                      <input value={campTag} onChange={(e) => setCampTag(e.target.value)} placeholder="关联名号/势力（选填）" maxLength={24} />
                    </div>
                    <textarea className="js-textarea" value={campDetail} onChange={(e) => setCampDetail(e.target.value)} placeholder="细节说辞（选填）" rows={2} maxLength={220} />
                    <div className="js-form-row">
                      <select value={campPost} onChange={(e) => setCampPost(e.target.value)} aria-label="游说官员">
                        <option value="judge">主审推官</option>
                        <option value="penal_registrar">经历主簿</option>
                        <option value="advisor">刑名幕友</option>
                        <option value="gentry">乡绅议事长老</option>
                      </select>
                      <input type="number" min={0} max={200} value={campBribe} onChange={(e) => setCampBribe(Number(e.target.value) || 0)} placeholder="打点灵石" />
                      <label className="js-check-line"><input type="checkbox" checked={campEvidence} onChange={(e) => setCampEvidence(e.target.checked)} /> 附带线索</label>
                    </div>
                    <div className="js-btn-row">
                      <button type="button" className="js-act js-key" disabled={!campHeadline.trim() || locked} onClick={() => void act("campaign_pitch", { headline: campHeadline.trim(), detail: campDetail.trim(), personaTag: campTag.trim(), officialPost: campPost, bribe: campBribe, useEvidence: campEvidence })}>
                        游说官府联手宣讲
                      </button>
                      <button type="button" className="js-act" disabled={!campHeadline.trim() || locked} onClick={() => void act("rumor_spread", { headline: campHeadline.trim(), detail: campDetail.trim(), personaTag: campTag.trim(), place: "坊市街口" })}>
                        自行散播坊间
                      </button>
                    </div>
                  </form>
                  <div className="js-rep-list">
                    {(v?.rumors?.topics || []).slice().sort((a, b) => b.heat - a.heat).map((t) => {
                      const reactList = Object.values(t.believers || {});
                      const believeN = reactList.filter((x) => x.stance === "believes").length;
                      return (
                        <article key={t.id} className="js-rep-item">
                          <b>{t.headline} <small>热度 {t.heat} · 可信 {t.credibility} · {t.linkedToPlayer ? "已坐实牵连你" : "未露你真名"}</small></b>
                          {t.endorsedBy.length > 0 && <small>背书：{t.endorsedBy.join(" / ")}</small>}
                          {t.worldEffects.length > 0 && <small>影响：{t.worldEffects.join(" · ")}</small>}
                          <p>已知 <b>{believeN}</b> 人相信（共评 {reactList.length} 人）</p>
                          {reactList.slice(0, 3).map((r) => (
                            <small key={r.name} className="js-log-line">{r.chatter}</small>
                          ))}
                        </article>
                      );
                    })}
                    {!(v?.rumors?.topics || []).length && <p className="js-lead">眼下坊间尚无轰动传闻。去夜潜留字，或在此游说官府起势。</p>}
                  </div>
                </div>
              )}

              {wallTab === "wanted" && (
                <>
                  <p className="js-lead">
                    {v?.wantedList.length
                      ? `墙上贴着你 ${v.wantedList.length} 张缉拿告示，悬红合计 ${v.bounty} ${currency}。赏格是别人拿你去领的赏，销案赎金是你掏给自己免罪的——两笔账。`
                      : "北墙眼下没有挂你的名。犯了事，案子越多、证据越重，赏格会一单一单往上叠。"}
                  </p>

                  {(v?.wantedList || []).length > 0 && (
                    <div className="js-poster-grid" data-testid="wanted-posters">
                      {(v?.wantedList || []).map((po) => (
                        <article key={po.id} className="js-poster" data-case={po.id}>
                          <div className="js-poster-top">
                            <span className="js-poster-stamp">{po.status === "escaped" ? "缉捕" : (po as any).identityConfirmed === false ? "无名" : "通缉"}</span>
                            <div>
                              <h3>{po.label}</h3>
                              <small>{po.status === "escaped" ? "越狱在逃 · 加赏" : `第 ${po.since} 轮立案`}{(po as any).identityConfirmed === false ? ` · 仅知「${(po as any).suspectAlias || "蒙面贼"}」（未坐实你真名）` : po.masked || v?.masked ? " · 面目不详" : " · 画像已描"}</small>
                            </div>
                          </div>
                          <p className="js-poster-bounty">悬红赏格 <b>{po.bounty}</b> {currency}</p>
                          <p className="js-poster-meta">罪证 {po.evidenceCount} 件（{po.pros} 分量） · 罚金 {po.fine} · 销案需 {po.clearCost}</p>
                          <div className="js-poster-acts">
                            <button type="button" className="js-act" onClick={() => void act("status", { caseId: po.id, status: "custody", focusCaseId: po.id })}>投案听审</button>
                            <button
                              type="button"
                              className="js-act js-key"
                              onClick={() => void act("pay", { caseId: po.id, amount: po.clearCost, focusCaseId: po.id })}
                            >销案 · {po.clearCost}</button>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}

                  <button className="js-act" onClick={()=>{setIntakePreset({mode:"report"});setWallTab("intake")}}>向值房递状<small>陈述案情，由当值书吏录证核实</small></button>
                  {c && (
                    <div className="js-quick-links">
                      <span>当前案卷「{c.label}」· {statusText(c.status)} · 罚金 {c.fine} {currency}：</span>
                      <button type="button" className="js-mini-btn" onClick={() => goArea("court", c.id)}>去公堂对质 ›</button>
                      {["custody", "trial"].includes(c.status) && <button type="button" className="js-mini-btn" onClick={() => goArea("cell", c.id)}>去监牢 ›</button>}
                    </div>
                  )}
                </>
              )}

              {wallTab === "bounty" && (
                <div className="js-bounty-wrap">
                  <p className="js-lead">这几张是周捕头与城中字号真金白银挂出来的赏榜，与任务区同一份簿册：当面谈价 → 按价接下 → 动身去办 → 回卫所交差，赏金当场入账。</p>
                  {activeTask && (
                    <div className="js-active-banner" data-testid="active-task-banner">
                      <span>手上正在办：<b>{activeTask.title}</b>（{activeTask.stage === "active" ? "进行中" : "待动身"} · 酬劳 {activeTask.pay} {currency} · 对接人 {activeTask.giver}）</span>
                      <div>
                        {activeTask.stage === "accepted" && <button type="button" className="js-mini-btn" onClick={() => void taskAct("start", activeTask.id)}>开始行动</button>}
                        {activeTask.stage === "active" && <button type="button" className="js-mini-btn js-mini-gold" onClick={() => void taskAct("complete", activeTask.id)}>交差领赏 +{activeTask.pay}</button>}
                        <button type="button" className="js-mini-btn" onClick={() => void taskAct("abandon", activeTask.id)}>弃单</button>
                      </div>
                    </div>
                  )}
                  <div className="js-bounty-grid">
                    {bountyOffers.map((o) => {
                      const nego = taskView?.negotiations?.[o.id];
                      const isOpenTalk = talkFor === o.id || o.state === "negotiating";
                      const doneHistory = taskView?.history?.find((h) => h.title === o.title && h.outcome === "paid");
                      return (
                        <article key={o.id} className="js-bounty-card" data-task={o.id} data-state={o.state}>
                          <header>
                            <span className="js-bounty-kind">悬红</span>
                            <span className={`js-bounty-state st-${o.state}`}>{TASK_STATE_LABEL[o.state] || o.state}</span>
                            <b className="js-bounty-pay">{o.currentPay ?? o.basePay} <small>{currency}</small></b>
                          </header>
                          <h4>{o.title}</h4>
                          <p className="js-bounty-giver">发榜人：{o.giver} · {o.giverTitle}</p>
                          <p className="js-bounty-sum">{o.summary}</p>
                          <ul className="js-bounty-info">
                            {o.info.map((it) => (
                              <li key={it.key} className={it.known ? "known" : ""}>{it.known ? `${it.label}：${it.text}` : `${it.label}：尚未问明（谈价时可套话）`}</li>
                            ))}
                          </ul>
                          <div className="js-btn-row">
                            {o.state === "open" && <button type="button" className="js-act js-key" onClick={() => void taskAct("approach", o.id)}>揭榜问价</button>}
                            {o.state === "negotiating" && <button type="button" className="js-act" onClick={() => setTalkFor(isOpenTalk && talkFor === o.id ? "" : o.id)}>{isOpenTalk && talkFor === o.id ? "收起话匣" : "继续谈价"}</button>}
                          </div>

                          {o.state === "negotiating" && isOpenTalk && nego && (
                            <div className="js-nego" data-testid={`nego-${o.id}`}>
                              <div className="js-nego-msgs">
                                {nego.messages.slice(-6).map((m, i) => (
                                  <p key={i} className={m.role === "player" ? "me" : "npc"}><b>{m.role === "player" ? "我" : o.giver}：</b>{m.text}</p>
                                ))}
                              </div>
                              <div className="js-quick-asks">
                                <button type="button" onClick={() => void taskAct("talk", o.id, "赏钱能不能再添些？我办事利索。")}>添赏</button>
                                <button type="button" onClick={() => void taskAct("talk", o.id, "跟我说说贼人的底细、落脚处和凶险。")}>探底细</button>
                              </div>
                              <div className="js-nego-input">
                                <input className="js-input" value={talkLine} onChange={(e) => setTalkLine(e.target.value)} placeholder={`问${o.giver}一句话……`} />
                                <button type="button" className="js-act" disabled={!talkLine.trim() || taskBusy} onClick={() => { void taskAct("talk", o.id, talkLine.trim()); setTalkLine(""); }}>问</button>
                              </div>
                              <button type="button" className="js-act js-key" disabled={activeTask !== null} onClick={() => void taskAct("accept", o.id)}>
                                就按 {nego.currentPay} {currency} 立下契据
                              </button>
                            </div>
                          )}
                          {doneHistory && <p className="js-done-note">此榜已由你办讫，实得 {doneHistory.pay} {currency}。</p>}
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* ==================== 监牢 ==================== */}
          {area === "cell" && (
            <section className="js-sheet js-cell-sheet">
              <header className="gaol-head"><h2 className="js-cell-head">铁栅监牢</h2>
              <span>{formatCalendarDay(prison?.day || 1)} · 当值</span>
              {prison?.watchers.map(w=><span key={w.name}>{w.avatar&&<img src={w.avatar} alt=""/>}{w.name} · {years(w.age)}</span>)}</header>
              {!!prison?.imperialCount&&<button className="js-mini-btn" disabled={locked||held||!p.enter} onClick={()=>p.enter?.("palace")}>
                命案重犯已押往诏狱 · {prison.imperialCount} 人，去皇城领探视牒
              </button>}
              {prison?.cells.length ? <div className="gaol-floor">
                <nav aria-label="在押人物">{prison.cells.map(x=><button type="button" aria-pressed={x.id===guest?.id} key={x.id} onClick={()=>{choose(x.id);ask("")}}>
                  {x.avatar?<img src={x.avatar} alt=""/>:<i>{x.name[0]}</i>}<span><b>{x.name} · {years(x.age)}</b><small>{x.heldForReview?"候复审":"余 "+(x.until-prison.day)+" 日"} · {x.role}</small></span>
                </button>)}</nav>
                {guest&&<article key={guest.id}>
                  <h3>{held?"隔栏交谈":"探监"} · {guest.name} · {years(guest.age)}</h3>
                  <p>{guest.charge} · {formatCalendarDay(guest.until)}出监</p>
                  <div aria-live="polite">{guest.visits.slice(-3).map((line,i)=><p key={i}>{line}</p>)}</div>
                  {guest.heard!==prison.day?<form onSubmit={e=>{e.preventDefault();if(question.trim())void act("prison_talk",{trialId:guest.id,text:question})}}>
                    <input className="js-input" maxLength={120} value={question} placeholder="问问那天谁在场，或说几句家常…" onChange={e=>ask(e.target.value)}/>
                    <button className="js-act" disabled={locked||!question.trim()}>说话</button></form>:<p>本日叙话已毕。{held?"同监愿替你望风，今日脱身 +2。":""}</p>}
                  <div className="gaol-options">
                  {!held&&guest.fed!==prison.day&&<button className="js-mini-btn" disabled={locked||wallet<3} onClick={()=>void act("prison_food",{trialId:guest.id})}>送热饭 · 3 {currency}</button>}
                  <button className="js-mini-btn" onClick={()=>{setFocusTrialId(guest.id);goArea("court");}}>查原卷</button>
                  <button className="js-mini-btn" onClick={()=>setCryTarget({trialId:guest.id,label:guest.name+" · 代诉"})}>{guest.heldForReview?"补述疑点":"代为申冤"}</button>
                  </div>
                </article>}
              </div>:<p className="js-lead">探监簿上暂无旁人。</p>}
              {prison?.log.slice(-2).map((line,i)=><small key={i} className="gaol-note">{line}</small>)}
              {prison?.roll&&<div className="gaol-result" key={prison.roll} role="status">{prison.roll}</div>}
              {(v?.custodyList || []).length === 0 ? (
                <div className="js-cell-empty">
                  <p className="js-lead">旁听公堂，可知今日谁被收押。</p>
                  <button type="button" className="js-act" onClick={() => goArea("court")}>去公堂看看 ›</button>
                </div>
              ) : (
                (v?.custodyList || []).map((it) => (
                  <div key={it.id} className="js-cell-card" data-case={it.id}>
                    <div className="js-cell-top">
                      <b>{it.label}</b>
                      <span className="js-seal">{statusText(it.status)}</span>
                    </div>
                    {!it.verdict ? <p>在押候审 · 等候提审或递交申诉</p> : it.verdict==="death" ? <p>重判待复核</p> : <>
                    <p>刑期 {it.daysServed} / {it.sentenceDays} 日 · 余 {formatDurationDays(it.daysLeft)} · 罚金 {it.fine} {currency}</p>
                    <div className="js-days-bar"><i style={{ width: `${it.sentenceDays ? Math.min(100, (it.daysServed / it.sentenceDays) * 100) : 0}%` }} /></div>
                    </>}
                    {it.verdictNote && <p className="js-quote">{it.verdictNote}</p>}
                    {(it.status === "custody" || it.status==="trial") && (
                      <div className="js-cell-acts">
                        {!it.verdict?<button className="js-act js-key" onClick={async()=>{await act("trial_open",{caseId:it.id,kind:"player_case"});goArea("court");}}>请求提审<small>羁押候审，尚未定刑</small></button>:it.verdict!=="death"&&<>
                        <button type="button" disabled={locked} className="js-act" onClick={() => void act("serve", { caseId: it.id, focusCaseId: it.id })}>服刑一日<small>熬过 {it.daysLeft} 日出监</small></button>
                        <button type="button" className="js-act js-key" onClick={() => void act("pay", { caseId: it.id, amount: it.fine, focusCaseId: it.id })}>交罚金赎刑<small>{it.fine} {currency} · 钱囊 {wallet}</small></button>
                        </>}
                        {prison?.attempted!==prison?.day?<>{prison?.studied!==prison?.day&&<button type="button" disabled={locked} className="js-act" onClick={()=>void act("watch_shift",{caseId:it.id})}>听更识班<small>耗一行动 · 今日脱身 +3</small></button>}
                        <button type="button" disabled={locked} className="js-act" onClick={()=>void act("escape",{caseId:it.id})}>趁隙越狱<small>{prison?.studied===prison?.day?"已摸清轮值 · ":""}每日一次 · 失手加刑三日</small></button></>:<small>今日守备森严，次日再谋。</small>}
                        <button type="button" className="js-act tr-cell-cry-btn" data-case-cry={it.id} onClick={() => setCryTarget({ label: `${it.label} · 监牢申冤`, caseId: it.id })}>击鼓喊冤<small>陈说冤情凭据 · 实据可翻案发回重审</small></button>
                        <button type="button" className="js-act" onClick={() => { setIntakePreset({ mode: "appeal", caseId: it.id }); setWallTab("intake"); goArea("wall"); }}>去值房写申诉状 ›<small>书吏细问笔录 · 盖印提堂重审</small></button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </section>
          )}
        </main>

        {!isCourt && !(area === "wall" && (wallTab === "office" || wallTab === "intake")) && (
          <footer className="js-foot">
            <TownKitPanel bag={p.bag} />
          </footer>
        )}

        {(p.error || p.notice) && <div className="js-receipt" role={p.error ? "alert" : "status"} data-bad={!!p.error}>
          <span>{p.error || p.notice}</span>
        </div>}
        {(desk.length>0||delivery.length>0) && <div className="js-errands" role="group" aria-label="案头差事">
          <span>{area==="court"?"录供":area==="cell"?"狱务":"值勤"}</span>
          {desk.map(d=><button type="button" key={d.id} data-op={d.id}
            onClick={()=>void p.act?.(d.id,{target:d.target})}>
            <b>{d.label}</b><small>{[d.hint,"耗 "+d.cost+" 行动"].filter(Boolean).join(" · ")}</small>
          </button>)}
          {delivery.map(l=>
            <button type="button" key={l.code+l.item} className="js-next" disabled={l.shut}
              onClick={()=>p.enter?.(l.venue,l.room,l.zone)}>
              <b>{l.place} ›</b><small>{l.item} · {l.shut?"已打烊":l.label}</small>
            </button>)}
        </div>}

        <nav className="js-roomnav" aria-label="卫所去处">
          {ROOMS.map((r) => (
            <button key={r.id} type="button" aria-current={area === r.area ? "page" : undefined} onClick={() => goArea(r.area)}>
              <b>{r.name}</b><small>{r.hint}</small>
            </button>
          ))}
        </nav>
      </fieldset>

      <OfficialDetailModal selected={selectedOfficial} onClose={() => setSelectedOfficial(null)} />
      <PenalCodeBook open={bookOpen} activeArticleId={v?.litigation?.trial?.articleId} onClose={() => setBookOpen(false)} />
      <CryJusticeModal
        target={cryTarget} cast={v?.courtroom}
        locked={locked}
        onClose={() => setCryTarget(null)}
        onSubmit={async (payload) => {
          await act("cry_injustice", { ...cryTarget, ...payload });
          if (cryTarget?.trialId) setFocusTrialId(cryTarget.trialId);
        }}
      />
    </div>
  );
}
