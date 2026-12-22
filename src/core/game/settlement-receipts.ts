/**
 * settlement-receipts.ts —— 回执式结算（W4，吸收 InkOS `agent/recorded-inputs.ts` + `agents/settler-tool.ts`）
 *
 * 思路：一轮（游戏回合 / 小说章节结算）里模型或代码产出的可应用变更，先「登记」成带编号的回执；
 * 最后只按选中的编号顺序应用。这样：
 *   · 模型可以在思考过程中先提一堆变更，再只保留一部分（撤回的不用撤回动作，不选就行）；
 *   · 编号不认识 → 整单抛 `STATE_CHANGE_RECEIPT_UNKNOWN`（不会误把不存在的变更当成功）；
 *   · 载荷不合法 → 整单抛 `STATE_CHANGE_RECEIPT_INVALID`（要么全成，要么全不成，不留半截账）；
 *   · 同一条回执重复应用 → 依据幂等键跳过（关系增量不会加两次）。
 *
 * 纯函数、零 IO、零 Prisma / LLM 依赖；宿主只需在回合结束把 `applySelectedReceipts` 的返回写回自己的表。
 */

export type SettlementReceiptErrorCode =
  | "STATE_CHANGE_RECEIPT_UNKNOWN"
  | "STATE_CHANGE_RECEIPT_INVALID";

export class SettlementReceiptError extends Error {
  readonly code: SettlementReceiptErrorCode;
  readonly receiptId?: number;
  constructor(code: SettlementReceiptErrorCode, message: string, receiptId?: number) {
    super(message);
    this.name = "SettlementReceiptError";
    this.code = code;
    this.receiptId = receiptId;
  }
}

export interface SettlementFact {
  subject: string;
  predicate: string;
  object: string;
}

export interface SettlementItem {
  name: string;
  owner?: string | null;
  quantity?: number;
  description?: string;
}

export interface SettlementState {
  items: SettlementItem[];
  facts: SettlementFact[];
  hooks: Record<string, string>;
  relations: Record<string, number>;
  /** 已应用过的回执幂等键 */
  appliedKeys: string[];
}

export type SettlementReceiptPayload =
  | { op: "item_add"; item: SettlementItem }
  | { op: "item_update"; name: string; owner?: string | null; changes: Partial<Omit<SettlementItem, "name">> & { name?: string } }
  | { op: "item_remove"; name: string; owner?: string | null }
  | { op: "fact_upsert"; fact: SettlementFact }
  | { op: "hook_status"; hookId: string; status: "open" | "progressing" | "deferred" | "resolved" | "superseded" }
  | { op: "relation_delta"; entity: string; delta: number };

export interface SettlementReceiptRecord {
  /** 1 起的回执编号（与 InkOS RecordedInputs 一致：id 是 entries 下标 + 1） */
  changeId: number;
  /** 幂等键：同键只应用一次；缺省由操作与载荷内容生成 */
  key: string;
  payload: SettlementReceiptPayload;
}

const HOOK_STATUSES = new Set(["open", "progressing", "deferred", "resolved", "superseded"]);

/** 回执簿：只负责登记与按编号取，不执行 */
export class SettlementReceiptBook {
  private readonly entries: SettlementReceiptRecord[] = [];

  /** 登记一条回执，返回编号（1 起） */
  record(payload: SettlementReceiptPayload, key?: string): number {
    const changeId = this.entries.length + 1;
    const k = key && key.trim() ? key.trim() : `${payload.op}:${stableStringify(payload)}`;
    this.entries.push({ changeId, key: k, payload });
    return changeId;
  }

  get size(): number {
    return this.entries.length;
  }

  /** 按编号选择回执；未知编号抛 STATE_CHANGE_RECEIPT_UNKNOWN */
  select(ids: readonly number[], unknownCode: SettlementReceiptErrorCode = "STATE_CHANGE_RECEIPT_UNKNOWN"): SettlementReceiptRecord[] {
    return ids.map((id) => {
      if (!Number.isInteger(id) || id < 1 || id > this.entries.length) {
        throw new SettlementReceiptError(
          unknownCode,
          `选择了不存在的回执编号：${String(id)}（已发出 ${this.entries.length} 条）`,
          typeof id === "number" ? id : undefined,
        );
      }
      return this.entries[id - 1];
    });
  }
}

export function emptySettlementState(): SettlementState {
  return { items: [], facts: [], hooks: {}, relations: {}, appliedKeys: [] };
}

function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(",")}}`;
}

function invalid(id: number, message: string): SettlementReceiptError {
  return new SettlementReceiptError("STATE_CHANGE_RECEIPT_INVALID", message, id);
}

/** 校验单条回执载荷；不合法抛 INVALID */
function validatePayload(id: number, p: SettlementReceiptPayload): void {
  if (!p || typeof p !== "object") throw invalid(id, "回执载荷为空或不是对象");
  const anyP = p as unknown as Record<string, unknown>;
  const nonEmpty = (v: unknown) => typeof v === "string" && v.trim().length > 0;
  switch (p.op) {
    case "item_add": {
      const item = p.item as unknown as Record<string, unknown> | undefined;
      if (!item || !nonEmpty(item.name)) throw invalid(id, "item_add 需要非空的 item.name");
      break;
    }
    case "item_update": {
      if (!nonEmpty(p.name)) throw invalid(id, "item_update 需要非空的 name");
      if (!p.changes || typeof p.changes !== "object") throw invalid(id, "item_update 需要 changes 对象");
      break;
    }
    case "item_remove": {
      if (!nonEmpty(p.name)) throw invalid(id, "item_remove 需要非空的 name");
      break;
    }
    case "fact_upsert": {
      const f = p.fact as unknown as Record<string, unknown> | undefined;
      if (!f || !nonEmpty(f.subject) || !nonEmpty(f.predicate) || typeof f.object !== "string" || f.object.trim().length === 0) {
        throw invalid(id, "fact_upsert 需要 fact.subject / predicate / object（均非空）");
      }
      break;
    }
    case "hook_status": {
      if (!nonEmpty(p.hookId)) throw invalid(id, "hook_status 需要非空的 hookId");
      if (!HOOK_STATUSES.has(p.status)) throw invalid(id, `hook_status 的 status 不合法：${String(anyP.status)}`);
      break;
    }
    case "relation_delta": {
      if (!nonEmpty(p.entity)) throw invalid(id, "relation_delta 需要非空的 entity");
      if (typeof p.delta !== "number" || !Number.isFinite(p.delta)) throw invalid(id, "relation_delta 的 delta 必须是有限数字");
      break;
    }
    default:
      throw invalid(id, `未知的回执操作：${String(anyP.op)}`);
  }
}

function sameItem(a: SettlementItem, name: string, owner?: string | null): boolean {
  return a.name === name && (a.owner ?? null) === (owner ?? null);
}

/**
 * 选择并应用一组回执（整单原子：先全部校验，再应用到副本；有任何问题原状态不动）。
 * - 未知编号 → STATE_CHANGE_RECEIPT_UNKNOWN
 * - 载荷不合法 → STATE_CHANGE_RECEIPT_INVALID
 * - 同一幂等键重复出现（重复编号或重放）→ 只应用一次
 */
export function applySelectedReceipts(
  state: SettlementState,
  book: SettlementReceiptBook,
  ids: readonly number[],
): { state: SettlementState; applied: number[]; skipped: number[] } {
  const selected = book.select(ids); // 未知编号先抛
  // 整单校验
  for (const r of selected) validatePayload(r.changeId, r.payload);

  const next: SettlementState = {
    items: state.items.map((i) => ({ ...i })),
    facts: state.facts.map((f) => ({ ...f })),
    hooks: { ...state.hooks },
    relations: { ...state.relations },
    appliedKeys: [...state.appliedKeys],
  };
  const seenKeys = new Set(next.appliedKeys);
  const applied: number[] = [];
  const skipped: number[] = [];

  for (const r of selected) {
    if (seenKeys.has(r.key)) {
      skipped.push(r.changeId);
      continue;
    }
    const p = r.payload;
    switch (p.op) {
      case "item_add": {
        const item: SettlementItem = { ...p.item, name: p.item.name };
        const idx = next.items.findIndex((i) => sameItem(i, item.name, item.owner));
        if (idx >= 0) next.items[idx] = { ...next.items[idx], ...item };
        else next.items.push(item);
        break;
      }
      case "item_update": {
        const idx = next.items.findIndex((i) => sameItem(i, p.name, p.owner));
        if (idx >= 0) next.items[idx] = { ...next.items[idx], ...p.changes, name: p.changes.name ?? next.items[idx].name };
        break;
      }
      case "item_remove": {
        next.items = next.items.filter((i) => !sameItem(i, p.name, p.owner));
        break;
      }
      case "fact_upsert": {
        const idx = next.facts.findIndex((f) => f.subject === p.fact.subject && f.predicate === p.fact.predicate);
        if (idx >= 0) next.facts[idx] = { ...p.fact };
        else next.facts.push({ ...p.fact });
        break;
      }
      case "hook_status": {
        next.hooks[p.hookId] = p.status;
        break;
      }
      case "relation_delta": {
        next.relations[p.entity] = (next.relations[p.entity] || 0) + p.delta;
        break;
      }
    }
    seenKeys.add(r.key);
    next.appliedKeys.push(r.key);
    applied.push(r.changeId);
  }
  return { state: next, applied, skipped };
}
