import { settlePending } from "@/core/game/justice-prison";
import { parseAge } from "@/core/game/family-life";
/**
 * /api/game/world/justice —— 巡守卫所：立案 / 通缉 / 真实悬赏 / 具名证人 / 公堂 / 判决 / 服刑 / 赎刑 / 死刑
 *
 * 与钱庄柜房、夜巡、通缉令、custody、任务区共用同一份存档与钱囊：
 *   - 罚金、销案赎金同时写 economy.wallet 与物品栏货币（syncWalletToCurrencyItem），顶栏钱囊真实扣款；
 *   - 悬红赏格是独立于罚金的缉拿赏钱：每桩未被收押的案子各挂一张 wanted 告示（互不覆盖，也不删 NPC 私下给你挂的悬赏）；
 *   - 人证绑定城中在世真人角色卡（witnessName）：证人一旦身故（sheet.dead / relationState.dead），
 *     证人席除名、人证撤下、证据分量与罚金赏格随之重算；
 *   - 判决走证据分量 vs 辩护分，空口大概率罪成；辩护词可由 LLM 生成，且不得自造证据。
 *
 * 写库一律 stateWriter.updateSession；读用 parseExtensions。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { stateWriter } from "@/core/game/state-write";
import { parseExtensions } from "@/core/game/session-extensions";
import { courtLlmComplete, getCourtLlmConfig } from "@/core/llm/court-llm";
import { normalizeClock } from "@/core/game/world-clock";
import {
  addDefense,
  addEvidence,
  assignWitnessNames,
  buildDefensePrompt,

  CRIME_DEFS,
  defenseScoreOf,
  executeSentence,
  jailbreak,
  judgeCase,
  justiceView,
  normalizeJustice,
  openCase,
  parseDefenseReply,
  payFine,
  removeDeadWitnesses,
  serveDay,
  setCaseStatus,
  setMask,
  VERDICT_LABEL,
  type CrimeKind,
  type Evidence,
  type JusticeState,
} from "@/core/game/justice";
import { normalizeEconomy } from "@/core/game/economy";
import { applyMoneyChanges } from "@/core/game/currency";
import { syncWalletToCurrencyItem } from "@/core/game/unified-inventory";
import { buildWantedMarks } from "@/core/game/justice-marks";
import { commitSentence, tickPrison, visitPrisoner, prisonView, planEscape, patrolFor, stealthSkill, confined } from "@/core/game/justice-prison";
import { visitTime } from "@/core/game/town-visit";
import { appendEvent } from "@/core/game/world-memory";
import { looksLikePersonName } from "@/core/game/character-admission";
import { fixedPortraitOf } from "@/core/game/portrait-library";
import {
  reconcileCareer,
  buildOfficeView,
  type JusticeCareerState,
  type OfficeView,
} from "@/core/game/justice-office";
import {
  emptyLitigation,
  normalizeLitigation,
  startIntake,
  replyIntake,
  fileReport,
  advanceReports,
  requestDossier,
  rollDailyNpcCases,
  seatGallery,
  ensurePlayerCriminalTrial,
  joinGallery,
  beginTrialHearing,
  applyCourtTurn,
  advancePhasePure,
  nextCourtPhase,
  testifyAsPlayer,
  cryInjusticeInLitigation,
  computeDisputeOutcome,
  closeTrialWithVerdict,
  appendCourtSpeeches,
  appendGalleryChat,
  pruneLitigationDeadWitnesses,
  litigationView,
  intakeStatementScore,
  buildCourtTurnPrompt,
  buildDeliberationPrompt,
  buildVerdictNarrativePrompt,
  buildIntakeClerkPrompt,
  buildCourtChatPrompt,
  computeAuditChecklist,
  evaluateTrialProgression,
  evaluateJudgeBribe,
  evaluateJudgeThreat,
  exposeJudgeInfluence,
  applyRaiseHandToLitigation,
  COURT_PHASE_FLOW,
  PHASE_LABEL,
  PHASE_RITE_HINT,
  CRIME_NAME,
  type NpcCandidate,
  type LlmCourtSpeech,
  type LitigationState,
  type TrialEvidence,
  type TranscriptItem,
} from "@/core/game/justice-trial";
import { avatarFileHash } from "@/core/game/avatar";
import { normalizeRumorMill, persuadeOfficialCampaign, spreadStreetRumor, tickRumorMill } from "@/core/game/rumor-engine";
import { mkdir, copyFile, access } from "fs/promises";
import path from "path";

type Rec = Record<string, any>;
const str = (v: unknown, n = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const num = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
const CRIMES = Object.keys(CRIME_DEFS) as CrimeKind[];
const EVIDENCE_KINDS = ["witness", "physical", "confession", "paper"];

function isDeadSheet(sheet: any): boolean {
  return Boolean(sheet && (sheet.dead || sheet.alive === false || sheet.status?.dead || sheet.relationState?.dead));
}

function isUnavailableForCourt(sheet: any): boolean {
  return Boolean(
    !sheet ||
    isDeadSheet(sheet) ||
    sheet.fainted ||
    sheet.trainingState?.fainted ||
    sheet.away ||
    sheet.imprisoned ||
    sheet.relationState?.imprisoned ||
    sheet.asleep ||
    sheet.incapacitated ||
    sheet.status?.unconscious,
  );
}

/** 统一计算可入旁听席的真实角色卡候选人：排除本人、死者、官席、羁押、昏迷、离场与非人名条目。 */
function eligibleGalleryNames(
  sheets: Rec,
  me: string,
  dead: Set<string>,
  seats: Record<string, string> | undefined,
  j: JusticeState,
  day: number,
): string[] {
  const officials = new Set(Object.values(seats || {}).filter(Boolean));
  return npcCandidatesOf(sheets, me, dead)
    .map((c) => c.name)
    .filter((name) => !officials.has(name) && !confined(j, name, day) && !isUnavailableForCourt(sheets[name]));
}

function deadNamesOf(sheets: Rec): Set<string> {
  const out = new Set<string>();
  for (const [name, s] of Object.entries(sheets || {})) if (isDeadSheet(s)) out.add(name);
  return out;
}

/** 在世真人证人池：排除本人、已故者与岗位泛称；used 内的名字不重复指派 */
function pickWitnessName(sheets: Rec, me: string, dead: Set<string>, used: Set<string>, salt = 0): string | null {
  const pool = Object.keys(sheets || {})
    .filter((n) => n && n !== me && !dead.has(n) && !used.has(n) && looksLikePersonName(n))
    .sort();
  if (!pool.length) return null;
  const offset = used.size + salt;
  return pool[offset % pool.length];
}

function avatarUrlOf(sagaId: string, name: string, sh: any): string {
  if (sh?.avatarVersion) {
    return `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}&v=${sh.avatarVersion}`;
  }
  const portrait=String(sh?.portrait||"");
  const city=/^\/weaver\/ward\/(?:city\/(?:female|male)-[0-5]|night\/portrait-[a-z]+)\.webp$/.test(portrait)?portrait:"";
  return String(sh?.portraitSrc || "") || fixedPortraitOf(name) || city;
}

// 只发本堂有席位的公开资料，首次开庭也使用新写入的官员名册。
function courtroom(j: JusticeState,sheets: Rec,sagaId:string,me:string){
  const posts=j.career?.seats;
  const judge=posts?.judge, clerk=posts?.penal_registrar||posts?.penal_clerk, advisor=posts?.advisor;
  const names=new Set([me,judge,clerk,advisor]);
  for(const t of j.litigation?.trials||[]){
    for(const name of t.gallery||[])names.add(name);
    names.add(t.plaintiff.name);names.add(t.defendant.name);
    for(const w of t.witnesses) names.add(w.name);
  }
  return {judge,clerk,advisor,me,people:Object.fromEntries([...names].filter((n):n is string=>!!n).map(n=>[n,{
    age:parseAge(sheets[n]?.age),avatar:avatarUrlOf(sagaId,n,sheets[n]),title:str(sheets[n]?.title,35)
  }]))};
}

function witnessInfoOf(sheets: Rec, state: JusticeState, sagaId: string) {
  const names = new Set<string>();
  for (const c of state.cases) for (const e of c.evidence) if (e.witnessName) names.add(e.witnessName);
  const info: Record<string, { avatarUrl?: string; role?: string }> = {};
  for (const n of names) {
    const sh = sheets[n] || {};
    info[n] = {
      role: str(sh.title || sh.role || "城中居民", 24) || "证人",
      avatarUrl: avatarUrlOf(sagaId, n, sh),
    };
  }
  return info;
}

/** 为官卡定妆照落一份原生头像文件并记 avatarVersion（游戏角色面板直接可读；已有玩家头像不覆盖） */
async function ensureOfficialAvatars(sagaId: string, sheets: Rec): Promise<boolean> {
  if (!sagaId) return false;
  let changed = false;
  const destDir = path.join(process.cwd(), "data", "avatars", sagaId);
  for (const [name, sh] of Object.entries(sheets || {})) {
    if (!sh || sh.avatarVersion || sh.origin !== "ward-career") continue;
    const rel = String(sh.portraitSrc || "");
    if (!/^\/portraits\/[a-z]+\/[a-z0-9-]+\.webp$/.test(rel)) continue;
    try {
      await mkdir(destDir, { recursive: true });
      const dest = path.join(destDir, `${avatarFileHash(name)}.webp`);
      let exists = true;
      try { await access(dest); } catch { exists = false; }
      if (!exists) await copyFile(path.join(process.cwd(), "public", rel), dest);
      sh.avatarVersion = 1;
      changed = true;
    } catch { /* 头像写盘失败时前端回退 portraitSrc */ }
  }
  return changed;
}

/**
 * 非玩家进行的「职位与升迁表」自动结算入口：
 * 先在角色卡串行队列里落实官职卡与升任免后写卡，再把铨选后的 career 放回 justice 状态。
 */
async function syncCareer(sessionId: string, sagaId: string, me: string, round: number, initialJustice: JusticeState) {
  let syncedCareer: JusticeCareerState = initialJustice.career as JusticeCareerState;
  let latestSheets: Rec = {};
  const out = await stateWriter.updateSheets<Rec>(sagaId, async ({ sheets: cur }) => {
    const r = reconcileCareer({ career: initialJustice.career, sheets: cur, me, round });
    syncedCareer = r.career;
    const avChanged = await ensureOfficialAvatars(sagaId, r.sheets);
    return r.sheetsChanged || avChanged ? { sheets: r.sheets, result: r.career } : { result: r.career };
  });
  latestSheets = out.sheets || {};
  return { career: syncedCareer, sheets: latestSheets };
}

function officeViewOf(career: JusticeCareerState, sheets: Rec, sagaId: string, round: number): OfficeView {
  return buildOfficeView(career, sheets, (name, sh) => avatarUrlOf(sagaId, name, sh), round);
}

function gameDayOf(ext: Rec, round: number): number {
  if (ext && ext.clock && typeof ext.clock === "object") return normalizeClock(ext.clock).day;
  return Math.max(1, Math.floor(Number(round || 0) / 4) + 1);
}

function npcCandidatesOf(sheets: Rec, me: string, dead: Set<string>): NpcCandidate[] {
  return Object.entries(sheets || {})
    .filter(([n, sh]) => n && n !== me && !dead.has(n) && !isDeadSheet(sh) && looksLikePersonName(n))
    .map(([n, sh]: [string, any]) => ({
      name: n,
      title: str(sh?.title || sh?.role || "城中居民", 30) || "城中居民",
      role: str(sh?.role || sh?.title || "居民", 30),
      personality: str(sh?.personality || "", 140),
      speech: str(sh?.speech || "", 100),
      background: str(sh?.background || "", 220),
    }));
}

function personaOf(sheets: Rec, name: string) {
  const sh = (sheets && sheets[name]) || {};
  return {
    title: str(sh.title || sh.role || "城中百姓", 30),
    personality: str(sh.personality || "", 140),
    speech: str(sh.speech || "", 100),
    background: str(sh.background || "", 240),
  };
}

const SPEECH_ROLES = new Set(["judge", "advisor", "clerk", "plaintiff", "defendant", "witness", "player", "spectator", "narrator", "stage"]);
function parseLlmSpeeches(raw: any, judgeName: string, allowedGallery?: string[]): LlmCourtSpeech[] {
  if (!Array.isArray(raw)) return [];
  const gallerySet = allowedGallery ? new Set(allowedGallery) : null;
  return raw.slice(0, 5).map((x: any) => {
    let role = str(x?.role, 16) as TranscriptItem["role"];
    if (!SPEECH_ROLES.has(role)) {
      const sp = str(x?.speaker, 20);
      role = sp.includes("推官") || sp.includes("大人") ? "judge" : sp.includes("幕") || sp.includes("师爷") ? "advisor" : sp.includes("原告") ? "plaintiff" : sp.includes("被告") ? "defendant" : sp.includes("证") ? "witness" : "narrator";
    }
    let speaker = str(x?.speaker, 24) || (role === "judge" ? judgeName : role === "narrator" ? "堂上实景" : "堂上");
    if (role === "judge") speaker = judgeName;
    return { speaker, role, text: str(x?.text, 380) };
  }).filter((m) => m.text && (m.role !== "spectator" || (gallerySet ? gallerySet.has(m.speaker) : true)));
}

function validNewEvidence(raw: any, sheets: Rec, dead: Set<string>, me: string): TrialEvidence[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 2).map((e: any): TrialEvidence => {
    const wn = str(e?.witnessName, 24);
    const okW = wn && wn !== me && !dead.has(wn) && sheets[wn] && !isDeadSheet(sheets[wn]);
    return {
      kind: (["witness", "physical", "paper", "confession"] as const).includes(e?.kind) ? e.kind : "physical",
      text: str(e?.text, 160),
      weight: Math.max(1, Math.min(3, Math.round(Number(e?.weight) || 2))),
      side: e?.side === "defendant" ? "defendant" : "plaintiff",
      ...(okW ? { witnessName: wn } : {}),
      source: "堂上质证",
    };
  }).filter((e) => e.text);
}

function getLit(s: JusticeState): LitigationState {
  return s.litigation ? normalizeLitigation(s.litigation) : emptyLitigation();
}

/** 卫所通缉令：每桩在悬赏墙上的案子各挂一张，销案/开释/收监当场撕下；不动其它来源的悬赏 */


export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sessionId = str(url.searchParams.get("sessionId"), 80);
    const focusCaseId = str(url.searchParams.get("caseId"), 40);
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const row = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true, currentRound: true, extensions: true,
        saga: { select: { id: true, playAsName: true, sourceSnapshot: true, characterSheets: true } },
      },
    });
    if (!row) return NextResponse.json({ ok: false, error: "会话不存在" }, { status: 404 });
    const ext = parseExtensions(row.extensions) as Rec;
    const me = str(row.saga?.playAsName || "主角", 30) || "主角";
    const curName = normalizeEconomy(ext.economy, String(row.saga?.sourceSnapshot || "")).wallet.currency || "灵石";
    const round = Number(row.currentRound || 0);
    let sheets = (row.saga?.characterSheets && typeof row.saga.characterSheets === "object" ? row.saga.characterSheets : {}) as Rec;
    const dead = deadNamesOf(sheets);

    const sagaId = row.saga?.id || "";
    const synced = await syncCareer(sessionId, sagaId, me, round, normalizeJustice(ext.justice));
    sheets=synced.sheets;
    const day = gameDayOf(ext, round);
    const { result: saved } = await stateWriter.updateSession<JusticeState>(sessionId, (ctx) => {
      const ctxExt = ctx.ext as Rec;
      const base = normalizeJustice(ctxExt.justice);
      let cur: JusticeState = { ...base, career: synced.career };
      tickPrison(cur, gameDayOf(ctxExt,ctx.round));
      cur = removeDeadWitnesses(cur, dead, ctx.round).state;
      cur = assignWitnessNames(cur, (used) => pickWitnessName(sheets, me, dead, used, ctx.round)).state;
      const lit0 = pruneLitigationDeadWitnesses(getLit(cur), dead).litigation;
      cur.litigation=lit0;
      settlePending(cur,gameDayOf(ctxExt,ctx.round),ctx.round,sheets);
      const rolled = rollDailyNpcCases(getLit(cur), {
        day: gameDayOf(ctxExt, ctx.round),
        round: ctx.round,
        me,
        candidates: npcCandidatesOf(sheets, me, dead).filter(n=>!confined(cur,n.name,gameDayOf(ctxExt,ctx.round)) && !Object.values(synced.career.seats).includes(n.name)),
        rng: Math.random,
      });
      const gallery = eligibleGalleryNames(sheets, me, dead, synced.career.seats, cur, gameDayOf(ctxExt, ctx.round));
      cur = { ...cur, litigation: seatGallery(rolled.litigation, gallery) };
      const rmNext = tickRumorMill(ctxExt.rumorMill, { day: gameDayOf(ctxExt, ctx.round), sheets, me });
      return {
        patch: {
          justice: cur,
          rumorMill: rmNext,
          ...(Array.isArray(ctxExt.partyMembers)&&cur.prison?.cells.length?{partyMembers:ctxExt.partyMembers.filter((n:string)=>!confined(cur,n,gameDayOf(ctxExt,ctx.round)))}:{}),
          worldMarks: buildWantedMarks(ctx.ext.worldMarks, cur, me, ctx.round, curName),
        },
        result: cur,
      };
    });
    const econ = normalizeEconomy(ext.economy, String(row.saga?.sourceSnapshot || ""));
    const llmCfg = await getCourtLlmConfig();
    const rumorsNow = tickRumorMill(ext.rumorMill, { day, sheets, me });
    return NextResponse.json({
      ok: true,
      day,
      view: {
        courtroom:{...courtroom(saved,sheets,sagaId,me),clock:normalizeClock(ext.clock)},
        prison:prisonView(saved,sheets,normalizeClock(ext.clock),n=>avatarUrlOf(sagaId,n,sheets[n])),
        ...justiceView(saved, round, {
          caseId: focusCaseId || undefined,
          witnessInfo: witnessInfoOf(sheets, saved, sagaId),
          office: officeViewOf(saved.career!, sheets, sagaId, round),
        }),
        litigation: litigationView(saved.litigation || emptyLitigation(), day, str(url.searchParams.get("focusTrialId"), 40) || undefined, { npcDirectory: npcCandidatesOf(sheets, me, dead).map((c) => ({ name: c.name, title: c.title })) }),
        rumors: rumorsNow,
      },
      state: saved,
      wallet: econ.wallet.amount,
      currency: curName,
      courtLlm: { available: Boolean(llmCfg), label: llmCfg?.label || "未接通" },
    });
  } catch (e: any) {
    console.error("[justice GET]", e?.message || e);
    return NextResponse.json({ ok: false, error: "读取案卷失败" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Rec;
    const sessionId = str(body?.sessionId, 80);
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const action = str(body?.action, 40);

    const row = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { currentRound: true, extensions: true, saga: { select: { id: true, playAsName: true, sourceSnapshot: true } } },
    });
    if (!row) return NextResponse.json({ ok: false, error: "会话不存在" }, { status: 404 });
    const me = str(row.saga?.playAsName || "主角", 30) || "主角";
    const sagaId = row.saga?.id || "";
    const snapshot = String(row.saga?.sourceSnapshot || "");
    const baseJustice = normalizeJustice((parseExtensions(row.extensions) as Rec).justice);
    const synced = await syncCareer(sessionId, sagaId, me, Number(row.currentRound || 0), baseJustice);
    const sheetsFinal = synced.sheets;
    const dead = deadNamesOf(sheetsFinal);
    const sheets = sheetsFinal;

    // ===== 锁外 LLM 预计算：3–8 秒的模型推理绝不占着 stateWriter 存档串行锁 =====
    const LLM_PRE = new Set(["intake_start", "intake_reply", "trial_open", "court_say", "player_testify", "court_advance", "court_chat", "defend_llm"]);
    let pre: Rec | null = null;
    if (LLM_PRE.has(action)) {
      const ext0 = parseExtensions(row.extensions) as Rec;
      const round0 = Number(row.currentRound || 0);
      const day0 = gameDayOf(ext0, round0);
      let j0 = normalizeJustice(ext0.justice);
      j0 = { ...j0, career: synced.career, litigation: pruneLitigationDeadWitnesses(getLit(j0), dead).litigation };
      const office0 = officeViewOf(j0.career!, sheetsFinal, sagaId, round0);
      const judge0 = office0.judge || { name: "主审推官", leaning: "evidence", leaningLabel: "据证慎刑" } as any;
      const jsh = sheetsFinal[judge0.name] || {};
      const judgeCtx = { name: judge0.name, title: "主审推官", leaningLabel: judge0.leaningLabel || "据证慎刑", personality: str(jsh.personality, 60), speech: str(jsh.speech, 60) };
      const advisorCtx = office0.advisor ? { name: office0.advisor.name, leaningLabel: office0.advisor.leaningLabel || "据证慎刑" } : null;
      const clerkName = str(j0.career?.seats?.penal_registrar || j0.career?.seats?.penal_clerk || "谢玄度", 24);
      const clerkPersona = personaOf(sheetsFinal, clerkName);
      const lit0 = j0.litigation || emptyLitigation();
      const pickTrial0 = (): any => {
        const tid = str(body?.trialId || body?.focusTrialId, 40);
        return tid ? lit0.trials.find((x) => x.id === tid) : lit0.trials.find((t) => t.status === "hearing") || lit0.trials.find((t) => t.status === "scheduled") || lit0.trials[lit0.trials.length - 1];
      };
      const ctxForTrial = (t: any, extraInput: string, isAction = false) => ({
        judge: judgeCtx,
        advisor: advisorCtx,
        clerkName,
        partyPersonas: Object.fromEntries(
          [t.plaintiff.name, t.defendant.name, ...t.witnesses.map((w: any) => w.name)].map((n: string) => [n, personaOf(sheetsFinal, n)]),
        ),
        recentTranscript: t.transcript.slice(-12).map((m: any) => ({ speaker: m.speaker, text: m.text, kind: m.kind })),
        playerInput: extraInput,
        isAction,
      });

      if (action === "intake_start") {
        const mode = body?.mode === "appeal" ? "appeal" : "report";
        let crime: CrimeKind = CRIMES.includes(body?.crime) ? body.crime : "theft";
        let caseRef = str(body?.caseId, 40);
        let accusedName = str(body?.accused || body?.accusedName, 24);
        let accusedTitle = "";
        if (mode === "appeal") {
          const linked = (caseRef && j0.cases.find((c) => c.id === caseRef)) || j0.cases.find((c) => ["custody", "trial", "wanted"].includes(c.status)) || j0.cases[0];
          if (linked) { crime = linked.crime; caseRef = linked.id; }
          else caseRef = "";
          if (!accusedName) accusedName = "原控方苦主";
          accusedTitle = "原案控告一方";
        } else {
          if (accusedName === me || dead.has(accusedName) || !sheetsFinal[accusedName] || !looksLikePersonName(accusedName)) {
            const cand = npcCandidatesOf(sheetsFinal, me, dead).find((c) => !/推官|幕友/.test(c.title) && c.name !== clerkName);
            accusedName = cand?.name || str(body?.accused || "钱算子", 24);
          }
          accusedTitle = personaOf(sheetsFinal, accusedName).title;
        }
        const statement = str(body?.statement || body?.text, 500) || (mode === "appeal" ? `我受了「${CRIME_NAME[crime]}」的冤枉，求青天大老爷重查。` : `我要状告${accusedName}「${CRIME_NAME[crime]}」。`);
        const litInit = startIntake(lit0, { mode, crime, statement, accusedName, accusedTitle, caseRef: caseRef || undefined, clerkName, clerkTitle: clerkPersona.title, round: round0 });
        const it0 = litInit.intake!;
        const pr = buildIntakeClerkPrompt(it0, `【玩家初递状纸，陈述见上，请先看状子并提出最要紧的第一个追问（本次 sufficient 一律 false，先听玩家回话）】`, "", clerkPersona);
        const r = await courtLlmComplete(pr.system, pr.user, { json: true, maxTokens: 900 });
        pre = { kind: "intake_start", mode, crime, statement, accusedName, accusedTitle, caseRef, clerkName, clerkTitle: clerkPersona.title, llmClerkReply: str(r?.json?.clerkReply, 300), llmFollowup: str(r?.json?.followup, 140) };
      } else if (action === "intake_reply") {
        const it0 = lit0.intake;
        if (!it0 || it0.approved) return NextResponse.json({ ok: false, error: "当前没有正在问话的状子，先陈述冤情或报案事由。" }, { status: 409 });
        const answer = str(body?.answer || body?.text, 300);
        const evText = str(body?.evidenceText, 160);
        const witnessName = str(body?.witnessName, 24);
        if (witnessName && (witnessName === me || dead.has(witnessName) || !sheetsFinal[witnessName] || isDeadSheet(sheetsFinal[witnessName]))) {
          return NextResponse.json({ ok: false, error: `证人「${witnessName}」不在世或不在城籍，不能上堂作证。` }, { status: 409 });
        }
        if (!answer && !evText) return NextResponse.json({ ok: false, error: "先回书吏一句实话，或呈上一件凭据。" }, { status: 400 });
        const ev: TrialEvidence[] = evText ? [{
          kind: (["witness", "physical", "confession", "paper"] as const).includes(body?.evidenceKind) ? body.evidenceKind : "physical",
          text: evText,
          weight: witnessName ? 3 : 2,
          side: it0.mode === "appeal" ? "defendant" : "plaintiff",
          ...(witnessName ? { witnessName } : {}),
          source: "衙门呈证",
        }] : [];
        const pr = buildIntakeClerkPrompt(it0, answer, evText ? `${evText}${witnessName ? `（证人：${witnessName}）` : ""}` : "", clerkPersona);
        const r = await courtLlmComplete(pr.system, pr.user, { json: true, maxTokens: 900 });
        const llm = r?.json ? { sufficient: Boolean(r.json.sufficient), clerkReply: str(r.json.clerkReply, 300), followup: str(r.json.followup, 140), reason: str(r.json.reason, 120) } : null;
        pre = { kind: "intake_reply", answer, ev, llm };
      } else if (action === "trial_open") {
        const caseId = str(body?.caseId, 40);
        const c0 = caseId ? j0.cases.find((c) => c.id === caseId) : undefined;
        const useCaseMode = Boolean(c0 && (!body?.trialId || body?.kind === "player_case"));
        let t0: any = null;
        if (useCaseMode && c0) {
          if (c0.verdict || !["wanted", "custody", "trial"].includes(c0.status)) {
            return NextResponse.json({ ok: false, error: "此刑案已销案或刑结归档，不可重复提堂；若确有新冤，请到值房「告状 · 申冤」递状。" }, { status: 409 });
          }
          const ens0 = ensurePlayerCriminalTrial(lit0, c0, { round: round0, day: day0, me });
          t0 = ens0.trial;
          seatGallery(ens0.litigation, eligibleGalleryNames(sheetsFinal, me, dead, j0.career?.seats, j0, day0));
        } else {
          t0 = pickTrial0();
          if (t0) seatGallery(lit0, eligibleGalleryNames(sheetsFinal, me, dead, j0.career?.seats, j0, day0));
        }
        if (!t0 || (!useCaseMode && t0.status !== "scheduled") || (useCaseMode && lit0.trials.some(t=>t.caseRef===caseId&&t.status==="hearing"))) return NextResponse.json({ ok: false, error: "找不到可开堂的案卷，或此案已画押归档。" }, { status: 409 });
        const pr = buildCourtTurnPrompt(t0, ctxForTrial(t0, `（升堂鼓三通，皂隶喝堂威。请主持写开场堂录：推官升座喝问案情，原告扼要陈词，被告当堂回话，全部用角色真实姓名与性格说话）`, true));
        const r = await courtLlmComplete(pr.system, pr.user, { json: true, maxTokens: 1300 });
        let speeches = parseLlmSpeeches(r?.json?.speeches, judge0.name, t0.gallery || []);
        if (!speeches.length) {
          speeches = [
            { speaker: judge0.name, role: "judge", text: `升堂！本官${judge0.name}今日主审《${t0.title}》。堂下原告${t0.plaintiff.name}、被告${t0.defendant.name}，把所告何事从实说来！` },
            { speaker: t0.plaintiff.name, role: "plaintiff", text: t0.plaintiff.statement || `民控告被告「${(CRIME_NAME[t0.crime as CrimeKind] || "案件")}」，求大人明鉴。` },
            { speaker: t0.defendant.name, role: "defendant", text: t0.defendant.statement || "回大人，此事另有隐情，请容小人分辩。" },
          ];
        }
        pre = { kind: "trial_open", mode: useCaseMode ? "case" : "trial", caseId: useCaseMode ? c0?.id || "" : "", trialId: t0.id, speeches, llmUsed: Boolean(r?.json) };
      } else if (action === "court_say") {
        const t0 = pickTrial0();
        if (!t0 || t0.status === "closed") return NextResponse.json({ ok: false, error: "这场堂审已结案，去旁听新案或对旧案喊冤申诉吧。" }, { status: 409 });
        seatGallery(lit0, eligibleGalleryNames(sheetsFinal, me, dead, j0.career?.seats, j0, day0));
        const playerInput = str(body?.text || body?.message, 500);
        if (!playerInput) return NextResponse.json({ ok: false, error: "写下你此刻在公堂上要说的话或要做的动作。" }, { status: 400 });
        const isAct = body?.mode === "act";
        const pressed=t0.evidence.find((e:TrialEvidence)=>playerInput.includes(e.text.slice(0,18)));
        const repeated=t0.transcript.some((m:TranscriptItem)=>m.role==="player"&&m.text===playerInput);
        const addressed=pressed?.witnessName||t0.defendant.name;
        const pr = buildCourtTurnPrompt(t0, ctxForTrial(t0, playerInput, isAct));
        const r = await courtLlmComplete(pr.system, pr.user, { json: true, maxTokens: 1400 });
        let speeches = parseLlmSpeeches(r?.json?.speeches, judge0.name, t0.gallery || []);
        let advanceTo = r?.json && COURT_PHASE_FLOW.includes(r.json.advanceTo) ? (r.json.advanceTo as any) : null;
        let newEv: TrialEvidence[] = validNewEvidence(r?.json?.newEvidence, sheets, dead, me);
        let defDelta = r?.json ? Math.max(0, Math.min(3, Math.round(Number(r.json.defenseDelta) || 0))) : 0;
        if (!speeches.length) {
          const specific = playerInput.length >= 24 || /更|时|巷|街|铺|证|票|账/.test(playerInput);
          defDelta = specific ? 2 : 0;
          speeches = t0.playerRole === "spectator" && t0.phase !== "cross_examination" && t0.phase !== "witness_testimony"
            ? [{ speaker: judge0.name, role: "judge", text: "堂下旁听者不得喧哗！本官尚未传你——若有真凭实据，递条子由书吏转呈，莫在堂前失了规矩。" }]
            : [
                { speaker: judge0.name, role: "judge", text: `你方才这番话，书吏已录在堂录上。${specific ? "其中提到的时地物件听着有门道，" : "空口言语还作不得铁证，"}可有凭据再指出来？` },
                { speaker: t0.plaintiff.isPlayer ? t0.defendant.name : t0.plaintiff.name, role: t0.plaintiff.isPlayer ? "defendant" : "plaintiff", text: "哼，巧言令色！请大人传证人对质，看他还能编到几时。" },
              ];
          advanceTo = null;
          newEv = [];
        }
        if(!r?.json?.speeches?.length){
          const voice=judge0.leaning==="strict"?"本官只问一回。":judge0.leaning==="lenient"?"不必惊慌，慢慢回话。":judge0.leaning==="greedy"?"这笔账先算清楚。":"书吏，取原卷来。";
          const answer=repeated?"这话已记过。若无新据，休要反复。":pressed?
            "传"+addressed+"。就「"+pressed.text.slice(0,26)+"」这一节，亲见还是转述？":
            t0.playerRole==="spectator"?"堂下何人？若是亲历，请出列具结。若是耳闻，先交代从哪听来。":
            "你说的「"+playerInput.slice(0,24)+"」，可有当日留存的物件或在场的人？";
          speeches=[{speaker:judge0.name,role:"judge",text:voice+answer}];
          if(pressed&&!repeated)speeches.push({speaker:addressed,role:pressed.witnessName?"witness":"defendant",text:pressed.witnessName?"我只认亲眼见到的那一段。原供写的是："+pressed.text:t0.defendant.statement});
        }
        // 默认一问一答停在本轮，选“顺势推进”才采纳模型建议。无模型时按举证或质证内容前进一段。
        if(body.pace!=="flow"||repeated)advanceTo=null;
        else if(!advanceTo && (pressed||/请传|对质|陈述完毕|无异议/.test(playerInput)))advanceTo=nextCourtPhase(t0.phase);
        if(advanceTo && advanceTo!==nextCourtPhase(t0.phase))advanceTo=null;
        speeches = speeches.slice(0, 2);
        defDelta=pressed&&!repeated?1:0;
        newEv=[];
        pre = { kind: "court_say", trialId: t0.id, playerInput, isAction: isAct, speeches, advanceTo, newEvidence: newEv, defenseDelta: defDelta, llmUsed: Boolean(r?.json && speeches.length) };
      } else if (action === "player_testify") {
        const t0 = pickTrial0();
        if (!t0 || t0.status === "closed") return NextResponse.json({ ok: false, error: "此案已结，不必再作证。" }, { status: 409 });
        const txt = str(body?.text, 300);
        if (!txt) return NextResponse.json({ ok: false, error: "作证前先把你要说的见闻写明白。" }, { status: 400 });
        const stance = body?.stance === "defend" ? "defend" : "accuse";
        const pr = buildCourtTurnPrompt(t0, ctxForTrial(t0, `【${me}出列担当证人画押具结】${txt}（作证立场：${stance === "defend" ? "为被告开脱清白" : "指证被告一方罪实"}）。请推官与一方当事人针对这段证言当场追问、质询或核实，别替玩家编新口供。`, true));
        const r = await courtLlmComplete(pr.system, pr.user, { json: true, maxTokens: 1200 });
        const speeches = parseLlmSpeeches(r?.json?.speeches, judge0.name);
        pre = { kind: "player_testify", trialId: t0.id, text: txt, stance, speeches };
      } else if (action === "court_advance") {
        const t0 = pickTrial0();
        if (!t0 || t0.status === "closed") return NextResponse.json({ ok: false, error: "此案已经宣判归档。" }, { status: 409 });
        const to = nextCourtPhase(t0.phase);
        if (to === t0.phase) return NextResponse.json({ ok: false, error: "堂程已在终段。" }, { status: 409 });
        if (to === "verdict") {
          const roll = Math.floor(Math.random() * 100);
          let defScore = 0;
          let counter = 0;
          let verdictLabel = "";
          let summaryNote = "";
          let fineAmount = 0;
          let compensation = 0;
          if (t0.caseRef && j0.cases.some((c) => c.id === t0.caseRef)) {
            const c0 = j0.cases.find((c) => c.id === t0.caseRef)!;
            const playerLines = t0.transcript.filter((m: any) => m.role === "player" && m.kind !== "stage").map((m: any) => m.text).slice(-3).join(" ");
            const rawScore = Math.max(defenseScoreOf(playerLines, c0.evidence), Math.round(t0.defenseScore * 0.7));
            defScore = Math.max(0, Math.min(10, rawScore));
            counter = Math.min(6,new Set(t0.evidence.filter((e:TrialEvidence)=>e.side==="defendant"&&
              (e.source==="书吏核验"||e.source==="玩家具结证言"&&e.witnessName!==me)).map((e:TrialEvidence)=>e.text)).size);
            defScore=Math.min(counter?4:1,defScore);
            const snap = judgeCase(j0, c0.id, { defenseScore: defScore, counterEvidence: counter, roll, round: round0 }, { judgeName: judge0.name, leaning: judge0.leaning });
            summaryNote = snap.note;
            verdictLabel = VERDICT_LABEL[snap.verdict as keyof typeof VERDICT_LABEL] || String(snap.verdict);
          } else {
            const out = computeDisputeOutcome(t0);
            verdictLabel = out.label;
            summaryNote = out.summaryNote;
            fineAmount = out.fineAmount;
            compensation = out.compensation;
          }
          const vp = buildVerdictNarrativePrompt(t0, { verdictLabel, summaryNote, compensation, fineAmount }, judge0.name, judge0.leaningLabel);
          const r = await courtLlmComplete(vp.system, vp.user, { json: true, maxTokens: 1300 });
          const llmNote = str(r?.json?.verdictNote, 520).replace(/^["“]|["”]$/g, "");
          const reactions = parseLlmSpeeches(r?.json?.reactions, judge0.name).map((s) => ({ ...s, role: s.role === "judge" ? "plaintiff" : s.role }));
          pre = { kind: "court_advance_verdict", trialId: t0.id, to, roll, defScore, counter, llmNote, reactions };
        } else if (to === "deliberation") {
          const dp = buildDeliberationPrompt(t0, judge0.name, advisorCtx?.name || "刑名幕友");
          const r = await courtLlmComplete(dp.system, dp.user, { json: true, maxTokens: 900 });
          let speeches = parseLlmSpeeches(r?.json?.speeches, judge0.name);
          if (!speeches.length) {
            speeches = [
              { speaker: "后堂剪影", role: "narrator", text: "后堂窗纸上映出推官与幕友两道身影，案上烛火被风压得一明一暗。" },
              { speaker: judge0.name, role: "judge", text: `证据这一头与人情那一头还在打结，再把方才几份证词对一对，休要冤枉一个，也不可轻纵真凶。` },
            ];
          }
          pre = { kind: "court_advance", trialId: t0.id, to, speeches };
        } else {
          const pr = buildCourtTurnPrompt(t0, ctxForTrial(t0, `（堂官依古礼高唱：马上进入【${PHASE_LABEL[to]}】，请推官宣布堂程并让该说话的人当堂开口——原告陈词/被告答辩/证人上堂/对质）`, true));
          const r = await courtLlmComplete(pr.system, pr.user, { json: true, maxTokens: 1100 });
          let speeches = parseLlmSpeeches(r?.json?.speeches, judge0.name);
          if (!speeches.length) {
            speeches = [{ speaker: judge0.name, role: "judge", text: `堂下肃静！现在进行【${PHASE_LABEL[to]}】，${PHASE_RITE_HINT[to]}` }];
          }
          pre = { kind: "court_advance", trialId: t0.id, to, speeches };
        }
      } else if (action === "court_chat") {
        const reqTrialId = str(body?.trialId || body?.focusTrialId, 40);
        const t0 = pickTrial0() || null;
        if (reqTrialId && !t0) {
          return NextResponse.json({ ok: false, error: "找不到指定的堂审案卷。" }, { status: 409 });
        }
        const target = str(body?.target, 24) || "spectator";
        const reqName = str(body?.targetName, 24);
        const eligible = new Set(eligibleGalleryNames(sheetsFinal, me, dead, j0.career?.seats, j0, day0));
        let targetName = "";
        let roleLabel = "旁听百姓";
        if (target === "spectator") {
          if (!t0) return NextResponse.json({ ok: false, error: "当前没有可旁听的案卷。" }, { status: 409 });
          const barred = new Set([
            t0.plaintiff.name,
            t0.defendant.name,
            ...t0.witnesses.map((w: any) => w.name),
            ...t0.evidence.map((e: any) => e.witnessName).filter(Boolean),
          ]);
          if (!reqName || !t0.gallery?.includes(reqName) || barred.has(reqName) || !eligible.has(reqName)) {
            return NextResponse.json({ ok: false, error: "此人不在本案旁听席。" }, { status: 409 });
          }
          targetName = reqName;
          roleLabel = "旁听者·" + str(sheetsFinal[reqName]?.title || "百姓", 30);
        } else if (target === "judge") {
          targetName = judge0.name;
          roleLabel = "主审推官";
        } else if (target === "advisor") {
          if (!office0.advisor) return NextResponse.json({ ok: false, error: "堂上暂未设幕友。" }, { status: 409 });
          targetName = office0.advisor.name;
          roleLabel = "幕友";
        } else if (target === "clerk") {
          targetName = clerkName;
          roleLabel = clerkPersona.title || "值房书吏";
        } else if (target === "plaintiff") {
          if (!t0 || t0.plaintiff.isPlayer || dead.has(t0.plaintiff.name)) {
            return NextResponse.json({ ok: false, error: "原告不在堂前或不可交谈。" }, { status: 409 });
          }
          targetName = t0.plaintiff.name;
          roleLabel = `本案原告·${t0.plaintiff.title || "苦主"}`;
        } else if (target === "defendant") {
          if (!t0 || t0.defendant.isPlayer || dead.has(t0.defendant.name)) {
            return NextResponse.json({ ok: false, error: "被告不在堂前或不可交谈。" }, { status: 409 });
          }
          targetName = t0.defendant.name;
          roleLabel = `本案被告·${t0.defendant.title || "被告"}`;
        } else if (target === "witness") {
          const w = t0?.witnesses.find((x: any) => x.name !== me && !dead.has(x.name) && (!reqName || x.name === reqName));
          if (!w) return NextResponse.json({ ok: false, error: "此人不是本案证人。" }, { status: 409 });
          targetName = w.name;
          roleLabel = "本案证人";
        } else {
          return NextResponse.json({ ok: false, error: "未知的交谈对象。" }, { status: 400 });
        }
        const message = str(body?.message || body?.text, 350);
        if (!message) return NextResponse.json({ ok: false, error: "写句你想说的话。" }, { status: 400 });
        const hist = lit0.chatLog.filter((c) => c.target === targetName || (!c.fromPlayer && c.speaker === targetName)).slice(-6).map((c) => ({ fromPlayer: c.fromPlayer, speaker: c.speaker, text: c.text }));
        const cp = buildCourtChatPrompt({ targetName, targetRoleLabel: roleLabel, persona: personaOf(sheetsFinal, targetName), trial: t0, message, chatHistory: hist, judgeName: judge0.name });
        const r = await courtLlmComplete(cp.system, cp.user, { json: false, maxTokens: 260, temperature: 0.85 });
        const fallback = target==="judge" ? judge0.leaning==="strict"?"堂上只论此案。你说的这一节，可有旁人见过？":"把疑处逐一指出，本官会和案卷对照。" : target==="advisor"?"口供有先后之差，先听完双方陈词。" : target==="clerk"?"要递状去值房，若有新证，便在堂前呈验。" : target==="witness"?t0?.witnesses.find((w:any)=>w.name===targetName)?.testimony:target==="defendant"?t0?.defendant.plea:target==="plaintiff"?t0?.plaintiff.demand:"";
        const replyText = str(r?.text, 300).replace(/^["“]|["”]$/g, "") || fallback || "先听听堂上的说法吧。";
        pre = { kind: "court_chat", trialId: t0?.id || "", targetName, roleLabel, message, replyText };
      } else if (action === "defend_llm") {
        const id = str(body?.caseId, 40);
        const c = j0.cases.find((x) => x.id === id);
        if (!c) return NextResponse.json({ ok: false, error: "案卷不存在" }, { status: 404 });
        const pr = buildDefensePrompt(c, str(body?.context, 600), office0.advisor || undefined);
        let words = "";
        const r = await courtLlmComplete(pr.system, pr.user, { json: false, maxTokens: 360, temperature: 0.75 });
        if (r?.text) words = parseDefenseReply(r.text);
        if (!words) words = "请大人逐一核验当日人证和物证，容我当面对质。";
        pre = { kind: "defend_llm", id, words, llmUsed: Boolean(r?.text) };
      }
    }

    const llmCfgPost = await getCourtLlmConfig();
    const { result } = await stateWriter.updateSession<Rec>(sessionId, async (ctx) => {
      const ext = ctx.ext as Rec;
      const round = ctx.round;
      let j: JusticeState = { ...normalizeJustice(ext.justice), career: synced.career };
      j = { ...j, litigation: getLit(j) };
      let clock=normalizeClock(ext.clock);
      tickPrison(j,clock.day);
      const officeNow = officeViewOf(j.career!, sheetsFinal, sagaId, round);
      let patch: Rec = {};
      let focusTrialForView = str(body?.focusTrialId || body?.trialId, 40);
      let stateWrites: Array<{ id: string; items: any[] }> = [];
      let result: Rec = {};
      const curName = normalizeEconomy(ext.economy, snapshot).wallet.currency || "灵石";
      const items: any[] = Array.isArray(ctx.items) ? ctx.items : [];
      const focusCaseId = str(body?.focusCaseId || body?.caseId, 40);
      const preData: Rec = (pre || {}) as Rec;

      /** 钱囊双写（economy.wallet + 角色物品栏货币同步）。返回实际变动金额（带正负号），0 表示未动账，杜绝「判词写已扣但分文未扣」。 */
      const applyWalletDelta = (delta: number, reason: string): number => {
        if (!delta) return 0;
        const econCur = normalizeEconomy(patch.economy || ext.economy, snapshot);
        const amt = delta < 0 ? Math.min(econCur.wallet.amount, -delta) : delta;
        const realDelta = delta < 0 ? -amt : delta;
        if (!realDelta) return 0;
        const moved = applyMoneyChanges(econCur.wallet, [{ who: me, delta: realDelta, reason }], me);
        if (moved.rejected.length) return 0;
        patch.economy = { ...econCur, wallet: moved.next };
        const baseItems = Array.isArray(ctx.items) ? ctx.items : items;
        ctx.items = syncWalletToCurrencyItem(baseItems, me, curName, moved.next.amount, round);
        stateWrites = ctx.stateId ? [{ id: ctx.stateId, items: ctx.items }] : [];
        return realDelta;
      };

      const elapsed=(steps:number)=>{
        const time=visitTime(ext,steps,undefined,undefined,true);
        Object.assign(patch,time);clock=time.clock;tickPrison(j,clock.day);
      };
      const finish = () => {
        if (j.litigation) {
          j = { ...j, litigation: seatGallery(j.litigation, eligibleGalleryNames(sheetsFinal, me, dead, j.career?.seats, j, clock.day)) };
        }
        return ({

        patch: {
          ...patch,
          ...(result.note?{npcEvents:appendEvent(ext.npcEvents,{
            line:"巡守卫所 · "+String(result.note).slice(0,350),kind:"panel",who:[me,...(result.people||[])],knownBy:[me,...(result.people||[])],round,weight:"minor"
          })}:{}),
          justice: j,
          worldMarks: buildWantedMarks(ext.worldMarks, j, me, round, curName),
        },
        stateWrites,
        result: {
          ok: true,
          ...result,
          state: j,
          wallet: normalizeEconomy({ ...(ext.economy || {}), ...patch.economy }, snapshot).wallet.amount,
          view: {
            courtroom:{...courtroom(j,sheetsFinal,sagaId,me),clock},
            prison:prisonView(j,sheetsFinal,clock,n=>avatarUrlOf(sagaId,n,sheetsFinal[n])),
            ...justiceView(j, round, {
              caseId: focusCaseId || undefined,
              witnessInfo: witnessInfoOf(sheets, j, sagaId),
              office: officeViewOf(j.career!, sheets, sagaId, round),
            }),
            litigation: litigationView(j.litigation || emptyLitigation(), clock.day, focusTrialForView || undefined, { npcDirectory: npcCandidatesOf(sheets, me, dead).map((c) => ({ name: c.name, title: c.title })) }),
            rumors: normalizeRumorMill(patch.rumorMill || ext.rumorMill),
          },
          courtLlm: { available: Boolean(llmCfgPost), label: llmCfgPost?.label || "堂审 LLM" },
        },
      });
      };

      const withWitnessNames = (list: Evidence[]): Evidence[] => {
        const used = new Set<string>();
        for (const c of j.cases) if (["wanted", "custody", "trial", "escaped"].includes(c.status)) {
          for (const e of c.evidence) if (e.witnessName) used.add(e.witnessName);
        }
        let salt = Math.floor(Math.random() * 101);
        return list.map((ev) => {
          if (ev.kind !== "witness") return ev;
          const reqName = str(ev.witnessName, 24);
          if (reqName && !dead.has(reqName) && reqName !== me) { used.add(reqName); return { ...ev, witnessName: reqName }; }
          const name = pickWitnessName(sheets, me, dead, used, salt++);
          if (!name) return ev;
          used.add(name);
          return { ...ev, witnessName: name };
        });
      };

      // 所有写操作前先撤掉已死证人的人证
      j = removeDeadWitnesses(j, dead, round).state;
      j = { ...j, litigation: pruneLitigationDeadWitnesses(getLit(j), dead).litigation };

      if(["court_say","court_advance","player_testify","court_submit"].includes(action)){
        const tid=str(preData.trialId||body.trialId,40);
        const cur=getLit(j).trials.find(t=>t.id===tid);
        const initial=getLit(baseJustice).trials.find(t=>t.id===tid);
        if(!cur||cur.status!=="hearing"||!initial||cur.phase!==initial.phase||cur.transcript.at(-1)?.id!==initial.transcript.at(-1)?.id||
           (body.lastLine!==undefined&&body.lastLine!==(cur.transcript.at(-1)?.id||"")))
          return {result:{error:"堂上已有新进展，请核对最新堂录。"}};
        if(dead.has(cur.defendant.name)||dead.has(cur.plaintiff.name))return {result:{error:"当事人已不在世，此案暂缓。"}};
        if(action==="player_testify"&&(cur.playerRole==="plaintiff"||cur.playerRole==="defendant"||cur.phase==="deliberation"))
          return {result:{error:"当事人请直接陈词，合议前才可出列作证。"}};
        if(action==="court_submit"){
          const name=str(body.item,80);
          const evidence=cur.evidence.filter(e=>e.source!=="书吏核验");
          const related=[cur.summary,...evidence.map(e=>e.text)].some(t=>t.includes(name));
          if(!name||!(ext.townBag?.[name]>0)||!related||cur.evidence.some(e=>e.source==="书吏核验"&&e.text===name))
            return {result:{error:"需携带案卷中提到的实物，同一件只能呈验一次。"}};
          const side=cur.playerRole==="plaintiff"?"plaintiff":"defendant";
          cur.evidence.push({kind:"physical",text:name,source:"书吏核验",side,weight:2});
          cur.counterCount=cur.evidence.filter(e=>e.side==="defendant").length;
          result.note="书吏验看了"+name+"，录入案卷。";
          j.litigation=appendCourtSpeeches(getLit(j),tid,[{role:"clerk",speaker:"书吏",text:result.note}],round);
          return finish();
        }
      }
      if (["prison_talk","prison_food","watch_shift","serve","escape"].includes(action) &&
        (body.day!==clock.day||body.period!==clock.period))return {result:{error:"值守已换，请刷新牢簿。"}};
      if (action==="prison_talk"||action==="prison_food"){
        const id=str(body.trialId,40);
        const cell=j.prison?.cells.find(c=>c.id===id);
        if(!cell)return {result:{error:"此人已离监。"}};
        const food=action==="prison_food";
        if(food&&normalizeEconomy(ext.economy,snapshot).wallet.amount<3)return {result:{error:"备饭需三枚钱。"}};
        try {
          const note=visitPrisoner(j,sheets,clock,id,food?"food":"talk",str(body.text,120));
          if(food)applyWalletDelta(-3,"监牢送饭");
          elapsed(1);
          result={note,people:[cell.name]};
        }catch(err){return {result:{error:(err as Error).message}}}
      } else if (action === "open") {
        const crime: CrimeKind = CRIMES.includes(body?.crime) ? body.crime : "theft";
        const rawEv = Array.isArray(body?.evidence)
          ? body.evidence.slice(0, 8).map((e: any) => ({
              kind: EVIDENCE_KINDS.includes(e?.kind) ? e.kind : "witness",
              text: str(e?.text, 160),
              weight: Math.max(0, Math.min(5, Math.round(Number(e?.weight) || 1))),
              ...(str(e?.witnessName, 24) ? { witnessName: str(e?.witnessName, 24) } : {}),
            })).filter((e: Evidence) => e.text)
          : [];
        const ev = withWitnessNames(rawEv);
        const opened = openCase(j, { crime, round, evidence: ev, note: str(body?.note, 200), masked: j.masked });
        j = assignWitnessNames(opened.state, (used) => pickWitnessName(sheets, me, dead, used)).state;
        result = { opened: opened.opened, case: j.cases.find((x) => x.id === opened.case.id) || opened.case };
      } else if (action === "evidence" || action === "defense") {
        const id = str(body?.caseId, 40);
        if (!j.cases.some((c) => c.id === id)) return { result: { error: "案卷不存在" } };
        if (action === "evidence") {
          const raw: Evidence = {
            kind: EVIDENCE_KINDS.includes(body?.kind) ? body.kind : "witness",
            text: str(body?.text, 160),
            weight: Math.max(0, Math.min(5, Math.round(Number(body?.weight) || 1))),
          };
          const [ev] = withWitnessNames([raw]);
          j = addEvidence(j, id, ev, round);
        } else {
          j = addDefense(j, id, str(body?.text, 400));
        }
      } else if (action === "status") {
        const id = str(body?.caseId, 40);
        if (!j.cases.some((c) => c.id === id)) return { result: { error: "案卷不存在" } };
        if(body.status!=="custody"||!j.cases.some(c=>c.id===id&&["wanted","escaped"].includes(c.status)))return {result:{error:"此案不在缉拿中。"}};
        j = setCaseStatus(j,id,"custody",round);
        result = { note: str(body?.status) === "custody" ? "已投案收押，候审听判。" : j.lastNote || "" };
      } else if (action === "mask") {
        if(body.masked&&!ext.townBag?.["面具"])return {result:{error:"先到黑市购置面具。"}};
        j = setMask(j, Boolean(body?.masked), round);
        result={note:j.lastNote};
      } else if (action === "defend_llm") {
        const id = str(preData.id || body?.caseId, 40);
        const c = j.cases.find((x) => x.id === id);
        if (!c) return { result: { error: "案卷不存在" } };
        const words = preData.words || "愿如实供述，求大人明察。";
        j = addDefense(j, id, words);
        result = { words, defenseScore: defenseScoreOf(words, c.evidence), llmUsed: Boolean(preData.llmUsed) };
      } else if (action === "intake_start") {
        const litInit = startIntake(getLit(j), {
          mode: preData.mode, crime: preData.crime, statement: preData.statement, accusedName: preData.accusedName,
          accusedTitle: preData.accusedTitle, caseRef: preData.caseRef || undefined, clerkName: preData.clerkName,
          clerkTitle: preData.clerkTitle, round,
        });
        if (litInit.intake) {
          const qs = preData.llmFollowup ? Array.from(new Set([preData.llmFollowup, ...litInit.intake.questions])).slice(0, 5) : litInit.intake.questions;
          litInit.intake = { ...litInit.intake, clerkReply: preData.llmClerkReply || litInit.intake.clerkReply, questions: qs };
        }
        j = { ...j, litigation: litInit };
        result = { intakeStarted: true, note: litInit.intake?.clerkReply || "书吏已开簿问话。" };
      } else if (action === "intake_reply") {
        const rep = replyIntake(getLit(j), {
          answer: preData.answer, evidence: preData.ev, round, day: gameDayOf(ext, round), me,
          meTitle: sheets[me]?.title || "玩家", llm: preData.llm,
        });
        j = { ...j, litigation: rep.litigation };
        if (rep.approvedNow && rep.litigation.intake?.caseRef) {
          const cid = rep.litigation.intake.caseRef;
          if (j.cases.some((c) => c.id === cid)) {
            j = setCaseStatus(j, cid, "trial", round);
            const bonus = Math.max(2, Math.min(5, Math.round(intakeStatementScore(rep.litigation.intake) * 0.5)));
            j = { ...j, cases: j.cases.map((c) => c.id === cid ? { ...c, defenseBonus: Math.min(6, (c.defenseBonus || 0) + bonus), note: "申诉状经值房核准盖印，提堂重审。" } : c) };
          }
        }
        if (rep.trialId) focusTrialForView = rep.trialId;
        result = { approved: rep.approvedNow, trialId: rep.trialId || "", note: rep.note };
      } else if (action === "intake_reset") {
        j = { ...j, litigation: { ...getLit(j), intake: null } };
        result = { note: "书吏把草稿收进匣里，另铺一张新状纸等你开口。" };
      } else if (action === "gallery_join") {
        const tid = str(body?.trialId || body?.focusTrialId, 40);
        const gj = joinGallery(getLit(j), tid, me, round);
        j = { ...j, litigation: gj.litigation };
        focusTrialForView = tid;
        result = { note: gj.note };
      } else if (action === "trial_open") {
        // 严格按预计算 mode 分支（不与 body.caseId 交叉混用），保证入锁时口语与开场词对应同一份案卷
        const caseId = str(preData.caseId, 40);
        let tid = "";
        if (preData.mode === "case" && caseId && j.cases.some((c) => c.id === caseId)) {
          const cPre = j.cases.find((c) => c.id === caseId)!;
          if (cPre.verdict || !["wanted", "custody", "trial"].includes(cPre.status)) return { result: { error: "此刑案已结清归档，不可重复提堂。" } };
          j = setCaseStatus(j, caseId, "trial", round);
          if(getLit(j).trials.some(t=>t.caseRef===caseId&&t.status==="hearing")) return {result:{error:"已在堂审中，请切回原卷。"}};
          const cNow = j.cases.find((c) => c.id === caseId)!;
          const ens = ensurePlayerCriminalTrial(getLit(j), cNow, { round, day: gameDayOf(ext, round), me });
          tid = ens.trial.id;
          j = { ...j, litigation: beginTrialHearing(ens.litigation, tid, me, round) };
        } else {
          tid = preData.trialId || str(body?.trialId, 40);
          if(!getLit(j).trials.some(t=>t.id===tid&&t.status==="scheduled"))return {result:{error:"此案已过候审，请重读堂录。"}};
          j = { ...j, litigation: beginTrialHearing(getLit(j), tid, me, round) };
        }
        j = { ...j, litigation: appendCourtSpeeches(getLit(j), tid, preData.speeches || [], round) };
        focusTrialForView = tid;
        result = { openedTrialId: tid, note: `升堂！「${preData.speeches?.[0]?.text || "公堂开审"}」`.slice(0, 120), llmUsed: Boolean(preData.llmUsed) };
      } else if (action === "court_say") {
        const curSay = getLit(j).trials.find((t) => t.id === preData.trialId);
        let turnSpeeches = (preData.speeches || []).slice(0, 2);
        let redirected = false;
        if (curSay) {
          const checkSay = evaluateTrialProgression(curSay, {
            playerInput: preData.playerInput,
            judgeName: officeNow.judge?.name || "主审推官",
          });
          if (checkSay.action === "judge_redirect") {
            redirected = true;
            turnSpeeches = checkSay.speeches.slice(0, 2);
          }
        }
        const r = applyCourtTurn(getLit(j), preData.trialId, {
          round, playerName: me, playerInput: preData.playerInput, isAction: preData.isAction,
          speeches: turnSpeeches, advanceTo: redirected ? null : preData.advanceTo, newEvidence: preData.newEvidence, defenseDelta: preData.defenseDelta,
        });
        if (redirected && r.litigation) {
          r.litigation = {
            ...r.litigation,
            trials: r.litigation.trials.map((x) =>
              x.id === preData.trialId
                ? { ...x, judgeCorrectionCount: (x.judgeCorrectionCount || 0) + 1, stuckRounds: 0 }
                : x,
            ),
          };
        }
        j = { ...j, litigation: r.litigation };
        focusTrialForView = preData.trialId;
        result = { note: redirected ? "推官敲惊堂木纠偏，拉回正题。" : r.note, redirected, llmUsed: Boolean(preData.llmUsed) };
      } else if (action === "player_testify") {
        const tst = testifyAsPlayer(getLit(j), preData.trialId, { playerName: me, text: preData.text, stance: preData.stance, round });
        j = { ...j, litigation: tst.litigation };
        const tNow = (j.litigation || emptyLitigation()).trials.find((t) => t.id === preData.trialId);
        if (tst.penalty > 0) applyWalletDelta(-tst.penalty, "伪证/戏弄公堂罚金");
        if (tNow?.caseRef && preData.stance === "defend" && !tst.contradicted && tst.weight > 0) {
          j = { ...j, cases: j.cases.map((c) => c.id === tNow.caseRef ? { ...c, defenseBonus: Math.min(6, (c.defenseBonus || 0) + Math.min(3, tst.weight)) } : c) };
        }
        j = { ...j, litigation: appendCourtSpeeches(getLit(j), preData.trialId, preData.speeches || [], round) };
        focusTrialForView = preData.trialId;
        result = { note: tst.note, penalty: tst.penalty, weight: tst.weight, contradicted: tst.contradicted };
      } else if (action === "cry_injustice") {
        let tid = str(body?.trialId, 40);
        let linkedId = str(body?.caseId, 40);
        const litCur = getLit(j);
        if (!tid && linkedId) {
          const found = litCur.trials.find((t) => t.caseRef === linkedId && t.status !== "closed") || litCur.trials.find((t) => t.caseRef === linkedId);
          if (found) tid = found.id;
        }
        const pCase = linkedId ? j.cases.find((c) => c.id === linkedId) : tid ? undefined : (j.cases.find((c) => ["custody", "trial", "wanted"].includes(c.status)) || j.cases[0]);
        if (!tid && pCase) {
          tid=litCur.trials.find(t=>t.caseRef===pCase.id)?.id||"";
        }
        if (!tid && pCase) {
          linkedId = pCase.id;
          const ens = ensurePlayerCriminalTrial(litCur, pCase, { round, day: gameDayOf(ext, round), me });
          j = { ...j, litigation: ens.litigation };
          tid = ens.trial.id;
        }
        if (!tid) {
          j = { ...j, lastNote: "眼下没有可喊冤的案卷。" };
          result = { cryOutcome: "rejected", note: j.lastNote };
          return finish();
        }
        const appealed=getLit(j).trials.find(t=>t.id===tid);
        if(!appealed || (linkedId && appealed.caseRef!==linkedId))return {result:{error:"案卷与申冤人不符。"}};
        const cryR = cryInjusticeInLitigation(getLit(j), tid, {
          playerName: me, ground: str(body?.ground, 30) || "no_evidence",
          statement: str(body?.statement || body?.text, 400), evidenceText: str(body?.evidenceText, 160), round,
        });
        j = { ...j, litigation: cryR.litigation };
        const tNow = (j.litigation || emptyLitigation()).trials.find((t) => t.id === tid);
        // 新说法足以提出复核；未经核实的证物不直接给判决加分。
        if(tNow)for(const e of tNow.evidence)if(e.source==="喊冤呈新证"){
          e.source="待核线索";e.weight=0;
        }
        const caseRef = tNow?.caseRef || linkedId;
        const held=j.prison?.cells.find(c=>c.id===tid);
        if(held&&cryR.outcome==="reopen")held.heldForReview=true;
        focusTrialForView=tid;
        const targetCase = j.cases.find((c) => c.id === caseRef);
        if (targetCase) {
          if (cryR.outcome === "reopen") {
            j = setCaseStatus(j, targetCase.id, "trial", round);
            j = {
              ...j,
              cases: j.cases.map((c) => c.id === targetCase.id ? { ...c, verdict: undefined, verdictNote: undefined, defenseBonus: Math.min(6, (c.defenseBonus || 0) + 3), note: cryR.note.slice(0, 180) } : c),
            };
            j = addDefense(j, targetCase.id, cryR.note.slice(0, 300));
          } else if (cryR.outcome === "review") {
            j = {
              ...j,
              cases: j.cases.map((c) => c.id === targetCase.id ? {
                ...c,
                defenseBonus: Math.min(6, (c.defenseBonus || 0) + 2),
                ...(c.reviewUntil !== undefined ? { reviewUntil: Math.max(c.reviewUntil, round + 2) } : {}),
              } : c),
            };
            j = addDefense(j, targetCase.id, str(body?.statement || body?.text, 300));
          } else if (cryR.outcome === "admonished" && targetCase.status === "custody") {
            j = { ...j, cases: j.cases.map((c) => c.id === targetCase.id ? { ...c, sentenceDays: c.sentenceDays + 1 } : c) };
          }
        }
        // 罚金不依附于 j.cases：民事诉讼旁听时闹堂、纯庭审案卷喊冤无据同样真扣钱；文案严格按实扣金额书写
        let cryNoteFull = cryR.note;
        if (cryR.penaltyFine > 0) {
          const realFine = -applyWalletDelta(-cryR.penaltyFine, "喊冤无据责罚");
          const curTxt = curName;
          const extra = realFine >= cryR.penaltyFine
            ? `（责罚 ${cryR.penaltyFine} ${curTxt}已真从你钱囊扣除）`
            : realFine > 0
              ? `（钱囊不足：罚金 ${cryR.penaltyFine} ${curTxt}实扣 ${realFine} ${curTxt}，余欠 ${cryR.penaltyFine - realFine} ${curTxt}记档追补）`
              : `（钱囊空空：罚金 ${cryR.penaltyFine} ${curTxt}暂记欠账，分文未扣）`;
          cryNoteFull = `${cryR.note}${extra}`;
        }
        j = { ...j, lastNote: cryNoteFull };
        focusTrialForView = tid;
        result = { cryOutcome: cryR.outcome, penaltyFine: cryR.penaltyFine, note: cryNoteFull };
      } else if (action === "court_advance") {
        // 锁内一致性闸门：预计算在锁外耗时数秒，期间可能有另一次点击/请求已推进或结案。
        // 若不校验 preData.to 与当前 phase 的 nextCourtPhase 一致，会造成重复判案重复发钱，或只把 phase 推到 verdict 却永远不落 closed。
        const tLock = getLit(j).trials.find((t) => t.id === preData.trialId);
        if (!tLock || tLock.status === "closed") {
          return { result: { error: "此案已经画押结案归档，不可重复宣判。" } };
        }
        const isValidKind = preData.kind === "court_advance" || preData.kind === "court_advance_verdict";
        if (!isValidKind || !preData.to || nextCourtPhase(tLock.phase) !== preData.to) {
          return { result: { error: "堂程在你回话间隙已推进到新阶段，请看清当前堂程后重新推进。" } };
        }
        if (preData.kind === "court_advance_verdict") {
          const auditCheck = evaluateTrialProgression(tLock, {
            advancingToVerdict: true,
            judgeName: officeNow.judge?.name || "主审推官",
          });
          if (auditCheck.action === "continue_inquiry") {
            let litHeld = appendCourtSpeeches(getLit(j), preData.trialId, auditCheck.speeches.slice(0, 2), round);
            litHeld = {
              ...litHeld,
              trials: litHeld.trials.map((x) => {
                if (x.id !== preData.trialId) return x;
                const pr = { ...(x.phaseRounds || {}) };
                const nextCount = (pr[x.phase] || 0) + 1;
                pr[x.phase] = nextCount;
                return {
                  ...x,
                  phaseRounds: pr,
                  judgeCorrectionCount: nextCount >= 4 ? (x.judgeCorrectionCount || 0) + 1 : x.judgeCorrectionCount,
                  auditChecklist: computeAuditChecklist(x),
                };
              }),
            };
            j = { ...j, litigation: litHeld, lastNote: auditCheck.note };
            focusTrialForView = preData.trialId;
            result = { auditHeld: true, note: auditCheck.note };
            return finish();
          }
          if (auditCheck.action === "acquitted_doubt") {
            j = {
              ...j,
              litigation: {
                ...getLit(j),
                trials: getLit(j).trials.map((x) =>
                  x.id === preData.trialId ? { ...x, doubtDismissed: true, auditChecklist: auditCheck.checklist } : x,
                ),
              },
            };
          }
          const adv = advancePhasePure(getLit(j), preData.trialId, round);
          j = { ...j, litigation: adv.litigation };
          const tNow = (j.litigation || emptyLitigation()).trials.find((t) => t.id === preData.trialId);
          if (!tNow) return { result: { error: "案卷不存在" } };
          let verdict = "acquitted";
          let verdictLabel = "";
          let verdictNote = "";
          let comp = 0;
          let biased = false;
          let doubtDismissed = Boolean(tNow.doubtDismissed);
          if (tNow.caseRef && j.cases.some((c) => c.id === tNow.caseRef)) {
            const judged = judgeCase(j, tNow.caseRef, {
              defenseScore: preData.defScore, counterEvidence: preData.counter, roll: preData.roll, round,
            }, officeNow.judge ? {
              judgeName: officeNow.judge.name,
              leaning: officeNow.judge.leaning,
              influence: tNow.judgeInfluence,
            } : { influence: tNow.judgeInfluence });
            j = judged.state;
            verdict = judged.verdict;
            biased = Boolean(judged.biased);
            verdictLabel = biased
              ? `${VERDICT_LABEL[judged.verdict]}（偏判）`
              : judged.verdict === "acquitted" && !tNow.evidence.some((e) => e.side === "plaintiff" && e.weight > 0)
                ? "疑罪从无·当堂开释"
                : VERDICT_LABEL[judged.verdict];
            if (verdictLabel.includes("疑罪从无")) doubtDismissed = true;
            verdictNote = preData.llmNote ? `${preData.llmNote}（堂定刑责：${judged.note}）` : judged.note;
          } else {
            const out = computeDisputeOutcome(tNow);
            verdict = out.verdict;
            verdictLabel = out.label;
            comp = out.compensation;
            biased = Boolean(out.biased);
            doubtDismissed = Boolean(out.doubtDismissed);
            verdictNote = biased
              ? out.summaryNote
              : preData.llmNote ? `${preData.llmNote}（堂定核断：${out.summaryNote}）` : out.summaryNote;
            if (tNow.plaintiff.isPlayer) {
              if ((verdict === "guilty" || verdict === "reduced") && comp > 0) {
                const realComp = applyWalletDelta(comp, "公堂胜诉赔偿");
                if (realComp > 0) verdictNote += `【赔偿 ${realComp} ${curName}已由官府见证入账你的钱包。】`;
              } else if (verdict === "false_accusation") {
                const fine = out.fineAmount || 24;
                const realF = -applyWalletDelta(-fine, "诬告不实罚金");
                verdictNote += realF >= fine
                  ? `【原告诬告反坐：罚金 ${realF} ${curName}已从你钱囊扣除。】`
                  : `【原告诬告反坐：罚金 ${fine} ${curName}钱囊不足实扣 ${realF} ${curName}，余欠记档。】`;
              }
            } else if (tNow.defendant.isPlayer) {
              // 玩家以被告身份打非刑案民事诉讼败诉：赔偿同样从玩家钱囊真扣（与原告胜诉获赔对称）
              if ((verdict === "guilty" || verdict === "reduced") && comp > 0) {
                const realPay = -applyWalletDelta(-comp, "堂判赔付原告");
                verdictNote += realPay >= comp
                  ? `【堂断责成赔付：${comp} ${curName}已从你钱囊扣交原告收领。】`
                  : `【堂断责成赔付 ${comp} ${curName}：钱囊不足实扣 ${realPay} ${curName}，余欠 ${comp - realPay} ${curName}记档追补。】`;
              }
            }
          }
          j = { ...j, litigation: closeTrialWithVerdict(getLit(j), preData.trialId, {
            round, verdict, verdictLabel, verdictNote, compensation: comp, biased, doubtDismissed, extraSpeeches: preData.reactions || [],
          }), lastNote: verdictLabel };
          const settled=getLit(j).trials.find(t=>t.id===tNow.id)!;
          commitSentence(j,settled,clock.day);
          if(confined(j,settled.defendant.name,clock.day))patch.partyMembers=(ext.partyMembers||[]).filter((n:string)=>n!==settled.defendant.name);
          const people = [tNow.plaintiff.name, tNow.defendant.name].filter((n) => n !== me);
          focusTrialForView = preData.trialId;
          result = { verdict, verdictLabel, biased, doubtDismissed, people, note: `${verdictLabel}！判词已宣。` };
        } else {
          const adv = advancePhasePure(getLit(j), preData.trialId, round);
          let litNext = adv.litigation;
          const speeches = [...(preData.speeches || [])];
          if (adv.to === "witness_testimony") {
            const tNow = litNext.trials.find((t) => t.id === preData.trialId);
            const nextWit = tNow?.witnesses.find((w) => !w.called);
            if (nextWit) {
              litNext = {
                ...litNext,
                trials: litNext.trials.map((t) => t.id === preData.trialId ? { ...t, witnesses: t.witnesses.map((w) => w.name === nextWit.name ? { ...w, called: true } : w) } : t),
              };
              speeches.push({ speaker: nextWit.name, role: "witness", text: `【证人${nextWit.name}上堂画押】小人${nextWit.name}当堂具结，亲眼所见是——${nextWit.testimony}` });
            }
          }
          litNext = appendCourtSpeeches(litNext, preData.trialId, speeches, round);
          j = { ...j, litigation: litNext };
          focusTrialForView = preData.trialId;
          result = { phase: adv.to, phaseLabel: PHASE_LABEL[adv.to], note: `堂程推进：【${PHASE_LABEL[adv.to]}】` };
        }
      } else if (action === "court_chat") {
        let lg = appendGalleryChat(getLit(j), { round, trialId: preData.trialId || undefined, target: preData.targetName, speaker: me, role: "我", fromPlayer: true, text: preData.message });
        lg = appendGalleryChat(lg, { round, trialId: preData.trialId || undefined, target: preData.targetName, speaker: preData.targetName, role: preData.roleLabel, fromPlayer: false, text: preData.replyText });
        j = { ...j, litigation: lg };
        if (preData.trialId) focusTrialForView = preData.trialId;
        result = { chatReply: preData.replyText, targetName: preData.targetName, note: `${preData.targetName}回道：「${preData.replyText.slice(0, 40)}${preData.replyText.length > 40 ? "…" : ""}」` };
      } else if (action === "judge") {
        const id = str(body?.caseId, 40);
        const c = j.cases.find((x) => x.id === id);
        if (!c) return { result: { error: "案卷不存在" } };
        return {result:{error:"请从公堂按案卷开庭，由主审合议宣判。"}};
      } else if (action === "pay") {
        const id = str(body?.caseId, 40);
        const c = j.cases.find((x) => x.id === id);
        if (!c) return { result: { error: "案卷不存在" } };
        const need = ["wanted", "trial"].includes(c.status) ? c.clearCost : c.fine;
        const amount = body?.amount !== undefined ? num(body.amount) : need;
        const econ = normalizeEconomy(ext.economy, snapshot);
        if (amount < need) {
          j = { ...j, lastNote: `交不够数：需足额 ${need} ${curName} 才能销案，钱囊分文未动。` };
          result = { paid: 0, done: false, note: j.lastNote };
          return finish();
        }
        const paid = payFine(j, id, need, round);
        if (!paid.done) return { result: { error: "此案已结，无需再缴" } };
        // 双写：顶栏钱囊 economy.wallet 与物品栏灵石必须一起扣，不能只改一边
        const moved = applyMoneyChanges(econ.wallet, [{ who: me, delta: -paid.paid, reason: `司法缴款：${c.label}` }], me);
        if (moved.rejected.length) {
          return { result: { error: `钱囊只有 ${econ.wallet.amount} ${curName}，缴不起 ${paid.paid} ${curName}。` } };
        }
        patch.economy = { ...econ, wallet: moved.next };
        ctx.items = syncWalletToCurrencyItem(items, me, curName, moved.next.amount, round);
        stateWrites = ctx.stateId ? [{ id: ctx.stateId, items: ctx.items }] : [];
        j = paid.state;
        result = { paid: paid.paid, done: true, note: `缴清 ${paid.paid} ${curName}，钱囊余 ${moved.next.amount}，通缉令当场撕下。` };
      } else if (action === "serve") {
        const id = str(body?.caseId, 40);
        const held=j.cases.find(c=>c.id===id&&c.status==="custody"&&["reduced","guilty"].includes(c.verdict||""));
        if(!held)return {result:{error:"尚在候审或已经出监，不能折抵刑期。"}};
        const served=serveDay(j,id,round);j=served.state;elapsed(12);
        result={released:served.released,note:served.released?"刑满释放，案卷归档。":"已服刑一日，余"+(held.sentenceDays-held.daysServed-1)+"日。"};
      } else if(action==="escape"||action==="watch_shift"){
        const id=str(body.caseId,40);
        const guards=patrolFor(j.career?.seats,sheets,clock);
        try {
          const attempt=planEscape(j,id,clock,action==="escape"?"escape":"watch",stealthSkill(sheets[me]),guards.length,1+Math.floor(Math.random()*20));
          if(action==="escape")j=jailbreak(j,id,attempt.escaped?99:0,guards.length,round).state;
          result={note:attempt.note,escaped:attempt.escaped,people:guards};elapsed(1);
        }catch(err){return {result:{error:(err as Error).message}}}
      } else if (action === "execute") {
        j = executeSentence(j, str(body?.caseId, 40), round);
      } else if (action === "report_open") {
        try {
          const kind = (["help", "missing", "tip", "accuse"] as const).includes(body?.kind) ? body.kind : "missing";
          const rep = fileReport(getLit(j), {
            kind,
            reporterName: me,
            anonymous: Boolean(body?.anonymous),
            confidential: Boolean(body?.confidential),
            accusedName: str(body?.accusedName, 24),
            crime: CRIMES.includes(body?.crime) ? body.crime : "",
            statement: str(body?.statement, 500),
            sourceOrigin: str(body?.sourceOrigin, 40),
            originPlace: str(body?.originPlace, 30) || "本城值房",
            targetPlace: str(body?.targetPlace, 30),
            day: clock.day,
            round,
          });
          j = { ...j, litigation: rep.litigation };
          result = { report: rep.report, merged: rep.merged, note: rep.report.notes.at(-1) || "已记入报述簿。" };
        } catch (err) {
          return { result: { error: (err as Error).message } };
        }
      } else if (action === "dossier_request") {
        const op = (["ask", "excerpt", "borrow"] as const).includes(body?.op) ? body.op : "ask";
        const postId = str(body?.officerPost, 24) || "penal_registrar";
        const officerName = j.career?.seats?.[postId] || j.career?.seats?.penal_registrar || "值房主簿";
        const officerSheet = sheets[officerName] || {};
        const trust = Number(officerSheet?.relationState?.axes?.trust) || 20;
        const bribe = num(body?.bribe);
        if (bribe > 0) {
          const econCur = normalizeEconomy(ext.economy, snapshot);
          const moved = applyMoneyChanges(econCur.wallet, [{ who: me, delta: -bribe, reason: `调卷打点：${officerName}` }], me);
          if (moved.rejected.length) return { result: { error: `钱囊不足 ${bribe} ${curName}。` } };
          patch.economy = { ...econCur, wallet: moved.next };
        }
        const reqRes = requestDossier(getLit(j), {
          caseRef: str(body?.caseRef, 40) || "旧案",
          op,
          officerName,
          officerPost: postId,
          leaning: str(officerSheet?.leaning || "evidence", 20),
          relationTrust: trust,
          hasBribe: bribe >= 15,
          missingOriginal: Boolean(body?.missingOriginal),
          hasRemoteCopy: Boolean(body?.hasRemoteCopy),
          round,
        });
        j = { ...j, litigation: reqRes.litigation };
        result = { entry: reqRes.entry, note: reqRes.entry.note };
      } else if (action === "campaign_pitch") {
        const headline = str(body?.headline, 80);
        if (!headline) return { result: { error: "先写清你要传播的议题标题。" } };
        const postId = str(body?.officialPost, 24) || "judge";
        const officialName = j.career?.seats?.[postId] || j.career?.seats?.judge || "裴肃";
        const officialSheet = sheets[officialName] || {};
        const trust = Number(officialSheet?.relationState?.axes?.trust) || 20;
        const bribe = Math.min(200, num(body?.bribe));
        if (bribe > 0) {
          const econCur = normalizeEconomy(ext.economy, snapshot);
          const moved = applyMoneyChanges(econCur.wallet, [{ who: me, delta: -bribe, reason: `游说官府宣讲：${officialName}` }], me);
          if (moved.rejected.length) return { result: { error: `钱囊不足 ${bribe} ${curName}，打点不起。` } };
          patch.economy = { ...econCur, wallet: moved.next };
        }
        const hasEvidence = Boolean(body?.useEvidence && ((ext.townBag?.["私密书信"] || 0) > 0 || (ext.townBag?.["供状抄件"] || 0) > 0 || (ext.townBag?.["改注底单"] || 0) > 0));
        const die = 1 + Math.floor(Math.random() * 20);
        const pitched = persuadeOfficialCampaign(patch.rumorMill || ext.rumorMill, {
          headline,
          detail: str(body?.detail, 220),
          personaTag: str(body?.personaTag, 24),
          officialName,
          officialPost: postId,
          leaning: str(officialSheet?.leaning || "strict", 20),
          playerFame: Number((ext as any).repute?.chars?.[me]?.fame) || 0,
          trust,
          hasEvidence,
          bribe,
          die,
          day: clock.day,
          me,
        });
        const ticked = tickRumorMill(pitched.mill, { day: clock.day, sheets, me });
        patch.rumorMill = ticked;
        if (pitched.suspicion) {
          j = openCase(j, {
            crime: "rumor_panic",
            round,
            note: `向${officialName}游说未果，反被怀疑妖言惑众`,
            evidence: [{ kind: "witness", text: `${officialName}怀疑无据造谣`, weight: 1, witnessName: sheets[officialName] ? officialName : undefined }],
          }).state;
        }
        result = { okCampaign: pitched.ok, suspicion: pitched.suspicion, note: pitched.note, topic: pitched.topic || null, rumors: ticked };
      } else if (action === "judge_bribe") {
        const tid = str(body?.trialId, 40);
        const target = getLit(j).trials.find((t) => t.id === tid);
        if (!target || target.status === "closed") return { result: { error: "此案已结或不存在。" } };
        const side: "plaintiff" | "defendant" = body?.side === "plaintiff" ? "plaintiff" : "defendant";
        const amount = num(body?.amount);
        if (amount <= 0) return { result: { error: "请输入打点金额。" } };
        const econCur = normalizeEconomy(ext.economy, snapshot);
        if (econCur.wallet.amount < amount) return { result: { error: `钱囊不足 ${amount} ${curName}。` } };
        const judgeName = officeNow.judge?.name || "主审推官";
        const judgeLeaning = officeNow.judge?.leaning || "evidence";
        const inf = evaluateJudgeBribe({
          judgeName,
          leaning: judgeLeaning,
          amount,
          side,
          actorName: me,
          round,
          day: clock.day,
          detail: str(body?.detail, 200),
        });
        applyWalletDelta(-amount, `暗中贿赂${judgeName}`);
        j = {
          ...j,
          litigation: {
            ...getLit(j),
            trials: getLit(j).trials.map((x) => (x.id === tid ? { ...x, judgeInfluence: inf } : x)),
          },
          lastNote: inf.biasNote || "",
        };
        focusTrialForView = tid;
        result = { accepted: inf.accepted, traceRisk: inf.traceRisk, influence: inf, note: inf.biasNote || "已留痕迹。" };
      } else if (action === "judge_threaten") {
        const tid = str(body?.trialId, 40);
        const target = getLit(j).trials.find((t) => t.id === tid);
        if (!target || target.status === "closed") return { result: { error: "此案已结或不存在。" } };
        const side: "plaintiff" | "defendant" = body?.side === "plaintiff" ? "plaintiff" : "defendant";
        const detail = str(body?.detail, 200);
        if (!detail) return { result: { error: "先写明威胁筹码。" } };
        const judgeName = officeNow.judge?.name || "主审推官";
        const judgeLeaning = officeNow.judge?.leaning || "evidence";
        const inf = evaluateJudgeThreat({
          judgeName,
          leaning: judgeLeaning,
          leverage: Number(body?.leverage) || 3,
          detail,
          side,
          actorName: me,
          round,
          day: clock.day,
        });
        j = {
          ...j,
          litigation: {
            ...getLit(j),
            trials: getLit(j).trials.map((x) => (x.id === tid ? { ...x, judgeInfluence: inf } : x)),
          },
          lastNote: inf.biasNote || "",
        };
        focusTrialForView = tid;
        result = { accepted: inf.accepted, traceRisk: inf.traceRisk, influence: inf, note: inf.biasNote || "已留痕迹。" };
      } else if (action === "judge_expose") {
        const tid = str(body?.trialId, 40);
        const target = getLit(j).trials.find((t) => t.id === tid);
        if (!target) return { result: { error: "案卷不存在。" } };
        const exp = exposeJudgeInfluence(target, round);
        if (!exp.exposed) return { result: { error: exp.note } };
        j = {
          ...j,
          litigation: {
            ...getLit(j),
            trials: getLit(j).trials.map((x) => (x.id === tid ? exp.trial : x)),
          },
          lastNote: exp.note,
        };
        focusTrialForView = tid;
        result = { exposed: true, note: exp.note };
      } else if (action === "raise_hand") {
        const tid = str(body?.trialId, 40);
        const target = getLit(j).trials.find((t) => t.id === tid);
        if (!target || target.status === "closed") return { result: { error: "此案已结或不存在。" } };
        const statement = str(body?.statement || body?.text, 400);
        if (!statement) return { result: { error: "先写清你要进言的话。" } };
        const judgeName = officeNow.judge?.name || "主审推官";
        const rh = applyRaiseHandToLitigation(getLit(j), tid, {
          playerName: me,
          statement,
          evidenceText: str(body?.evidenceText, 160) || undefined,
          judgeName,
          round,
        });
        if (rh.result.penaltyFine > 0) applyWalletDelta(-rh.result.penaltyFine, "公堂反坐/扰堂罚金");
        j = { ...j, litigation: rh.litigation, lastNote: rh.result.note };
        focusTrialForView = tid;
        result = {
          outcome: rh.result.outcome,
          articleId: rh.result.articleId,
          penaltyFine: rh.result.penaltyFine,
          ejected: rh.result.ejected,
          note: rh.result.note,
        };
      } else if (action === "rumor_spread") {
        const headline = str(body?.headline, 80);
        if (!headline) return { result: { error: "先写清你要散播的风声。" } };
        const sp = spreadStreetRumor(patch.rumorMill || ext.rumorMill, {
          headline,
          detail: str(body?.detail, 220),
          personaTag: str(body?.personaTag, 24),
          place: str(body?.place, 30) || "坊市街口",
          day: clock.day,
        });
        const ticked = tickRumorMill(sp.mill, { day: clock.day, sheets, me });
        patch.rumorMill = ticked;
        result = { note: sp.note, topic: sp.topic, rumors: ticked };
      } else {
        return { result: { error: `未知动作：${action}` } };
      }

      return finish();
    });

    if (result?.error) return NextResponse.json({ ok: false, error: result.error }, { status: 409 });
    return NextResponse.json(result);
  } catch (e: any) {
    console.error("[justice POST]", e?.message || e);
    return NextResponse.json({ ok: false, error: "案卷处理失败" }, { status: 500 });
  }
}
