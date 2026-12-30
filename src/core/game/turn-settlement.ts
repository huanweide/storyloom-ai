/**
 * turn-settlement.ts —— W4 接引擎（游戏侧）：把「关系账本」的写入改走回执结算
 *
 * applyRelations 仍然负责算「这一下该变多少」（动词 × 结果 × 族 × 目击者 × ±100 夹取），
 * 但写库用的新关系表由回执簿结算得到：
 *   · 每条变化登记一张 relation_delta 回执（带轮次幂等键）；
 *   · 按编号全选，整单校验后应用（未知编号 / 坏数据会整单抛错，不会写入半截账）；
 *   · 结果应当与 applied.next 逐项一致（有测试锁住等价性）。
 *
 * 这样模型以后可以把若干候选变化都登记成回执、只选其中几条结算；当下代码路径等同于「全选」。
 */

import { SettlementReceiptBook, applySelectedReceipts, emptySettlementState } from "./settlement-receipts";
import type { RelationChange, RelationMap } from "./relation-ledger";

export interface SettledRelationRound {
  next: RelationMap;
  appliedIds: number[];
}

export function applyRelationChangesByReceipts(
  prev: RelationMap | null | undefined,
  changes: RelationChange[],
  round: number,
): SettledRelationRound {
  const base: RelationMap = { ...(prev || {}) };
  if (changes.length === 0) return { next: base, appliedIds: [] };

  const book = new SettlementReceiptBook();
  const ids = changes.map((ch) =>
    book.record(
      { op: "relation_delta", entity: ch.name, delta: ch.delta },
      `round:${round}:rel:${ch.name}:${ch.before}->${ch.after}:${ch.delta}`,
    ),
  );
  const state = emptySettlementState();
  for (const [name, entry] of Object.entries(base)) {
    if (entry && typeof entry.level === "number") state.relations[name] = entry.level;
  }
  const res = applySelectedReceipts(state, book, ids);
  const next: RelationMap = { ...base };
  for (const ch of changes) {
    const lvl = res.state.relations[ch.name];
    if (typeof lvl === "number") next[ch.name] = { level: lvl, reason: ch.reason };
  }
  return { next, appliedIds: res.applied };
}
