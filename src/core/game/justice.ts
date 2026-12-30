import {readPrison, type Prison} from "./justice-prison";
/**
 * justice.ts —— 立案 / 通缉 / 收押 / 公堂 / 判决 / 服刑 / 赎刑 / 死刑（v1.0）
 *
 * 斯瑞要的自由度底线（钱庄—夜巡—监牢公堂主链）：
 *   「你真的会被带到监狱—公堂位置进行审问，可以 LLM 辩护，但空口大概率无凭。」
 *
 * 这一层只管玩家自己的司法账，记在 extensions.justice：
 *   - 罪名 Severity / 基准刑期 / 基准罚金 / 是否极刑；
 *   - 证据（人证、物证、口供）与辩护词——判词由证据与辩词的分量决定，不是掷一句空话就能翻案；
 *   - 通缉等级与面具豁免（戴面具认脸失败，但熟人认出另算）；
 *   - 服刑（可按日推进，也能谋划越狱）、交罚金赎刑、极刑带复核期。
 *
 * 与既有后果链同源、不另起平行世界：
 *   - 通缉等级映射 transgression.ts 的 enforcementAttention / WorldAttitudeLevel；
 *   - 通缉令挂在 npc-marks.ts 的 WorldMark(kind:"wanted")，由调用方写入；
 *   - 收押生活账仍走 custody.ts（饱食/看守/逃跑），这里只记「刑期与判决」。
 *
 * 纯函数：零 IO、零 LLM、不掷随机数（骰子由调用方传 roll）。
 */

import { normalizeCareer, LEANING_LABEL, type JusticeCareerState, type OfficeView } from "./justice-office";
import { normalizeLitigation, emptyLitigation, type LitigationState } from "./justice-trial";

export const CRIME_KINDS = ["palace_intrusion","palace_affair","palace_tailoring","theft", "burglary", "assault", "defiance", "homicide", "contract", "stalking", "missing", "rumor_panic"] as const;
export type CrimeKind = (typeof CRIME_KINDS)[number];

export type WantedLevel = "clear" | "noticed" | "wanted" | "hunted" | "dead_or_alive";
export type CaseStatus = "wanted" | "custody" | "trial" | "served" | "pardoned" | "executed" | "escaped";
export type EvidenceKind = "witness" | "physical" | "confession" | "paper";
export type Verdict = "acquitted" | "guilty" | "reduced" | "death";

export interface Evidence {
  kind: EvidenceKind;
  text: string;
  /** 指向可信度：目击者、物证、口供各有权重 */
  weight: number;
  /** 人证对应的真人证人姓名（挂了真实角色卡；证人死了证词即撤） */
  witnessName?: string;
  /** 是否为证人生前已签押笔录：死后转为书证留存，不再算活人出庭 */
  documentaryRecord?: boolean;
  /** 消息源头标签，用于同源转述去重 */
  sourceOrigin?: string;
  /** 证人是否已故（配合 documentaryRecord 追溯） */
  witnessDeceased?: boolean;
}

export interface JusticeCase {
  id: string;
  crime: CrimeKind;
  label: string;
  /** 1 轻 / 2 重 / 3 极重 */
  severity: 1 | 2 | 3;
  since: number;
  status: CaseStatus;
  evidence: Evidence[];
  defense: string[];
  /** 判定的刑期（日）与罚金（灵石）；0 表示无 */
  sentenceDays: number;
  daysServed: number;
  fine: number;
  bail: number;
  /** 官府/苦主为缉拿此人挂出的悬红赏格（灵石）；人未被收押时才在悬赏墙上生效 */
  bounty: number;
  /** 免于通缉需交的销案赎金（罚金 ×3） */
  clearCost: number;
  verdict?: Verdict;
  verdictNote?: string;
  /** 喊冤与申冤问话中核实出的疑点，折算为额外辩护分（0–6） */
  defenseBonus?: number;
  /** 极刑复核期到哪一轮；过了复核期才执行 */
  maskedAtCrime?: boolean;
  /** 戴面具作案未坐实身份时的神秘名号（如「蒙面夜贼」「采花大盗」） */
  suspectAlias?: string;
  /** 是否已坐实就是玩家本人；未坐实（false）前不计入玩家本人通缉等级（老档默认 true） */
  identityConfirmed?: boolean;
  reviewUntil?: number;
  note?: string;
}

export interface JusticeState {
  /** 人物卡暗行。随案卷跨章，换日重置已尝试名单。 */
  shadow?: {
    revision: number; day: number; attempted: string[];
    scout?: {session: string; target: string; place: string; round: number};
  };
  prison?: Prison;
  version: 1;
  cases: JusticeCase[];
  /** 非玩家进行的官职与升迁表（真人角色卡在任、自动升迁补位） */
  career?: JusticeCareerState;
  /** 古代诉讼卷宗：每日真人发案堂期、玩家告状/申诉问话簿、古礼庭审记录与旁听日志 */
  litigation?: LitigationState;
  /** 当前通缉等级（0–4） */
  wanted: WantedLevel;
  /** 执法关注度 0–100，映射 transgression.enforcementAttention */
  attention: number;
  /** 是否戴着面具（认脸检定失败，熟人认出另算） */
  masked: boolean;
  /** 悬赏墙赏格（灵石），由通缉等级与罪名派生 */
  bounty: number;
  lastNote?: string;
}

export interface CrimeDef {
  label: string;
  severity: 1 | 2 | 3;
  baseDays: number;
  baseFine: number;
  baseBounty: number;
  capital: boolean;
}

export const CRIME_DEFS: Record<CrimeKind, CrimeDef> = {
  palace_intrusion: { label:"擅闯禁宫（死罪）",severity:3,baseDays:30,baseFine:300,baseBounty:160,capital:true },
  palace_affair: { label:"宫闱私通（死罪）",severity:3,baseDays:30,baseFine:300,baseBounty:160,capital:true },
  palace_tailoring: { label:"私制/私售宫服（重罪）",severity:3,baseDays:30,baseFine:300,baseBounty:160,capital:true },
  theft: { label: "盗窃", severity: 1, baseDays: 2, baseFine: 24, baseBounty: 18, capital: false },
  burglary: { label: "擅入屋舍", severity: 2, baseDays: 6, baseFine: 90, baseBounty: 45, capital: false },
  assault: { label: "斗殴伤人", severity: 2, baseDays: 5, baseFine: 60, baseBounty: 32, capital: false },
  defiance: { label: "拒捕抗官", severity: 2, baseDays: 4, baseFine: 48, baseBounty: 26, capital: false },
  contract: { label: "契约违约", severity: 1, baseDays: 1, baseFine: 18, baseBounty: 8, capital: false },
  homicide: { label: "杀人", severity: 3, baseDays: 30, baseFine: 300, baseBounty: 160, capital: true },
  stalking: { label: "夜闯侵扰", severity: 2, baseDays: 5, baseFine: 72, baseBounty: 55, capital: false },
  missing: { label: "失踪寻人", severity: 1, baseDays: 0, baseFine: 0, baseBounty: 20, capital: false },
  rumor_panic: { label: "妖言惑众", severity: 1, baseDays: 2, baseFine: 36, baseBounty: 18, capital: false },
};

export const WANTED_LABEL: Record<WantedLevel, string> = {
  clear: "无事",
  noticed: "被留意",
  wanted: "通缉",
  hunted: "重赏缉拿",
  dead_or_alive: "生死不论",
};

export const EVIDENCE_LABEL: Record<EvidenceKind, string> = {
  witness: "人证",
  physical: "物证",
  confession: "口供",
  paper: "文书",
};

export const VERDICT_LABEL: Record<Verdict, string> = {
  acquitted: "无罪开释",
  guilty: "罪成",
  reduced: "从轻发落",
  death: "死刑",
};

const WANTED_ORDER: WantedLevel[] = ["clear", "noticed", "wanted", "hunted", "dead_or_alive"];
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));
const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function emptyJusticeState(): JusticeState {
  return { version: 1, cases: [], wanted: "clear", attention: 0, masked: false, bounty: 0, litigation: emptyLitigation() };
}

const EVIDENCE_KINDS: EvidenceKind[] = ["witness", "physical", "confession", "paper"];
const STATUSES: CaseStatus[] = ["wanted", "custody", "trial", "served", "pardoned", "executed", "escaped"];
const VERDICTS: Verdict[] = ["acquitted", "guilty", "reduced", "death"];

export function normalizeJustice(raw: unknown): JusticeState {
  const base = emptyJusticeState();
  if (!raw || typeof raw !== "object") return base;
  const o = raw as Record<string, any>;
  let inferredAnonymous = false;
  const cases: JusticeCase[] = Array.isArray(o.cases)
    ? o.cases.slice(0, 24).map((c: any, i: number) => {
        const crime: CrimeKind = CRIME_KINDS.includes(c?.crime) ? c.crime : "theft";
        const def = CRIME_DEFS[crime];
        const evidence: Evidence[] = Array.isArray(c?.evidence)
          ? c.evidence
              .slice(0, 24)
              .filter((e: any) => e && typeof e === "object" && text(e.text, 160))
              .map((e: any) => ({
                kind: EVIDENCE_KINDS.includes(e.kind) ? e.kind : "witness",
                text: text(e.text, 160),
                weight: clamp(Number(e.weight) || 1, 0, 5),
                ...(e.witnessName && text(e.witnessName, 24) ? { witnessName: text(e.witnessName, 24) } : {}),
                ...(e.documentaryRecord ? { documentaryRecord: true } : {}),
                ...(e.sourceOrigin && text(e.sourceOrigin, 40) ? { sourceOrigin: text(e.sourceOrigin, 40) } : {}),
                ...(e.witnessDeceased ? { witnessDeceased: true } : {}),
              }))
          : [];
        const evWeight = evidence.reduce((sum: number, e: Evidence) => sum + e.weight, 0);
        // 当前戴着面具不代表案发时也蒙面。已明确指认的旧案保留原判。
        const maskedAtCrime = Boolean(c?.maskedAtCrime);
        const confirmed = typeof c?.identityConfirmed === "boolean" ? c.identityConfirmed : !maskedAtCrime;
        const alias = text(c?.suspectAlias, 24) || (!confirmed ? "蒙面人" : "");
        if (!confirmed && typeof c?.identityConfirmed !== "boolean") inferredAnonymous = true;
        return {
          maskedAtCrime,
          ...(alias ? { suspectAlias: alias } : {}),
          identityConfirmed: confirmed,
          id: text(c?.id, 40) || `case_${i + 1}`,
          crime,
          label: text(c?.label, 40) || def.label,
          severity: ([1, 2, 3] as const).includes(c?.severity) ? c.severity : def.severity,
          since: clamp(Number(c?.since) || 0, 0, 99999),
          status: STATUSES.includes(c?.status) ? c.status : "wanted",
          evidence,
          defense: Array.isArray(c?.defense)
            ? c.defense.slice(0, 12).map((d: any) => text(d, 400)).filter(Boolean)
            : [],
          sentenceDays: clamp(Number(c?.sentenceDays) || 0, 0, 365),
          daysServed: clamp(Number(c?.daysServed) || 0, 0, 365),
          fine: clamp(Number(c?.fine) || 0, 0, 99999),
          bail: clamp(Number(c?.bail) || 0, 0, 99999),
          bounty: clamp(Number(c?.bounty) || bountyOf(crime, evWeight), 0, 99999),
          clearCost: clamp(Number(c?.clearCost) || 0, 0, 99999),
          ...(VERDICTS.includes(c?.verdict) ? { verdict: c.verdict } : {}),
          ...(c?.verdictNote ? { verdictNote: text(c.verdictNote, 300) } : {}),
          defenseBonus: clamp(Number(c?.defenseBonus) || 0, 0, 6),
          ...(Number.isFinite(Number(c?.reviewUntil)) ? { reviewUntil: clamp(Number(c.reviewUntil), 0, 99999) } : {}),
          ...(c?.note ? { note: text(c.note, 200) } : {}),
        };
      })
    : [];
  const wanted: WantedLevel = WANTED_ORDER.includes(o.wanted) ? o.wanted : "clear";
  const state: JusticeState = {
    version: 1,
    ...(o.shadow && Number.isSafeInteger(o.shadow.revision) && o.shadow.revision >= 0 ? {
      shadow: {
        revision: o.shadow.revision,
        day: Number.isSafeInteger(o.shadow.day) ? o.shadow.day : 0,
        ...(o.shadow.scout && ["session","target","place"].every(k =>
          typeof o.shadow.scout[k] === "string" && o.shadow.scout[k].trim() && o.shadow.scout[k].length <= 180)
          && Number.isSafeInteger(o.shadow.scout.round) && o.shadow.scout.round >= 0 ? {
          scout: {session:o.shadow.scout.session, target:o.shadow.scout.target,
            place:o.shadow.scout.place, round:o.shadow.scout.round},
        } : {}),
        attempted: Array.isArray(o.shadow.attempted)
          ? o.shadow.attempted.filter((n: unknown) => typeof n === "string" && n.length > 0)
          : [],
      },
    } : {}),
    ...(o.career && typeof o.career === "object" ? { career: normalizeCareer(o.career) } : {}),
    litigation: normalizeLitigation(o.litigation),
    prison: readPrison(o.prison),
    cases,
    wanted,
    attention: clamp(Number(o.attention) || 0, 0, 100),
    masked: Boolean(o.masked),
    bounty: clamp(Number(o.bounty) || 0, 0, 99999),
    ...(o.lastNote ? { lastNote: text(o.lastNote, 240) } : {}),
  };
  return inferredAnonymous ? deriveWanted(state, 0) : state;
}

/** 罚金/刑期/赎金随罪名与证据分量浮动 */
export function sentenceOf(crime: CrimeKind, evidenceWeight: number): {
  days: number;
  fine: number;
  clearCost: number;
  bail: number;
} {
  const def = CRIME_DEFS[crime];
  const w = clamp(evidenceWeight, 0, 12);
  const days = def.capital ? 30 : clamp(def.baseDays + Math.floor(w / 3), 1, 60);
  const fine = clamp(def.baseFine + w * 6, 8, 9999);
  return {
    days,
    fine,
    clearCost: fine * 3,
    bail: Math.round(fine * 1.5),
  };
}

export function evidenceWeight(c: JusticeCase): number {
  return c.evidence.reduce((s, e) => s + e.weight, 0);
}

export function activeCases(s: JusticeState): JusticeCase[] {
  return s.cases.filter((c) => ["wanted", "custody", "trial"].includes(c.status));
}

export function currentCase(s: JusticeState): JusticeCase | undefined {
  return activeCases(s).slice(-1)[0];
}

/** 立案：同一罪名且仍在通缉/在押时叠加证据，不重复开案 */
export function openCase(
  s: JusticeState,
  input: {
    crime: CrimeKind;
    round: number;
    evidence?: Evidence[];
    note?: string;
    masked?: boolean;
    location?: string;
    suspectAlias?: string;
    identityConfirmed?: boolean;
  },
): { state: JusticeState; case: JusticeCase; opened: boolean } {
  const def = CRIME_DEFS[input.crime] || CRIME_DEFS.theft;
  const location = text(input.location, 30);
  const isMasked = Boolean(input.masked ?? s.masked);
  const confirmed = typeof input.identityConfirmed === "boolean" ? input.identityConfirmed : !isMasked;
  const alias = text(input.suspectAlias, 24) || (!confirmed ? "蒙面人" : "");
  const label = input.crime === "burglary" && location ? "擅闯 · " + location : !confirmed && alias ? `${alias} · ${def.label}` : def.label;
  // 未坐实的蒙面案按 alias 与 confirmed 区分，避免把玩家真名案和蒙面无名案错误合并
  const existing = activeCases(s).find(
    (c) => c.crime === input.crime && (c.identityConfirmed !== false) === confirmed && (!alias || c.suspectAlias === alias || confirmed),
  );
  const incoming = (input.evidence || []).filter((e) => e && text(e.text, 160)).map((e) => ({
    kind: e.kind,
    text: text(e.text, 160),
    weight: clamp(e.weight, 0, 5),
    ...(e.witnessName && text(e.witnessName, 24) ? { witnessName: text(e.witnessName, 24) } : {}),
    ...(e.documentaryRecord ? { documentaryRecord: true } : {}),
    ...(e.sourceOrigin && text(e.sourceOrigin, 40) ? { sourceOrigin: text(e.sourceOrigin, 40) } : {}),
    ...(e.witnessDeceased ? { witnessDeceased: true } : {}),
  }));
  if (existing) {
    const merged: JusticeCase = {
      ...existing,
      ...(input.crime==="burglary"&&existing.label!==label ? {label:def.label} : {}),
      evidence: [...existing.evidence, ...incoming].slice(0, 24),
      severity: Math.max(existing.severity, def.severity) as 1 | 2 | 3,
      note: input.note ? text(input.note, 200) : existing.note,
      ...(alias && !existing.suspectAlias ? { suspectAlias: alias } : {}),
    };
    const term = sentenceOf(merged.crime, evidenceWeight(merged));
    merged.sentenceDays = term.days;
    merged.fine = term.fine;
    merged.clearCost = term.clearCost;
    merged.bail = term.bail;
    merged.bounty = bountyOf(merged.crime, evidenceWeight(merged));
    const cases = s.cases.map((c) => (c.id === existing.id ? merged : c));
    const state = deriveWanted({ ...s, cases }, input.round, input.masked);
    return { state, case: merged, opened: false };
  }
  const id = `j_${input.round}_${s.cases.length + 1}`;
  const term = sentenceOf(input.crime, incoming.reduce((a, e) => a + e.weight, 0));
  const fresh: JusticeCase = {
    maskedAtCrime: isMasked,
    ...(alias ? { suspectAlias: alias } : {}),
    identityConfirmed: confirmed,
    id,
    crime: input.crime,
    label,
    severity: def.severity,
    since: clamp(Number(input.round) || 0, 0, 99999),
    status: "wanted",
    evidence: incoming.slice(0, 24),
    defense: [],
    sentenceDays: term.days,
    fine: term.fine,
    clearCost: term.clearCost,
    bail: term.bail,
    bounty: bountyOf(input.crime, incoming.reduce((a, e) => a + e.weight, 0)),
    daysServed: 0,
    ...(input.note ? { note: text(input.note, 200) } : {}),
  };
  const state = deriveWanted({ ...s, cases: [...s.cases, fresh].slice(-24) }, input.round, input.masked);
  return { state, case: fresh, opened: true };
}

/** 悬红赏格：官府/苦主真金白银挂在榜上的缉拿赏钱，随罪名与证据分量走，区别于罚金与销案赎金 */
export function bountyOf(crime: CrimeKind, weight: number): number {
  const def = CRIME_DEFS[crime] || CRIME_DEFS.theft;
  return clamp(def.baseBounty + clamp(weight, 0, 12) * 7, 5, 9999);
}

export function caseBounty(c: JusticeCase): number {
  return c.bounty > 0 ? c.bounty : bountyOf(c.crime, evidenceWeight(c));
}

/** 证据只能指向对应名号，不能凭“蒙面”二字牵连其他案件。 */
export function unmaskCases(
  s: JusticeState,
  alias: string,
  proofText: string,
  round: number,
): { state: JusticeState; unmaskedCount: number } {
  const targetAlias = text(alias, 24);
  let unmaskedCount = 0;
  const cases = s.cases.map((c) => {
    if (c.identityConfirmed !== false || !["wanted", "escaped", "trial"].includes(c.status)) return c;
    if (!targetAlias || c.suspectAlias !== targetAlias) return c;
    unmaskedCount += 1;
    const ev: Evidence = { kind: "physical", text: text(proofText || "面具当场扯落，旧案并案查实", 160), weight: 3 };
    const evidence = [...c.evidence, ev].slice(0, 24);
    const term = sentenceOf(c.crime, evidenceWeight({ ...c, evidence }));
    const label = c.label.replace(/^[^·]+·\s*/, "") || CRIME_DEFS[c.crime].label;
    return {
      ...c,
      identityConfirmed: true,
      label: c.suspectAlias ? `${label}（已坐实：原称${c.suspectAlias}）` : label,
      evidence,
      fine: term.fine,
      clearCost: term.clearCost,
      bail: term.bail,
      bounty: bountyOf(c.crime, evidenceWeight({ ...c, evidence })),
    };
  });
  if (!unmaskedCount) return { state: s, unmaskedCount: 0 };
  const next = deriveWanted({ ...s, cases, lastNote: `身份败露，此前 ${unmaskedCount} 桩蒙面旧案并案坐实！` }, round, false);
  return { state: next, unmaskedCount };
}

/** 在悬赏墙上还没被收押的案子（含未坐实身份的蒙面无名案） */
function huntedCases(s: JusticeState): JusticeCase[] {
  return s.cases.filter((c) => c.status === "wanted" || c.status === "escaped");
}

/** 仅把已坐实为玩家本人的案子计入本人通缉等级（未露脸的蒙面案只挂神秘名号） */
function confirmedHuntedCases(s: JusticeState): JusticeCase[] {
  return huntedCases(s).filter((c) => c.identityConfirmed !== false);
}

/** 加证据（目击者告发、查获赃物、搜出工具） */
export function addEvidence(
  s: JusticeState,
  caseId: string,
  ev: Evidence,
  round: number,
): JusticeState {
  if (!ev || !text(ev.text, 160)) return s;
  const cases = s.cases.map((c) => {
    if (c.id !== caseId) return c;
    const evidence = [...c.evidence, {
      ...ev,
      text: text(ev.text, 160),
      weight: clamp(ev.weight, 0, 5),
      ...(ev.witnessName && text(ev.witnessName, 24) ? { witnessName: text(ev.witnessName, 24) } : {}),
    }].slice(0, 24);
    const term = sentenceOf(c.crime, evidenceWeight({ ...c, evidence }));
    return { ...c, evidence, fine: term.fine, clearCost: term.clearCost, bail: term.bail, bounty: bountyOf(c.crime, evidenceWeight({ ...c, evidence })) };
  });
  return deriveWanted({ ...s, cases }, round);
}

/** 记一条辩护词 */
export function addDefense(s: JusticeState, caseId: string, words: string): JusticeState {
  const line = text(words, 400);
  if (!line) return s;
  return {
    ...s,
    cases: s.cases.map((c) =>
      c.id === caseId ? { ...c, defense: [...c.defense, line].slice(-12) } : c,
    ),
  };
}

/** 收押 / 带去公堂 */
export function setCaseStatus(s: JusticeState, caseId: string, status: CaseStatus, round: number): JusticeState {
  if (!STATUSES.includes(status)) return s;
  const cases = s.cases.map((c) => (c.id === caseId ? { ...c, status } : c));
  return deriveWanted({ ...s, cases }, round);
}

export interface JudgeInput {
  /** 辩护分 0–10：由 LLM 辩词或玩家举证折算，空口≈0 */
  defenseScore?: number;
  /** 玩家能拿出的反证条数 */
  counterEvidence?: number;
  /** 0–99 的骰子，供翻案/减刑检定 */
  roll?: number;
  round: number;
}

export interface JudgeInfluenceLite {
  kind: "bribe" | "threat";
  side: "plaintiff" | "defendant";
  accepted: boolean;
  exposed?: boolean;
  biasNote?: string;
}

/**
 * 公堂判决：证据分量 vs 辩护分量。
 * 空口无凭 → 罪成（极刑罪进入复核期，不是当场砍头）；
 * 有实证或辩词扎实 → 从轻；证据不足且辩护有力 → 无罪开释；
 * 若主审已受贿或受胁屈服，真实触发偏判（仍保留喊冤复核翻案口子）。
 */
export function judgeCase(
  s: JusticeState,
  caseId: string,
  input: JudgeInput,
  bench?: { judgeName?: string; leaning?: string; influence?: JudgeInfluenceLite },
): { state: JusticeState; verdict: Verdict; note: string; biased?: boolean } {
  const c = s.cases.find((x) => x.id === caseId);
  if (!c) return { state: s, verdict: "acquitted", note: "案卷不存在" };
  const leaning = bench?.leaning && ["strict", "lenient", "greedy", "evidence"].includes(bench.leaning) ? bench.leaning : undefined;
  const prosRaw = evidenceWeight(c);
  const pros = leaning === "evidence" && c.evidence.length > 0 && c.evidence.every((e) => e.kind === "witness") ? Math.max(0, prosRaw - 1) : prosRaw;
  const shift = leaning === "strict" ? 2 : leaning === "lenient" ? -2 : 0;
  const counterW = leaning === "greedy" ? 4 : 3;
  const defScore = clamp((Number(input.defenseScore) || 0) + clamp(c.defenseBonus || 0, 0, 6), 0, 12);
  const counter = clamp(Number(input.counterEvidence) || 0, 0, 6);
  const roll = clamp(Number(input.roll ?? 50), 0, 99);
  const def = Math.min(defScore, counter ? 5 : 1) * 2 + counter * counterW + (counter ? 1 : 0);

  let verdict: Verdict;
  let note: string;
  let status: CaseStatus;
  let sentenceDays = c.sentenceDays;
  let fine = c.fine;
  let reviewUntil: number | undefined;
  let biased = false;

  if (bench?.influence?.accepted && !bench.influence.exposed) {
    biased = true;
    const tag = bench.influence.kind === "bribe" ? "暗受重贿·偏判" : "受胁屈从·偏判";
    if (bench.influence.side === "defendant") {
      verdict = "acquitted";
      status = "pardoned";
      sentenceDays = 0;
      fine = 0;
      note = `主审${tag}：曲解旧证，当堂偏判开释。（留有痕迹，可喊冤复核）`;
    } else {
      verdict = CRIME_DEFS[c.crime].capital ? "death" : "guilty";
      status = verdict === "death" ? "trial" : "custody";
      sentenceDays = Math.max(c.sentenceDays || 3, CRIME_DEFS[c.crime].baseDays || 3);
      fine = Math.max(c.fine || 30, Math.round((CRIME_DEFS[c.crime].baseFine || 30) * 1.4));
      if (verdict === "death") reviewUntil = clamp(Number(input.round) || 0, 0, 99999) + 3;
      note = `主审${tag}：强按口袋罪由，硬判${verdict === "death" ? "死刑待复核" : `服刑 ${sentenceDays} 日、罚 ${fine} 灵石`}。（留有痕迹，可喊冤复核）`;
    }
  } else if (pros === 0) {
    verdict = "acquitted";
    status = "pardoned";
    note = "堂上无一份人证物证，疑罪从无，当堂开释。";
  } else if (counter > 0 && def > pros + 6 + shift && roll >= 35) {
    verdict = "acquitted";
    status = "pardoned";
    note = "辩词与实证相抵，疑点未能坐实，当堂开释。";
  } else if (def > pros + 2 + shift && roll >= 20) {
    verdict = "reduced";
    status = "custody";
    const ratio = leaning === "lenient" ? 0.5 : leaning === "strict" ? 0.7 : 0.6;
    sentenceDays = Math.max(1, Math.round(c.sentenceDays * ratio));
    fine = Math.max(8, Math.round(c.fine * ratio));
    note = "罪证虽在，情节有可原，从轻发落：服刑 " + sentenceDays + " 日，罚 " + fine + " 灵石。";
  } else if (CRIME_DEFS[c.crime].capital && pros >= 4) {
    verdict = "death";
    status = "trial";
    reviewUntil = clamp(Number(input.round) || 0, 0, 99999) + 3;
    note = "罪证确凿，判死刑；依律有三日复核，复核期内尚可翻案或上下打点。";
  } else {
    verdict = "guilty";
    status = "custody";
    const fineFactor = leaning === "strict" ? 1.15 : leaning === "greedy" ? 1.25 : leaning === "lenient" ? 0.9 : 1;
    fine = Math.max(8, Math.round(c.fine * fineFactor));
    note = "空口无凭，罪成：服刑 " + sentenceDays + " 日，罚 " + fine + " 灵石。";
  }
  if (bench?.judgeName) {
    const lLabel = leaning ? LEANING_LABEL[leaning as keyof typeof LEANING_LABEL].label : "";
    note += `（主审推官${bench.judgeName}${lLabel ? `·${lLabel}` : ""}堂断）`;
  }

  const cases = s.cases.map((x) =>
    x.id === caseId
      ? {
          ...x,
          status,
          verdict,
          verdictNote: note,
          sentenceDays,
          fine,
          clearCost: fine * 3,
          ...(reviewUntil !== undefined ? { reviewUntil } : {}),
        }
      : x,
  );
  return {
    state: deriveWanted({ ...s, cases, lastNote: note }, input.round),
    verdict,
    note,
    ...(biased ? { biased: true } : {}),
  };
}

/** 交罚金赎刑 / 交钱销案 */
export function payFine(s: JusticeState, caseId: string, amount: number, round: number): {
  state: JusticeState;
  paid: number;
  done: boolean;
} {
  const c = s.cases.find((x) => x.id === caseId);
  if (!c || ["served", "pardoned", "executed", "escaped"].includes(c.status)) {
    return { state: s, paid: 0, done: false };
  }
  const need = ["wanted", "trial"].includes(c.status) ? c.clearCost : c.fine;
  const paid = clamp(Math.floor(Number(amount) || 0), 0, need);
  if (paid < need) {
    return { state: { ...s, lastNote: `还差 ${need - paid} 灵石，案子未了。` }, paid, done: false };
  }
  const cases = s.cases.map((x) =>
    x.id === caseId
      ? { ...x, status: "pardoned" as CaseStatus, verdict: "reduced" as Verdict, verdictNote: "缴清罚金，案子销了。" }
      : x,
  );
  return {
    state: deriveWanted({ ...s, cases, lastNote: "缴清罚金，通缉令当场撕下，案子销了。" }, round),
    paid: need,
    done: true,
  };
}

/** 服刑一日；刑满释放 */
export function serveDay(s: JusticeState, caseId: string, round: number): {
  state: JusticeState;
  released: boolean;
} {
  const c = s.cases.find((x) => x.id === caseId);
  if (!c || c.status !== "custody") return { state: s, released: false };
  const daysServed = c.daysServed + 1;
  const done = daysServed >= c.sentenceDays;
  const cases = s.cases.map((x) =>
    x.id === caseId
      ? {
          ...x,
          daysServed,
          status: (done ? "served" : "custody") as CaseStatus,
          ...(done ? { verdictNote: "刑满释放。" } : {}),
        }
      : x,
  );
  return {
    state: deriveWanted({ ...s, cases, lastNote: done ? "刑满，放你出监。" : `服刑第 ${daysServed} 日。` }, round),
    released: done,
  };
}

/** 复核期执行死刑（只在复核期过后调用） */
export function executeSentence(s: JusticeState, caseId: string, round: number): JusticeState {
  const cases = s.cases.map((c) =>
    c.id === caseId && c.verdict === "death" && c.reviewUntil !== undefined && round >= c.reviewUntil
      ? { ...c, status: "executed" as CaseStatus, verdictNote: "复核期过，死刑执行。" }
      : c,
  );
  return deriveWanted({ ...s, cases, lastNote: "复核期过，死刑执行。" }, round);
}

/** 越狱：成功转入 escaped，失败加刑 */
export function jailbreak(s: JusticeState, caseId: string, roll: number, guards: number, round: number): {
  state: JusticeState;
  escaped: boolean;
} {
  const c = s.cases.find((x) => x.id === caseId);
  if (!c || !["custody", "trial"].includes(c.status)) return { state: s, escaped: false };
  const dc = clamp(8 + guards * 3 + (c.severity - 1) * 3, 8, 30);
  const ok = clamp(Number(roll) || 0, 0, 99) >= dc;
  if (!ok) {
    const cases = s.cases.map((x) =>
      x.id === caseId
        ? { ...x, sentenceDays: x.sentenceDays + 3, note: "越狱失手，加刑三日。" }
        : x,
    );
    return { state: { ...s, cases, lastNote: "越狱未成，被押回牢里，另加三日。" }, escaped: false };
  }
  const raised = Math.round(caseBounty(c) * 1.4);
  const cases = s.cases.map((x) =>
    x.id === caseId ? { ...x, status: "escaped" as CaseStatus, bounty: raised, note: "趁夜脱身，通缉加赏。" } : x,
  );
  return { state: deriveWanted({ ...s, cases, lastNote: `你翻出牢墙，夜色里没了影踪；卫所加赏至 ${raised} 灵石缉拿你。` }, round), escaped: true };
}

/** 戴/摘面具：认脸检定失败，但熟人认出另算 */
export function setMask(s: JusticeState, masked: boolean, round = 0): JusticeState {
  const next = { ...s, masked: Boolean(masked), lastNote: masked ? "面具覆上，巡夜凭脸认不出你。" : "你摘下面具。" };
  return deriveWanted(next, round);
}

/** 从案件账派生通缉等级、关注度与赏格（未坐实的蒙面案不直接通缉玩家真名） */
export function deriveWanted(s: JusticeState, round: number, maskedOverride?: boolean): JusticeState {
  const hunted = confirmedHuntedCases(s);
  const allHunted = huntedCases(s);
  const active = activeCases(s).filter((c) => c.identityConfirmed !== false);
  const masked = maskedOverride ?? s.masked;
  const maxSeverity = hunted.reduce((m, c) => Math.max(m, c.severity), 0);
  const evidence = hunted.reduce((m, c) => Math.max(m, evidenceWeight(c)), 0);
  const attention = hunted.length
    ? clamp(maxSeverity * 18 + evidence * 4 + (masked ? -8 : 6), 15, 100)
    : active.length
      ? clamp(s.attention * 0.5, 0, 30)
      : allHunted.length
        ? clamp(Math.max(s.attention, 10), 0, 18)
        : clamp(s.attention * 0.5, 0, 40);
  let wanted: WantedLevel = "clear";
  if (hunted.length) {
    if (maxSeverity >= 3 && evidence >= 4) wanted = "dead_or_alive";
    else if (maxSeverity >= 2 || evidence >= 4) wanted = "hunted";
    else wanted = "wanted";
    if (masked && evidence <= 3) wanted = "noticed";
  } else if (!active.length && attention >= 20) {
    wanted = "noticed";
  }
  const bounty = allHunted.reduce((sum, c) => sum + caseBounty(c), 0);
  void round;
  return { ...s, wanted, attention, bounty };
}

/** 堂上具名证人（证人死了证据即被移除，故此处只含仍在作证的人证） */
export function caseWitnesses(c: JusticeCase): Array<{ name: string; text: string; weight: number }> {
  const out: Array<{ name: string; text: string; weight: number }> = [];
  const seen = new Set<string>();
  for (const e of c.evidence) {
    if (e.kind !== "witness" || !e.witnessName || seen.has(e.witnessName)) continue;
    seen.add(e.witnessName);
    out.push({ name: e.witnessName, text: e.text, weight: e.weight });
  }
  return out;
}

/**
 * 证人若死，人证即无：把已身故证人的人证证据从在审案件里彻底撤下，
 * 并按剩余证据重算罚金、销案费、刑期（未判决时）与赏格——灭口、病故、处决都会让控方变薄。
 */
export function removeDeadWitnesses(
  s: JusticeState,
  deadNames: Iterable<string>,
  round: number,
): { state: JusticeState; fallen: string[]; preservedPapers: string[] } {
  const dead = new Set(Array.from(deadNames || []).map((n) => String(n).trim()).filter(Boolean));
  if (!dead.size) return { state: s, fallen: [], preservedPapers: [] };
  const fallen: string[] = [];
  const preservedPapers: string[] = [];
  const cases = s.cases.map((c) => {
    if (!["wanted", "custody", "trial", "escaped"].includes(c.status)) return c;
    const lost = c.evidence.filter((e) => e.kind === "witness" && e.witnessName && dead.has(e.witnessName));
    if (!lost.length) return c;
    for (const e of lost) {
      if (!e.witnessName) continue;
      if (e.documentaryRecord) {
        if (!preservedPapers.includes(e.witnessName)) preservedPapers.push(e.witnessName);
      } else {
        if (!fallen.includes(e.witnessName)) fallen.push(e.witnessName);
      }
    }
    const evidence = c.evidence.flatMap((e): Evidence[] => {
      if (!(e.kind === "witness" && e.witnessName && dead.has(e.witnessName))) return [e];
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
    const term = sentenceOf(c.crime, evidenceWeight({ ...c, evidence }));
    return {
      ...c,
      evidence,
      fine: term.fine,
      clearCost: term.clearCost,
      bail: term.bail,
      sentenceDays: c.verdict ? c.sentenceDays : term.days,
      bounty: bountyOf(c.crime, evidenceWeight({ ...c, evidence })),
    };
  });
  if (!fallen.length && !preservedPapers.length) return { state: s, fallen: [], preservedPapers: [] };
  const next = deriveWanted({ ...s, cases }, round);
  const leftW = cases.filter((c) => ["wanted", "custody", "trial", "escaped"].includes(c.status)).reduce((m, c) => Math.max(m, evidenceWeight(c)), 0);
  const parts: string[] = [];
  if (fallen.length) parts.push(`证人「${fallen.join("」、「")}」已身故，堂上人证撤去，证词不再作数`);
  if (preservedPapers.length) parts.push(`「${preservedPapers.join("」、「")}」生前签押笔录转为书证留存（分量折减，不可再出庭答话）`);
  next.lastNote = `${parts.join("；")}；控方证据分量降至 ${leftW}，赏格调整为 ${next.bounty} 灵石。`;
  return { state: next, fallen, preservedPapers };
}

/** 给还没有具名的目击人证补上一位在世真人证人（返回是否补上了） */
export function assignWitnessNames(
  s: JusticeState,
  pick: (usedNames: Set<string>) => string | null,
): { state: JusticeState; changed: boolean } {
  let changed = false;
  const cases = s.cases.map((c) => {
    if (!["wanted", "custody", "trial", "escaped"].includes(c.status)) return c;
    if (!c.evidence.some((e) => e.kind === "witness" && !e.witnessName)) return c;
    const used = new Set(c.evidence.map((e) => e.witnessName).filter((n): n is string => Boolean(n)));
    const evidence = c.evidence.map((e) => {
      if (e.kind !== "witness" || e.witnessName) return e;
      const name = pick(used);
      if (!name) return e;
      used.add(name);
      changed = true;
      return { ...e, witnessName: text(name, 24) };
    });
    return { ...c, evidence };
  });
  return { state: changed ? deriveWanted({ ...s, cases }, 0) : s, changed };
}

/** 一屏视图数据：给巡守卫所的值房/监牢/公堂三处用 */
export function justiceView(
  s: JusticeState,
  round: number,
  opts?: { caseId?: string; witnessInfo?: Record<string, { avatarUrl?: string; role?: string }>; office?: OfficeView },
) {
  const active = activeCases(s);
  const focusId = opts?.caseId;
  const c = (focusId ? active.find((x) => x.id === focusId) : undefined) || currentCase(s);
  const deathUnderReview = c?.verdict === "death" && c.reviewUntil !== undefined && round < c.reviewUntil;
  const info = opts?.witnessInfo || {};
  // 收押会撤掉本案悬赏。顶栏与监牢用同一本牢簿，另案的通缉提示仍优先。
  const detained = active.filter(x => x.status === "custody" || x.status === "trial");
  const heldLabel = detained.some(x => !x.verdict) ? "在押候审" : "在押";
  return {
    wanted: s.wanted,
    wantedLabel: s.wanted === "clear" && detained.length ? heldLabel : WANTED_LABEL[s.wanted],
    attention: s.attention,
    bounty: s.bounty,
    masked: s.masked,
    activeCount: active.length,
    case: c || null,
    pros: c ? evidenceWeight(c) : 0,
    needFine: c ? (["wanted", "trial"].includes(c.status) ? c.clearCost : c.fine) : 0,
    daysLeft: c && c.status === "custody" ? Math.max(0, c.sentenceDays - c.daysServed) : 0,
    deathUnderReview,
    reviewLeft: deathUnderReview ? (c!.reviewUntil! - round) : 0,
    note: s.lastNote || "",
    office: opts?.office || null,
    witnesses: c ? caseWitnesses(c).map((w) => ({ ...w, avatarUrl: info[w.name]?.avatarUrl || "", role: info[w.name]?.role || "证人" })) : [],
    wantedList: huntedCases(s).map((x) => ({
      id: x.id, label: x.label, crime: x.crime, status: x.status, severity: x.severity, since: x.since,
      bounty: caseBounty(x), fine: x.fine, clearCost: x.clearCost, pros: evidenceWeight(x),
      evidenceCount: x.evidence.length, masked: x.maskedAtCrime ?? s.masked, verdict: x.verdict,
      suspectAlias: x.suspectAlias || "", identityConfirmed: x.identityConfirmed !== false,
    })),
    maskedAliasCases: huntedCases(s).filter((x) => x.identityConfirmed === false).map((x) => ({
      id: x.id, alias: x.suspectAlias || "蒙面无名客", label: x.label, bounty: caseBounty(x), crime: x.crime, since: x.since,
    })),
    custodyList: detained.map((x) => ({
      id: x.id, label: x.label, status: x.status, sentenceDays: x.sentenceDays, daysServed: x.daysServed,
      daysLeft: Math.max(0, x.sentenceDays - x.daysServed), fine: x.fine, verdict: x.verdict,
      verdictNote: x.verdictNote, pros: evidenceWeight(x), bounty: caseBounty(x),
    })),
  };
}

/** LLM 辩护提示词：要求只写辩词，不许自造证据 */
export function buildDefensePrompt(
  c: JusticeCase,
  worldContext: string,
  advisor?: { name: string; leaningLabel: string; speech: string; background: string },
): { system: string; user: string } {
  const def = CRIME_DEFS[c.crime] || CRIME_DEFS.theft;
  const pros = c.evidence.map((e) => `${EVIDENCE_LABEL[e.kind]}${e.witnessName ? `（证人 ${e.witnessName}）` : ""}：${e.text}`).join("；") || "暂无明确证据";
  const who = advisor
    ? `你是卫所刑名总幕「${advisor.name}」（断案幕风：${advisor.leaningLabel}；说话特点：${advisor.speech}；来历：${advisor.background.slice(0, 120)}），替被告拟一段上堂辩词。`
    : "你是古代公堂上的辩护幕友。";
  return {
    system:
      who +
      "只依据给定的案卷与事实替被告写辩词，不得虚构不在案卷里的人证、物证或不在场证明。" +
      "空口狡辩在公堂上站不住脚：若证据确凿，应指出可减轻情节而非抵赖；若证据不足，才据实主张疑罪从轻。" +
      "输出 120 字以内的一段白话辩词，不要 JSON、不要旁白。",
    user:
      `罪名：${def.label}（${c.label}）\n控方证据：${pros}\n` +
      `被告已说过：${c.defense.slice(-3).join(" / ") || "（尚未开口）"}\n` +
      `当下情形：${text(worldContext, 600)}\n请写辩词。`,
  };
}

/** 把 LLM 辩词折算成 0–10 的辩护分：有具体事实锚点才给分，纯喊冤几乎不给分 */
export function defenseScoreOf(words: string, evidence: Evidence[]): number {
  const t = text(words, 600);
  if (!t) return 0;
  const keywords = evidence.flatMap((e) => [
    ...(e.witnessName ? [e.witnessName] : []),
    ...e.text.split(/[，。、；：\s]+/).map((s) => s.trim()).filter((s) => s.length >= 2),
  ]);
  let hits = 0;
  for (const k of keywords.slice(0, 20)) if (t.includes(k)) hits++;
  const specific = /[年月日时更][^，。]{0,8}|[西南北东]巷|门|票|印|账|人证|物证/.test(t) ? 3 : 0;
  const place = /茶摊|铺子|酒楼|街口|巷|集市|柜房|庭院/.test(t) ? 1 : 0;
  const lengthBonus = t.length >= 40 ? 1 : 0;
  return clamp(Math.min(6, hits * 2) + specific + place + lengthBonus, 0, 10);
}

export function parseDefenseReply(raw: string): string {
  return text(raw, 400).replace(/^(辩词[:：]\s*)/, "");
}
