/** 世界委托的存档协议。凭信的底账仅供服务端核验，不能随榜单下发。 */
import { z } from "zod";
import type { AttemptOutcome } from "./attempt";

const line = (max: number) => z.string().trim().min(1).max(max);
const short = line(80);
const num = z.number().int().nonnegative();
export const rewardSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("money"), amount: num.positive() }),
  z.object({ kind: z.literal("item"), item: short }),
  z.object({ kind: z.literal("promise"), text: short.max(40) }),
  z.object({ kind: z.literal("guest"), forged: z.boolean() }),
]);
export type Reward = z.infer<typeof rewardSchema>;
const entry = z.object({
  id: short, source: short, origin: short, issuer: short, faction: z.string().max(40),
  title: short, letter: line(240), reward: rewardSchema, currency: short,
  proof: z.enum(["report", "item", "deed"]), verb: short.optional(), subject: short.max(32),
  posted: num, until: num.nullable(), stranger: z.boolean(), stage: z.enum(["open", "taken"]),
  kept: z.boolean().optional(), sourceText: line(160).optional(),
  holder: short.optional(), acceptedState: short.optional(), evidence: line(160).optional(),
  destination: short.max(24).optional(), parent: short.max(24).optional(),
});
export type Commission = z.infer<typeof entry>;
const seal = z.object({
  id: short, owner: short, item: short, faction: short, issuer: short, forged: z.boolean(),
  seen: z.array(short), exposed: z.boolean(),
});
const history = z.object({ id: short, title: short, issuer: short, source: short, subject: short.optional(), proof: short.optional(), verb: short.optional(), note: line(140) });
const book = z.object({
  jobs: z.array(entry), seals: z.array(seal), history: z.array(history),
  lastListen: z.string().max(130), sequence: num,
});
export type CommissionBook = z.infer<typeof book>;
export function readBook(raw?: unknown): CommissionBook {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Partial<CommissionBook>;
  function rows<T>(schema: z.ZodType<T>, input: unknown): T[] {
    if (!Array.isArray(input)) return [];
    return input.flatMap(x => { const r = schema.safeParse(x); return r.success ? [r.data] : []; });
  }
  return {
    jobs: rows(entry, obj.jobs), seals: rows(seal, obj.seals), history: rows(history, obj.history).slice(-40),
    lastListen: typeof obj.lastListen === "string" ? obj.lastListen.slice(0, 130) : "",
    sequence: num.safeParse(obj.sequence).data ?? 0,
  };
}

export function wages(j: Commission) {
  const r = j.reward;
  switch (r.kind) {
    case "money": return r.amount + " " + j.currency;
    case "item": return r.item + " × 1";
    case "promise": return "一诺 · " + r.text;
    case "guest": return j.faction + "永久客卿令";
  }
}

export function closeJob(b: CommissionBook, j: Commission, note: string) {
  b.jobs = b.jobs.filter(x => x.id !== j.id);
  b.history = [...b.history, { id: j.id, title: j.title, issuer: j.issuer, source: j.source, subject: j.subject, proof: j.proof, verb: j.verb, note }].slice(-40);
}

/** 情报委托收的是带回的消息。只采信揭榜以后的正文，不读玩家指令，也不把“提到过”判作杀敌成功。 */
export function recordReports(b: CommissionBook, owner: string, text: string,
  turn?: { intent: string; outcome: AttemptOutcome; place?: string }) {
  const lines = text.split(/(?<=[。！？])|\n/).map(x => x.trim()).filter(x => x && !/[？?]$/.test(x));
  for (const job of b.jobs) {
    if (job.stage !== "taken" || job.holder !== owner || job.proof === "item" || job.evidence) continue;
    // 只认履约地点当场取得的证据，防止远处随口提及就算办成。
    if (job.destination && turn?.place !== job.destination) continue;
    if (turn?.outcome === "blocked" || turn?.outcome === "fatal") continue;
    if (job.proof === "deed" && (!turn || !["gained", "costly"].includes(turn.outcome) ||
        !job.verb || !turn.intent.includes(job.verb) || !turn.intent.includes(job.subject))) continue;
    const line = lines.find(x => x.includes(job.subject) && x.length >= job.subject.length + 5 &&
      !/没有线索|一无所获|毫无头绪|未能查|尚未|没打听|没找到|要去打听|去调查|不知所踪|悬赏榜|想打听|去打听|打算|仍在寻找|未见|没见过|一无所知|未打听到/.test(x));
    if (line) job.evidence = line.slice(Math.max(0, line.indexOf(job.subject) - 54)).slice(0, 150);
  }
  return b;
}

export function commissionContext(b: CommissionBook | undefined, who: string) {
  if (!b || !who) return "";
  const lines = b.jobs.filter(j => j.holder === who && j.stage === "taken").map(j =>
    j.issuer + "托你办「" + j.title + "」：" + j.letter +
    (j.destination ? "。须亲至" + [j.parent, j.destination].filter(Boolean).join("·") + "办理，未抵达前不算完成" : "") + "。需" +
    (j.proof === "item" ? "交付一件" : j.proof === "deed" ? j.verb : "带回有关下列事物的新情报：") + j.subject +
    "。报酬为" + wages(j) + "，只由悬赏榜交差结算，正文不得提前发钱、发物或授衔。");
  for (const s of b.seals.filter(s => s.owner === who)) {
    if (!s.forged) lines.push(who + "是" + s.faction + "永久客卿。");
    if (s.seen.length) lines.push(s.seen.slice(-8).join("、") + "看过" + s.item + (s.exposed ? "，已识破伪造。" : "。"));
  }
  return lines.length ? "【人物委托与凭信，以下为游戏事实】\n" + lines.join("\n") : "";
}

