import {trackVitals} from "./combat-vitals";
/**
 * state-write.ts — 状态写入深模块（v3.70.0 · 候选 1）。
 *
 * 以前每个接口自己「先读一份整包快照 → 等模型 → 拿旧快照整本写回」，
 * 中间别处写进去的改动会被后写盖掉（丢字段 / 覆盖性别 / 送礼半笔账都是这一族）。
 *
 * 现在外面只交「要改什么」（mutate 函数）；模块内部：
 *   1. 同一个游戏本（saga）或同一个会话（session）的任务排同一队；
 *   2. 轮到自己时**重读最新**一行；
 *   3. 把最新状态交给 mutate，只拿回「这一点补丁」；
 *   4. 用 mergeExtensions 合到最新那份上，**一次提交**（可同事务写 state 行）。
 *
 * mutate 可以在队列里 await 模型：等待期间同会话的其它写入排在后面，
 * 等它落定后拿到的是最新状态，不会再拿旧账写回新账。
 */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { mergeExtensions, parseExtensions, type GameExtensions } from "./session-extensions";

export class StateWriteError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "StateWriteError";
    this.status = status;
  }
}

type LedgerChange = (current:unknown) => unknown;
type SheetSnapshot = SheetsCtx & {
  updatedAt: Date;
  causality?: unknown;
  relations?: unknown;
};
type SheetCommit = SheetSnapshot & { sagaId: string };
type SessionChanges = { patch?: Record<string, unknown>; stateWrites?: Array<{id: string; items: unknown[]}> };
export type StateStore = {
  readSession(sessionId: string): Promise<{ raw: unknown; updatedAt: Date; player?: string; status?: string; sagaVersion?: Date; round: number; stateId: string | null; stateItems: unknown[] } | null>;
  commitSession(sessionId: string, nextRaw: unknown, stateWrites: Array<{ id: string; items: unknown[] }>, sheet?:SheetCommit, version?: Date): Promise<void>;
  readSheets(sagaId: string, withLedger?: boolean, withRelations?: boolean): Promise<SheetSnapshot | null>;
  commitSheets(sagaId: string, sheets: SheetsCtx["sheets"], version: Date): Promise<void>;
};

export type SessionCtx = { player?: string; status?: string; sagaVersion?: Date; ext: Record<string, any>; round: number; stateId: string | null; items: any[] };
export type SessionMutateResult<T> = SessionChanges & {result?:T;
  // 钱物与穿戴同时变更时，在会话锁内重读角色卡，同一事务提交三份状态。
  withSheets?: {
    sagaId: string;
    settle: (sheets: SheetsCtx["sheets"], relations?: unknown) => SessionChanges & {saveSheets?: boolean};
    // 需要家事簿时同读同写，角色与家事共用同一份版本号。
    updateLedger?: LedgerChange;
    updateRelations?: LedgerChange;
  };
};
export type SheetsCtx = { sheets: Record<string, any> };
export type SheetsMutateResult<T> = Partial<SheetsCtx> & { result?: T };

const prismaStore: StateStore = {
  async readSession(sessionId: string) {
    const row = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: {
        extensions: true, currentRound: true, updatedAt: true, status: true,
        saga: { select: { playAsName: true, updatedAt: true } },
        states: { orderBy: { round: "desc" }, take: 1, select: { id: true, items: true } },
      },
    });
    if (!row) return null;
    const st = row.states[0];
    return {
      raw: row.extensions,
      status: row.status,
      sagaVersion: row.saga?.updatedAt,
      player: row.saga?.playAsName?.trim() || "主角",
      updatedAt: row.updatedAt,
      round: row.currentRound,
      stateId: st?.id || null,
      stateItems: Array.isArray(st?.items) ? st.items : [],
    };
  },
  async commitSession(sessionId, nextRaw, stateWrites, sheet, version) {
    const writes = (tx: Prisma.TransactionClient, matchDate: boolean) => [
      ...stateWrites.map(w => tx.gameState.update({
        where: { id: w.id, sessionId }, data: { items: w.items as Prisma.InputJsonArray },
      })),
      tx.gameSession.update({
        where: { id: sessionId, ...(sheet && {sagaId:sheet.sagaId}), ...(matchDate && {updatedAt:version}) },
        data: { extensions: nextRaw as Prisma.InputJsonValue },
      }),
      ...(sheet ? [tx.gameSaga.update({
        where: { id: sheet.sagaId, ...(matchDate && {updatedAt:sheet.updatedAt}) },
        data: {
          characterSheets: sheet.sheets,
          ...(sheet.relations !== undefined && { relations: sheet.relations as Prisma.InputJsonValue }),
          ...(sheet.causality !== undefined && { causality: sheet.causality as Prisma.InputJsonValue }),
        },
      })] : []),
    ];
    try {
      await prisma.$transaction(writes(prisma, true));
    } catch (error) {
      if (!version || (error as {code?:string})?.code !== "P2025") throw error;
      // 老 SQLite 档的 CURRENT_TIMESTAMP 和 Prisma 的 ISO 文本可能是同一时刻。
      // 仅在首笔事务已回滚后，在同一事务中比对两个时间值，失效的选择不重放。
      await prisma.$transaction(async tx => {
        const fresh = await tx.gameSession.findUnique({
          where: { id: sessionId, sagaId: sheet?.sagaId },
          select: { updatedAt: true, saga: { select: { updatedAt: true } } },
        });
        if (fresh?.updatedAt.getTime() !== version.getTime() ||
            (sheet && fresh.saga?.updatedAt.getTime() !== sheet.updatedAt.getTime())) {
          throw new StateWriteError("当前回合或人物已有变化，请重看。", 409);
        }
        await Promise.all(writes(tx, false));
      });
    }
  },
  async readSheets(sagaId, withLedger = false, withRelations = false) {
    const saga = await prisma.gameSaga.findUnique({
      where: { id: sagaId },
      select: { characterSheets: true, updatedAt: true, causality: withLedger, relations: withRelations },
    });
    if (!saga) return null;
    const raw = saga.characterSheets;
    const sheets = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    return { sheets, updatedAt: saga.updatedAt, causality: saga.causality, relations: saga.relations };
  },
  async commitSheets(sagaId, sheets, version) {
    await prisma.$transaction(async tx => {
      const current = await tx.gameSaga.findUnique({ where: { id: sagaId }, select: { updatedAt: true } });
      if (current?.updatedAt.getTime() !== version.getTime()) {
        throw new StateWriteError("人物已有变化，请重看。", 409);
      }
      await tx.gameSaga.update({ where: { id: sagaId }, data: { characterSheets: sheets } });
    });
  },
};

export function createStateWriter(store: StateStore) {
  const queues = new Map<string, Promise<void>>();

  /** 同 key 的任务排同一队；前一个失败不挡后一个，但后一个一定等前一个落定才开始。 */
  function exclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = queues.get(key) || Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.then(() => undefined, () => undefined);
    queues.set(key, tail);
    tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
    return run;
  }

  async function updateSession<T>(
    sessionId: string,
    mutate: (ctx: SessionCtx) => Promise<SessionMutateResult<T>> | SessionMutateResult<T>,
  ): Promise<{ ext: SessionCtx["ext"]; result: T }> {
    if (!sessionId) throw new StateWriteError("缺少 sessionId", 400);
    return exclusive("session:" + sessionId, async () => {
      const row = await store.readSession(sessionId);
      if (!row) throw new StateWriteError("找不到这个会话", 404);
      const ext = parseExtensions(row.raw);
      const ctx: SessionCtx = {
        ext, player: row.player, status: row.status, sagaVersion: row.sagaVersion,
        round: row.round, stateId: row.stateId, items: Array.isArray(row.stateItems) ? row.stateItems : [],
      };
      const out = (await mutate(ctx)) || {};
      const commit=async(extra?:SessionChanges,sheet?:SheetCommit)=>{
        const patch={...out.patch,...extra?.patch};
        const keys=Object.keys(patch).filter(k=>patch[k]!==undefined);
        const writes=extra?.stateWrites??out.stateWrites??[];
        if (!keys.length && !writes.length && !sheet) return { ext, result: out.result as T };
        const nextRaw = keys.length ? mergeExtensions(row.raw, patch as Partial<GameExtensions>) : row.raw;
        await store.commitSession(sessionId, nextRaw, writes, sheet, row.updatedAt);
        return {ext:parseExtensions(nextRaw),result:out.result as T};
      };
      const joint=out.withSheets;
      if(!joint)return commit();
      return exclusive("saga:"+joint.sagaId,async()=>{
        const snapshot = await store.readSheets(joint.sagaId, !!joint.updateLedger, !!joint.updateRelations);
        if (!snapshot) throw new StateWriteError("找不到这个游戏本", 404);
        const syncVitals=trackVitals(snapshot.sheets);
        const extra = joint.settle(snapshot.sheets, snapshot.relations);
        if (!extra.saveSheets) return commit(extra);
        syncVitals(snapshot.sheets);
        return commit(extra, {
          sagaId: joint.sagaId,
          sheets: snapshot.sheets,
          updatedAt: snapshot.updatedAt,
          causality: joint.updateLedger?.(snapshot.causality),
          relations: joint.updateRelations?.(snapshot.relations),
        });
      });
    });
  }

  async function updateSheets<T>(
    sagaId: string,
    mutate: (ctx: SheetsCtx) => Promise<SheetsMutateResult<T>> | SheetsMutateResult<T>,
  ): Promise<SheetsCtx & { result: T }> {
    if (!sagaId) throw new StateWriteError("缺少 sagaId", 400);
    return exclusive("saga:" + sagaId, async () => {
      const current = await store.readSheets(sagaId);
      if (!current) throw new StateWriteError("找不到这个游戏本", 404);
      const latest = current.sheets;
      const sheets = structuredClone(latest);
      const out = (await mutate({ sheets })) || {};
      if (out.sheets && typeof out.sheets === "object") {
        trackVitals(latest)(out.sheets);
        await store.commitSheets(sagaId, out.sheets, current.updatedAt);
        return { sheets: out.sheets, result: out.result as T };
      }
      return { sheets: latest, result: out.result as T };
    });
  }

  return { exclusive, updateSession, updateSheets };
}

export const stateWriter = createStateWriter(prismaStore);

// 改名、删人需要同时更新人物表、世界快照、扮演者和家事簿。
// 与学习、换装共用人物队列，事务内只执行本地读写。
export function editSaga<T>(sagaId: string, edit: (tx: Prisma.TransactionClient) => Promise<T>) {
  return stateWriter.exclusive("saga:" + sagaId, () => prisma.$transaction(edit));
}
