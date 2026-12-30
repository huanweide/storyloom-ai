/**
 * justice-trial.ts —— 真实古代诉讼闭环（纯函数：零 IO、零 LLM、随机数由外部注入）
 *
 * 覆盖五条需求与「庭审期间 LLM 自由发挥」：
 *   1. 真实喊冤：需指明冤枉因由与具体细节；有证人伪证/不在场/新凭据等实据可发回重审，
 *      空喊冤枉或反复喧哗会被惊堂木斥退、罚银甚至加刑，绝非点了就翻案的假按钮。
 *   2. 古代庭审流程：升堂排衙 → 原告陈词 → 被告答辩 → 人证传问 → 当堂对质 → 退堂合议 → 宣判画押。
 *      庭审期间玩家可任意说话或行动（LLM 扮演推官/原被告/证人自由接招），古礼推进与宣判由本层把关。
 *   3. 每日真人角色卡概率发案：按角色性格/行当估出事率，抽取在世真人卡配对成原告被告，第三张真人卡作证；
 *      玩家可入旁听席看真人当堂对簿，也可在堂下与百姓、书吏或当事人 LLM 攀谈。
 *   4. 玩家担当证人：在公堂出列、画押具结后陈述证言，站原告一边指证或站被告一边作保；
 *      证言具体且合案由则计人证分量，信口胡诌或自相矛盾则不予采信并罚作伪证。
 *   5. 衙门陈述冤情/上报案件：书吏（真人官卡）先问话，追问何时何地何人何凭据；
 *      核准盖印后才立成正式对簿案卷、排入堂期，原被双方日后升堂对质。
 */
import type { CrimeKind, Evidence, EvidenceKind, JusticeCase } from "./justice";
import { articleForCrime, getArticleById, VERNACULAR_STREET_PROMPT_RULE } from "./penal-code";

export type CourtPhase =
  | "open_court"
  | "plaintiff_statement"
  | "defendant_plea"
  | "witness_testimony"
  | "cross_examination"
  | "deliberation"
  | "verdict"
  | "closed";

export const COURT_PHASE_FLOW: CourtPhase[] = [
  "open_court",
  "plaintiff_statement",
  "defendant_plea",
  "witness_testimony",
  "cross_examination",
  "deliberation",
  "verdict",
];

export const PHASE_LABEL: Record<CourtPhase, string> = {
  open_court: "升堂排衙",
  plaintiff_statement: "原告陈词",
  defendant_plea: "被告答辩",
  witness_testimony: "人证传问",
  cross_examination: "当堂对质",
  deliberation: "退堂合议",
  verdict: "宣判画押",
  closed: "已结归档",
};

export const PHASE_RITE_HINT: Record<CourtPhase, string> = {
  open_court: "衙役喝堂威，推官升座。原、被告上堂报籍跪禀；旁听须肃静，不得乱插话。",
  plaintiff_statement: "原告（苦主）当堂陈述冤情、所求与凭据，被告听着记要点。",
  defendant_plea: "被告回话答辩：认、不认或认哪一节，须说清缘由。",
  witness_testimony: "传证人上堂，画押具结后陈述所见所闻。玩家此时可出列担当证人。",
  cross_examination: "原被告与证人对簿质证，互相盘诘破绽、呈递反证。",
  deliberation: "惊堂木响，推官与刑名幕友退后堂合议；堂下屏息，静候再升堂。",
  verdict: "再升堂宣读判词，罪责与赔偿论定，令双方画押归档。",
  closed: "本案已画押归档，判词与堂录仍可查阅。",
};

export const CRIME_NAME: Record<CrimeKind, string> = {
  palace_intrusion:"擅闯禁宫",palace_affair:"宫闱私通",palace_tailoring:"私制/私售宫服",
  theft: "盗窃",
  burglary: "擅入屋舍",
  assault: "斗殴伤人",
  defiance: "拒捕抗官",
  contract: "契约违约",
  homicide: "杀人",
  stalking: "夜闯侵扰",
  missing: "失踪寻人",
  rumor_panic: "妖言惑众",
};

const CLAMP = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));
const clean = (v: unknown, max = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export type TrialOrigin = "npc_daily" | "player_report" | "player_appeal" | "player_criminal";
export type TrialStatus = "scheduled" | "hearing" | "closed";
export type PlayerCourtRole = "none" | "spectator" | "plaintiff" | "defendant" | "witness";

export interface TrialParty {
  name: string;
  title: string;
  isPlayer: boolean;
  demand: string;
  statement: string;
  plea?: string;
}

export interface TrialEvidence {
  kind: EvidenceKind;
  text: string;
  weight: number;
  side: "plaintiff" | "defendant";
  witnessName?: string;
  source?: string;
  /** 生前签押笔录：证人死后仍作为书证留存（不算出庭人证） */
  documentaryRecord?: boolean;
  /** 消息源头标签：相同源头的多条转述只计最高一条权重 */
  sourceOrigin?: string;
  /** 证人是否已故 */
  witnessDeceased?: boolean;
  /** 明确的恶意构陷/伪证依据：仅在此依据存在时才判诬告反坐 */
  maliciousProof?: boolean;
}

export interface TrialWitness {
  name: string;
  title: string;
  side: "plaintiff" | "defendant" | "neutral";
  testimony: string;
  weight: number;
  called: boolean;
}

export interface TranscriptItem {
  id: string;
  round: number;
  phase: CourtPhase;
  speaker: string;
  role: "judge" | "advisor" | "clerk" | "plaintiff" | "defendant" | "witness" | "player" | "spectator" | "narrator" | "stage";
  kind: "speech" | "action" | "stage" | "evidence" | "verdict" | "cry";
  text: string;
}

export interface TrialAuditChecklist {
  originClear: boolean;
  culpritConfirmed: boolean;
  accompliceChecked: boolean;
  testimonyTested: boolean;
  evidenceClosed: boolean;
}

export interface JudgeInfluence {
  kind: "bribe" | "threat";
  side: "plaintiff" | "defendant";
  actorName: string;
  targetJudge: string;
  amount?: number;
  leverage?: number;
  detail: string;
  round: number;
  day: number;
  accepted: boolean;
  /** 风险痕迹 0..100：越高越容易被检举反噬 */
  traceRisk: number;
  exposed?: boolean;
  biasNote?: string;
}

export interface TrialCase {
  gallery?: string[];
  id: string;
  title: string;
  origin: TrialOrigin;
  crime: CrimeKind;
  caseRef?: string;
  plaintiff: TrialParty;
  defendant: TrialParty;
  status: TrialStatus;
  phase: CourtPhase;
  createdRound: number;
  courtDay: number;
  summary: string;
  evidence: TrialEvidence[];
  defenseScore: number;
  counterCount: number;
  witnesses: TrialWitness[];
  playerRole: PlayerCourtRole;
  playerTestimony?: string;
  playerTestified: boolean;
  cryCount: number;
  lastCryRound: number;
  /** 上次喊冤时堂录长度：用于判断两次喊冤之间是否发生了新的堂审争辩/举证/推进（不依赖主游戏 round 是否推进） */
  lastCrySeq?: number;
  /** 当前引用《罪名书》条文 ID（高权重举手进言可改罪名/提格重审） */
  articleId?: string;
  /** 是否已提格重审 */
  escalated?: boolean;
  /** 结构化核案清单（防草草结案） */
  auditChecklist?: TrialAuditChecklist;
  /** 各阶段已进行的交锋轮数（软上限 4–5 轮防死循环） */
  phaseRounds?: Partial<Record<CourtPhase, number>>;
  /** 连续原地打转计数 */
  stuckRounds?: number;
  /** 惊堂木纠偏次数 */
  judgeCorrectionCount?: number;
  /** 是否以疑罪从无裁定 */
  doubtDismissed?: boolean;
  /** 本案法官受贿/受胁记录与偏判痕迹 */
  judgeInfluence?: JudgeInfluence;
  /** 本次宣判是否受偏判影响 */
  biased?: boolean;
  /** 旁听席举手警告次数与是否逐出公堂 */
  galleryWarnCount?: number;
  galleryEjected?: boolean;
  verdict?: string;
  verdictLabel?: string;
  verdictNote?: string;
  compensation?: number;
  transcript: TranscriptItem[];
}

export interface IntakeSession {
  mode: "report" | "appeal";
  clerkName: string;
  clerkTitle: string;
  crime: CrimeKind;
  accusedName: string;
  accusedTitle: string;
  caseRef?: string;
  statement: string;
  questions: string[];
  answers: Array<{ question: string; answer: string; round: number }>;
  evidence: TrialEvidence[];
  clerkReply: string;
  approved: boolean;
  trialId?: string;
  createdRound: number;
  updatedRound: number;
}

export interface IntakeRecord {
  id: string;
  mode: "report" | "appeal";
  crime: CrimeKind;
  accusedName: string;
  statement: string;
  approved: boolean;
  trialId?: string;
  summary: string;
  round: number;
}

export interface GalleryChatItem {
  id: string;
  round: number;
  trialId?: string;
  target: string;
  speaker: string;
  role: string;
  fromPlayer: boolean;
  text: string;
}

export interface JusticeReport {
  id: string;
  kind: "help" | "missing" | "tip" | "accuse";
  reporterName: string; // 空串表示真匿名
  anonymousToken?: string;
  confidential?: boolean;
  accusedName: string; // 允许空串，绝不暗换被告
  crime?: CrimeKind | ""; // 允许空串，绝不默认盗窃
  statement: string;
  sourceOrigin?: string;
  corroboratedBy: string[];
  originPlace: string;
  targetPlace?: string;
  dispatchedDay: number;
  arrivesDay: number;
  status: "open" | "investigating" | "stalled" | "linked" | "closed";
  linkedTrialId?: string;
  notes: string[];
  createdRound: number;
}

export interface DossierLogEntry {
  id: string;
  caseRef: string;
  op: "ask" | "excerpt" | "borrow";
  officerName: string;
  officerPost: string;
  outcome: "granted" | "denied_procedure" | "ignored_indifferent" | "refused_order" | "copy_only" | "lost";
  note: string;
  round: number;
}

export interface LitigationState {
  lastDailyDay: number;
  dailyNote: string;
  intake: IntakeSession | null;
  intakeRecords: IntakeRecord[];
  trials: TrialCase[];
  chatLog: GalleryChatItem[];
  reports?: JusticeReport[];
  dossierLog?: DossierLogEntry[];
}

export function emptyLitigation(): LitigationState {
  return { lastDailyDay: 0, dailyNote: "", intake: null, intakeRecords: [], trials: [], chatLog: [], reports: [], dossierLog: [] };
}

export function normalizeLitigation(raw: unknown): LitigationState {
  const base = emptyLitigation();
  if (!raw || typeof raw !== "object") return base;
  const o = raw as Record<string, any>;
  const phases: CourtPhase[] = [...COURT_PHASE_FLOW, "closed"];
  const cleanEv = (list: any, sideDefault: "plaintiff" | "defendant"): TrialEvidence[] =>
    Array.isArray(list)
      ? list.slice(0, 30).map((e) => ({
          kind: (["witness", "physical", "confession", "paper"] as EvidenceKind[]).includes(e?.kind) ? e.kind : "witness",
          text: clean(e?.text, 180),
          weight: CLAMP(Number(e?.weight) || 0, 0, 5),
          side: e?.side === "defendant" || e?.side === "plaintiff" ? e.side : sideDefault,
          ...(e?.witnessName ? { witnessName: clean(e.witnessName, 24) } : {}),
          ...(e?.source ? { source: clean(e.source, 40) } : {}),
          ...(e?.documentaryRecord ? { documentaryRecord: true } : {}),
          ...(e?.sourceOrigin ? { sourceOrigin: clean(e.sourceOrigin, 40) } : {}),
          ...(e?.witnessDeceased ? { witnessDeceased: true } : {}),
          ...(e?.maliciousProof ? { maliciousProof: true } : {}),
        })).filter((e) => e.text)
      : [];
  const cleanParty = (p: any, fallback: string): TrialParty => ({
    name: clean(p?.name, 24) || fallback,
    title: clean(p?.title, 30),
    isPlayer: Boolean(p?.isPlayer),
    demand: clean(p?.demand, 120),
    statement: clean(p?.statement, 300),
  });
  const trials: TrialCase[] = Array.isArray(o.trials)
    ? o.trials.slice(-40).map((t: any, i: number): TrialCase => {
        const crime: CrimeKind = (Object.keys(CRIME_NAME) as CrimeKind[]).includes(t?.crime) ? t.crime : "theft";
        const phase: CourtPhase = phases.includes(t?.phase) ? t.phase : "open_court";
        return {
          id: clean(t?.id, 40) || `tr_${i}`,
          ...(Array.isArray(t?.gallery)?{gallery:[...new Set<string>(t.gallery.map((n:unknown)=>clean(n,24)).filter(Boolean))].slice(0,3)}:{}),
          title: clean(t?.title, 60) || `${CRIME_NAME[crime]}案`,
          origin: (["npc_daily", "player_report", "player_appeal", "player_criminal"] as TrialOrigin[]).includes(t?.origin) ? t.origin : "npc_daily",
          crime,
          ...(t?.caseRef ? { caseRef: clean(t.caseRef, 40) } : {}),
          plaintiff: cleanParty(t?.plaintiff, "原告"),
          defendant: cleanParty(t?.defendant, "被告"),
          status: (["scheduled", "hearing", "closed"] as TrialStatus[]).includes(t?.status) ? t.status : "scheduled",
          phase,
          createdRound: CLAMP(Number(t?.createdRound) || 0, 0, 999999),
          courtDay: Math.max(1, CLAMP(Number(t?.courtDay) || 1, 1, 999999)),
          summary: clean(t?.summary, 200),
          evidence: cleanEv(t?.evidence, "plaintiff"),
          defenseScore: CLAMP(Number(t?.defenseScore) || 0, 0, 20),
          counterCount: CLAMP(Number(t?.counterCount) || 0, 0, 12),
          witnesses: Array.isArray(t?.witnesses)
            ? t.witnesses.slice(0, 12).map((w: any) => ({
                name: clean(w?.name, 24),
                title: clean(w?.title, 24),
                side: (["plaintiff", "defendant", "neutral"] as const).includes(w?.side) ? w.side : "neutral",
                testimony: clean(w?.testimony, 220),
                weight: CLAMP(Number(w?.weight) || 1, 0, 5),
                called: Boolean(w?.called),
              })).filter((w: TrialWitness) => w.name)
            : [],
          playerRole: (["none", "spectator", "plaintiff", "defendant", "witness"] as PlayerCourtRole[]).includes(t?.playerRole) ? t.playerRole : "none",
          ...(t?.playerTestimony ? { playerTestimony: clean(t.playerTestimony, 300) } : {}),
          playerTestified: Boolean(t?.playerTestified),
          cryCount: CLAMP(Number(t?.cryCount) || 0, 0, 99),
          lastCryRound: CLAMP(Number(t?.lastCryRound) || -99, -99, 999999),
          ...(Number.isFinite(Number(t?.lastCrySeq)) && t?.lastCrySeq !== undefined ? { lastCrySeq: Math.max(0, Number(t.lastCrySeq)) } : {}),
          ...(t?.articleId && getArticleById(clean(t.articleId, 20)) ? { articleId: clean(t.articleId, 20) } : {}),
          ...(t?.escalated ? { escalated: true } : {}),
          ...(t?.auditChecklist && typeof t.auditChecklist === "object" ? {
            auditChecklist: {
              originClear: Boolean(t.auditChecklist.originClear),
              culpritConfirmed: Boolean(t.auditChecklist.culpritConfirmed),
              accompliceChecked: Boolean(t.auditChecklist.accompliceChecked),
              testimonyTested: Boolean(t.auditChecklist.testimonyTested),
              evidenceClosed: Boolean(t.auditChecklist.evidenceClosed),
            },
          } : {}),
          ...(t?.phaseRounds && typeof t.phaseRounds === "object" ? {
            phaseRounds: Object.fromEntries(
              phases.filter((ph) => Number.isFinite(Number(t.phaseRounds[ph]))).map((ph) => [ph, CLAMP(Number(t.phaseRounds[ph]), 0, 99)]),
            ) as Partial<Record<CourtPhase, number>>,
          } : {}),
          ...(Number.isFinite(Number(t?.stuckRounds)) ? { stuckRounds: CLAMP(Number(t.stuckRounds), 0, 99) } : {}),
          ...(Number.isFinite(Number(t?.judgeCorrectionCount)) ? { judgeCorrectionCount: CLAMP(Number(t.judgeCorrectionCount), 0, 99) } : {}),
          ...(t?.doubtDismissed ? { doubtDismissed: true } : {}),
          ...(t?.judgeInfluence && typeof t.judgeInfluence === "object" && (t.judgeInfluence.kind === "bribe" || t.judgeInfluence.kind === "threat") ? {
            judgeInfluence: {
              kind: t.judgeInfluence.kind,
              side: t.judgeInfluence.side === "defendant" ? "defendant" : "plaintiff",
              actorName: clean(t.judgeInfluence.actorName, 24) || "幕后之人",
              targetJudge: clean(t.judgeInfluence.targetJudge, 24) || "主审推官",
              ...(Number.isFinite(Number(t.judgeInfluence.amount)) ? { amount: CLAMP(Number(t.judgeInfluence.amount), 0, 999999) } : {}),
              ...(Number.isFinite(Number(t.judgeInfluence.leverage)) ? { leverage: CLAMP(Number(t.judgeInfluence.leverage), 0, 5) } : {}),
              detail: clean(t.judgeInfluence.detail, 200),
              round: CLAMP(Number(t.judgeInfluence.round) || 0, 0, 999999),
              day: Math.max(1, CLAMP(Number(t.judgeInfluence.day) || 1, 1, 999999)),
              accepted: Boolean(t.judgeInfluence.accepted),
              traceRisk: CLAMP(Number(t.judgeInfluence.traceRisk) || 0, 0, 100),
              ...(t.judgeInfluence.exposed ? { exposed: true } : {}),
              ...(t.judgeInfluence.biasNote ? { biasNote: clean(t.judgeInfluence.biasNote, 200) } : {}),
            } as JudgeInfluence,
          } : {}),
          ...(t?.biased ? { biased: true } : {}),
          ...(Number.isFinite(Number(t?.galleryWarnCount)) ? { galleryWarnCount: CLAMP(Number(t.galleryWarnCount), 0, 20) } : {}),
          ...(t?.galleryEjected ? { galleryEjected: true } : {}),
          ...(t?.verdict ? { verdict: clean(t.verdict, 24) } : {}),
          ...(t?.verdictLabel ? { verdictLabel: clean(t.verdictLabel, 24) } : {}),
          ...(t?.verdictNote ? { verdictNote: clean(t.verdictNote, 600) } : {}),
          ...(Number.isFinite(Number(t?.compensation)) ? { compensation: CLAMP(Number(t.compensation), 0, 99999) } : {}),
          transcript: Array.isArray(t?.transcript)
            ? t.transcript.slice(-120).map((m: any, j: number): TranscriptItem => ({
                id: clean(m?.id, 40) || `m_${j}`,
                round: CLAMP(Number(m?.round) || 0, 0, 999999),
                phase: phases.includes(m?.phase) ? m.phase : "open_court",
                speaker: clean(m?.speaker, 24) || "堂上",
                role: (["judge", "advisor", "clerk", "plaintiff", "defendant", "witness", "player", "spectator", "narrator", "stage"] as const).includes(m?.role) ? m.role : "narrator",
                kind: (["speech", "action", "stage", "evidence", "verdict", "cry"] as const).includes(m?.kind) ? m.kind : "speech",
                text: clean(m?.text, 600),
              }))
            : [],
        };
      })
    : [];
  const cleanIntake = (it: any): IntakeSession | null => {
    if (!it || typeof it !== "object") return null;
    return {
      mode: it.mode === "appeal" ? "appeal" : "report",
      clerkName: clean(it.clerkName, 24) || "值房书吏",
      clerkTitle: clean(it.clerkTitle, 24) || "刑名书吏",
      crime: (Object.keys(CRIME_NAME) as CrimeKind[]).includes(it.crime) ? it.crime : "theft",
      accusedName: clean(it.accusedName, 24) || "被控之人",
      accusedTitle: clean(it.accusedTitle, 30),
      ...(it.caseRef ? { caseRef: clean(it.caseRef, 40) } : {}),
      statement: clean(it.statement, 500),
      questions: Array.isArray(it.questions) ? it.questions.slice(0, 6).map((q: any) => clean(q, 120)).filter(Boolean) : [],
      answers: Array.isArray(it.answers) ? it.answers.slice(-10).map((a: any) => ({ question: clean(a?.question, 120), answer: clean(a?.answer, 300), round: Number(a?.round) || 0 })).filter((a: any) => a.answer) : [],
      evidence: cleanEv(it.evidence, it.mode === "appeal" ? "defendant" : "plaintiff"),
      clerkReply: clean(it.clerkReply, 500),
      approved: Boolean(it.approved),
      ...(it.trialId ? { trialId: clean(it.trialId, 40) } : {}),
      createdRound: CLAMP(Number(it.createdRound) || 0, 0, 999999),
      updatedRound: CLAMP(Number(it.updatedRound) || 0, 0, 999999),
    };
  };
  return {
    lastDailyDay: Math.max(0, CLAMP(Number(o.lastDailyDay) || 0, 0, 999999)),
    dailyNote: clean(o.dailyNote, 200),
    intake: cleanIntake(o.intake),
    intakeRecords: Array.isArray(o.intakeRecords) ? o.intakeRecords.slice(-12).map((r: any) => ({
      id: clean(r?.id, 40), mode: r?.mode === "appeal" ? "appeal" : "report",
      crime: (Object.keys(CRIME_NAME) as CrimeKind[]).includes(r?.crime) ? r.crime : "theft",
      accusedName: clean(r?.accusedName, 24), statement: clean(r?.statement, 200),
      approved: Boolean(r?.approved), ...(r?.trialId ? { trialId: clean(r.trialId, 40) } : {}),
      summary: clean(r?.summary, 200), round: CLAMP(Number(r?.round) || 0, 0, 999999),
    })) : [],
    trials,
    chatLog: Array.isArray(o.chatLog) ? o.chatLog.slice(-40).map((c: any) => ({
      id: clean(c?.id, 40), round: Number(c?.round) || 0, ...(c?.trialId ? { trialId: clean(c.trialId, 40) } : {}),
      target: clean(c?.target, 24), speaker: clean(c?.speaker, 24), role: clean(c?.role, 30),
      fromPlayer: Boolean(c?.fromPlayer), text: clean(c?.text, 400),
    })) : [],
    reports: Array.isArray(o.reports) ? o.reports.slice(-40).map((r: any, idx: number): JusticeReport => ({
      id: clean(r?.id, 40) || `rep_${idx + 1}`,
      kind: (["help", "missing", "tip", "accuse"] as const).includes(r?.kind) ? r.kind : "tip",
      reporterName: clean(r?.reporterName, 24),
      ...(r?.anonymousToken ? { anonymousToken: clean(r.anonymousToken, 30) } : {}),
      ...(r?.confidential ? { confidential: true } : {}),
      accusedName: clean(r?.accusedName, 24),
      crime: (Object.keys(CRIME_NAME) as CrimeKind[]).includes(r?.crime) ? r.crime : "",
      statement: clean(r?.statement, 500),
      ...(r?.sourceOrigin ? { sourceOrigin: clean(r.sourceOrigin, 40) } : {}),
      corroboratedBy: Array.isArray(r?.corroboratedBy) ? r.corroboratedBy.slice(0, 12).map((x: any) => clean(x, 24)).filter(Boolean) : [],
      originPlace: clean(r?.originPlace, 30) || "本城值房",
      ...(r?.targetPlace ? { targetPlace: clean(r.targetPlace, 30) } : {}),
      dispatchedDay: Math.max(1, CLAMP(Number(r?.dispatchedDay) || 1, 1, 999999)),
      arrivesDay: Math.max(1, CLAMP(Number(r?.arrivesDay) || 1, 1, 999999)),
      status: (["open", "investigating", "stalled", "linked", "closed"] as const).includes(r?.status) ? r.status : "open",
      ...(r?.linkedTrialId ? { linkedTrialId: clean(r.linkedTrialId, 40) } : {}),
      notes: Array.isArray(r?.notes) ? r.notes.slice(-10).map((n: any) => clean(n, 200)).filter(Boolean) : [],
      createdRound: CLAMP(Number(r?.createdRound) || 0, 0, 999999),
    })) : [],
    dossierLog: Array.isArray(o.dossierLog) ? o.dossierLog.slice(-30).map((d: any, idx: number): DossierLogEntry => ({
      id: clean(d?.id, 40) || `dos_${idx + 1}`,
      caseRef: clean(d?.caseRef, 40),
      op: (["ask", "excerpt", "borrow"] as const).includes(d?.op) ? d.op : "ask",
      officerName: clean(d?.officerName, 24) || "经历主簿",
      officerPost: clean(d?.officerPost, 24) || "penal_registrar",
      outcome: (["granted", "denied_procedure", "ignored_indifferent", "refused_order", "copy_only", "lost"] as const).includes(d?.outcome) ? d.outcome : "denied_procedure",
      note: clean(d?.note, 260),
      round: CLAMP(Number(d?.round) || 0, 0, 999999),
    })) : [],
  };
}

let uidCounter = 0;
function mkId(prefix: string, round: number): string {
  uidCounter = (uidCounter + 1) % 10000;
  return `${prefix}_${round}_${Date.now().toString(36).slice(-5)}${uidCounter.toString(36)}`;
}

function pushTranscript(t: TrialCase, items: Array<Omit<TranscriptItem, "id" | "round" | "phase"> & { phase?: CourtPhase }>, round: number) {
  const next = items.map((m) => ({
    ...m,
    id: mkId("m", round),
    round,
    phase: m.phase || t.phase,
  }));
  t.transcript = [...t.transcript, ...next].slice(-120);
}

export function nextCourtPhase(phase: CourtPhase): CourtPhase {
  const i = COURT_PHASE_FLOW.indexOf(phase);
  if (i < 0 || i >= COURT_PHASE_FLOW.length - 1) return phase === "closed" ? "closed" : "verdict";
  return COURT_PHASE_FLOW[i + 1];
}

/** 书吏默认追问（LLM 问话失败时的可靠兜底，且严格围绕时间地点、证人、凭据三要素） */
export function defaultIntakeQuestions(mode: "report" | "appeal", crime: CrimeKind, accusedName: string): string[] {
  const label = CRIME_NAME[crime];
  if (mode === "appeal") {
    return [
      `你说自己因「${label}」受了冤枉——原案哪一条指证最不实？说具体些。`,
      `出事那日那更，你人在何处、与谁在一处？可敢说出名字让我房去传他来对质？`,
      `可有原堂漏看的新凭据（物件、票根、伤势、文书）？只喊「冤枉」二字，本房不能画押准状。`,
    ];
  }
  return [
    `你告${accusedName}「${label}」——事情发生在第几日、什么时辰、哪条街哪间铺子？`,
    `除了你，当时可还有旁人亲眼看见、听见动静？报上真实姓名，本房要传他来问话。`,
    `手里可留有赃物、契纸、账目、伤痕凭据？空口攀咬，是要担诬告反坐之罪的。`,
  ];
}

/** 衙门陈述冤情 / 上报案件：开启书吏问话 */
export function startIntake(
  lit: LitigationState,
  input: {
    mode: "report" | "appeal";
    crime: CrimeKind;
    statement: string;
    accusedName: string;
    accusedTitle?: string;
    caseRef?: string;
    clerkName: string;
    clerkTitle?: string;
    round: number;
  },
): LitigationState {
  const crime = CRIME_NAME[input.crime] ? input.crime : "theft";
  const statement = clean(input.statement, 500);
  const accusedName = clean(input.accusedName, 24) || (input.mode === "appeal" ? "原控方" : "被控之人");
  const questions = defaultIntakeQuestions(input.mode, crime, accusedName);
  const intake: IntakeSession = {
    mode: input.mode,
    clerkName: clean(input.clerkName, 24) || "值房书吏",
    clerkTitle: clean(input.clerkTitle, 24) || "刑名书吏",
    crime,
    accusedName,
    accusedTitle: clean(input.accusedTitle, 30),
    ...(input.caseRef ? { caseRef: clean(input.caseRef, 40) } : {}),
    statement,
    questions,
    answers: [],
    evidence: [],
    clerkReply: input.mode === "appeal"
      ? `你把冤枉从头说来：要翻「${CRIME_NAME[crime]}」这桩案，光哭没有用。本房先问你三件事——`
      : `状纸先搁这儿。你告${accusedName}「${CRIME_NAME[crime]}」，可知道「诬告反坐」四个字怎么写？本房细细问你——`,
    approved: false,
    createdRound: input.round,
    updatedRound: input.round,
  };
  const prevRec = lit.intake && !lit.intake.approved
    ? [{
        id: mkId("rec", input.round), mode: lit.intake.mode, crime: lit.intake.crime,
        accusedName: lit.intake.accusedName, statement: lit.intake.statement,
        approved: false, summary: "未问明便搁笔，未成正式案卷。", round: input.round,
      }]
    : [];
  return {
    ...lit,
    intake,
    intakeRecords: [...prevRec, ...lit.intakeRecords].slice(-12),
  };
}

/** 评估玩家回话是否已够立状（LLM 判断 + 硬性底线：至少有一段有内容的回答或陈述+实证） */
export function intakeSufficiencyFloor(intake: IntakeSession): boolean {
  const answeredLen = intake.answers.reduce((s, a) => s + a.answer.length, 0);
  if (answeredLen >= 24) return true;
  if (intake.answers.length >= 1 && (intake.evidence.length >= 1 || intake.statement.length >= 28)) return true;
  return false;
}

function buildTrialFromIntake(it: IntakeSession, round: number, day: number, me: string, meTitle: string): TrialCase {
  const isReport = it.mode === "report";
  const pW = it.evidence.reduce((s, e) => s + e.weight, 0);
  const statementScore = intakeStatementScore(it);
  const title = `${isReport ? it.accusedName : "重审"}${isReport ? CRIME_NAME[it.crime] + "案" : `「${CRIME_NAME[it.crime]}」申冤案`}`;
  const t: TrialCase = {
    id: mkId(isReport ? "sue" : "app", round),
    title,
    origin: isReport ? "player_report" : "player_appeal",
    crime: it.crime,
    ...(it.caseRef ? { caseRef: it.caseRef } : {}),
    plaintiff: isReport
      ? { name: me, title: meTitle || "报案人", isPlayer: true, demand: `查明${it.accusedName}「${CRIME_NAME[it.crime]}」实情，依律赔罚`, statement: it.statement }
      : { name: it.accusedName, title: it.accusedTitle || "原控方", isPlayer: false, demand: `维持对${me}「${CRIME_NAME[it.crime]}」的指控`, statement: `案卷所载「${CRIME_NAME[it.crime]}」证据俱在，请推官照旧论罪。` },
    defendant: isReport
      ? { name: it.accusedName, title: it.accusedTitle, isPlayer: false, demand: "当堂分辨洗清嫌疑", statement: `被告${it.accusedName}接到传票到堂分辨。`, plea: `被告${it.accusedName}尚未上堂回话，接到传票自当到堂分辨。` }
      : { name: me, title: meTitle || "申诉人", isPlayer: true, demand: "洗清冤枉、撤罪开释", statement: it.statement },
    status: "scheduled",
    phase: "open_court",
    createdRound: round,
    courtDay: day,
    summary: isReport
      ? `${me}具状控告${it.accusedName}「${CRIME_NAME[it.crime]}」，经${it.clerkName}问明三事，准状立案，排入堂期对簿。`
      : `${me}到值房陈述冤情、递状申诉「${CRIME_NAME[it.crime]}」旧案，主簿问明疑点，准状提堂重审。`,
    evidence: it.evidence.map((e) => ({ ...e, side: isReport ? "plaintiff" : "defendant" })),
    defenseScore: isReport ? 0 : statementScore,
    counterCount: it.evidence.length,
    witnesses: [],
    playerRole: isReport ? "plaintiff" : "defendant",
    playerTestimony: undefined,
    playerTestified: false,
    cryCount: 0,
    lastCryRound: -99,
    transcript: [],
  };
  void pW;
  pushTranscript(t, [
    { speaker: "值房实录", role: "stage", kind: "stage", text: `【准状】${t.summary}` },
  ], round);
  return t;
}

export function intakeStatementScore(it: IntakeSession): number {
  const all = [it.statement, ...it.answers.map((a) => a.answer)].join(" ");
  let score = Math.min(4, Math.floor(all.length / 35));
  if (/[一二三四五六七八九十\d]+(更|刻|日|时|点)/.test(all) || /(晨|午|暮|夜|子时|丑时|三更)/.test(all)) score += 2;
  if (/(巷|街|铺|摊|桥|渡|门|房|库|茶|酒|米|当|药)/.test(all)) score += 2;
  if (it.evidence.length) score += Math.min(4, it.evidence.reduce((s, e) => s + e.weight, 0) / 2);
  return CLAMP(score, 0, 10);
}

/** 书吏问话回覆：记录回答与呈证，达标即核准立成正式对簿案卷 */
export function replyIntake(
  lit: LitigationState,
  input: {
    answer?: string;
    evidence?: TrialEvidence[];
    round: number;
    day: number;
    me: string;
    meTitle?: string;
    llm?: { sufficient?: boolean; clerkReply?: string; followup?: string; reason?: string } | null;
  },
): { litigation: LitigationState; approvedNow: boolean; trialId?: string; note: string } {
  if (!lit.intake) return { litigation: lit, approvedNow: false, note: "尚未向书吏递交状词，先陈述案情。" };
  const cur: IntakeSession = {
    ...lit.intake,
    answers: [...lit.intake.answers],
    evidence: [...lit.intake.evidence],
  };
  if (cur.approved) {
    return { litigation: lit, approvedNow: false, trialId: cur.trialId, note: "这份状子已盖印准立，去公堂按排期对簿即可。" };
  }
  const answer = clean(input.answer, 300);
  if (answer) {
    const qIdx = cur.answers.length < cur.questions.length ? cur.answers.length : cur.questions.length - 1;
    const question = cur.questions[qIdx] || "书吏追问实情";
    cur.answers.push({ question, answer, round: input.round });
  }
  for (const e of (input.evidence || []).slice(0, 4)) {
    const txt = clean(e.text, 180);
    if (txt) cur.evidence.push({ ...e, text: txt, side: cur.mode === "appeal" ? "defendant" : "plaintiff" });
  }
  cur.updatedRound = input.round;

  const floorOk = intakeSufficiencyFloor(cur);
  const sufficient = floorOk && (input.llm ? input.llm.sufficient !== false || cur.answers.length >= 2 : cur.answers.length >= 2 || cur.evidence.length > 0);

  let note = "";
  if (sufficient) {
    cur.approved = true;
    const trial = buildTrialFromIntake(cur, input.round, input.day, input.me, input.meTitle || "");
    cur.trialId = trial.id;
    cur.clerkReply = input.llm?.clerkReply
      ? `${input.llm.clerkReply}（书吏提笔在状尾批了「准」字，盖上值房朱印。）`
      : `「问明白了。」${cur.clerkName}提笔蘸朱，在状尾批下一个「准」字，「传票已签，${input.day === input.day ? "即日排入堂期" : "排入堂期"}，升堂时你与对方当堂对质，不得缺席。」`;
    note = `书吏${cur.clerkName}核准盖印：状子已成正式案卷「${trial.title}」，排入第 ${trial.courtDay} 日堂期！`;
    const rec: IntakeRecord = {
      id: mkId("rec", input.round), mode: cur.mode, crime: cur.crime, accusedName: cur.accusedName,
      statement: cur.statement, approved: true, trialId: trial.id, summary: trial.summary, round: input.round,
    };
    return {
      litigation: { ...lit, intake: cur, trials: [...lit.trials, trial].slice(-40), intakeRecords: [rec, ...lit.intakeRecords].slice(-12) },
      approvedNow: true,
      trialId: trial.id,
      note,
    };
  }

  const answeredCount = cur.answers.length;
  const defaultFollow = cur.questions[Math.min(answeredCount, cur.questions.length - 1)] || cur.questions[cur.questions.length - 1];
  const follow = clean(input.llm?.followup, 140) || defaultFollow;
  cur.questions = Array.from(new Set([...cur.questions, follow])).slice(0, 6);
  cur.clerkReply = input.llm?.clerkReply
    ? input.llm.clerkReply
    : answeredCount === 0
      ? `「光这几句太笼统，我房没法写进状纸。」${cur.clerkName}把笔搁下，「把时辰、去处、凭据挑要紧的说清楚。」`
      : `「这一段记下了。」${cur.clerkName}蘸墨落笔，又敲了敲桌面，「还有几处没问透——」`;
  note = input.llm?.reason ? `书吏：${input.llm.reason}（再补问一两句即可盖印）` : "书吏还在细问细节，答清三要素或呈上一件实据即可准状。";
  return {
    litigation: { ...lit, intake: cur },
    approvedNow: false,
    note,
  };
}

export interface NpcCandidate {
  name: string;
  title: string;
  role: string;
  personality: string;
  speech: string;
  background: string;
}

/** 由性格与行当估算惹事概率（基础 12%，性格激烈/贪赌/刀口营生上浮，温厚长者下浮） */
export function npcIncidentProbability(c: NpcCandidate): number {
  const s = `${c.title}${c.role}${c.personality}${c.background}`.slice(0, 200);
  let p = 0.12;
  if (/悍|烈|赌|贪|霸|悍|狠|匪|盗|仇|争|勇|酒|刀|捕/.test(s)) p += 0.07;
  if (/商|掌柜|账|契|行|铺|银|货/.test(s)) p += 0.03;
  if (/善|仁|稳|和|忍|宽|医|文|儒|静/.test(s)) p -= 0.05;
  return Math.max(0.04, Math.min(0.3, p));
}

/** 每天由在世真人角色卡概率发生的公堂案件：每条候选人按各自出事率独立掷骰，每日最多排 3 桩新案 */
export function rollDailyNpcCases(
  lit: LitigationState,
  input: {
    day: number;
    round: number;
    me: string;
    candidates: NpcCandidate[];
    excludeNames?: Set<string>;
    force?: boolean;
    rng: () => number;
  },
): { litigation: LitigationState; created: TrialCase[] } {
  if (!input.force && lit.lastDailyDay >= input.day) return { litigation: lit, created: [] };
  const busyPairs = new Set(
    lit.trials.filter((t) => t.status !== "closed").flatMap((t) => [`${t.plaintiff.name}|${t.defendant.name}`, `${t.defendant.name}|${t.plaintiff.name}`]),
  );
  const pool = input.candidates
    .filter((c) => c.name && c.name !== input.me && !(input.excludeNames && input.excludeNames.has(c.name)))
    .filter((c) => !/推官|幕友/.test(`${c.title}${c.role}`)) // 主审官与总幕回避本堂为讼
    .sort((a, b) => a.name.localeCompare(b.name, "zh"));
  const created: TrialCase[] = [];
  const locations = ["东巷茶摊", "西街米行", "渡口栈房", "城隍庙后巷", "金柜房后库", "南桥脚夫歇脚处", "百草堂侧门", "绸缎庄库房"];
  const used = new Set<string>();

  // Fisher-Yates 洗牌后逐人独立掷自身概率骰：每名候选人按自身身份性情概率触发，不重复占用同一人
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(input.rng() * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }
  for (const a of shuffled) {
    if (created.length >= 3) break;
    if (!a || used.has(a.name)) continue;
    const pA = npcIncidentProbability(a);
    if (input.rng() >= pA) continue;
    const others = pool.filter((o) => o.name !== a.name && !used.has(o.name) && !busyPairs.has(`${a.name}|${o.name}`));
    if (!others.length) continue;
    const b = others[Math.floor(input.rng() * others.length)];
    used.add(a.name);
    used.add(b.name);

    // 决定谁是原告：按行当倾向挑合适的罪名与原告苦主
    const mix = `${a.title}${a.role}${a.personality}${b.title}${b.role}${b.personality}`;
    let crime: CrimeKind = "contract";
    if (/赌|盗|窃|摸|贼|贫|手紧/.test(mix) && input.rng() < 0.55) crime = "theft";
    else if (/库|仓|夜|黑|潜|金/.test(mix) && input.rng() < 0.4) crime = "burglary";
    else if (/酒|刀|拳|争|凶|烈|怒|护/.test(mix) && input.rng() < 0.65) crime = "assault";
    else if (/契|账|银|货|布|绸|米|药|租/.test(mix) && input.rng() < 0.7) crime = "contract";
    const loc = locations[Math.floor(input.rng() * locations.length)];
    const goods = crime === "theft" ? "钱袋与三两散银" : crime === "burglary" ? "库房内一箱货款银" : crime === "contract" ? "一张画押的赊货字据与十二两货款" : "口角冲突中打碎的算盘与药箱";
    const plaintiff = input.rng() < 0.5 ? a : b;
    const defendant = plaintiff === a ? b : a;
    // 第三位在世真人当目击证人
    const witnessPool = pool.filter((x) => x.name !== plaintiff.name && x.name !== defendant.name);
    const wit = witnessPool.length ? witnessPool[Math.floor(input.rng() * witnessPool.length)] : undefined;
    const wText = wit
      ? `${wit.name}称当时正在${loc}附近做事，听见争执并瞥见${defendant.name}匆匆离开，手里像攥着物件`
      : `更夫在${loc}外听见争执声，未见清人脸`;
    const pEv: TrialEvidence[] = [
      { kind: "physical", text: `在${loc}查见的${goods}与散落物`, weight: 3, side: "plaintiff", source: "差役勘查" },
      ...(wit ? [{ kind: "witness" as EvidenceKind, text: wText, weight: 2, side: "plaintiff" as const, witnessName: wit.name, source: "目击证词" }] : []),
    ];
    const dEv: TrialEvidence[] = [
      { kind: "paper", text: `${defendant.name}随身带着的一张出入凭条，称那日行程与指控不合`, weight: 1, side: "defendant", source: "被告自陈" },
    ];
    const id = mkId("npc", input.round);
    const trial: TrialCase = {
      id,
      title: `${plaintiff.name}诉${defendant.name}·${CRIME_NAME[crime]}案`,
      origin: "npc_daily",
      crime,
      plaintiff: {
        name: plaintiff.name, title: plaintiff.title, isPlayer: false,
        demand: crime === "contract" ? `追讨${goods}所涉欠款，另罚违约银` : `追回所失、惩处${defendant.name}并赔偿损失`,
        statement: `启禀推官：第 ${input.day} 日，${defendant.name}在${loc}与我因「${goods}」起了纠纷，我看他手脚不干净，才报官递状。`,
      },
      defendant: {
        name: defendant.name, title: defendant.title, isPlayer: false,
        demand: "辩明清白、洗脱罪名", statement: `回大人，${plaintiff.name}纯是血口喷人！那日我是路过${loc}，绝没做那等事。`, plea: `回大人，${plaintiff.name}纯是血口喷人！那日我是路过${loc}，绝没做那等事。`,
      },
      status: "scheduled",
      phase: "open_court",
      createdRound: input.round,
      courtDay: input.day,
      summary: `${plaintiff.name}（${plaintiff.title || "城中百姓"}）在值房控告${defendant.name}（${defendant.title || "居民"}）涉嫌「${CRIME_NAME[crime]}」，苦主呈实物、传目击证人${wit ? wit.name : "待定"}。`,
      evidence: [...pEv, ...dEv],
      defenseScore: 1,
      counterCount: 1,
      witnesses: wit ? [{ name: wit.name, title: wit.title || wit.role, side: "plaintiff", testimony: wText, weight: 2, called: false }] : [],
      playerRole: "none",
      playerTestified: false,
      cryCount: 0,
      lastCryRound: -99,
      transcript: [],
    };
    pushTranscript(trial, [
      { speaker: "堂期告示", role: "stage", kind: "stage", text: `【排期】第 ${input.day} 日值房收得${plaintiff.name}状纸，控${defendant.name}「${CRIME_NAME[crime]}」，准予排入本日公堂候审。` },
    ], input.round);
    created.push(trial);
  }
  const dailyNote = created.length
    ? `第 ${input.day} 日民间发案：城中各铺各户是非上门，今日新收 ${created.length} 桩真人状词排入堂期（每名候选人独立按身份性格概率触发）。`
    : `第 ${input.day} 日堂期：今日新状稀少，可审理排期旧案或受理新诉。`;
  return {
    litigation: {
      ...lit,
      lastDailyDay: input.day,
      dailyNote: lit.dailyNote ? `${lit.dailyNote} ${dailyNote}` : dailyNote,
      trials: [...lit.trials, ...created].slice(-40),
    },
    created,
  };
}

/** 玩家被控刑案「击鼓升堂 / 提堂会审」：为 j.cases 里的刑案生成古礼庭审卷 */
export function ensurePlayerCriminalTrial(
  lit: LitigationState,
  c: JusticeCase,
  input: { round: number; day: number; me: string; meTitle?: string; complainantName?: string; complainantTitle?: string },
): { litigation: LitigationState; trial: TrialCase } {
  const existing = lit.trials.find((t) => t.caseRef === c.id && (t.origin === "player_criminal" || t.origin === "player_appeal"));
  if (existing && existing.status !== "closed") return { litigation: lit, trial: existing };
  const complainant = clean(input.complainantName, 24) || "巡守卫所控方";
  const trial: TrialCase = {
    id: mkId("crim", input.round),
    title: `控${input.me}「${c.label || CRIME_NAME[c.crime]}」案`,
    origin: "player_criminal",
    crime: c.crime,
    caseRef: c.id,
    plaintiff: {
      name: complainant, title: input.complainantTitle || "苦主 / 告发人", isPlayer: false,
      demand: `依律惩治${input.me}「${CRIME_NAME[c.crime]}」之行`,
      statement: `控方指认${input.me}涉案「${CRIME_NAME[c.crime]}」，请推官以堂下人证物证论罪。`,
    },
    defendant: {
      name: input.me, title: input.meTitle || "被告", isPlayer: true,
      demand: "据理申辩、洗清嫌疑", statement: "草民不服全数罪状，请大人容我逐条分辩。", plea: "草民不服全数罪状，请大人容我逐条分辩。",
    },
    status: "hearing",
    phase: "open_court",
    createdRound: input.round,
    courtDay: input.day,
    summary: `${input.me}的「${c.label}」案提堂会审：推官升座，控辩双方与证人在堂对质。`,
    evidence: c.evidence.map((e) => ({ kind: e.kind, text: e.text, weight: e.weight, side: "plaintiff", ...(e.witnessName ? { witnessName: e.witnessName } : {}), source: "原控案卷" })),
    defenseScore: 0,
    counterCount: 0,
    witnesses: Array.from(new Set(c.evidence.map((e) => e.witnessName).filter((n): n is string => Boolean(n)))).map((n) => ({
      name: n, title: "目击证人", side: "plaintiff", testimony: c.evidence.find((e) => e.witnessName === n)?.text || "", weight: 2, called: false,
    })),
    playerRole: "defendant",
    playerTestified: false,
    cryCount: 0,
    lastCryRound: -99,
    transcript: [],
  };
  pushTranscript(trial, [{ speaker: "升堂实录", role: "stage", kind: "stage", text: `【提堂】「${CRIME_NAME[c.crime]}」一案开堂会审，被告${input.me}被带上公堂。` }], input.round);
  const withoutOld = existing ? lit.trials.map((t) => (t.id === existing.id ? trial : t)) : [...lit.trials, trial];
  return { litigation: { ...lit, trials: withoutOld.slice(-40) }, trial };
}

/** 入旁听席：真人案件对公众开放，但旁观须守堂规 */
export function joinGallery(lit: LitigationState, trialId: string, me: string, round: number): { litigation: LitigationState; note: string } {
  const t = lit.trials.find((x) => x.id === trialId);
  if (!t) return { litigation: lit, note: "没有找到这场堂审。" };
  const role: PlayerCourtRole = t.plaintiff.isPlayer ? "plaintiff" : t.defendant.isPlayer ? "defendant" : t.playerRole === "witness" ? "witness" : "spectator";
  const updated: TrialCase = {
    ...t,
    playerRole: role,
    transcript: [...t.transcript, {
      id: mkId("gal", round), round, phase: t.phase, speaker: "旁听实录", role: "stage" as const, kind: "stage" as const,
      text: role === "spectator" ? `${me}挤进公堂两侧的旁听席坐下，伸长脖子看这桩「${CRIME_NAME[t.crime]}」案。` : `${me}以${role === "plaintiff" ? "原告" : role === "defendant" ? "被告" : "证人"}身份来到堂前。`,
    }].slice(-120),
  };
  return { litigation: { ...lit, trials: lit.trials.map((x) => (x.id === trialId ? updated : x)) }, note: role === "spectator" ? "你已在旁听席落座。堂上审案可自由看、与旁人攀谈；要说话作证，得看准时机出列。" : `你以当事人/证人身份在堂前听审。` };
}

/** 把玩家刑案提堂进入 hearing 状态（scheduled 状态开堂） */
export function beginTrialHearing(lit: LitigationState, trialId: string, me: string, round: number): LitigationState {
  return {
    ...lit,
    trials: lit.trials.map((t) => {
      if (t.id !== trialId) return t;
      const role: PlayerCourtRole = t.plaintiff.isPlayer ? "plaintiff" : t.defendant.isPlayer ? "defendant" : t.playerRole === "none" ? "spectator" : t.playerRole;
      const phase: CourtPhase = t.phase === "closed" || t.phase === "verdict" ? "open_court" : t.phase;
      return {
        ...t,
        status: t.status === "closed" ? t.status : "hearing",
        phase: t.status === "closed" ? t.phase : phase,
        playerRole: role,
      };
    }),
  };
}

export interface LlmCourtSpeech {
  speaker: string;
  role: TranscriptItem["role"];
  text: string;
}

/** 庭审自由发挥回合落账：玩家任意言行 + LLM 堂上各方反应 + 新证据与阶段推进（只许前进） */
export function applyCourtTurn(
  lit: LitigationState,
  trialId: string,
  input: {
    round: number;
    playerName: string;
    playerInput: string;
    isAction?: boolean;
    speeches: LlmCourtSpeech[];
    advanceTo?: CourtPhase | null;
    newEvidence?: TrialEvidence[];
    defenseDelta?: number;
  },
): { litigation: LitigationState; trial?: TrialCase; note: string } {
  const cur = lit.trials.find((t) => t.id === trialId);
  if (!cur) return { litigation: lit, note: "案卷不存在" };
  if (cur.status === "closed" || cur.phase === "closed") return { litigation: lit, note: "此案已画押结案，堂上不能再争辩。" };
  let t: TrialCase = {
    ...cur,
    status: "hearing",
    evidence: [...cur.evidence],
    witnesses: [...cur.witnesses],
    transcript: [...cur.transcript],
  };
  const playerText = clean(input.playerInput, 500);
  const playerLabel = t.playerRole === "plaintiff" ? "原告" : t.playerRole === "defendant" ? "被告" : t.playerRole === "witness" ? "证人" : t.playerRole === "spectator" ? "旁听者" : "堂下人";
  pushTranscript(t, [{
    speaker: `${input.playerName}（${playerLabel}）`,
    role: "player",
    kind: input.isAction ? "action" : "speech",
    text: input.isAction ? `【当堂动作】${playerText}` : playerText,
  }], input.round);

  // 阶段只前进，不后退；且不得直接跳到 verdict 跳过合议
  let targetPhase: CourtPhase = t.phase;
  if (input.advanceTo) {
    const curIdx = COURT_PHASE_FLOW.indexOf(t.phase);
    const wantIdx = COURT_PHASE_FLOW.indexOf(input.advanceTo);
    if (wantIdx > curIdx && wantIdx <= curIdx + 2 && input.advanceTo !== "verdict") targetPhase = input.advanceTo;
  }

  const validSpeeches = (input.speeches || [])
    .filter((s) => s && clean(s.text, 300) && (s.role!=="spectator"||t.gallery?.includes(s.speaker)))
    .slice(0, 2)
    .map((s) => ({
      speaker: clean(s.speaker, 24) || "堂上",
      role: s.role || "narrator",
      kind: (s.role === "narrator" || s.role === "stage" ? "stage" : "speech") as TranscriptItem["kind"],
      text: clean(s.text, 400),
    }));
  const stalled = detectRepetitiveStall(t, playerText);
  const pr = { ...(t.phaseRounds || {}) };
  pr[t.phase] = (pr[t.phase] || 0) + 1;
  t.phaseRounds = pr;
  t.stuckRounds = stalled ? (t.stuckRounds || 0) + 1 : 0;
  if (targetPhase !== t.phase) {
    t.phase = targetPhase;
    pushTranscript(t, [{ speaker: "堂程", role: "stage", kind: "stage", text: `—— 堂程推进至【${PHASE_LABEL[targetPhase]}】：${PHASE_RITE_HINT[targetPhase]}` }], input.round);
  }
  pushTranscript(t, validSpeeches, input.round);
  t.auditChecklist = computeAuditChecklist(t);

  // 发言只改变法官对辩词的评价，不能从模型回复凭空造出证物。重复陈词取最佳一次。
  const dDelta = t.playerRole === "defendant" ? CLAMP(Number(input.defenseDelta)||0,0,1) : 0;
  t.defenseScore = Math.max(t.defenseScore,dDelta);
  t.counterCount = t.evidence.filter((e) => e.side === "defendant").length;
  if (t.playerRole === "defendant" && dDelta >= 1) t.playerTestified = true;

  return {
    litigation: { ...lit, trials: lit.trials.map((x) => (x.id === trialId ? t : x)) },
    trial: t,
    note: `${PHASE_LABEL[t.phase]}：你的${input.isAction ? "举动" : "话"}已记入堂录，堂上各方各有回应。`,
  };
}

/** 依古礼推进下一阶段（纯状态计算；退堂合议的文本由 LLM 或调用方补入） */
export function advancePhasePure(lit: LitigationState, trialId: string, round: number): { litigation: LitigationState; from: CourtPhase; to: CourtPhase; trial?: TrialCase } {
  const cur = lit.trials.find((t) => t.id === trialId);
  if (!cur || cur.status === "closed") return { litigation: lit, from: "closed", to: "closed" };
  const from = cur.phase;
  const to = nextCourtPhase(from);
  const t: TrialCase = { ...cur, status: "hearing", phase: to, transcript: [...cur.transcript] };
  pushTranscript(t, [{ speaker: "惊堂木", role: "stage", kind: "stage", text: `啪！惊堂木一拍——堂程由【${PHASE_LABEL[from]}】转入【${PHASE_LABEL[to]}】。${PHASE_RITE_HINT[to]}` }], round);
  return {
    litigation: { ...lit, trials: lit.trials.map((x) => (x.id === trialId ? t : x)) },
    from, to, trial: t,
  };
}

/** 证言可信度与伪证判定（纯规则，不靠 LLM 嘴软） */
export function evaluateTestimony(
  trial: TrialCase,
  input: { playerName: string; text: string; stance: "accuse" | "defend"; evidenceOnly?: Evidence[] },
): { weight: number; side: "plaintiff" | "defendant"; kind: EvidenceKind; penalty: number; contradicted: boolean; reason: string } {
  const txt = clean(input.text, 300);
  const side = input.stance === "defend" ? "defendant" : "plaintiff";
  const kind: EvidenceKind = trial.plaintiff.isPlayer || trial.defendant.isPlayer ? "confession" : "witness";
  const base = trial.evidence.map((e) => e.text).join(" ");
  let score = txt.length >= 20 ? 1 : 0;
  if (/[一二三四五六七八九十\d]+(更|刻|日|时)|晨|午|暮|夜|子时|丑时|三更/.test(txt)) score += 1;
  if (/巷|街|铺|摊|桥|门|房|库|茶|酒|米|柜|票|印|账|手|血|衣|伤口/.test(txt)) score += 1;
  // 与既有证据共享关键词，说明证言能咬住案卷细节
  const shared = base.split(/[，。、；：\s]+/).filter((w) => w.length >= 2 && txt.includes(w)).length;
  score += Math.min(2, shared);
  // 自相矛盾：一边说在堂作证，又完全不指任何具体事实，只喊「我保证」「绝对是」且字数短
  const emptyOath = txt.length < 14 || (/发誓|保证|绝对是|千真万确/.test(txt) && score <= 1);
  const selfFlip = Boolean(trial.playerTestimony) && (
    (trial.playerTestimony!.includes("看见") && txt.includes("没看见")) ||
    (trial.playerTestimony!.includes("没看见") && txt.includes("亲眼看见"))
  );
  const contradicted = emptyOath || selfFlip;
  const weight = contradicted ? 0 : CLAMP(score, 1, 4);
  const penalty = contradicted ? 20 : 0;
  const reason = contradicted
    ? selfFlip
      ? "你前后两次堂上证词自相矛盾，被对簿当面拆穿，认作伪证，罚银二十灵石！"
      : "你具结后只说空泛起誓，指不出任何时地人物凭据，推官喝令将伪词掷回，罚银二十灵石以示惩戒！"
    : `证言画押具结已录，堂上按细节合参，人证分量计 ${weight}（${side === "plaintiff" ? "利原告" : "利被告"}）。`;
  return { weight, side, kind, penalty, contradicted, reason };
}

/** 玩家出列担当证人：具结画押、录证言、扣分伪证罚金 */
export function testifyAsPlayer(
  lit: LitigationState,
  trialId: string,
  input: { playerName: string; text: string; stance: "accuse" | "defend"; round: number },
): { litigation: LitigationState; weight: number; penalty: number; contradicted: boolean; note: string } {
  const cur = lit.trials.find((t) => t.id === trialId);
  if (!cur || cur.status === "closed") return { litigation: lit, weight: 0, penalty: 0, contradicted: false, note: "此案已结，不能再传证。" };
  if (cur.phase === "deliberation" || cur.phase === "verdict") {
    return { litigation: lit, weight: 0, penalty: 0, contradicted: false, note: "推官已退堂合议或将宣判，此刻不再收新证。请早堂申告。" };
  }
  const res = evaluateTestimony(cur, { playerName: input.playerName, text: input.text, stance: input.stance });
  const txt = clean(input.text, 300);
  let phase = cur.phase;
  if (COURT_PHASE_FLOW.indexOf(phase) < COURT_PHASE_FLOW.indexOf("witness_testimony")) phase = "witness_testimony";
  const t: TrialCase = {
    ...cur,
    status: "hearing",
    phase,
    evidence: res.contradicted ? cur.evidence : [...cur.evidence.filter(e=>e.source!=="玩家具结证言"), { kind: res.kind, text: txt, weight: res.weight, side: res.side, witnessName: input.playerName, source: "玩家具结证言" }],
    witnesses: cur.witnesses.some((w) => w.name === input.playerName)
      ? cur.witnesses.map((w) => (w.name === input.playerName ? { ...w, testimony: txt, weight: res.weight, called: true, side: res.side } : w))
      : [...cur.witnesses, { name: input.playerName, title: "堂上具结人证", side: res.side, testimony: txt, weight: res.weight, called: true }],
    playerRole: cur.playerRole === "plaintiff" || cur.playerRole === "defendant" ? cur.playerRole : "witness",
    playerTestimony: txt,
    playerTestified: true,
  };
  pushTranscript(t, [
    { speaker: "证人具结", role: "stage", kind: "stage", text: `${input.playerName}从堂下出列，接过书吏递来的具结状画押按印，跪下回话。` },
    { speaker: `${input.playerName}（${res.side === "plaintiff" ? "指证" : "作保"}）`, role: "player", kind: "speech", text: txt },
  ], input.round);
  pushTranscript(t, [
    { speaker: "主审推官", role: "judge", kind: res.contradicted ? "cry" : "evidence", text: res.reason },
  ], input.round);
  return {
    litigation: { ...lit, trials: lit.trials.map((x) => (x.id === trialId ? t : x)) },
    weight: res.weight, penalty: res.penalty, contradicted: res.contradicted, note: res.reason,
  };
}

export type CryVerdict = "reopen" | "review" | "rejected" | "admonished";
export const CRY_GROUNDS = [
  { id: "no_evidence", label: "空口无凭·证据不足" },
  { id: "witness_lie", label: "证人作伪·证词有假" },
  { id: "alibi", label: "不在场·那夜另有去处" },
  { id: "mistaken", label: "认错人·灯下貌合非本人" },
  { id: "torture", label: "屈打成招·口供非自愿" },
  { id: "new_evidence", label: "握有新物证·足以推翻" },
] as const;

/** 真实喊冤：看因由是否具体、是否咬得住案卷、是否频繁滥喊，决定发回重审还是责罚 */
export function evaluateCry(input: {
  crime: CrimeKind;
  evidence: Evidence[];
  ground: string;
  statement: string;
  evidenceText?: string;
  witnessName?: string;
  cryCount: number;
  lastCryRound: number;
  round: number;
  /** 距上次喊冤堂录新增条数；传入则按本场堂审间隔判「咆哮连喊」，不受主游戏回合数不推进影响 */
  inSessionGap?: number;
}): {
  outcome: CryVerdict;
  defenseGain: number;
  counterGain: number;
  penaltyFine: number;
  extraDays: number;
  addEvidence?: Evidence;
  note: string;
  reopenPhase?: CourtPhase;
} {
  const s = clean(input.statement, 400);
  const ev = input.evidence || [];
  const pros = ev.reduce((sum, e) => sum + (Number(e.weight) || 0), 0);
  const label = CRY_GROUNDS.find((g: { id: string; label: string }) => g.id === input.ground)?.label || "陈述冤情";
  const spam = input.inSessionGap !== undefined
    ? input.inSessionGap < 4 || input.cryCount >= 5
    : input.round - input.lastCryRound < 2 || input.cryCount >= 4;
  const vague = s.length < 10 || /^[我冤枉啊没罪没做清清白白]+[!！。，,\s]*$/.test(s);
  const hasPlaceTime = /[一二三四五六七八九十\d]+(更|刻|日|时)|晨|午|暮|夜|巷|街|铺|摊|桥|门|茶|酒|米|柜|库/.test(s);
  const detailScore = (s.length >= 24 ? 2 : s.length >= 12 ? 1 : 0) + (hasPlaceTime ? 2 : 0) + (input.evidenceText && clean(input.evidenceText, 160) ? 3 : 0);

  if (spam) {
    return {
      outcome: "admonished", defenseGain: 0, counterGain: 0, penaltyFine: 20, extraDays: 1, note:
        `你在堂上反复嘶喊惊扰审案，推官怒拍惊堂木：「咆哮公堂、扰乱堂规，笞责记档、加罚二十灵石，若是在押再记加刑一日！」喊冤须拿新凭据来，靠嗓门翻不了案。`,
    };
  }
  if (input.ground === "new_evidence" && input.evidenceText && clean(input.evidenceText, 120).length >= 6) {
    return {
      outcome: "reopen", defenseGain: 3, counterGain: 2, penaltyFine: 0, extraDays: 0,
      addEvidence: { kind: "physical", text: clean(input.evidenceText, 160), weight: 3 } as Evidence,
      note: `你当场呈上新凭据「${clean(input.evidenceText, 60)}」，高声申冤。推官传书吏验看登记，宣布：原案疑点须当堂重核，发回人证对质堂程！`,
    };
  }
  if (vague) {
    return {
      outcome: input.cryCount >= 1 ? "admonished" : "rejected", defenseGain: 0, counterGain: 0,
      penaltyFine: input.cryCount >= 1 ? 15 : 0, extraDays: 0,
      note: input.cryCount >= 1
        ? `推官把惊堂木重重一拍：「方才已给过你说话的机会，还是只会干喊冤枉！掌嘴斥退、罚银十五灵石。」`
        : `你大喊冤枉，可指不出具体错处。推官沉声道：「空喊二字岂能翻案？限你把人名、时地或凭据说出来，本堂先记下这次申告。」`,
    };
  }
  // 有具体因由 + 细节；再对照案卷证据薄弱程度
  const weakCase = pros <= 4 || ev.length <= 1 || input.ground === "no_evidence" && pros <= 6;
  if (detailScore >= 4 || (detailScore >= 2 && weakCase) || (input.ground === "witness_lie" && ev.some((e) => e.kind === "witness") && detailScore >= 2)) {
    const reopenTo = input.ground === "alibi" || input.ground === "witness_lie" ? "witness_testimony" : "cross_examination";
    void reopenTo;
    return {
      outcome: "reopen", defenseGain: 3, counterGain: detailScore >= 4 ? 1 : 0, penaltyFine: 0, extraDays: 0,
      note: `你以「${label}」具实喊冤：${s.slice(0, 60)}……推官听罢令书记细录，指出其中疑点与控方证据相抵，准了这次申冤——将案卷发回当堂对质重核！`,
    };
  }
  if (detailScore >= 1) {
    return {
      outcome: "review", defenseGain: 2, counterGain: 0, penaltyFine: 0, extraDays: 0,
      note: `推官听完你的申述，虽未当场推翻控方，但认为「${label}」一节确有可查之处：记入复核疑点、辩护分量加重，开庭对质时逐项盘问。`,
    };
  }
  return {
    outcome: "rejected", defenseGain: 0, counterGain: 0, penaltyFine: 10, extraDays: 0,
    note: "推官斥道：「情理不合、凭据全无，岂容在公堂胡缠！」判驳回申告，罚茶饭钱十灵石以儆效尤。",
  };
}

export function cryInjusticeInLitigation(
  lit: LitigationState,
  trialId: string,
  input: { playerName: string; ground: string; statement: string; evidenceText?: string; round: number },
): { litigation: LitigationState; outcome: CryVerdict; penaltyFine: number; defenseGain: number; note: string } {
  const cur = lit.trials.find((t) => t.id === trialId);
  const empty: Evidence[] = cur ? cur.evidence.filter((e) => e.side === "plaintiff") : [];
  const r = evaluateCry({
    crime: cur?.crime || "theft",
    evidence: empty,
    ground: input.ground,
    statement: input.statement,
    evidenceText: input.evidenceText,
    cryCount: cur?.cryCount || 0,
    lastCryRound: cur?.lastCryRound ?? -99,
    round: input.round,
    ...(cur ? { inSessionGap: cur.lastCrySeq === undefined ? 99 : Math.max(0, cur.transcript.length - cur.lastCrySeq) } : {}),
  });
  if (!cur) return { litigation: lit, outcome: r.outcome, penaltyFine: r.penaltyFine, defenseGain: r.defenseGain, note: r.note };
  const t: TrialCase = {
    ...cur,
    cryCount: cur.cryCount + 1,
    lastCryRound: input.round,
    lastCrySeq: cur.transcript.length,
    defenseScore: cur.defenseScore + r.defenseGain,
  };
  if (r.outcome === "reopen") {
    t.status = "hearing";
    t.phase = cur.crime === "homicide" || r.defenseGain >= 3 ? "cross_examination" : "witness_testimony";
    t.verdict = undefined;
    t.verdictLabel = undefined;
    t.verdictNote = undefined;
    if (input.evidenceText && r.outcome === "reopen") {
      t.evidence = [...t.evidence, { kind: "physical", text: clean(input.evidenceText, 160), weight: 3, side: "defendant", source: "喊冤呈新证" }];
    }
    t.counterCount = t.evidence.filter((e) => e.side === "defendant").length;
  }
  pushTranscript(t, [
    { speaker: `${input.playerName}（当堂鸣冤）`, role: "player", kind: "cry", text: `【喊冤 · ${CRY_GROUNDS.find((g: { id: string; label: string }) => g.id === input.ground)?.label}】${clean(input.statement, 400)}${input.evidenceText ? `（呈新凭据：${clean(input.evidenceText, 120)}）` : ""}` },
    { speaker: "主审推官", role: "judge", kind: "cry", text: r.note },
  ], input.round);
  return {
    litigation: { ...lit, trials: lit.trials.map((x) => (x.id === trialId ? t : x)) },
    outcome: r.outcome, penaltyFine: r.penaltyFine, defenseGain: r.defenseGain, note: r.note,
  };
}

/** 同源证据权重汇总：同一 sourceOrigin 只取最高权重一次，防止单一脚夫被三人转述算作三份独立人证 */
function dedupEvidenceWeight(list: TrialEvidence[]): number {
  const grouped = new Map<string, number>();
  let total = 0;
  for (const e of list) {
    const src = e.sourceOrigin ? clean(e.sourceOrigin, 40) : "";
    if (!src) {
      total += e.weight;
      continue;
    }
    const prev = grouped.get(src) ?? 0;
    if (e.weight > prev) grouped.set(src, e.weight);
  }
  for (const w of grouped.values()) total += w;
  return total;
}

const MALICIOUS_PROOF_RE = /伪证|栽赃|诬陷实证|捏造|明知不实|买通作伪/;

/** 非玩家刑案（告状 / NPC 官司）判词结果：同源去重 + 疑罪从无 + 受贿/威胁偏判 + 恶意构陷反坐 */
export function computeDisputeOutcome(t: TrialCase): {
  verdict: "guilty" | "reduced" | "acquitted" | "false_accusation";
  label: string;
  fineAmount: number;
  compensation: number;
  plaintiffWeight: number;
  defendantWeight: number;
  summaryNote: string;
  biased?: boolean;
  appealOpen?: boolean;
  doubtDismissed?: boolean;
} {
  const pEv = t.evidence.filter((e) => e.side === "plaintiff");
  const dEv = t.evidence.filter((e) => e.side === "defendant");
  const pW = dedupEvidenceWeight(pEv);
  const dEvW = dedupEvidenceWeight(dEv);
  const dW = dEvW + Math.min(t.defenseScore, dEvW ? 3 : 1);
  const hasMaliciousProof = dEv.some((e) => e.maliciousProof || MALICIOUS_PROOF_RE.test(e.text));
  const baseFine = ({
    palace_intrusion:300, palace_affair:300, palace_tailoring:300, theft: 24, burglary: 90, assault: 60, defiance: 48, contract: 24, homicide: 300,
    stalking: 72, missing: 0, rumor_panic: 36,
  } as Record<CrimeKind, number>)[t.crime] ?? 24;
  const fine = baseFine === 0 ? 0 : CLAMP(baseFine + pW * 4, 12, 600);

  let base: {
    verdict: "guilty" | "reduced" | "acquitted" | "false_accusation";
    label: string;
    fineAmount: number;
    compensation: number;
    plaintiffWeight: number;
    defendantWeight: number;
    summaryNote: string;
    doubtDismissed?: boolean;
  };

  if (t.doubtDismissed || (pW <= 1 && !hasMaliciousProof && (pW === 0 || (t.judgeCorrectionCount || 0) > 0 || (t.phaseRounds?.deliberation || 0) >= PHASE_SOFT_CAP))) {
    base = {
      verdict: "acquitted",
      label: "疑罪从无·当堂开释",
      fineAmount: 0,
      compensation: 0,
      plaintiffWeight: pW,
      defendantWeight: dW,
      doubtDismissed: true,
      summaryNote: `原告方实据不足（去重分量 ${pW}），反复核查仍无铁证闭环；依「疑罪从无」驳回所控，被告${t.defendant.name}无罪开释。`,
    };
  } else if ((pW <= 1 && dW >= 3) || pW === 0) {
    const isFalse = pW <= 1 && hasMaliciousProof;
    base = {
      verdict: isFalse ? "false_accusation" : "acquitted",
      label: isFalse ? "蓄意诬告·反坐驳回" : "疑罪从无·不坐诬告",
      fineAmount: isFalse ? 24 : 0,
      compensation: 0,
      plaintiffWeight: pW,
      defendantWeight: dW,
      doubtDismissed: !isFalse,
      summaryNote: isFalse
        ? `被告呈出恶意构陷/伪证依据，原告方有效证据仅 ${pW} 分量：判定蓄意诬告，驳回状词并反坐罚银 24。`
        : `原告方举不出过硬凭据（去重后分量 ${pW}），然无恶意栽赃之实证，好心报事不作诬告：依疑罪从无驳回所诉，被告${t.defendant.name}无罪无责。`,
    };
  } else if (dW > pW + 3) {
    base = {
      verdict: "acquitted", label: "查无实据·被告得直", fineAmount: 0, compensation: 0, plaintiffWeight: pW, defendantWeight: dW,
      summaryNote: `辩方凭据与堂上质证分量（${dW}）压过原告指控（${pW}），疑点未能坐实，判被告${t.defendant.name}无罪开释。`,
    };
  } else if (dW >= pW - 2) {
    const comp = fine === 0 ? 0 : Math.max(6, Math.round(fine * 0.5));
    base = {
      verdict: "reduced", label: "事出有因·各让一步", fineAmount: fine === 0 ? 0 : Math.round(fine * 0.5), compensation: comp, plaintiffWeight: pW, defendantWeight: dW,
      summaryNote: `双方各有凭据（原告 ${pW}、被告 ${dW}），推官折中裁断：${t.defendant.name}担一半干系，赔补 ${comp} 灵石了结此案。`,
    };
  } else {
    const comp = fine === 0 ? 0 : CLAMP(fine, 10, 500);
    base = {
      verdict: "guilty", label: `罪成 / 理亏 · 责罚赔偿`, fineAmount: fine, compensation: comp, plaintiffWeight: pW, defendantWeight: dW,
      summaryNote: `原告人证物证相合（去重分量 ${pW}），被告未能洗脱（${dW}）：判${t.defendant.name}罪责成立，赔偿原告损失并缴罚金合计约 ${comp} 灵石。`,
    };
  }

  return applyJudgeInfluenceToOutcome(base, t.judgeInfluence);
}

/** 向指定堂审追加书记旁白与各方发言（LLM 生成的回合内容经校验后走此入口入卷） */
export function appendCourtSpeeches(
  lit: LitigationState,
  trialId: string,
  speeches: LlmCourtSpeech[],
  round: number,
  stageText?: string,
): LitigationState {
  const cur = lit.trials.find((t) => t.id === trialId);
  if (!cur) return lit;
  const next: TrialCase = { ...cur, transcript: [...cur.transcript] };
  const items: Array<Omit<TranscriptItem, "id" | "round" | "phase">> = [];
  if (stageText && clean(stageText, 200)) items.push({ speaker: "堂上实录", role: "stage", kind: "stage", text: clean(stageText, 200) });
  for (const s of (speeches || []).slice(0, 6)) {
    const txt = clean(s?.text, 400);
    if (!txt) continue;
    const role = (["judge", "advisor", "clerk", "plaintiff", "defendant", "witness", "player", "spectator", "narrator", "stage"] as TranscriptItem["role"][]).includes(s.role) ? s.role : "narrator";
    if(role==="spectator"&&!cur.gallery?.includes(s.speaker))continue;
    items.push({ speaker: clean(s.speaker, 24) || "堂上", role, kind: role === "narrator" || role === "stage" ? "stage" : "speech", text: txt });
  }
  pushTranscript(next, items, round);
  return { ...lit, trials: lit.trials.map((t) => (t.id === trialId ? next : t)) };
}

/** 诉讼堂审同样遵守「证人死了就没了」：生前签押笔录转为书证留存，活人证人席位撤除 */
export function pruneLitigationDeadWitnesses(lit: LitigationState, deadNames: Iterable<string>): { litigation: LitigationState; removed: string[]; preservedPapers: string[] } {
  const dead = new Set(Array.from(deadNames || []).map((n) => clean(n, 24)).filter(Boolean));
  if (!dead.size) return { litigation: lit, removed: [], preservedPapers: [] };
  const removed: string[] = [];
  const preservedPapers: string[] = [];
  const trials = lit.trials.map((t) => {
    if (t.status === "closed") return t;
    const lostEv = t.evidence.filter((e) => e.witnessName && dead.has(e.witnessName));
    const lostWit = t.witnesses.filter((w) => dead.has(w.name));
    if (!lostEv.length && !lostWit.length) return t;
    for (const e of lostEv) {
      if (!e.witnessName) continue;
      if (e.documentaryRecord) {
        if (!preservedPapers.includes(e.witnessName)) preservedPapers.push(e.witnessName);
      } else if (!removed.includes(e.witnessName)) {
        removed.push(e.witnessName);
      }
    }
    for (const w of lostWit) {
      if (!removed.includes(w.name) && !preservedPapers.includes(w.name)) removed.push(w.name);
    }
    const evidence = t.evidence.flatMap((e): TrialEvidence[] => {
      if (!(e.witnessName && dead.has(e.witnessName))) return [e];
      if (e.documentaryRecord) {
        return [{
          ...e,
          kind: "paper",
          witnessDeceased: true,
          weight: Math.max(1, e.weight - 1),
          text: e.text.includes("生前签押笔录") ? e.text : `${e.text}（生前签押笔录·证人已故）`,
        }];
      }
      return [];
    });
    return {
      ...t,
      evidence,
      witnesses: t.witnesses.filter((w) => !dead.has(w.name)),
      counterCount: evidence.filter((e) => e.side === "defendant").length,
    };
  });
  if (!removed.length && !preservedPapers.length) return { litigation: lit, removed: [], preservedPapers: [] };
  return { litigation: { ...lit, trials }, removed, preservedPapers };
}

/** 堂录定稿判词后写入 TrialCase（origin=player_criminal/appeal 且 caseRef 由 justice.ts 主判词另行同步） */
export function closeTrialWithVerdict(
  lit: LitigationState,
  trialId: string,
  input: {
    round: number;
    verdict: string;
    verdictLabel: string;
    verdictNote: string;
    compensation: number;
    biased?: boolean;
    doubtDismissed?: boolean;
    extraSpeeches?: LlmCourtSpeech[];
  },
): LitigationState {
  return {
    ...lit,
    trials: lit.trials.map((t) => {
      if (t.id !== trialId) return t;
      const next: TrialCase = {
        ...t,
        status: "closed",
        phase: "verdict",
        verdict: input.verdict,
        verdictLabel: input.verdictLabel,
        verdictNote: input.verdictNote,
        compensation: input.compensation,
        ...(input.biased ? { biased: true } : {}),
        ...(input.doubtDismissed ? { doubtDismissed: true } : {}),
      };
      pushTranscript(next, [
        { speaker: "宣判实录", role: "stage", kind: "stage", text: `【升堂宣判 · 画押归档】${input.verdictLabel}` },
        { speaker: "主审推官", role: "judge", kind: "verdict", text: input.verdictNote },
        ...((input.extraSpeeches || []).slice(0, 2).map((s) => ({ speaker: clean(s.speaker, 24), role: s.role || "plaintiff", kind: "speech" as const, text: clean(s.text, 300) }))),
      ], input.round);
      return next;
    }),
  };
}

/** 记录堂下自由攀谈（旁听席与百姓/书吏/当事人 LLM 对话） */
export function appendGalleryChat(
  lit: LitigationState,
  input: { round: number; trialId?: string; target: string; speaker: string; role: string; fromPlayer: boolean; text: string },
): LitigationState {
  const item: GalleryChatItem = {
    id: mkId("gc", input.round),
    round: input.round,
    ...(input.trialId ? { trialId: input.trialId } : {}),
    target: clean(input.target, 24),
    speaker: clean(input.speaker, 24),
    role: clean(input.role, 30),
    fromPlayer: input.fromPlayer,
    text: clean(input.text, 400),
  };
  return { ...lit, chatLog: [...lit.chatLog, item].slice(-40) };
}

/** 公堂视图：今日堂期榜 + 聚焦庭审全文 + 书吏问话簿 */
export const ORIGIN_LABEL: Record<TrialOrigin, string> = { npc_daily: "民间自讼", player_report: "我具状控告", player_appeal: "我的申冤案", player_criminal: "控告我的刑案" };

// 旁听人按案落座。读档只移走已不在场的人，不刷新席位碰运气。
export function seatGallery(lit:LitigationState,names:string[],rng= Math.random){
  for(const t of lit.trials){
    if(t.status==="closed")continue;
    const barred=new Set([
      t.plaintiff.name,
      t.defendant.name,
      ...t.witnesses.map(w=>w.name),
      ...t.evidence.map(e=>e.witnessName).filter((n):n is string=>Boolean(n)),
    ]);
    const available=[...new Set(names)].filter(n=>n&&!barred.has(n));
    if(t.gallery){t.gallery=t.gallery.filter(n=>available.includes(n));continue}
    const min=t.defendant.isPlayer||t.plaintiff.isPlayer?1:0;
    const count=Math.min(available.length,min+Math.floor(rng()*(4-min)));
    t.gallery=[];
    while(t.gallery.length<count)t.gallery.push(available.splice(Math.floor(rng()*available.length),1)[0]);
  }
  return lit;
}
export function litigationView(lit: LitigationState, day: number, focusTrialId?: string, opts?: { npcDirectory?: Array<{ name: string; title: string }> }) {
  const ordered = [...lit.trials].sort((a, b) => {
    const rank = (t: TrialCase) => t.status === "hearing" ? 0 : t.status === "scheduled" ? 1 : 2;
    return rank(a) - rank(b) || (Number(b.courtDay === day) - Number(a.courtDay === day)) || (b.courtDay - a.courtDay) || (b.createdRound - a.createdRound) || a.id.localeCompare(b.id);
  });
  const openTrials = ordered.filter((t) => t.status !== "closed" || day - t.courtDay <= 1 || t.plaintiff.isPlayer || t.defendant.isPlayer);
  const focus = (focusTrialId && lit.trials.find((t) => t.id === focusTrialId)) || openTrials.find(t=>t.origin==="player_criminal"&&t.status==="hearing") || openTrials[0] || lit.trials[lit.trials.length - 1] || null;
  const projTrial = (t: TrialCase) => {
    const art = (t.articleId && getArticleById(t.articleId)) || articleForCrime(t.crime);
    return {
      id: t.id, title: t.title, origin: t.origin, originLabel: ORIGIN_LABEL[t.origin] || "公堂案卷", crime: t.crime, crimeLabel: CRIME_NAME[t.crime],
      articleId: art.id, articleName: art.name, escalated: Boolean(t.escalated),
      plaintiff: t.plaintiff, defendant: t.defendant, status: t.status, phase: t.phase, phaseLabel: PHASE_LABEL[t.phase],
      courtDay: t.courtDay, summary: t.summary, playerRole: t.playerRole, evidenceCount: t.evidence.length,
      prosWeight: t.evidence.filter((e) => e.side === "plaintiff").reduce((s, e) => s + e.weight, 0),
      defWeight: t.evidence.filter((e) => e.side === "defendant").reduce((s, e) => s + e.weight, 0),
      verdict: t.verdict, verdictLabel: t.verdictLabel, verdictNote: t.verdictNote, caseRef: t.caseRef || "",
      biased: Boolean(t.biased), doubtDismissed: Boolean(t.doubtDismissed),
    };
  };
  return {
    day,
    npcDirectory: opts?.npcDirectory || [],
    lastDailyDay: lit.lastDailyDay,
    dailyNote: lit.dailyNote,
    intake: lit.intake,
    intakeRecords: lit.intakeRecords,
    docket: openTrials.slice(0, 20).map(projTrial),
    trialCountOpen: lit.trials.filter((t) => t.status !== "closed").length,
    todayCount: lit.trials.filter((t) => t.courtDay === day && t.status !== "closed").length,
    trial: focus ? {
      ...projTrial(focus),gallery:focus.gallery||[],
      summaryNote: focus.verdictNote || "",
      evidence: focus.evidence,
      witnesses: focus.witnesses,
      defenseScore: focus.defenseScore,
      counterCount: focus.counterCount,
      playerTestified: focus.playerTestified,
      playerTestimony: focus.playerTestimony || "",
      cryCount: focus.cryCount,
      compensation: focus.compensation || 0,
      caseRef: focus.caseRef || "",
      transcript: focus.transcript,
      auditChecklist: computeAuditChecklist(focus),
      phaseRounds: focus.phaseRounds || {},
      stuckRounds: focus.stuckRounds || 0,
      judgeCorrectionCount: focus.judgeCorrectionCount || 0,
      judgeInfluence: focus.judgeInfluence || null,
      galleryWarnCount: focus.galleryWarnCount || 0,
      galleryEjected: Boolean(focus.galleryEjected),
    } : null,
    chatLog: lit.chatLog.slice(-20),
    reports: lit.reports || [],
    dossierLog: lit.dossierLog || [],
  };
}

/** 受理无被告求救、失踪寻人、匿名密报或异地协查（同源转述自动合并，不凑多重独立目击） */
export function fileReport(
  lit: LitigationState,
  input: {
    kind: "help" | "missing" | "tip" | "accuse";
    reporterName?: string;
    anonymous?: boolean;
    confidential?: boolean;
    accusedName?: string;
    crime?: CrimeKind | "";
    statement: string;
    sourceOrigin?: string;
    originPlace?: string;
    targetPlace?: string;
    day: number;
    round: number;
  },
): { litigation: LitigationState; report: JusticeReport; merged: boolean } {
  const reports = [...(lit.reports || [])];
  const stmt = clean(input.statement, 500);
  if (!stmt) throw Error("先说清发生了什么事。");
  const isAnon = Boolean(input.anonymous);
  const reporter = isAnon ? "" : clean(input.reporterName, 24);
  const origin = clean(input.sourceOrigin, 40);
  const existing = origin ? reports.find((r) => r.sourceOrigin === origin && r.status !== "closed") : undefined;
  if (existing) {
    const label = reporter || "匿名人士";
    const nextRep: JusticeReport = {
      ...existing,
      corroboratedBy: existing.corroboratedBy.includes(label)
        ? existing.corroboratedBy
        : [...existing.corroboratedBy, label].slice(0, 12),
      notes: [...existing.notes, `第${input.day}日 · ${label}转述同一源头（${origin}），合并计作 1 条独立源头。`].slice(-10),
    };
    const updated = reports.map((r) => (r.id === existing.id ? nextRep : r));
    return { litigation: { ...lit, reports: updated }, report: nextRep, merged: true };
  }
  const originPlace = clean(input.originPlace, 30) || "本城值房";
  const targetPlace = clean(input.targetPlace, 30);
  const remote = Boolean(targetPlace && targetPlace !== originPlace);
  const arrivesDay = remote ? input.day + 2 : input.day;
  const seq = reports.length + 1;
  const report: JusticeReport = {
    id: mkId("rep", input.round),
    kind: input.kind,
    reporterName: reporter,
    ...(isAnon ? { anonymousToken: `凭条-${seq}` } : {}),
    ...(input.confidential && !isAnon ? { confidential: true } : {}),
    accusedName: clean(input.accusedName, 24),
    crime: input.crime && CRIME_NAME[input.crime] ? input.crime : "",
    statement: stmt,
    ...(origin ? { sourceOrigin: origin } : {}),
    corroboratedBy: reporter ? [reporter] : [],
    originPlace,
    ...(targetPlace ? { targetPlace } : {}),
    dispatchedDay: Math.max(1, input.day),
    arrivesDay: Math.max(1, arrivesDay),
    status: remote ? "open" : "investigating",
    notes: [
      remote
        ? `第${input.day}日 · 由${originPlace}发协查函往「${targetPlace}」，预计第${arrivesDay}日送达。`
        : `第${input.day}日 · 已在${originPlace}记入报述簿${isAnon ? `，领不记名凭条「凭条-${seq}」` : ""}${!input.accusedName ? "（未指认被告，不暗换路人）" : ""}。`,
    ],
    createdRound: input.round,
  };
  return { litigation: { ...lit, reports: [...reports, report].slice(-40) }, report, merged: false };
}

/** 按世界时间推进异地协查送达与超期悬案 */
export function advanceReports(lit: LitigationState, day: number): { litigation: LitigationState; delivered: string[]; stalled: string[] } {
  const reports = lit.reports || [];
  if (!reports.length) return { litigation: lit, delivered: [], stalled: [] };
  const delivered: string[] = [];
  const stalled: string[] = [];
  const next = reports.map((r): JusticeReport => {
    if (r.status === "open" && day >= r.arrivesDay) {
      delivered.push(r.id);
      return {
        ...r,
        status: "investigating",
        notes: [...r.notes, `第${day}日 · 协查函已送达「${r.targetPlace || r.originPlace}」，值房登记查访中。`].slice(-10),
      };
    }
    if (r.status === "investigating" && !r.linkedTrialId && day >= r.arrivesDay + 3) {
      stalled.push(r.id);
      return {
        ...r,
        status: "stalled",
        notes: [...r.notes, `第${day}日 · 暂无线索新进展，记作悬案搁置，待补证再查。`].slice(-10),
      };
    }
    return r;
  });
  if (!delivered.length && !stalled.length) return { litigation: lit, delivered, stalled };
  return { litigation: { ...lit, reports: next }, delivered, stalled };
}

/**
 * 分权调卷（推官断案 / 主簿掌卷 / 书办核卷）：
 * 问询、节录、借卷均不自动重开庭审（重提旧案必须走 cryInjusticeInLitigation 喊冤）。
 */
export function requestDossier(
  lit: LitigationState,
  input: {
    caseRef: string;
    op: "ask" | "excerpt" | "borrow";
    officerName: string;
    officerPost: string;
    leaning: string;
    relationTrust: number;
    hasBribe?: boolean;
    missingOriginal?: boolean;
    hasRemoteCopy?: boolean;
    round: number;
  },
): { litigation: LitigationState; entry: DossierLogEntry } {
  const caseRef = clean(input.caseRef, 40) || "旧案";
  const officerName = clean(input.officerName, 24) || "值房执卷人";
  const officerPost = clean(input.officerPost, 24) || "penal_registrar";
  const isKeeper = /registrar|copyist|keeper|clerk|scribe/.test(officerPost);
  let outcome: DossierLogEntry["outcome"] = "granted";
  let note = "";

  if (input.missingOriginal) {
    if (input.hasRemoteCopy) {
      outcome = "copy_only";
      note = `${officerName}查档后告知：原件已失，唯有异地所存抄本可凭函调阅。`;
    } else {
      outcome = "lost";
      note = `${officerName}叹道：此案原卷与抄本皆已散佚，无从再查。`;
    }
  } else if (input.op === "borrow" && !isKeeper && input.leaning === "evidence") {
    outcome = "refused_order";
    note = `${officerName}直言：「卷宗由主簿专掌，便是上官令也须手续齐备，恕难私借。」`;
  } else if (input.op === "ask") {
    outcome = "granted";
    note = `${officerName}答复了${caseRef}的归档现状，未曾重开庭审。`;
  } else if (input.leaning === "greedy" && !input.hasBribe && input.relationTrust < 35) {
    outcome = "ignored_indifferent";
    note = `${officerName}懒得抬头：「公事积如山，这等旧账日后再说。」`;
  } else if (input.op === "borrow" && input.relationTrust < 45 && !(input.leaning === "greedy" && input.hasBribe)) {
    outcome = "denied_procedure";
    note = `${officerName}按律拒绝外借：「须具结担保或执掌准条，不可擅带原卷出门。」`;
  } else if (!isKeeper && input.op === "excerpt" && input.leaning === "strict" && input.relationTrust < 25) {
    outcome = "denied_procedure";
    note = `${officerName}面色冷肃：「非经手具状之人，不得无故节录。」`;
  } else {
    outcome = "granted";
    note = input.op === "borrow"
      ? `${officerName}验过凭证，特许暂借${caseRef}副卷核看（未重开庭审，重审须另行喊冤）。`
      : `${officerName}依规抄出${caseRef}节录一份交你阅看（不自动重审）。`;
  }

  const entry: DossierLogEntry = {
    id: mkId("dos", input.round),
    caseRef,
    op: input.op,
    officerName,
    officerPost,
    outcome,
    note,
    round: input.round,
  };
  return {
    litigation: { ...lit, dossierLog: [...(lit.dossierLog || []), entry].slice(-30) },
    entry,
  };
}

export type LitigationViewData = ReturnType<typeof litigationView>;

/** LLM 自由堂审系统提示词（允许任意发挥，但角色必须像活人、讲证据、守堂规） */
export function buildCourtTurnPrompt(
  t: TrialCase,
  ctx: {
    judge: { name: string; title: string; leaningLabel: string; personality?: string; speech?: string };
    advisor: { name: string; leaningLabel: string; personality?: string; speech?: string } | null;
    clerkName: string;
    partyPersonas: Record<string, { title: string; personality?: string; speech?: string; background?: string }>;
    recentTranscript: Array<{ speaker: string; text: string; kind: string }>;
    playerInput: string;
    isAction?: boolean;
    focusTrialSideSummary?: string;
  },
): { system: string; user: string } {
  const system =
    "【古代世界观铁律】故事发生在中国古代架空县城/卫所，严禁出现任何现代物品、现代词汇或制度（例如手机、电线杆、电灯、玻璃、塑料、人民币、警察、律师、摄像头等）；所有场景、器物、律法一律用古代名称。" +
    "你是古代公堂「自由堂审」主持人，一人分饰主审推官、刑名幕友、原告、被告、证人与堂下百姓。" +
    "要求：\n" +
    "1) 玩家可以任意发挥：可以说任何话、反问、喊冤、呈证、质疑证人，也可以做任何动作（跪下、递东西、指向某人、拍桌甚至失仪）。你要真实接住：讲理有力则官差动容、对手慌神；无凭空口狡辩则对手冷笑反驳；在旁听席胡乱喧哗，推官会敲惊堂木喝令肃静。\n" +
    "2) 每个角色按自己的身份、性格、利益与口吻说话，不能千人一面。原告想赢官司，被告不想认罪（除非铁证压顶才会松动），证人只说他亲眼所见（也可能记错或被问得露出矛盾）。明确允许原被告与证人当堂激烈交锋、互怼与人身攻击（急眼骂人、翻旧账、冷嘲热讽均可），由推官视情形敲惊堂木拉回。\n" +
    "3) 不得凭空变出违背案卷的惊天物证；若当堂追问、玩家动作或举证合情理地牵出新线索，可写进 newEvidence（每次最多 1 条，weight 1–3）。\n" +
    "4) 堂程有古礼：open_court升堂→plaintiff_statement原告陈词→defendant_plea被告答辩→witness_testimony人证传问→cross_examination当堂对质→deliberation退堂合议。当当前阶段说透了，或玩家明确要求推进/退堂/传证人/答辩，你可以把 advanceTo 设成下一堂程名（只进不退，别直接跳到 verdict）；还没说透就留空字符串。\n" +
    "5) 秩序节拍：每次 speeches 只给 1–2 位最该接话的人依次开口，绝不刷屏。输出严格 JSON 对象：{\"speeches\":[{\"speaker\":\"姓名\",\"role\":\"judge|advisor|plaintiff|defendant|witness|narrator|spectator\",\"text\":\"60字以内有戏的话或堂上动静\"}],\"advanceTo\":\"下一堂程英文键或空字符串\",\"newEvidence\":[{\"side\":\"plaintiff|defendant\",\"kind\":\"physical|paper|witness|confession\",\"text\":\"...\",\"weight\":2,\"witnessName\":\"若挂证人填在世真人名，否则留空\"}],\"defenseDelta\":0}。" +
    "defenseDelta 是 0–3 整数：玩家这番言行若真戳中控方破绽、引出合理怀疑或呈出有效反证，给 1–3；纯胡闹或空喊给 0。";
  const personaLine = (name: string, fallbackTitle: string) => {
    const p = ctx.partyPersonas[name] || {};
    return `${name}（${p.title || fallbackTitle}；性情：${(p.personality || "").slice(0, 60) || "常人"}；口吻：${(p.speech || "").slice(0, 50) || "寻常口语"}；来历：${(p.background || "").slice(0, 90) || "本地居民"}）`;
  };
  const evLines = t.evidence.map((e, i) => {
    const side = e.side === "plaintiff" ? "利原告" : "利被告";
    const kLabel = e.kind === "witness" ? "人证" : e.kind === "physical" ? "物证" : e.kind === "paper" ? "文书" : "口供";
    return `${i + 1}. [${side}·${kLabel}·分量${e.weight}] ${e.witnessName ? `证人${e.witnessName}称：` : ""}${e.text}`;
  }).join("\n") || "（案卷暂无确凿证据）";
  const witLines = t.witnesses.filter((w) => w.name).map((w) => `- ${w.name}（${w.side === "plaintiff" ? "原告方证人" : w.side === "defendant" ? "被告方证人" : "中立证人"}，分量${w.weight}，${w.called ? "已问过话" : "未传问"}）：${w.testimony}`).join("\n") || "（堂下暂未列名证人）";
  const lines = t.transcript.slice(-12).map((m) => `${m.speaker}：${m.text}`).join("\n");

  const user =
    "【旁听席】"+(t.gallery?.join("、")||"空席")+"。可由在席者用 spectator 身份低声议论，必须用本名，旁听意见不作证据。\n"+
    `【案卷】《${t.title}》 罪名：${CRIME_NAME[t.crime]} 当前堂程：${PHASE_LABEL[t.phase]}（${PHASE_RITE_HINT[t.phase]}）\n` +
    `【堂上官席】主审推官：${ctx.judge.name}（断案风骨：${ctx.judge.leaningLabel}；性情：${(ctx.judge.personality || "").slice(0, 50)}；口吻：${(ctx.judge.speech || "").slice(0, 40)}）；刑名幕友：${ctx.advisor ? `${ctx.advisor.name}（${ctx.advisor.leaningLabel}）` : "当值书吏代笔"}；书吏：${ctx.clerkName}。\n` +
    `【原告】${personaLine(t.plaintiff.name, t.plaintiff.title)}${t.plaintiff.isPlayer ? "［这是玩家本人！玩家说的任何话就是原告的话］" : ""}\n诉求：${t.plaintiff.demand}；状词：${t.plaintiff.statement}\n` +
    `【被告】${personaLine(t.defendant.name, t.defendant.title)}${t.defendant.isPlayer ? "［这是玩家本人！玩家说的任何话就是被告的话］" : ""}\n诉求：${t.defendant.demand}\n` +
    `【玩家当前堂上身份】${t.playerRole === "plaintiff" ? "原告当事人（可自由陈词举证）" : t.playerRole === "defendant" ? "被告当事人（可自由答辩翻供）" : t.playerRole === "witness" ? "已出列具结的人证（可被双方盘问）" : "旁听百姓（若在非传问时冲堂大叫，推官会依堂规喝止或训斥，但若言辞有实据也可被准许陈述）"}\n` +
    `【案卷证据】\n${evLines}\n【堂下证人名单（只限这些活着的人证）】\n${witLines}\n` +
    `【刚才堂上往来】\n${lines || "（刚刚升堂）"}\n` +
    `【玩家此刻${ctx.isAction ? "当堂动作/举动" : "开口说话"}】「${clean(ctx.playerInput, 450)}」\n请主持这一回合堂审，输出 JSON。`;
  return { system, user };
}

/** 退堂合议时 LLM 写堂下屏息与后堂剪影（短文本） */
export function buildDeliberationPrompt(t: TrialCase, judgeName: string, advisorName: string): { system: string; user: string } {
  return {
    system: "【古代世界观铁律】故事发生在中国古代架空县城/卫所，严禁出现任何现代物品、现代词汇或制度（例如手机、电线杆、电灯、玻璃、塑料、人民币、警察、律师、摄像头等）；所有场景、器物、律法一律用古代名称。" +
    "你是古代公堂说书人。推官与刑名幕友已退入后堂合议，写 2–3 条短实录：一条旁白写堂下屏息/原被告神态（speaker 填「堂下实景」，role 填 narrator），一条写后堂推官与幕友低声议论的关键分歧点（speaker 填推官名，role 填 judge，提及具体人证物证），一条写原告或被告在堂下低声嘀咕（speaker 写当事人名，role 填 plaintiff 或 defendant）。每条 50 字以内。输出严格 JSON：{\"speeches\":[{\"speaker\":\"...\",\"role\":\"narrator|judge|plaintiff|defendant\",\"text\":\"...\"}]}",
    user: `案卷：${t.title}；原告 ${t.plaintiff.name} 证据侧分量见下，被告 ${t.defendant.name} 已自辩。\n堂录末尾：\n` + t.transcript.slice(-10).map((m) => `${m.speaker}：${m.text}`).join("\n") + `\n推官：${judgeName}，幕友：${advisorName}。请写退堂合议片段 JSON。`,
  };
}

/** 宣判时 LLM 写古意判词与堂下反应（判决结果由规则层给定，LLM 负责写得入木三分） */
export function buildVerdictNarrativePrompt(
  t: TrialCase,
  result: { verdictLabel: string; summaryNote: string; compensation: number; fineAmount: number },
  judgeName: string,
  judgeLeaningLabel: string,
): { system: string; user: string } {
  return {
    system: "【古代世界观铁律】故事发生在中国古代架空县城/卫所，严禁出现任何现代物品、现代词汇或制度（例如手机、电线杆、电灯、玻璃、塑料、人民币、警察、律师、摄像头等）；所有场景、器物、律法一律用古代名称。" +
    "你是古代公堂主审推官，正升堂宣读判词。判词须文白相间、有官府堂谕气骨（如「查得……」「本官断曰……」「着即……」），必须点明案卷里真实的人证姓名或物证与堂上质证表现来解释为何会这样判，不可改变已定的判决结果和金额。钱款数目单位一律写「灵石」（如「二十灵石」），不可写「两」「银两」。输出严格 JSON：{\"verdictNote\":\"120–180字正式判词（不用引号包住整段）\",\"reactions\":[{\"speaker\":\"原告或被告姓名\",\"role\":\"plaintiff|defendant\",\"text\":\"听判后一句话反应，40字内\"}]}，reactions 给 1–2 条。",
    user: `案卷：《${t.title}》（${CRIME_NAME[t.crime]}）\n原告 ${t.plaintiff.name} 诉求：${t.plaintiff.demand}；被告 ${t.defendant.name}。\n证据：${t.evidence.map((e) => `${e.side === "plaintiff" ? "利原告" : "利被告"}·${e.text}(${e.weight})`).join("；")}\n玩家/当事人堂上辩护表现积累：辩护分 ${t.defenseScore}，反证 ${t.counterCount} 件。\n已定堂断结果：${result.verdictLabel}。理据：${result.summaryNote}；赔偿/罚金额度：赔偿 ${result.compensation}、罚银 ${result.fineAmount}。\n主审推官：${judgeName}（${judgeLeaningLabel}）。请写判词 JSON。`,
  };
}

/** 书吏听讼问话 LLM 提示词：理解玩家陈述、证据与证言，自然追问并决定是否够格立状 */
export function buildIntakeClerkPrompt(
  it: IntakeSession,
  playerAnswer: string,
  evidenceText: string,
  clerkPersona?: { title: string; personality?: string; speech?: string },
): { system: string; user: string } {
  return {
    system:
      "【古代世界观铁律】故事发生在中国古代架空县城/卫所，严禁出现任何现代物品、现代词汇或制度（例如手机、电线杆、电灯、玻璃、塑料、人民币、警察、律师、摄像头等）；所有场景、器物、律法一律用古代名称。" +
      "你是古代巡守卫所值房的刑名主簿（书吏头儿），专门接待百姓告状与犯人喊冤申诉。你只凭玩家说给你的话来问话、录证，说话有古代衙门书吏的精明与老辣（俗称官话白话），绝不替玩家编造证据。" +
      "职责：① 判断玩家对「何时何地、有无目击者、有何物证书面或伤势凭据」说得是否足够清楚、能否写进正式状纸送推官批准；② 若还不够，顺着玩家刚说的话自然追问最缺的那一处（1 个问题，不要机械复读）；③ 若玩家已经说清来龙去脉并给出具体时地/人证或呈上实据（通常答了 1–2 轮扎实话就够），判断 sufficient=true，写一句准话。\n" +
      "输出严格 JSON：{\"clerkReply\":\"书吏听完这番话的回应（40–80字，像活人说话，可点评他答得好不好）\",\"followup\":\"下一个追问问题（30–50字；若 sufficient=true 可填空字符串）\",\"sufficient\":true或false,\"reason\":\"一句话说明还差什么或为何够了\"}。注意：只有玩家答了话或呈了证，才许 sufficient=true；玩家若只是「我冤枉啊」四个字就 sufficient=false。",
    user:
      `玩家来衙门办的是：${it.mode === "appeal" ? `申诉冤情（替自己翻「${CRIME_NAME[it.crime]}」案）` : `上报案件控告 ${it.accusedName}（涉嫌「${CRIME_NAME[it.crime]}」）`}。\n` +
      `玩家最初陈述：「${it.statement}」\n` +
      `此前问话记录：\n${it.answers.map((a, i) => `问${i + 1}：${a.question}\n答${i + 1}：${a.answer}`).join("\n") || "（尚未正式问答）"}\n` +
      `已收证据证言：${it.evidence.map((e) => e.text).join("；") || "（尚未呈证）"}\n` +
      `玩家这次回答：「${clean(playerAnswer, 400)}」${evidenceText ? `，并当场呈上凭据：「${clean(evidenceText, 160)}」` : "（本次未另呈凭据）"}\n` +
      `书吏人设：${it.clerkName}（${clerkPersona?.title || it.clerkTitle}；性情：${(clerkPersona?.personality || "").slice(0, 50)}；口吻：${(clerkPersona?.speech || "").slice(0, 40)}）。请输出 JSON。`,
  };
}

/** 旁听席 / 公堂内外 LLM 自由对话（问案情、问规矩、攀关系、套话均可） */
export function buildCourtChatPrompt(
  input: {
    targetName: string;
    targetRoleLabel: string;
    persona?: { title?: string; personality?: string; speech?: string; background?: string };
    trial: TrialCase | null;
    message: string;
    chatHistory: Array<{ fromPlayer: boolean; speaker: string; text: string }>;
    judgeName: string;
  },
): { system: string; user: string } {
  const p = input.persona || {};
  const isOfficial = /推官|主审|幕友|师爷|书吏|主簿|典吏/.test(input.targetRoleLabel || "");
  return {
    system:
      "【古代世界观铁律】故事发生在中国古代架空县城/卫所，严禁出现任何现代物品、现代词汇或制度（例如手机、电线杆、电灯、玻璃、塑料、人民币、警察、律师、摄像头等）；所有场景、器物、律法一律用古代名称。" +
      (isOfficial ? "" : VERNACULAR_STREET_PROMPT_RULE) +
      `你扮演古代城镇里的「${input.targetName}」（身份：${p.title || input.targetRoleLabel}；性格：${(p.personality || "").slice(0, 80)}；说话口吻：${(p.speech || "").slice(0, 60)}；背景：${(p.background || "").slice(0, 120)}），正在卫所公堂/值房一带。` +
      "玩家可以随便找你聊：问这桩案子谁有理、打听堂审规矩怎么告状/作证/喊冤、探听当事人底细、拉家常攀关系。按你的性格和身份自然回答——" +
      "关系近就多说两句体己话，不熟就端着点或卖关子；普通老百姓知道的多是街面传闻（传闻可以带主观猜测但别冒充铁证），书吏懂官府流程规矩，当事人会替自己辩解或诉苦。" +
      "若玩家讨论正在审的案子，结合案卷证据说你的看法。只输出你说的那段话本身（60 字以内，古风白话，生动自然），不要 JSON、不要旁白标签。",
    user:
      (input.trial ? `当前在议案件：《${input.trial.title}》（${PHASE_LABEL[input.trial.phase]}），原告 ${input.trial.plaintiff.name} 告被告 ${input.trial.defendant.name}「${CRIME_NAME[input.trial.crime]}」。摘要：${input.trial.summary}\n` : "玩家正在巡守卫所里与你说话。\n") +
      `近日你们说过的话：\n${input.chatHistory.slice(-6).map((m) => `${m.fromPlayer ? "玩家" : input.targetName}：${m.text}`).join("\n") || "（初次搭话）"}\n` +
      `玩家对你说：「${clean(input.message, 350)}」\n请以${input.targetName}的口吻回话：`,
  };
}

// ============================================================================
// 包 2 · 核案清单 / 防草草结案 / 纠偏 / 疑罪从无 / 受贿威胁偏判 / 秩序节拍 / 举手进言
// ============================================================================

/** 单阶段交锋软上限（4 轮触发惊堂木纠偏防死循环） */
export const PHASE_SOFT_CAP = 4;
/** 极难高额贿赂基础门槛（灵石） */
export const BRIBE_MIN_THRESHOLD = 300;

export const AUDIT_LABELS: ReadonlyArray<{ key: keyof TrialAuditChecklist; label: string }> = [
  { key: "originClear", label: "起因" },
  { key: "culpritConfirmed", label: "真凶" },
  { key: "accompliceChecked", label: "同伙" },
  { key: "testimonyTested", label: "证言" },
  { key: "evidenceClosed", label: "闭环" },
];

/** 动态计算本案结构化核案清单 */
export function computeAuditChecklist(t: TrialCase): TrialAuditChecklist {
  const prev = t.auditChecklist;
  const pW = dedupEvidenceWeight(t.evidence.filter((e) => e.side === "plaintiff"));
  const hasStrongPhysical = t.evidence.some((e) => e.side === "plaintiff" && (e.kind === "physical" || e.kind === "paper" || e.kind === "confession") && e.weight >= 2);
  const transcriptText = t.transcript.map((m) => m.text).join(" ");
  const hasOrigin = Boolean(
    prev?.originClear
    || (t.plaintiff.statement && t.plaintiff.statement.length >= 8 && t.defendant.statement && t.defendant.statement.length >= 4)
    || t.transcript.some((m) => m.phase === "plaintiff_statement" || m.phase === "defendant_plea"),
  );
  const witnessesCalled = t.witnesses.length === 0 || t.witnesses.some((w) => w.called);
  const hasCross = t.phase === "deliberation" || t.phase === "verdict" || t.phase === "closed" || t.transcript.some((m) => m.phase === "cross_examination" && m.kind !== "stage");
  const testimonyTested = Boolean(prev?.testimonyTested || (witnessesCalled && hasCross && (pW >= 2 || t.evidence.some((e) => e.side === "defendant"))));
  const accompliceChecked = Boolean(
    prev?.accompliceChecked
    || /同伙|主谋|另有真凶|帮凶|共犯|一人所为/.test(transcriptText)
    || (t.phase === "deliberation" && pW >= 4 && witnessesCalled),
  );
  const culpritConfirmed = Boolean(prev?.culpritConfirmed || (pW >= 4 && (hasStrongPhysical || witnessesCalled)));
  const evidenceClosed = Boolean(prev?.evidenceClosed || (pW >= 4 && hasStrongPhysical && witnessesCalled) || (pW >= 4 && t.witnesses.some((w) => w.called)));

  return {
    originClear: hasOrigin,
    culpritConfirmed,
    accompliceChecked,
    testimonyTested,
    evidenceClosed,
  };
}

export function isAuditChecklistReady(checklist: TrialAuditChecklist): boolean {
  return checklist.originClear
    && checklist.culpritConfirmed
    && checklist.accompliceChecked
    && checklist.testimonyTested
    && checklist.evidenceClosed;
}

export function auditChecklistProgress(checklist: TrialAuditChecklist) {
  const items = AUDIT_LABELS.map(({ key, label }) => ({ key, label, done: Boolean(checklist[key]) }));
  return {
    done: items.filter((i) => i.done).length,
    total: items.length,
    items,
  };
}

const INSULT_RE = /狗贼|老匹夫|胡说|血口喷人|放屁|泼皮|贱人|无耻|瞎编|滚|蠢货|黑心/;

/** 检测双方是否原地打转、互骂或重复无新证词 */
export function detectRepetitiveStall(t: TrialCase, newInput?: string): boolean {
  const recent = t.transcript.filter((m) => m.kind === "speech").slice(-4);
  if (recent.length < 3) return false;
  const texts = recent.map((m) => clean(m.text, 80));
  if (newInput) texts.push(clean(newInput, 80));
  const unique = new Set(texts);
  if (unique.size <= texts.length - 2) return true;
  const insultHits = recent.filter((m) => INSULT_RE.test(m.text)).length;
  return insultHits >= 3 && (t.stuckRounds || 0) >= 1;
}

export interface TrialProgressionDecision {
  action: "proceed" | "continue_inquiry" | "judge_redirect" | "acquitted_doubt";
  checklist: TrialAuditChecklist;
  speeches: LlmCourtSpeech[];
  note: string;
}

/**
 * 防草草结案 + 纠偏 + 疑罪从无 核心裁决器：
 * - 若已有接受的法官偏判（受贿/受胁），允许按偏判直接推进；
 * - 若本阶段轮数 >= PHASE_SOFT_CAP 或连续重复互骂，触发惊堂木纠偏拉回（防死循环）；
 * - 若尝试宣判且核案清单未查透：
 *   - 已达纠偏/合议上限且控方无硬证（权重 <= 1），判「疑罪从无」；
 *   - 否则拦截草草结案，由推官引导追问 + 原被告激烈互怼（1–2 条）。
 */
export function evaluateTrialProgression(
  t: TrialCase,
  input?: { playerInput?: string; advancingToVerdict?: boolean; judgeName?: string },
): TrialProgressionDecision {
  const judgeName = input?.judgeName || "主审推官";
  const checklist = computeAuditChecklist(t);
  const pW = dedupEvidenceWeight(t.evidence.filter((e) => e.side === "plaintiff"));
  const phaseCount = t.phaseRounds?.[t.phase] || 0;
  const stalled = detectRepetitiveStall(t, input?.playerInput);
  const hasBiasedJudge = Boolean(t.judgeInfluence?.accepted && !t.judgeInfluence.exposed);

  if (hasBiasedJudge && input?.advancingToVerdict) {
    return { action: "proceed", checklist, speeches: [], note: "推官心意已定，径直升堂宣判。" };
  }

  // 防死循环纠偏：非宣判尝试时达上限或反复互骂
  if (!input?.advancingToVerdict && (phaseCount >= PHASE_SOFT_CAP || (stalled && phaseCount >= 2))) {
    return {
      action: "judge_redirect",
      checklist,
      speeches: [
        { speaker: judgeName, role: "judge", text: "啪！惊堂木一拍——休要原地互骂！且收住火气，只答时辰、物证与有无同伙！" },
      ],
      note: "推官敲惊堂木纠偏，将堂审拉回正题。",
    };
  }

  if (!input?.advancingToVerdict) {
    return { action: "proceed", checklist, speeches: [], note: "可依堂程继续。" };
  }

  // 试图宣判：核案清单闭合 → 正常宣判
  if (isAuditChecklistReady(checklist)) {
    return { action: "proceed", checklist, speeches: [], note: "核案清单已闭合，准予宣判。" };
  }

  // 实在查不出实据且已达纠偏/合议上限 → 疑罪从无（绝不瞎编罪名）
  const exhausted = (t.judgeCorrectionCount || 0) >= 1
    || (t.phaseRounds?.deliberation || 0) >= PHASE_SOFT_CAP
    || ((t.phaseRounds?.cross_examination || 0) >= PHASE_SOFT_CAP && (t.judgeCorrectionCount || 0) >= 1);
  if (exhausted && pW <= 1) {
    return {
      action: "acquitted_doubt",
      checklist,
      speeches: [
        { speaker: judgeName, role: "judge", text: "反复核查仍无实据闭环，本官依律不瞎编罪名，按「疑罪从无」裁定！" },
      ],
      note: "案情无铁证闭合，按疑罪从无裁定。",
    };
  }

  // 若已达上限但证据分量 >= 2，放行宣判（防止无限卡死）
  if (exhausted) {
    return { action: "proceed", checklist, speeches: [], note: "已历多轮质询与纠偏，依现存证词合议宣判。" };
  }

  // 否则拦截草草结案：引导追问 + 允许原被告激烈互怼（最多 2 条）
  const missing = AUDIT_LABELS.filter((a) => !checklist[a.key]).map((a) => a.label).slice(0, 2).join("、");
  return {
    action: "continue_inquiry",
    checklist,
    speeches: [
      { speaker: judgeName, role: "judge", text: `尚有「${missing}」未曾查透，休得草率结案！原、被告当堂说清有无同伙与实据！` },
      {
        speaker: t.defendant.name,
        role: "defendant",
        text: `${t.plaintiff.name}你个血口喷人的东西，连半点硬证都拿不出来，也敢在这堂上装腔作势！`,
      },
    ],
    note: `未查透「${missing}」，推官拦下草草结案并继续追问。`,
  };
}

/** 极难高额贿赂判定：严禁硬编码法官绝对清白，留下风险痕迹 */
export function evaluateJudgeBribe(input: {
  judgeName: string;
  leaning: string;
  amount: number;
  side: "plaintiff" | "defendant";
  actorName: string;
  round: number;
  day: number;
  detail?: string;
}): JudgeInfluence {
  const amt = Math.max(0, Math.round(Number(input.amount) || 0));
  const threshold = input.leaning === "greedy" ? BRIBE_MIN_THRESHOLD
    : input.leaning === "lenient" ? 500
      : input.leaning === "evidence" ? 900
        : 1200; // strict 极其难买通，并非绝对零可能
  const accepted = amt >= threshold;
  const traceRisk = accepted
    ? CLAMP(35 + Math.round((amt / 200) * 8) + (input.leaning === "strict" ? 25 : input.leaning === "evidence" ? 20 : 5), 25, 95)
    : CLAMP(40 + Math.round(amt / 40), 30, 85);
  return {
    kind: "bribe",
    side: input.side,
    actorName: clean(input.actorName, 24) || "匿名",
    targetJudge: clean(input.judgeName, 24) || "主审推官",
    amount: amt,
    detail: clean(input.detail, 200) || `私下奉银 ${amt}`,
    round: input.round,
    day: Math.max(1, input.day),
    accepted,
    traceRisk,
    biasNote: accepted
      ? `${input.judgeName}收下重金，堂审权重已暗中偏向${input.side === "plaintiff" ? "原告" : "被告"}。`
      : `${input.judgeName}冷脸拒贿，然银票来往已留隐患痕迹。`,
  };
}

/** 事前威胁法官判定：按筹码强度与推官风骨判定是否屈服，均留风险痕迹 */
export function evaluateJudgeThreat(input: {
  judgeName: string;
  leaning: string;
  leverage: number;
  detail: string;
  side: "plaintiff" | "defendant";
  actorName: string;
  round: number;
  day: number;
}): JudgeInfluence {
  const lev = CLAMP(Number(input.leverage) || 1, 1, 5);
  const need = input.leaning === "strict" ? 5 : input.leaning === "evidence" ? 4 : 3;
  const accepted = lev >= need && clean(input.detail, 200).length >= 4;
  const traceRisk = accepted
    ? CLAMP(45 + lev * 10, 40, 98)
    : CLAMP(35 + lev * 8, 30, 90);
  return {
    kind: "threat",
    side: input.side,
    actorName: clean(input.actorName, 24) || "幕后",
    targetJudge: clean(input.judgeName, 24) || "主审推官",
    leverage: lev,
    detail: clean(input.detail, 200),
    round: input.round,
    day: Math.max(1, input.day),
    accepted,
    traceRisk,
    biasNote: accepted
      ? `${input.judgeName}投鼠忌器，暗中曲法偏向${input.side === "plaintiff" ? "原告" : "被告"}。`
      : `${input.judgeName}暂未屈服，然威胁把柄已入堂风痕迹。`,
  };
}

/** 将已接受且未被揭穿的偏判真实作用到判决结果（仍保留喊冤复核口子） */
export function applyJudgeInfluenceToOutcome<
  T extends {
    verdict: "guilty" | "reduced" | "acquitted" | "false_accusation";
    label: string;
    fineAmount: number;
    compensation: number;
    plaintiffWeight: number;
    defendantWeight: number;
    summaryNote: string;
    doubtDismissed?: boolean;
  },
>(base: T, influence?: JudgeInfluence): T & { biased?: boolean; appealOpen?: boolean } {
  if (!influence || !influence.accepted || influence.exposed) return base;
  const tag = influence.kind === "bribe" ? "受贿偏判" : "受胁偏判";
  if (influence.side === "defendant") {
    return {
      ...base,
      verdict: "acquitted",
      label: `开释（${tag}）`,
      fineAmount: 0,
      compensation: 0,
      doubtDismissed: false,
      biased: true,
      appealOpen: true,
      summaryNote: `${influence.targetJudge}${tag}：压下原告实据，硬断被告无罪开释（仍留喊冤复核之机）。`,
    };
  }
  const forcedFine = Math.max(base.fineAmount || 48, 60);
  return {
    ...base,
    verdict: "guilty",
    label: `罪成（${tag}）`,
    fineAmount: forcedFine,
    compensation: forcedFine,
    doubtDismissed: false,
    biased: true,
    appealOpen: true,
    summaryNote: `${influence.targetJudge}${tag}：无据罗织，硬判被告罪责成立赔银 ${forcedFine} 灵石（仍留喊冤复核之机）。`,
  };
}

/** 检举法官受贿/受胁黑幕：掀翻偏判、发回重审并留反噬记录 */
export function exposeJudgeInfluence(t: TrialCase, round: number): { trial: TrialCase; exposed: boolean; note: string } {
  if (!t.judgeInfluence || t.judgeInfluence.exposed) {
    return { trial: t, exposed: false, note: "本案暂无可核实的受贿或受胁痕迹。" };
  }
  const inf: JudgeInfluence = { ...t.judgeInfluence, exposed: true };
  const next: TrialCase = {
    ...t,
    status: "hearing",
    phase: "cross_examination",
    biased: false,
    doubtDismissed: false,
    verdict: undefined,
    verdictLabel: undefined,
    verdictNote: undefined,
    judgeInfluence: inf,
    transcript: [...t.transcript],
  };
  const note = `检举成立！${inf.targetJudge}${inf.kind === "bribe" ? "受贿" : "受胁"}痕迹败露，原判撤销、发回当堂重审复核！`;
  pushTranscript(next, [
    { speaker: "堂外风闻", role: "stage", kind: "verdict", text: note },
  ], round);
  return { trial: next, exposed: true, note };
}

/** 秩序发言节拍：每次推进只选 1–2 位最该接话的人依次开口，绝不刷屏 */
export function pickNextSpeakers(
  t: TrialCase,
  ctx: { judgeName: string; advisorName?: string | null; clerkName?: string },
): Array<{ speaker: string; role: TranscriptItem["role"] }> {
  const out: Array<{ speaker: string; role: TranscriptItem["role"] }> = [];
  if (t.phase === "open_court") {
    out.push({ speaker: ctx.judgeName, role: "judge" });
    if (ctx.clerkName) out.push({ speaker: ctx.clerkName, role: "clerk" });
  } else if (t.phase === "plaintiff_statement") {
    out.push({ speaker: t.plaintiff.name, role: "plaintiff" });
    out.push({ speaker: ctx.judgeName, role: "judge" });
  } else if (t.phase === "defendant_plea") {
    out.push({ speaker: t.defendant.name, role: "defendant" });
    out.push({ speaker: ctx.judgeName, role: "judge" });
  } else if (t.phase === "witness_testimony") {
    const nextWit = t.witnesses.find((w) => !w.called) || t.witnesses[0];
    if (nextWit) out.push({ speaker: nextWit.name, role: "witness" });
    out.push({ speaker: ctx.judgeName, role: "judge" });
  } else if (t.phase === "deliberation") {
    out.push({ speaker: ctx.judgeName, role: "judge" });
    if (ctx.advisorName) out.push({ speaker: ctx.advisorName, role: "advisor" });
  } else {
    // cross_examination / 其他：原告与被告依次交锋，只选 2 人
    out.push({ speaker: t.plaintiff.name, role: "plaintiff" });
    out.push({ speaker: t.defendant.name, role: "defendant" });
  }
  return out.slice(0, 2);
}

export interface RaiseHandResult {
  outcome: "escalate" | "hold_inquiry" | "warn" | "eject" | "counter_charge";
  articleId?: string;
  pauseTrial: boolean;
  recordInTranscript: boolean;
  penaltyFine: number;
  ejected: boolean;
  checklistPatch?: Partial<TrialAuditChecklist>;
  speeches: LlmCourtSpeech[];
  note: string;
}

const TREASON_RE = /谋逆|通敌|暗通外藩|反贼|私聚兵甲|大逆|废立|谋反/;
const KEY_CLUE_RE = /伪证|同伙|另有真凶|主谋|时间矛盾|不在场|私印|密信|铜符|账册|血迹|物证|受贿|威胁|偏判|买通/;
const JUNK_RE = /^(哈哈|嘻嘻|嘿嘿|吵吵|闹着玩|好玩|无聊|水字|路过|啦啦|哦哦)/;

/** 旁听席玩家高权重举手进言评估 */
export function evaluateRaiseHand(
  t: TrialCase,
  input: {
    playerName: string;
    statement: string;
    evidenceText?: string;
    judgeName: string;
    warnCount?: number;
  },
): RaiseHandResult {
  const s = clean(input.statement, 400);
  const ev = clean(input.evidenceText, 160);
  const warns = Number(input.warnCount ?? t.galleryWarnCount ?? 0);
  const hasTreason = TREASON_RE.test(s);
  const hasKeyClue = KEY_CLUE_RE.test(s);
  const hasDetail = s.length >= 16 || ev.length >= 4;

  // 1) 触及谋逆/重罪且逻辑充分或有凭据 → 当堂停下追问、改罪名/提格重审
  if (hasTreason && (hasDetail || ev.length >= 4) && (ev.length >= 2 || hasKeyClue)) {
    return {
      outcome: "escalate",
      articleId: "pc_101", // 谋逆罪
      pauseTrial: true,
      recordInTranscript: true,
      penaltyFine: 0,
      ejected: false,
      checklistPatch: { accompliceChecked: true },
      speeches: [
        { speaker: input.judgeName, role: "judge", text: "啪！慢着！既涉「谋逆罪」，本案即刻停审记入堂录，改立重案提格押候复查！" },
      ],
      note: "举手点破谋逆要害：推官停审记档，改立《罪名书·谋逆罪》提格重审。",
    };
  }

  // 2) 恶意诬告重罪却无凭无据 → 按律反坐
  if (hasTreason && !ev && !hasKeyClue) {
    return {
      outcome: "counter_charge",
      articleId: "pc_602", // 诬告反坐
      pauseTrial: false,
      recordInTranscript: true,
      penaltyFine: 30,
      ejected: false,
      speeches: [
        { speaker: input.judgeName, role: "judge", text: "无凭无据竟敢当堂指斥谋逆！依「诬告反坐」罚银三十灵石记档！" },
      ],
      note: "无据妄指重罪，依《罪名书·诬告反坐》罚银 30 灵石。",
    };
  }

  // 3) 逻辑充分、触及要害矛盾 → 高权重停下追问、记入堂录与核案清单
  if ((hasKeyClue && s.length >= 12) || ev.length >= 6) {
    const patch: Partial<TrialAuditChecklist> = {};
    if (/同伙|主谋|另有真凶/.test(s)) patch.accompliceChecked = true;
    if (/伪证|时间矛盾|不在场/.test(s)) patch.testimonyTested = true;
    if (ev.length >= 4) patch.evidenceClosed = false;
    return {
      outcome: "hold_inquiry",
      pauseTrial: true,
      recordInTranscript: true,
      penaltyFine: 0,
      ejected: false,
      checklistPatch: patch,
      speeches: [
        { speaker: input.judgeName, role: "judge", text: "且慢！堂下这句进言戳中要害，书吏记入堂录，押后再查这一节！" },
      ],
      note: "进言切中要害，推官停审追问并记入堂录。",
    };
  }

  // 4) 无据胡闹 → 初犯警告，再犯逐出公堂
  if (JUNK_RE.test(s) || s.length < 10) {
    if (warns >= 1) {
      return {
        outcome: "eject",
        pauseTrial: false,
        recordInTranscript: true,
        penaltyFine: 10,
        ejected: true,
        speeches: [
          { speaker: input.judgeName, role: "judge", text: "再三喧哗咆哮公堂！左右，将此人逐出堂外，罚银十灵石！" },
        ],
        note: "屡劝不听，已被惊堂木逐出公堂并罚银 10 灵石。",
      };
    }
    return {
      outcome: "warn",
      pauseTrial: false,
      recordInTranscript: true,
      penaltyFine: 0,
      ejected: false,
      speeches: [
        { speaker: input.judgeName, role: "judge", text: "啪！旁听席不得胡闹插话，再犯即刻逐出公堂！" },
      ],
      note: "无据插话，遭惊堂木警告一次。",
    };
  }

  return {
    outcome: "warn",
    pauseTrial: false,
    recordInTranscript: true,
    penaltyFine: 0,
    ejected: false,
    speeches: [
      { speaker: input.judgeName, role: "judge", text: "话虽听了，尚未切中实据。且退回旁听席肃静候听。" },
    ],
    note: "进言尚缺实据，推官暂令回席肃静。",
  };
}

/** 将举手进言结果落入案卷状态 */
export function applyRaiseHandToLitigation(
  lit: LitigationState,
  trialId: string,
  input: {
    playerName: string;
    statement: string;
    evidenceText?: string;
    judgeName: string;
    round: number;
  },
): { litigation: LitigationState; result: RaiseHandResult; trial?: TrialCase } {
  const cur = lit.trials.find((x) => x.id === trialId);
  if (!cur) {
    const empty: RaiseHandResult = {
      outcome: "warn", pauseTrial: false, recordInTranscript: false,
      penaltyFine: 0, ejected: false, speeches: [], note: "案卷不存在。",
    };
    return { litigation: lit, result: empty };
  }
  const res = evaluateRaiseHand(cur, input);
  const next: TrialCase = {
    ...cur,
    evidence: [...cur.evidence],
    transcript: [...cur.transcript],
    galleryWarnCount: (cur.galleryWarnCount || 0) + (res.outcome === "warn" ? 1 : 0),
    galleryEjected: cur.galleryEjected || res.ejected,
  };
  if (res.outcome === "escalate") {
    next.escalated = true;
    next.articleId = res.articleId || "pc_101";
    next.status = "hearing";
    if (next.phase === "deliberation" || next.phase === "verdict") next.phase = "cross_examination";
  }
  if (input.evidenceText && res.pauseTrial) {
    next.evidence.push({
      kind: "physical",
      text: clean(input.evidenceText, 160),
      weight: 3,
      side: "defendant",
      source: "举手呈线索",
    });
  }
  if (res.checklistPatch) {
    next.auditChecklist = { ...computeAuditChecklist(next), ...res.checklistPatch };
  }
  if (res.recordInTranscript) {
    pushTranscript(next, [
      {
        speaker: `${input.playerName}（举手进言）`,
        role: "player",
        kind: "cry",
        text: `${clean(input.statement, 400)}${input.evidenceText ? `（呈：${clean(input.evidenceText, 100)}）` : ""}`,
      },
      ...res.speeches.slice(0, 2).map((s) => ({ speaker: s.speaker, role: s.role, kind: "speech" as const, text: s.text })),
    ], input.round);
  }
  return {
    litigation: { ...lit, trials: lit.trials.map((x) => (x.id === trialId ? next : x)) },
    result: res,
    trial: next,
  };
}
