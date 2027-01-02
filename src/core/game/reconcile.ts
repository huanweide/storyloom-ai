// 游戏模式 —— 前后端对账（纯函数，无服务端依赖，可被客户端组件安全引用）

import type { GameItem, GameEntity, GameOption } from "./types";
import { isUniqueItem } from "./item-gate";
import { applyCityRelicChange } from "./city-relic";

// 旧赠礼只写新主人，优先取主角手里的同名物。抢夺必须指定原主。
export function transferSource(items: GameItem[], c: {name:string; owner?:string; fromOwner?:string; quantity?:number}) {
  const to=c.owner||"主角", q=c.quantity??1
  if(!Number.isSafeInteger(q)||q<1)return
  const matches=items.filter(i=>i.name===c.name&&i.quantity>0&&(i.owner||"主角")!==to&&(!c.fromOwner||(i.owner||"主角")===c.fromOwner))
  const source=matches.length===1?matches[0]:matches.find(i=>(i.owner||"主角")==="主角")
  if(source&&source.quantity>=q)return source
}

/** 带交易编号的物品按件流转；两端只在整笔可兑现后修改本轮副本。 */
export function applyTradeLotChange(items:GameItem[], change:{name:string;owner?:string;fromOwner?:string;quantity?:number;operation:string;category?:string}, round:number) {
  const {operation,name}=change, owner=change.owner||"主角", qty=change.quantity??1;
  const rows=items.filter(i=>i.name===name);
  if (!rows.some(i=>i.tradeLot)) return false;
  if (!Number.isSafeInteger(qty) || qty<1 || rows.some(i=>i.craft)) return true;
  const holder=(i:GameItem)=>i.owner||"主角";
  const mine=rows.filter(i=>holder(i)===owner);
  if (operation==="gain") {
    if (mine.length===0) return false;
    const kind=change.category||mine[0].category;
    if (isUniqueItem(name,kind)) return true;
    const pile=mine.find(i=>!i.tradeLot && !i.hidden && !i.damaged && i.category===kind);
    if (pile && Number.isSafeInteger(pile.quantity+qty)) pile.quantity+=qty;
    else if (!pile) items.push({name,owner,quantity:qty,category:kind,acquiredRound:round,source:"第"+round+"轮获得"});
    return true;
  }
  const transfer=operation==="transfer";
  if (!transfer && !["consume","discard","destroy"].includes(operation)) return false;
  const others=rows.filter(i=>holder(i)!==owner);
  const from=change.fromOwner || (others.some(i=>holder(i)==="主角") ? "主角" :
    new Set(others.map(holder)).size===1 ? holder(others[0]) : undefined);
  if (transfer && (!from || from===owner)) return true;
  const candidates=(transfer?others.filter(i=>holder(i)===from):mine)
    .filter(i=>Number.isSafeInteger(i.quantity) && i.quantity>0 && !i.manorTitle && !i.residentId && !("sceneKey" in i)
      && (!i.tradeLot||i.quantity===1) && (!transfer || (!i.bound && !i.equipped && !i.hidden)));
  if(candidates.reduce((n,i)=>n+i.quantity,0)<qty)return true;
  let remaining=qty;
  for(const row of candidates) {
    const n=Math.min(remaining,row.quantity);
    if(transfer) items.push({...row,quantity:n,owner,from,fromRound:round,acquiredRound:round,equipped:false});
    row.quantity-=n;
    if(!row.quantity)items.splice(items.indexOf(row),1);
    remaining-=n;
    if(!remaining)break;
  }
  return true;
}

// 后端 GET /api/game/state 返回的权威摘要（字段子集，兼容性宽松）
export interface BackendGameSummary {
  currentRound: number;
  totalWords: number;
  plotProgress: number;
  items?: GameItem[];
  entities?: GameEntity[];
  narrative?: string;          // 拼接后的全文
  options?: GameOption[];      // 兼容别名
  turns?: Array<{
    round: number;
    playerAction: string;
    narrative: string;
    options?: GameOption[];
    // v3.28.0：判定回执（与游戏本页同步）——摘要恢复/刷新后回执条仍在
    attemptOutcome?: string;
    attemptLabel?: string;
    attemptNote?: string;
    attemptHint?: string;
    attemptSource?: string;
  }>;
  allNarrative?: string;       // GameSessionSummary 全量字段
  lastOptions?: GameOption[];  // GameSessionSummary 全量字段
}

export interface ReconciledGameState {
  currentRound: number;
  totalWords: number;
  plotProgress: number;
  narrative: string;
  items: GameItem[];
  entities: GameEntity[];
  options: GameOption[];
  turns: Array<{
    round: number;
    playerAction: string;
    narrative: string;
    attemptOutcome?: string;
    attemptLabel?: string;
    attemptNote?: string;
    attemptHint?: string;
    attemptSource?: string;
  }>;
}

/**
 * 前端不可变背包更新（阿游 P1-1）。
 * 与后端 applyItemChanges 语义一致，但作为纯函数独立存在，避免把服务端 prisma 依赖带入客户端组件。
 * 关键点：绝不原地改写入参（prevItems 或其内部对象），始终返回新数组/新对象，保证 React 不可变更新。
 */
/**
 * “主角 / 玩家 / 你”是模型常用的玩家占位符，不是 NPC 名字。
 * 扮演名为“沈砚”时，旧逻辑把 owner=主角 的物品与沈砚精确比较，导致背包被过滤成 0。
 * 所有“这是不是我的东西”的前端判断统一走这里；NPC 仍按真实名字隔离。
 */
export function isLocalPlayerItem(
  item: { owner?: string | null },
  playerName?: string | null,
): boolean {
  const owner = String(item?.owner || "").trim();
  const me = String(playerName || "").trim();
  if (!owner || owner === "主角" || owner === "玩家" || owner === "你") return true;
  return !!me && owner === me;
}

export function applyFrontendItemChanges(
  prevItems: GameItem[],
  changes: Array<{ fromOwner?:string; operation: string; name: string; quantity?: number; owner?: string; category?: string }>,
  newRound: number
): GameItem[] {
  const DEFAULT_OWNER = "主角";
  let items: GameItem[] = prevItems.map((i) => ({ ...i }));
  for (const change of changes) {
    if (/^(龟甲缚|俘虏)\s*·/.test(change.name) || items.some(i=>i.captiveId && i.name===change.name)) continue;
    if (applyCityRelicChange(items, change, newRound)) continue;
    if (applyTradeLotChange(items,change,newRound)) continue;
    const owner = change.owner || DEFAULT_OWNER;
    const match = (i: GameItem) =>
      i.name === change.name && (i.owner || DEFAULT_OWNER) === owner;

    if (change.operation === "gain") {
      const idx = items.findIndex(match);
      if (idx >= 0) {
        items = items.map((i, k) => {
          if (k !== idx) return i;
          const category = i.category || change.category;
          return {
            ...i,
            // 与后端一致：信物/装备重复获得不叠加，消耗品和货币照常累加。
            quantity: isUniqueItem(i.name, category)
              ? Math.max(1, i.quantity)
              : i.quantity + (change.quantity || 1),
            owner: i.owner || owner,
          };
        });
      } else {
        items = [
          ...items,
          {
            name: change.name,
            quantity: change.quantity || 1,
            category: "other",
            source: `第${newRound}轮获得`,
            acquiredRound: newRound,
            owner,
          },
        ];
      }
    } else if (change.operation === "consume" || change.operation === "discard") {
      const idx = items.findIndex(match);
      if (idx >= 0) {
        const q = items[idx].quantity - (change.quantity || 1);
        items =
          q <= 0
            ? items.filter((_, k) => k !== idx)
            : items.map((i, k) => (k === idx ? { ...i, quantity: q } : i));
      }
    } else if (change.operation === "equip") {
      const idx = items.findIndex(match);
      if (idx >= 0) {
        items = items.map((i, k) => (k === idx ? { ...i, equipped: true } : i));
      }
    } else if (change.operation === "unequip") {
      // 与后端 game-engine.ts:71-74 对齐：仅清 equipped 标记，物品仍在背包（不删）。
      const idx = items.findIndex(match);
      if (idx >= 0) {
        items = items.map((i, k) => (k === idx ? { ...i, equipped: false } : i));
      }
    } else if (change.operation === "destroy") {
      // 与后端 game-engine.ts:85-95 对齐：数量递减，归零即从背包移除（splice）。
      const idx = items.findIndex(match);
      if (idx >= 0) {
        const q = items[idx].quantity - (change.quantity || 1);
        items =
          q <= 0
            ? items.filter((_, k) => k !== idx)
            : items.map((i, k) => (k === idx ? { ...i, quantity: q } : i));
      }
    } else if (change.operation === "transfer") {
      // P1 万物可交互（与后端 applyItemChanges transfer 对齐）：归属转移。
      const prevOwnerEntry = transferSource(items, change);
      if (!prevOwnerEntry) continue;
      if (prevOwnerEntry) {
        const idx = items.findIndex((i) => i === prevOwnerEntry);
        const q = items[idx].quantity - (change.quantity || 1);
        items =
          q <= 0
            ? items.filter((_, k) => k !== idx)
            : items.map((i, k) => (k === idx ? { ...i, quantity: q } : i));
      }
      const destIdx = items.findIndex(match);
      if (destIdx >= 0) {
        items = items.map((i, k) =>
          k === destIdx ? { ...i, quantity: i.quantity + (change.quantity || 1) } : i
        );
      } else {
        items = [
          ...items,
          {
            name: change.name,
            quantity: change.quantity || 1,
            category: prevOwnerEntry?.category || "other",
            source: `第${newRound}轮${prevOwnerEntry ? `来自${prevOwnerEntry.owner || DEFAULT_OWNER}` : "转移"}`,
            acquiredRound: newRound,
            owner,
            damaged: prevOwnerEntry?.damaged,
          },
        ];
      }
    } else if (change.operation === "damage") {
      // P1：受损但仍存在（与后端对齐）。
      const idx = items.findIndex(match);
      if (idx >= 0) {
        items = items.map((i, k) => (k === idx ? { ...i, damaged: true } : i));
      }
    } else if (change.operation === "skip") {
      // 与后端 game-engine.ts:96-98 对齐：流转/出售类，安全跳过，不改动背包。
      // no-op
    } else {
      // 与后端 applyItemChanges 兜底对齐（阿游 P1-1）：未知动词不全盘丢弃。
      // 解析器仅归一 OP_MAP 内动词，OP_MAP 外的「获得类」近义词（如「捞到」「赢取」）
      // 会原样透传；后端 GAIN_LIKE 兜底按 gain 入库，前端此前静默丢弃 → 背包暂态错位。
      // 此处与后端同语义：GAIN_LIKE 类按 gain 处理，SAFE_SKIP 类（流转/出售）与真正未知动词安全跳过（不污染背包计数）。
      const SAFE_SKIP = new Set([
        "出售", "售卖", "交换", "交易", "卖出", "买出", "当掉", "典当", "抵押", "典押",
      ]);
      const GAIN_LIKE = new Set([
        "获得", "得到", "获取", "收下", "赢得", "缴获", "收到", "得手", "到手",
        "拾取", "捡到", "取得", "拾起", "拿", "捞到", "赢取", "劫得", "霸占",
      ]);
      if (GAIN_LIKE.has(change.operation)) {
        const idx = items.findIndex(match);
        if (idx >= 0) {
          items = items.map((i, k) =>
            k === idx
              ? { ...i, quantity: i.quantity + (change.quantity || 1), owner: i.owner || owner }
              : i
          );
        } else {
          items = [
            ...items,
            {
              name: change.name,
              quantity: change.quantity || 1,
              category: "other",
              source: `第${newRound}轮获得`,
              acquiredRound: newRound,
              owner,
            },
          ];
        }
      }
      // SAFE_SKIP / 其余真正未知动词：no-op（不改动背包，与后端一致）
    }
  }
  return items;
}

/**
 * 将后端权威摘要映射为前端需要整体覆盖的字段。
 * 用于 abort/停止/断网后对账回拉，使前端轮次/背包/正文与后端一致（阿游 P0-2）。
 * 纯函数，便于单测。
 */
export function reconcileFromSummary(summary: BackendGameSummary): ReconciledGameState {
  return {
    currentRound: summary.currentRound,
    totalWords: summary.totalWords,
    plotProgress: summary.plotProgress,
    narrative: summary.allNarrative ?? summary.narrative ?? "",
    items: summary.items || [],
    entities: summary.entities || [],
    options: summary.lastOptions ?? summary.options ?? [],
    turns: (summary.turns || []).map((t) => ({
      round: t.round,
      playerAction: t.playerAction,
      narrative: t.narrative,
      ...(t.attemptOutcome ? { attemptOutcome: t.attemptOutcome } : {}),
      ...(t.attemptLabel ? { attemptLabel: t.attemptLabel } : {}),
      ...(t.attemptNote ? { attemptNote: t.attemptNote } : {}),
      ...(t.attemptHint ? { attemptHint: t.attemptHint } : {}),
      ...(t.attemptSource ? { attemptSource: t.attemptSource } : {}),
    })),
  };
}
