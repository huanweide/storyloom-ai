// 委托只保存承诺和收据，时间用游戏时钟，货签与显示名称分离。
export type Duty = "护送" | "验货" | "交涉";
export function duty(text: string, fallback: Duty = "护送"): Duty {
  return /验货|查验|辨认|鉴定|核对/.test(text)
    ? "验货"
    : /交涉|说服|问路|谈价|谈判/.test(text)
      ? "交涉"
      : /护卫|护人|保人|护送|护货|保货|掩护|保护|挡住/.test(text)
        ? "护送"
        : fallback;
}
const cut = (v: unknown) => (typeof v === "string" ? v.slice(0, 96) : "");
const amount = (n: unknown, fallback = 0) =>
  Number.isSafeInteger(n) && Number(n) >= 0 ? Number(n) : fallback;
export function contract(j: any) {
  return {
    ticket: cut(j.ticket),
    deadline: amount(j.deadline),
    duty: duty(cut(j.duty)),
    fixed: !!j.fixed,
    proof: cut(j.proof),
    hurt: cut(j.hurt),
    lost: !!j.lost,
  };
}
export function ledger(r: any) {
  const balances: Record<string, number> = Object.create(null);
  for (const [name, n] of Object.entries(r?.balances || {}))
    if (name.length <= 40) balances[name] = amount(n);
  const records: {
    ticket: string;
    lead: string;
    helper: string;
    task: string;
    report: string;
    hurt: string;
    paid: number;
    share: number;
  }[] = [];
  for (const v of Array.isArray(r?.records) ? r.records.slice(-12) : []) {
    if (v && cut(v.ticket))
      records.push({
        ticket: cut(v.ticket),
        lead: cut(v.lead),
        helper: cut(v.helper),
        task: cut(v.task),
        report: cut(v.report),
        hurt: cut(v.hurt),
        paid: amount(v.paid),
        share: amount(v.share),
      });
  }
  return { balances, records, fund: amount(r?.fund, 3000) };
}
type Book = ReturnType<typeof ledger>;
export function settle(
  book: Book,
  j: ReturnType<typeof contract>,
  lead: string,
  helper: string,
  task: string,
  now: number,
  player = false,
) {
  if (!j.proof || !j.ticket) throw Error("尚未实际出力，先在正文行动或选择分工");
  if (book.records.some((r) => r.ticket === j.ticket)) throw Error("此货签已结清");
  const late = !!j.deadline && now > j.deadline;
  const paid = j.lost || late ? 0 : 30;
  if (book.fund < paid) throw Error("委托方余款不足");
  const share = paid ? (j.fixed ? 6 : 12) : 0;
  book.fund -= paid;
  book.balances[lead] = (book.balances[lead] || 0) + paid - share;
  if (!player) book.balances[helper] = (book.balances[helper] || 0) + share;
  const report =
    task +
    " · " +
    j.proof +
    (j.hurt ? "，" + j.hurt + "受伤" : "") +
    (j.lost ? "，货物遗失" : "") +
    (late ? "，误期" : "") +
    (!paid ? "，未领酬劳" : "，已交付");
  book.records = [
    ...book.records.slice(-11),
    { ticket: j.ticket, lead, helper, task, report, hurt: j.hurt, paid, share },
  ];
  return { share, report };
}
export function capable(s: any) {
  return (
    !!s &&
    s.status?.hp !== 0 &&
    !s.incapacitated &&
    !/昏迷|濒死|无法行动|重伤不起/.test(String(s.status?.injury || ""))
  );
}
export function support(s: any, role: Duty) {
  const found = s?.powerPanel?.arts?.find(
    (a: any) =>
      duty([a.name, a.desc].join(" "), "护送") === role &&
      (role !== "护送" || /护|挡|守|盾|格斗|剑/.test(a.name + a.desc)),
  );
  return (
    found?.name ||
    ((/镖|武师|守卫/.test(s?.role) && role === "护送") ||
    (/商|掌柜|东家/.test(s?.role) && role !== "护送")
      ? s.role
      : "")
  );
}
