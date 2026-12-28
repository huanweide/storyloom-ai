import {
  syncWalletToCurrencyItem,
  seedNpcStartingCurrency,
  readCurrencyAmount,
} from "./unified-inventory";
import type { GameItem } from "./types";
import type { Street } from "./town-residents";
type State = Street["state"];
type Sheets = Record<string, any>;
// 城镇按钮与正文共用。只有新货签能生出托运物；同名私人物品不能代交。
export function adventureItems(
  prev: State | undefined,
  next: State,
  items: GameItem[],
  sheets: Sheets,
  me: string,
  wallet: { currency: string; amount: number },
  round: number,
) {
  const source = (id: string) => "托运/" + id;
  let out = items;
  const ids = (s?: State) => [s?.job?.ticket, s?.pairTicket].filter((v): v is string => !!v);
  const before = ids(prev),
    after = ids(next);
  const receipts = next.book.records.filter(
    (r) => !prev?.book?.records.some((p) => p.ticket === r.ticket),
  );
  const money: Record<string, number> = Object.create(null);
  for (const id of before) {
    if (after.includes(id) && !(next.job?.ticket === id && next.job.lost)) continue;
    const r = receipts.find((p) => p.ticket === id);
    if (r?.paid && !out.some((i) => i.source === source(id) && i.owner === r.lead && i.quantity > 0))
      throw Error("原货不在领队手里，不能交差");
    out = out.filter((i) => i.source !== source(id));
  }
  for (const id of after) {
    if (before.includes(id)) continue;
    const owner = id === next.job?.ticket ? next.job.lead : next.partners[0];
    if (!owner || (next.job?.ticket === id && next.job.lost)) continue;
    out = [
      ...out,
      {
        name: "托运货匣",
        owner,
        source: source(id),
        quantity: 1,
        category: "quest",
        acquiredRound: round,
      },
    ];
  }
  for (const r of receipts) {
    if (!r.paid) continue;
    for (const who of [r.lead, r.helper]) {
      const n =
        who === me
          ? wallet.amount
          : (out.some((i) => i.name === wallet.currency && i.owner === who)
              ? readCurrencyAmount(out, who, wallet.currency)
              : seedNpcStartingCurrency(sheets[who])) + (who === r.lead ? r.paid - r.share : r.share);
      out = syncWalletToCurrencyItem(out, who, wallet.currency, n, round);
      if (who !== me) money[who] = n;
    }
  }
  const hurt = next.job?.hurt !== prev?.job?.hurt ? next.job?.hurt : "";
  return { items: out, money, receipts, hurt };
}
export function recordAdventure(sheets: Sheets, update: ReturnType<typeof adventureItems>) {
  const { hurt, money, receipts } = update;
  let dirty = false;
  if (hurt && sheets[hurt] && !sheets[hurt].status?.injury) {
    sheets[hurt].status = { ...sheets[hurt].status, injury: "同行途中负伤" };
    dirty = true;
  }
  for (const r of receipts)
    for (const n of [r.lead, r.helper]) {
      const s = sheets[n];
      if (!s || s.adventureLast?.ticket === r.ticket) continue;
      if (money[n] != null) {
        s.money = money[n];
        if (s.spiritStones != null) s.spiritStones = money[n];
      }
      s.adventureLast = {
        ticket: r.ticket,
        report: r.report,
        partner: n === r.lead ? r.helper : r.lead,
        task: r.task,
      };
      dirty = true;
    }
  return dirty;
}
