/**
 * 交易 · 背包分拣（v3.35.0）——纯函数，零 IO
 *
 * 斯瑞：「交易界面做的更好一点，如果知道对方有什么物品，可以点击她的背包，查看（我也是，
 * 毕竟背包有可能以后很多东西，排版这些需要注意）」
 *
 * 引擎的背包是「按 (name, owner) 隔离」的一维数组（game-engine applyItemChanges）：
 *   { name, quantity, owner, aura?, bound?, isNew? }
 * 主角的东西 owner 可能是「主角」「我」「自己」，也可能是主角本名（如「阮白」——上一章留存）；
 * 别人的东西 owner 就是那个人的名字。没写 owner 的旧数据算主角的。
 *
 * 这里只做四件事：
 *   ① normalizeBag：去空名、修数量、同名合并（数量相加，保留首条的气运/禁忌/新标记）
 *   ② splitBags：拆成「我的背包」与「对方的背包」（只给那个人名下的；不知道就是不知道，不编）
 *   ③ bagSummary / bagPeek：给折叠态的一句话与前三件预览
 *   ④ togglePick：多选筹码（有上限，再点取消）——不改变背包本身，只是「想拿出来 / 想要」的勾选
 *
 * 交易本身仍只是推演意图（buildSocialIntent）：勾选不会动背包，成交与否由正文推演、引擎落账。
 */

export interface BagItemLike {
  name: string;
  quantity?: number;
  owner?: string | null;
  aura?: string | null;
  bound?: string | null;
  isNew?: boolean;
}

/** 旧数据里主角的别名（引擎写「主角」，旧 UI 写「我」/「自己」） */
export const SELF_OWNER_ALIASES = ["主角", "我", "自己"] as const;

/** 一次交易最多各勾几件（与 social-intent 的 LIMITS.list=6 对齐） */
export const TRADE_PICK_MAX = 6;

function cleanName(v: unknown): string {
  return String(v ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
}

function cleanQty(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(9999, Math.floor(n));
}

/** 这个 owner 是不是「主角这边」 */
export function isSelfOwner(owner: string | null | undefined, meNames: string[] = []): boolean {
  const o = String(owner ?? "").trim();
  if (!o) return true; // 旧数据没写 owner → 算主角的
  if ((SELF_OWNER_ALIASES as readonly string[]).includes(o)) return true;
  return meNames.some((n) => String(n || "").trim() === o);
}

/** 去空名、修数量、同名合并（同名同 owner 的条目只留一条，数量相加） */
export function normalizeBag(items: BagItemLike[] | null | undefined): BagItemLike[] {
  const out: BagItemLike[] = [];
  const at = new Map<string, number>();
  for (const raw of items || []) {
    if (!raw || typeof raw !== "object") continue;
    const name = cleanName((raw as BagItemLike).name);
    if (!name) continue;
    const quantity = cleanQty((raw as BagItemLike).quantity);
    const owner = raw.owner == null ? undefined : String(raw.owner).trim() || undefined;
    const prev = at.get(name);
    if (prev !== undefined) {
      out[prev] = { ...out[prev], quantity: cleanQty((out[prev].quantity ?? 1) + quantity) };
      continue;
    }
    const it: BagItemLike = { name, quantity };
    if (owner) it.owner = owner;
    const aura = typeof raw.aura === "string" && raw.aura.trim() ? raw.aura.trim().slice(0, 80) : undefined;
    const bound = typeof raw.bound === "string" && raw.bound.trim() ? raw.bound.trim().slice(0, 40) : undefined;
    if (aura) it.aura = aura;
    if (bound) it.bound = bound;
    if (raw.isNew) it.isNew = true;
    at.set(name, out.length);
    out.push(it);
  }
  return out;
}

/**
 * 拆背包：mine = 主人是「主角/我/自己/主角本名」或没写 owner 的；theirs = owner 正好是 targetName 的。
 * 既不是我的也不是他的（例如旁人的东西）不放进这两只背包。
 */
export function splitBags(
  items: BagItemLike[] | null | undefined,
  meNames: string | string[] = [],
  targetName = "",
): { mine: BagItemLike[]; theirs: BagItemLike[] } {
  const me = (Array.isArray(meNames) ? meNames : [meNames]).map((n) => String(n || "").trim()).filter(Boolean);
  const target = String(targetName || "").trim();
  const all = normalizeBag(items);
  const mine: BagItemLike[] = [];
  const theirs: BagItemLike[] = [];
  for (const it of all) {
    if (isSelfOwner(it.owner, me)) {
      mine.push(it);
      continue;
    }
    if (target && String(it.owner || "").trim() === target) theirs.push(it);
  }
  return { mine, theirs };
}

/** 折叠态副标题：共 N 件 */
export function bagSummary(items: BagItemLike[]): string {
  const n = items.length;
  return n > 0 ? `共 ${n} 件` : "空着";
}

/** 折叠态预览：前 limit 件名字 + 还有几件 */
export function bagPeek(items: BagItemLike[], limit = 3): { names: string[]; more: number } {
  const names = items.slice(0, Math.max(0, limit)).map((it) => it.name);
  return { names, more: Math.max(0, items.length - names.length) };
}

/** 多选筹码 / 想要的东西：已在列里 → 去掉；否则未到上限才加 */
export function togglePick(list: string[], name: string, max = TRADE_PICK_MAX): string[] {
  const n = cleanName(name);
  if (!n) return list;
  if (list.includes(n)) return list.filter((x) => x !== n);
  if (list.length >= max) return list;
  return [...list, n];
}

/** 某件东西在这只背包里的那一行（找不到 → undefined）；用于按名称取气运/禁忌/数量 */
export function findBagItem(items: BagItemLike[], name: string): BagItemLike | undefined {
  const n = cleanName(name);
  return items.find((it) => it.name === n);
}
