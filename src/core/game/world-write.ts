import { isDeepStrictEqual as equal } from "node:util";
import { NextResponse } from "next/server";
import { parseExtensions, type GameExtensions } from "./session-extensions";
import { stateWriter, StateWriteError, type SessionMutateResult } from "./state-write";
import type { GameItem } from "./types";

type Source = { id: string; currentRound: number; extensions: unknown };
type Change = {
  items?: GameItem[];
  withSheets?: SessionMutateResult<void>["withSheets"];
};

function changed(): never {
  throw new StateWriteError("这里已有新变化，请刷新后再试。", 409);
}

// 同一列表里不同人物、传音或事件可以各自更新。同一项发生冲突则保留已落库的版本。
function mergeRows(before: unknown, pending: unknown, latest: unknown) {
  const rows = [before ?? [], pending, latest ?? []];
  for (const list of rows) {
    if (!Array.isArray(list) || list.some(row => !row || typeof row.id !== "string")) changed();
    if (new Set(list.map(row => row.id)).size !== list.length) changed();
  }
  const [old, next, current] = (rows as {id:string}[][]).map(list =>
    new Map(list.map(row => [row.id, row])));
  for (const [id, row] of old) {
    if (equal(row, next.get(id))) continue;
    if (!equal(row, current.get(id))) changed();
    if (!next.has(id)) current.delete(id);
  }
  for (const [id, row] of next) {
    if (equal(row, old.get(id))) continue;
    if (!old.has(id) && current.has(id) && !equal(row, current.get(id))) changed();
    current.set(id, row);
  }
  return [...current.values()];
}

export function saveWorldChange(
  source: Source,
  updates: Record<string, unknown>,
  change: Change = {},
) {
  const original: Record<string, unknown> = {...parseExtensions(source.extensions)};
  return stateWriter.updateSession(source.id, ctx => {
    if (ctx.round !== source.currentRound) changed();
    if (ctx.status && ctx.status !== "active") changed();
    const patch: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined || equal(original[key], value)) continue;
      patch[key] = equal(original[key], ctx.ext[key])
        ? value
        : mergeRows(original[key], value, ctx.ext[key]);
    }
    const stateWrites = [];
    if (change.items?.length) {
      if (!ctx.stateId) throw new StateWriteError("当前回合还没有行装，暂未领取。", 409);
      const items = [...ctx.items];
      for (const item of change.items) {
        if (item.fieldItemId && items.some(it => it?.fieldItemId === item.fieldItemId)) continue;
        items.push(item);
      }
      stateWrites.push({id:ctx.stateId,items});
      // 撤销领取时随背包还原领取资格，每轮每类只留最初的一份。
      const live = ctx.ext as GameExtensions;
      const history = {...live.worldHistory};
      const prior = history[ctx.round] || {};
      const existing = new Set(live.npcEvents?.map(ev => ev.id));
      const added = (patch.npcEvents as GameExtensions["npcEvents"])?.filter(ev => !existing.has(ev.id)) || [];
      history[ctx.round] = {
        ...prior,
        ...(patch.worldAutoEvents && !prior.treasureBefore ? {treasureBefore:live.worldAutoEvents} : {}),
        ...(patch.placeAssets && !prior.assetsBefore ? {assetsBefore:live.placeAssets || []} : {}),
        ...(patch.faceTalk && !prior.talksBefore ? {talksBefore:live.faceTalk || []} : {}),
        tradeEvents: [...(prior.tradeEvents || []), ...added.map(ev => ev.id)],
      };
      patch.worldHistory = history;
    }
    return {patch, stateWrites, withSheets:change.withSheets};
  });
}

export function worldFailure(error: unknown) {
  if (!(error instanceof StateWriteError)) throw error;
  return NextResponse.json({ok:false,error:error.message}, {status:error.status});
}
