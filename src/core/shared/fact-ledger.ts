/**
 * fact-ledger.ts —— 带有效期的三元事实账本（吸收自 InkOS state-reducer 的 factOps，2026-12-19）
 *
 * 为什么学它（对照我们自己）：
 *   · 我们已有的 ConsistencyFact 是 (subject, attribute, value)，只记"现在是"，没有"从哪章起有效 / 哪章被推翻"；
 *   · InkOS 的 currentState.facts 是 (subject, predicate, object, validFromChapter, validUntilChapter, sourceChapter)：
 *     新事实进来时自动把同 subject+predicate 的旧事实封口（validUntil = chapter-1），历史仍然可查；
 *     显式 expire 也能提前作废（例如"剑在主角手上"→"剑被夺走"）。
 *   · 规则：过去章读过去的事实，不会拿第 80 章的设定去审第 12 章。
 *
 * 纯函数、不可变；零 LLM、零依赖。小说（一致性审校/上下文编译）与游戏（世界事实注入）
 * 共用同一套口径。
 */

export interface FactInput {
  subject: string;
  predicate: string;
  object: string;
}

export interface FactSelector {
  subject: string;
  predicate: string;
  /** 不给 object = 这一主谓下的所有值都作废 */
  object?: string;
}

export interface FactRecord extends FactInput {
  validFromChapter: number;
  /** null = 当前仍然有效 */
  validUntilChapter: number | null;
  sourceChapter: number;
}

export interface FactLedger {
  chapter: number;
  facts: FactRecord[];
}

export interface FactDelta {
  chapter: number;
  upsert?: FactInput[];
  expire?: FactSelector[];
}

export function emptyFactLedger(): FactLedger {
  return { chapter: 0, facts: [] };
}

function trimFact(f: FactInput): FactInput {
  return {
    subject: String(f.subject ?? "").trim(),
    predicate: String(f.predicate ?? "").trim(),
    object: String(f.object ?? "").trim(),
  };
}

function requireFact(f: FactInput): FactInput {
  const t = trimFact(f);
  if (!t.subject || !t.predicate || !t.object) {
    throw new Error("Fact 的 subject / predicate / object 都不能为空");
  }
  return t;
}

function requireSelector(s: FactSelector): FactSelector {
  const subject = String(s.subject ?? "").trim();
  const predicate = String(s.predicate ?? "").trim();
  if (!subject || !predicate) throw new Error("Fact selector 的 subject / predicate 不能为空");
  const object = s.object === undefined ? undefined : String(s.object).trim();
  return { subject, predicate, ...(object !== undefined ? { object } : {}) };
}

function isActiveAt(f: FactRecord, chapter: number): boolean {
  return f.validFromChapter <= chapter && (f.validUntilChapter === null || f.validUntilChapter >= chapter);
}

function sameKey(f: { subject: string; predicate: string }, s: { subject: string; predicate: string }): boolean {
  return f.subject === s.subject && f.predicate === s.predicate;
}

function matchesSelector(f: FactRecord, s: FactSelector): boolean {
  return sameKey(f, s) && (s.object === undefined || f.object === s.object);
}

/**
 * 应用一章的事实增量（不可变）。
 *
 * 顺序与 InkOS applyFactOps 一致：先 expire（作废），再 upsert。
 *   · expire：把当时有效且匹配选择器的记录封口到 chapter-1（不小于 0）；
 *   · upsert：完全相同的有效事实已存在则跳过；否则把同主谓的其他有效值封口，
 *     再追加 { validFrom: chapter, validUntil: null, sourceChapter: chapter }。
 *   · chapter 不允许倒退；同一章重复应用需显式 allowReapply（幂等覆盖：重放同一 delta 不会重复追加）。
 */
export function applyFactDelta(
  ledger: FactLedger,
  delta: FactDelta,
  opts?: { allowReapply?: boolean },
): FactLedger {
  const chapter = Math.trunc(Number(delta.chapter));
  if (!Number.isFinite(chapter) || chapter < 1) throw new Error("chapter 必须是正整数");
  const allowReapply = opts?.allowReapply === true;
  if (chapter < ledger.chapter || (chapter === ledger.chapter && !allowReapply)) {
    throw new Error(`fact delta chapter ${chapter} goes backwards (ledger at ${ledger.chapter})`);
  }

  const facts: FactRecord[] = ledger.facts.map((f) => ({ ...f }));

  for (const raw of delta.expire || []) {
    const sel = requireSelector(raw);
    for (const f of facts) {
      if (isActiveAt(f, chapter) && matchesSelector(f, sel)) {
        f.validUntilChapter = Math.max(0, chapter - 1);
      }
    }
  }

  for (const raw of delta.upsert || []) {
    const input = requireFact(raw);
    const exact = facts.some(
      (f) => isActiveAt(f, chapter) && matchesSelector(f, { subject: input.subject, predicate: input.predicate, object: input.object }),
    );
    if (exact) continue;
    for (const f of facts) {
      if (isActiveAt(f, chapter) && sameKey(f, input)) {
        f.validUntilChapter = Math.max(0, chapter - 1);
      }
    }
    facts.push({
      ...input,
      validFromChapter: chapter,
      validUntilChapter: null,
      sourceChapter: chapter,
    });
  }

  facts.sort(
    (a, b) =>
      a.predicate.localeCompare(b.predicate) ||
      a.subject.localeCompare(b.subject) ||
      a.object.localeCompare(b.object) ||
      a.validFromChapter - b.validFromChapter,
  );

  return { chapter, facts };
}

/** 某一章当时有效的事实（默认账本当前章） */
export function activeFacts(ledger: FactLedger, chapter?: number): FactRecord[] {
  const at = chapter === undefined ? ledger.chapter : Math.trunc(chapter);
  return ledger.facts.filter((f) => isActiveAt(f, at));
}

/** 某个主体当前有效的事实（按 subject 过滤） */
export function factsAbout(ledger: FactLedger, subject: string, chapter?: number): FactRecord[] {
  const s = String(subject ?? "").trim();
  return activeFacts(ledger, chapter).filter((f) => f.subject === s);
}

/** 给提示词用的一行：subject：predicate = object（只列当前有效） */
export function renderFactLines(ledger: FactLedger, chapter?: number, limit = 40): string[] {
  return activeFacts(ledger, chapter)
    .slice(0, Math.max(0, limit))
    .map((f) => `${f.subject}：${f.predicate} = ${f.object}`);
}