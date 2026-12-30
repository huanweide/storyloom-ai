import { normalizeEconomy } from "./economy";
import { money, type RainState } from "./rain-house";
import { clockIndex, normalizeClock, PERIODS_PER_DAY, PERIOD_NAMES } from "./world-clock";

export type Account = "明" | "暗";
type Entry = { label: string; amount: number; when: string; note: string; actor: string; side: Account };
type Treasury = { cash: number; rows: Entry[]; gross: number; net: number };
export const now = (s: RainState) => clockIndex(normalizeClock(s.ext.clock));
export const dateOf = (tick: number) =>
  "第" + (Math.floor(tick / PERIODS_PER_DAY) + 1) + "日" + PERIOD_NAMES[tick % PERIODS_PER_DAY];

// 个人档案按组织和币种分开保存。青楼记营业收入，听雨楼另拨悬赏准备金。
export function treasury(s: RainState, side:Account = "暗"): Treasury {
  const currency = normalizeEconomy(s.ext.economy).wallet.currency;
  const book = s.sheets[s.me]?.rainAccounts?.[side + "/" + currency];
  if (book) return book;
  return {cash: side==="暗" ? 1200 : 0,rows:[],gross:0,net:0};
}

export function post(s: RainState, side: Account, label: string, amount: number, note = "") {
  const till = treasury(s,side);
  if (!Number.isSafeInteger(amount) || till.cash + amount < 0) throw Error("账房银钱不足，暂缓兑付。");
  const keeper = s.sheets[s.me];
  const currency = normalizeEconomy(s.ext.economy).wallet.currency;
  const entry = { side, label, amount, note, when: dateOf(now(s)), actor: s.me };
  const next: Treasury = {
    cash: till.cash + amount,
    gross: till.gross + (side === "明" ? Math.max(0, amount) : 0),
    net: till.net + (side === "明" ? amount : 0),
    rows: [entry, ...till.rows].slice(0, 240),
  };
  keeper.rainAccounts = { ...keeper.rainAccounts, [side + "/" + currency]: next };
}

export function exchange(s: RainState, side: Account, label: string, income: number, note = "") {
  if (treasury(s,side).cash < income) throw Error("账房银钱不足，暂缓兑付。");
  money(s, income, label);
  post(s, side, label, -income, note);
}

export function ordinaryReceipt(s: RainState, action: string, before: number, wasHost: boolean) {
  const paid = before - normalizeEconomy(s.ext.economy).wallet.amount;
  if (action === "hall_work" || action === "finish" && wasHost) {
    const shift = s.ext.brothel?.shifts?.at(-1);
    if (shift && paid < 0) {
      post(s, "明", action === "finish" ? "席钱" : "登台", shift.income, shift.note);
      post(s, "明", "分成", -shift.selfShare, "楼中抽成 " + shift.houseShare);
    }
    return;
  }
  if (!paid) return;
  const labels:Record<string,string> = {
    hall_wine:"酒水", hall_tip:"花榜", hall_song:"茶钱", recital:"茶钱", redeem:"赎身",
    hall_book:"席钱", book:"席钱", parlor:"打赏", patron:"供养",
  };
  if (Object.hasOwn(labels,action)) post(s,"明",labels[action],action==="patron" ? 0 : paid,
    action==="patron" ? "熟客支付 " + (-paid) : "");
  if (["sell","leverage","collect"].includes(action)) post(s,"暗","情报",0,"外客交割 " + (-paid));
}
