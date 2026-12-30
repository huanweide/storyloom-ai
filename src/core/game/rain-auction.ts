// 实物仍在统一行囊，以唯一柜号暂管。票据不能单独生成物品。
export type Ticket = {
  id: string; city: string; name: string; seller: string; currency: string;
  reserve: number; value: number; starts: number; sealed: boolean; mask: boolean;
  promise?: boolean; due?: number; redeem?: number; borrower?: string; slot?: string;
};
export type Estimate = {
  asset: string; name: string; keeper: string; amount: number; days: number;
  day: number; currency: string; city: string; remove: boolean; raised: boolean;
  swap?: {id:string;name:string;due:number;redeem:number};
};
export type AuctionContract = {
  id: string; text: string; by: string; to: string; permanent: boolean; kept?: boolean; own?: boolean;
};
export type Reaction = { person: string; day: number; stance: string; note: string };

export type RainLot = {
  fingerprint: string;
  name: string;
  seller: string;
  currency: string;
  reserve: number;
  price: number;
  leader: string;
  seats: string[];
  sealed?: boolean;
  day?: number;
  ticket?: string;
  venue?: string;
  inspected?: boolean;
  interference?: {kind:"caught";seat?:never} | {kind:"intercept"|"feint";seat:string};
};
export type RainReceipt = {
  name: string;
  seller: string;
  buyer: string;
  price: number;
  currency: string;
  round: number;
  voided: boolean;
};
export type RainAuctionState = {
  serial: number;
  masked: boolean;
  active?: RainLot;
  lines: string[];
  ledger: RainReceipt[];
  tickets: Ticket[];
  contracts: AuctionContract[];
  reactions: Reaction[];
  quote?: Estimate;
  claimed: string[];
};
const word = (value: unknown, max = 80): value is string =>
  typeof value === "string" && value.length <= max && !!value.trim();
const number = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;

export function normalizeRainAuction(raw: unknown): RainAuctionState | undefined {
  if (!raw || typeof raw !== "object") return;
  const data = raw as Partial<RainAuctionState>;
  if (!number(data.serial)) return;
  const ledger: RainReceipt[] = [];
  if (Array.isArray(data.ledger)) {
    for (const row of data.ledger.slice(0, 24)) {
      if (row && word(row.name) && word(row.seller) && word(row.currency) && number(row.round)
        && number(row.price) && (row.price ? word(row.buyer) : row.buyer === "")) {
        ledger.push({ name: row.name, seller: row.seller, buyer: row.buyer, price: row.price,
          round: row.round, currency: row.currency, voided: row.voided === true });
      }
    }
  }
  const rows = <T>(list: T[] | undefined): T[] => Array.isArray(list) ? list.filter(x => x && typeof x === "object") : [];
  const seen = new Set<string>();
  const tickets = rows(data.tickets).filter(t => {
    if (!word(t.id) || !/^柜存#[1-9]\d*$/.test(t.id) || seen.has(t.id) ||
        !word(t.name) || !word(t.city) || !word(t.seller) || !word(t.currency) ||
        !number(t.reserve) || !t.reserve || t.reserve > 1000000 || !number(t.value) || !t.value ||
        !number(t.starts) || (t.due !== undefined && (!number(t.due) || !number(t.redeem) || !word(t.borrower)))) return false;
    seen.add(t.id);
    return true;
  });
  const q = data.quote;
  const state: RainAuctionState = {
    tickets,
    reactions: rows(data.reactions).filter(x=>word(x.person)&&word(x.stance)&&word(x.note,160)&&number(x.day)).slice(-40),
    contracts: rows(data.contracts).filter(x=>word(x.id)&&word(x.by)&&word(x.to)&&word(x.text)),
    claimed: Array.isArray(data.claimed) ? data.claimed.filter(x=>word(x,160)).slice(-64) : [],
    ...(q && word(q.name) && word(q.asset,160) && word(q.keeper) && word(q.currency) && word(q.city) &&
      number(q.day) && number(q.amount) && q.amount && number(q.days) && q.days<=30 && (q.swap===undefined || q.swap && word(q.swap.id) && word(q.swap.name)
      && number(q.swap.due) && number(q.swap.redeem) && q.days>0) ? {quote:q} : {}),
    serial: data.serial, masked: data.masked === true, ledger,
    lines: Array.isArray(data.lines) ? data.lines.filter(line => word(line, 240)).slice(-10) : [],
  };
  const a = data.active;
  if (a && word(a.fingerprint) && /^[a-f0-9]{64}$/.test(a.fingerprint) && word(a.name) &&
    word(a.seller) && word(a.currency) && number(a.reserve) && a.reserve > 0 && a.reserve <= 1000000 &&
    number(a.price) && a.price <= 2000000 && Array.isArray(a.seats) && a.seats.length <= 6 &&
    a.seats.every(n => word(n) && n !== a.seller) && new Set(a.seats).size === a.seats.length &&
    (a.price === 0 ? a.leader === "" : a.price >= a.reserve && a.seats.includes(a.leader))) {
    state.active = { fingerprint: a.fingerprint, name: a.name, seller: a.seller, currency: a.currency,
      reserve: a.reserve, price: a.price, leader: a.leader, seats: [...a.seats],
      day: number(a.day) ? a.day : undefined, ticket: word(a.ticket) ? a.ticket : undefined,
      venue: word(a.venue) ? a.venue : undefined, sealed: a.sealed === true, inspected: a.inspected === true };
    const ix=a.interference;
    if(a.sealed===true && ix) {
      if(ix.kind==="caught")state.active.interference={kind:"caught"};
      else if((ix.kind==="intercept"||ix.kind==="feint")&&a.seats.includes(ix.seat))
        state.active.interference={kind:ix.kind,seat:ix.seat};
    }
  }
  return state;
}
