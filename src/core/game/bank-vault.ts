/**
 * bank-vault.ts —— 栖云酒楼 · 一楼柜房（原「钱庄」并入酒楼）
 *
 * 为什么单拆出来：存取款、定期、日息与金库现银全是纯算术，
 * 放独立模块可单测、可复现，路由里只负责校验门禁与落库。
 *
 * 正本口径（策划：钱庄与夜巡 · 2026-12-28）：
 *  - 活期：随存随取，每日子时结息 0.5%/日，不足 1 灵石的零头按「厘」结转；
 *  - 定期：锁 3 日（到期息 2%）/ 7 日（到期息 5%），到期本息自动转入活期；
 *    未到期支取，本金照退，利息只按活期日息补日数；
 *  - 金库现银 = 钱庄底银 + 活期本金 + 在存定期本金（偷得到的就是这笔）。
 *
 * 金额一律用整数「灵石」；零头用整数「厘」（1 灵石 = 1000 厘），避免浮点误差。
 */

export type BankTermDays = 3 | 7;

export type BankTerm = {
  /** 存单号（用于界面 key 与支取定位） */
  id: string;
  /** 本金（整数灵石） */
  amount: number;
  /** 存期（3 日 / 7 日） */
  days: BankTermDays;
  /** 到期利率（0.02 / 0.05） */
  rate: number;
  /** 存入日（含） */
  openDay: number;
  /** 到期日：当日时结息时本息入活期 */
  dueDay: number;
};

export type BankVault = {
  /** 活期本金（整数灵石） */
  demand: number;
  /** 在存定期 */
  terms: BankTerm[];
  /** 活期利息零头（厘，0 ≤ crumbs < 1000） */
  crumbs: number;
  /** 已落袋的利息合计（整数灵石） */
  earned: number;
  /** 上次结息到第几日子时；0 = 尚未结算过 */
  lastDay: number;
};

export const BANK_DEMAND_PER_DAY = 0.005;
export const BANK_TERM_RATE: Readonly<Record<BankTermDays, number>> = {
  3: 0.02,
  7: 0.05,
};
/** 钱庄自有底银（金库现银的固定部分） */
export const BANK_BASE_VAULT = 600;
/** 同时在存的定期笔数上限 */
export const BANK_MAX_TERMS = 6;
/** 定期最少起存（整数灵石） */
export const BANK_MIN_TERM = 10;
/** 活期最少起存 */
export const BANK_MIN_DEMAND = 1;

const int = (x: unknown) => {
  const n = Math.floor(Number(x));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const isTermDays = (x: unknown): x is BankTermDays => x === 3 || x === 7;

export function emptyBankVault(day = 0): BankVault {
  return { demand: 0, terms: [], crumbs: 0, earned: 0, lastDay: Math.max(0, Math.floor(Number(day) || 0)) };
}

/** 读档归一：坏数据、旧值的形状不对一律当空账，数值取整并夹紧。 */
export function normalizeBankVault(raw: unknown, day = 0): BankVault {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const terms: BankTerm[] = Array.isArray(o.terms)
    ? (o.terms as unknown[])
        .map((t, i) => {
          const r = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
          const days = isTermDays(r.days) ? r.days : 0;
          const amount = int(r.amount);
          const openDay = int(r.openDay) || 1;
          if (!days || !amount) return null;
          const dueDay = Math.max(openDay + days, int(r.dueDay) || openDay + days);
          return {
            id: String(r.id || "b" + (i + 1) + "-" + openDay),
            amount,
            days,
            rate: BANK_TERM_RATE[days],
            openDay,
            dueDay,
          } satisfies BankTerm;
        })
        .filter((x): x is BankTerm => !!x)
        .slice(0, BANK_MAX_TERMS)
    : [];
  const crumbs = Math.max(0, Math.min(999, int(o.crumbs) || Math.floor(Number(o.crumbs) || 0)));
  return {
    demand: int(o.demand),
    terms,
    crumbs,
    earned: int(o.earned),
    lastDay: int(o.lastDay) || int(day),
  };
}

export function termRate(days: BankTermDays): number {
  return BANK_TERM_RATE[days];
}

/** 定期到期利息（整数灵石，向下取整） */
export function termInterest(amount: number, days: BankTermDays): number {
  return Math.floor(int(amount) * BANK_TERM_RATE[days]);
}

/** 未到期支取只按活期日息计息（日数封顶到期日） */
export function earlyInterest(amount: number, daysHeld: number): number {
  return Math.floor(int(amount) * BANK_DEMAND_PER_DAY * Math.max(0, Math.floor(daysHeld)));
}

/** 金库现银：底银 + 活期 + 在存定期本金 */
export function vaultCash(vault: BankVault): number {
  return BANK_BASE_VAULT + vault.demand + vault.terms.reduce((s, t) => s + t.amount, 0);
}

/** 当前活期每日能生多少（整数灵石；零头记在厘里） */
export function demandDailyWhole(vault: BankVault): number {
  return Math.floor((vault.demand * 5 + vault.crumbs) / 1000);
}

/** 当前活期一天的利息零头（厘，给界面显示 "今日息 +X.X" 用） */
export function demandDailyMills(vault: BankVault): number {
  return vault.demand * 5 + vault.crumbs;
}

/** 存一笔活期 */
export function depositDemand(vault: BankVault, amount: number): BankVault {
  const a = int(amount);
  if (a < BANK_MIN_DEMAND) throw Error("活期最少存 " + BANK_MIN_DEMAND + " 灵石");
  return { ...vault, demand: vault.demand + a };
}

/** 取一笔活期 */
export function withdrawDemand(vault: BankVault, amount: number): BankVault {
  const a = int(amount);
  if (a < 1) throw Error("取款至少 1 灵石");
  if (a > vault.demand)
    throw Error("活期不足：账上只有 " + vault.demand + " 灵石");
  return { ...vault, demand: vault.demand - a };
}

/** 新开一笔定期（不动结息状态；调用方先 settleBank） */
export function openTerm(
  vault: BankVault,
  amount: number,
  days: BankTermDays,
  day: number,
): { vault: BankVault; term: BankTerm } {
  const a = int(amount);
  if (a < BANK_MIN_TERM)
    throw Error("定期 " + days + " 日最少存 " + BANK_MIN_TERM + " 灵石");
  if (vault.terms.length >= BANK_MAX_TERMS)
    throw Error("在存定期已有 " + vault.terms.length + " 笔，先取到期的");
  const openDay = int(day) || 1;
  const term: BankTerm = {
    id: "t" + openDay + "-" + (vault.terms.length + 1) + "-" + days + "-" + a,
    amount: a,
    days,
    rate: termRate(days),
    openDay,
    dueDay: openDay + days,
  };
  // 同一天连开两笔同额同期的，编号会撞；兜底加后缀。
  const used = new Set(vault.terms.map((t) => t.id));
  if (used.has(term.id)) {
    let k = 2;
    while (used.has("t" + openDay + "-" + k + "-" + days + "-" + a)) k++;
    term.id = "t" + openDay + "-" + k + "-" + days + "-" + a;
  }
  return { vault: { ...vault, terms: [...vault.terms, term] }, term };
}

/** 定期支取（到期给约定息，未到期只给活期日息） */
export function closeTerm(
  vault: BankVault,
  id: string,
  day: number,
): { vault: BankVault; payout: number; interest: number; matured: boolean; term: BankTerm } {
  const term = vault.terms.find((t) => t.id === id);
  if (!term) throw Error("没有这张存单");
  const now = int(day) || term.openDay;
  const matured = now >= term.dueDay;
  const interest = matured
    ? termInterest(term.amount, term.days)
    : earlyInterest(term.amount, now - term.openDay);
  const payout = term.amount + interest;
  const rest = vault.terms.filter((t) => t.id !== id);
  // 到期或提前支取的本息都落到活期（不再重复计息，只改账）。
  return {
    vault: {
      ...vault,
      demand: vault.demand + payout,
      terms: rest,
      earned: vault.earned + interest,
    },
    payout,
    interest,
    matured,
    term,
  };
}

/**
 * 日结：从 lastDay+1 到 day，逐日给活期结息（0.5%/日，零头转厘），
 * 当天到期的定期把本息转入活期。幂等：day ≤ lastDay 原样返回。
 */
export function settleBank(vault: BankVault, day: number): { vault: BankVault; matured: BankTerm[]; interest: number } {
  const target = int(day);
  if (!target) return { vault, matured: [], interest: 0 };
  if (vault.lastDay <= 0) return { vault: { ...vault, lastDay: target }, matured: [], interest: 0 };
  if (target <= vault.lastDay) return { vault, matured: [], interest: 0 };
  let demand = vault.demand;
  let crumbs = vault.crumbs;
  let earned = vault.earned;
  let terms = vault.terms.slice();
  const matured: BankTerm[] = [];
  let interest = 0;
  for (let d = vault.lastDay + 1; d <= target; d++) {
    const mills = crumbs + demand * 5;
    const whole = Math.floor(mills / 1000);
    crumbs = mills - whole * 1000;
    demand += whole;
    earned += whole;
    interest += whole;
    const due = terms.filter((t) => t.dueDay === d);
    if (due.length) {
      for (const t of due) {
        const add = termInterest(t.amount, t.days);
        demand += t.amount + add;
        earned += add;
        interest += add;
        matured.push(t);
      }
      const ids = new Set(due.map((t) => t.id));
      terms = terms.filter((t) => !ids.has(t.id));
    }
  }
  return {
    vault: { ...vault, demand, terms, crumbs, earned, lastDay: target },
    matured,
    interest,
  };
}

/** 金额清洗：非负整数，超出上限就夹到上限（界面步进用）。 */
export function clampAmount(raw: unknown, max: number): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(n, Math.max(0, Math.floor(Number(max) || 0)));
}

/** 一句话摘要（给「人话」提示与提示词用） */
export function bankLine(vault: BankVault, day: number): string {
  const parts: string[] = [];
  parts.push("活期 " + vault.demand + " 灵石");
  if (vault.terms.length) {
    parts.push(
      "定期 " +
        vault.terms
          .map((t) => t.amount + "（" + t.days + " 日 · 余 " + Math.max(0, t.dueDay - day) + " 日）")
          .join("、"),
    );
  }
  parts.push("金库约 " + vaultCash(vault) + " 灵石");
  return parts.join(" · ");
}
