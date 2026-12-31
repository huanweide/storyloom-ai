/** 双向约定。仅由游戏的服务端动作调用。文本模型可议价，不得写入证据和结算。 */
import { z } from "zod";
import { rewardSchema } from "./commission-book";
import { goals, modes, payText, stages, targetText } from "./pact-news";
import { alive, BoardError, canGive, chief, dayOf, mine, purse, type World } from "./commission-sources";
import { isCurrencyItem, syncWalletToCurrencyItem } from "./unified-inventory";
import { applyMoneyChanges, normalizeEconomy } from "./economy";
import { makePromise, MAX_PROMISES } from "./world-promise";
import { appendEvent, type NpcEventKind } from "./world-memory";
import { levelOf, type RelationMap } from "./relation-ledger";
import type { GameItem } from "./types";
import { visitState } from "./town-visit";

const word = z.string().trim().min(1).max(80);
const number = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const termsSchema = z.object({
  freeform: z.boolean().optional(),
  hunt: z.object({
    source:z.enum(["card","rumor"]), aim:z.enum(["find","fight","kill"]), together:z.boolean()
  }).optional(),
  onsite: z.literal(true).optional(), exchange: z.enum(["loan","sale"]).optional(),
  issuer: word, holder: z.string().trim().max(80),
  title: word, text: z.string().trim().min(1).max(800),
  name: z.string().trim().max(80), parent: z.string().trim().max(80),
  reward: rewardSchema, mode: z.enum(["advance", "escrow", "credit"]),
  kind: z.enum(["delivery", "collect", "visit", "deed"]), subject: z.string().trim().max(80),
  recipient: z.string().trim().max(80).optional(), returnProof: z.boolean().optional(),
  until: number.nullable().optional(), witnesses: z.array(word).max(12).optional(),
  faction: z.string().trim().max(40).optional(),
}).superRefine((t, ctx) => {
  if (t.freeform) return;
  if (!t.name.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "name required", path: ["name"] });
  if (!t.subject.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "subject required", path: ["subject"] });
});
export type PactTerms = z.infer<typeof termsSchema>;
const logSchema = z.object({
  action: word, actor: word, line: z.string().max(800), day: number, round: number,
  knownBy: z.array(word), source: word.optional(),
});
export type PactLog = z.infer<typeof logSchema>;
const heldItem = z.object({
  name: word, quantity: z.literal(1), source: z.string(), category: z.string(), acquiredRound: number,
}).passthrough();
const pactSchema = z.object({
  trail:z.object({
    key:word.optional(), lead:word, description:z.string().max(120),
    identified:z.string().optional(), began:number.optional(), result:word.optional(),
    resultRound:number.optional(), joined:z.boolean().optional(), hired:z.boolean().optional(),
    incoming:z.boolean().optional(), alerted:z.boolean().optional(),
    turned:z.boolean().optional(), repelled:z.boolean().optional()
  }).optional(),
  id: word, version: number.positive(), terms: termsSchema,
  stage: z.enum(["draft", "open", "active", "proved", "due", "done", "broken", "expired", "withdrawn"]),
  agreed: z.array(word).max(2), payment: z.enum(["none", "held", "paid", "owed", "refunded"]),
  origin: z.string().max(120), currency: word, round: number, log: z.array(logSchema),
  proof: word.optional(), breacher: word.optional(), xp: number.optional(),
  cargo: word.optional(), held: heldItem.optional(), picked: z.boolean().optional(),
  settledRound: number.optional(), sealedRound: number.optional(),
  history: z.array(termsSchema).optional(),
  requestIds: z.array(word).optional(),
});
export type Pact = z.infer<typeof pactSchema>;
/** 发榜人单方毁约后，任务栏依旧向按时履约的承接人开放。 */
export function workStage(j: Pact): Pact["stage"] {
  return j.stage === "broken" && j.payment === "held" && j.breacher === j.terms.issuer
    ? (j.proof ? "proved" : "active") : j.stage;
}
export type PactBook = { jobs: Pact[]; sequence: number };
export type PactCommand = {
  action: "draft" | "revise" | "agree" | "post" | "take" | "pickup" | "perform" |
    "deliver" | "pay" | "breach" | "withdraw" | "expire" | "tell";
  actor: string; id?: string; version?: number; terms?: PactTerms; reason?: string;
  /** 由服务端从可信战报、事件记录中提取，禁止将用户输入直接传到此处。 */
  event?: string; pending?: boolean; requestId?: string; to?: string;
};
type LedgerWorld = World & { relations?: RelationMap };

export function readPacts(raw?: unknown): PactBook {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Partial<PactBook>;
  const book: PactBook = { jobs: [], sequence: number.safeParse(obj.sequence).data ?? 0 };
  const ids = new Set<string>();
  for (const row of Array.isArray(obj.jobs) ? obj.jobs : []) {
    const entry = pactSchema.safeParse(row);
    if (!entry.success || ids.has(entry.data.id)) continue;
    const job = entry.data;
    ids.add(job.id);
    const n = /^pact-(\d+)$/.exec(job.id);
    if (n && Number.isSafeInteger(+n[1])) book.sequence = Math.max(book.sequence, +n[1]);
    book.jobs.push(job);
  }
  return book;
}

function fail(message: string): never { throw new BoardError(message); }
function unique(names: string[]) { return [...new Set(names.filter(Boolean))]; }
function parties(j: Pact) { return unique([j.terms.issuer, j.terms.holder]); }
function clean(raw?: string) { return raw?.replace(/[\r\n|]/g, " ").trim().slice(0, 180) || ""; }
function exists(w: World, person: string) {
  return person === w.me || (Object.hasOwn(w.sheets, person) && alive(w.sheets[person]));
}
function location(w: World, who: string): string {
  const scene=(w as World & {cityAt?:{place:string;people:string[]}}).cityAt;
  if(scene)return who===w.me||scene.people.includes(who)?scene.place:"";
  if (who === w.me) return w.ext.journey ? "" : w.ext.places?.current || "";
  if (w.ext.partyMembers?.includes(who)) return w.ext.journey ? "" : w.ext.places?.current || "";
  const explicit = w.sheets[who]?.status?.location || w.sheets[who]?.location;
  if (explicit) return explicit;
  const entities = "entities" in w ? w.entities : undefined;
  return !w.ext.journey && Array.isArray(entities) && entities.includes(who) ? w.ext.places?.current || "" : "";
}
function together(w: World, who: string, other: string) {
  const here = location(w, who);
  return !!here && !!other && exists(w, other) && location(w, other) === here;
}

/** 任务栏公开悬赏（stage === "open"）：在场与过路人物均可看到，可主动向发榜人打听、询价或揭榜。 */
export function publicBountyContext(book: PactBook | undefined): string {
  const open = (book?.jobs || []).filter((j) => j.stage === "open");
  if (!open.length) return "";
  const lines = open.slice(-8).map((j) => {
    const t = j.terms;
    const extra = t.freeform
      ? ""
      : `（${[targetText(t), payText(t.reward, j.currency), modes[t.mode]].filter(Boolean).join(" · ")}）`;
    const last = j.log.filter((l) => !["draft", "revise", "post"].includes(l.action)).at(-1)?.line;
    return `- [发榜人：${t.issuer}] 「${t.title}」：${t.text}${extra}${last ? `。近期回帖：${last}` : ""}`;
  });
  return `【任务栏公开悬赏（在场与过路人物均可看到，可主动向发榜人打听、询价、谈条件或揭榜）】\n${lines.join("\n")}`;
}

export function pactContext(book: PactBook | undefined, who: string): string {
  if (!book || !who) return "";
  const lines = book.jobs.flatMap(j => {
    if (j.stage === "open") return [];
    const logs = j.log.filter(l => l.knownBy.includes(who));
    if (!logs.length) return [];
    const latest = logs.slice(-3).map(l => l.line).join("。");
    if (!parties(j).includes(who)) return [latest];
    const t = j.terms;
    if(t.exchange){
      const value=payText(t.reward,j.currency);
      const detail=t.exchange==="loan"
        ?t.holder+"借给"+t.issuer+value+"，第"+t.until+"日还本，不计息"
        :t.issuer+"付"+value+"给"+t.holder+"，购买「"+t.subject+"」一件";
      const state=j.payment==="owed"?"本金已放，仍未还款":j.payment==="paid"?
        (t.exchange==="loan"?"本金已还":"钱货两清"):"未交割";
      return [latest+"。以第"+j.version+"版为准，"+detail+"。"+stages[j.stage]+"，"+state+"。"];
    }
    if(t.freeform){
      return ["「" + t.title + "」：" + t.text + "。近况：" + latest + "。" + stages[j.stage] + "。"];
    }
    const goal = t.kind === "deed" ? t.text : goals[t.kind] + "「" + t.subject + "」";
    const price = "第" + j.version + "版 · " + payText(t.reward,j.currency) + " · " + modes[t.mode];
    const proof = t.returnProof ? "，须回" + j.origin + "交差" : "";
    // 历史回话可能包含开价，角色应按当前版的条款行动。
    return ["「" + t.title + "」" + targetText(t) + "，" + goal + proof + "。近况：" + latest
      + "。报酬按" + price + "，" + stages[j.stage] + "。"];
  });
  const priv = lines.length ? "【此人知晓的约定与见闻，履约和给付必须经任务栏核验】\n" + lines.slice(-10).join("\n") : "";
  const pub = publicBountyContext(book);
  return [priv, pub].filter(Boolean).join("\n");
}


function log(w: World, j: Pact, cmd: PactCommand, line: string, knownBy = parties(j), kind?: NpcEventKind) {
  const audience = unique(knownBy);
  const entry: PactLog = { action: cmd.action, actor: cmd.actor, line, day: dayOf(w), round: w.round, knownBy: audience };
  if (cmd.action === "tell") entry.source = cmd.actor;
  j.log.push(entry);
  if (kind) {
    // 消息的接收人和亲历者分别记录，不能将未在场的主角暗中加到见闻里。
    w.ext.npcEvents = appendEvent(w.ext.npcEvents, {
      kind, who: audience, knownBy: audience, line, round: w.round, weight: "notable", source: "world",
    });
  }
  return j;
}

function trust(w: LedgerWorld, j: Pact, delta: number, reason: string) {
  const other = parties(j).find(name => name !== w.me);
  if (!other || !parties(j).includes(w.me)) return;
  const axes = w.sheets[other]?.relationState?.axes;
  if (axes) axes.trust = Math.min(100, Math.max(0, (Number(axes.trust) || 0) + delta));
  if (w.relations) {
    const level = Math.max(-100, Math.min(100, levelOf(w.relations, other) + delta));
    w.relations[other] = { level, reason };
  }
}

export function tradable(w: World, owner: string, i: GameItem) {
  return (owner === w.me ? mine(i, w.me) : i.owner === owner) && canGive(i)
    && !isCurrencyItem(i,w.currency) && !i.hidden && !/地契|房契/.test(i.name)
    && !w.book.seals.some(s=>s.item===i.name && s.owner===owner);
}
function itemFor(w: World, owner: string, name: string) {
  return w.items.find(i=>i.name===name&&tradable(w,owner,i));
}

function detach(w: World, item: GameItem): GameItem {
  if (item.quantity <= 0 || !w.items.includes(item)) fail("找不到约定的物品。");
  const one = { ...item, quantity: 1 };
  if (--item.quantity === 0) w.items.splice(w.items.indexOf(item), 1);
  return one;
}
function give(w: World, one: GameItem, to: string, from: string, source: string) {
  w.items.push({ ...one, owner: to, quantity: 1, source, hidden: false, equipped: false, from, fromRound: w.round, acquiredRound: w.round });
}

function changeMoney(w: World, who: string, delta: number, j: Pact) {
  if (!Number.isSafeInteger(delta) || j.currency !== w.currency) fail("币种或金额有误，请核对原约。");
  const sheet = w.sheets[who];
  if (who === w.me) {
    const economy = normalizeEconomy(w.ext.economy);
    const before = economy.wallet;
    if (before.currency !== j.currency) fail("钱袋的币种与约定不一致。");
    const { next, rejected } = applyMoneyChanges(before, [{ who, delta, reason: j.terms.title }], who);
    if (rejected.length || next.amount !== before.amount + delta) fail("钱袋余额不足或数额超限。");
    w.ext.economy = { ...economy, wallet: next };
    w.items = syncWalletToCurrencyItem(w.items, who, j.currency, next.amount, w.round);
  } else {
    if (!sheet) fail("当事人已不在这方世界。");
    const balance = purse(w, who, sheet).balance + delta;
    if (!Number.isSafeInteger(balance) || balance < 0) fail(who + "的余额不足或数额超限。");
    sheet.money = balance;
    if (sheet.spiritStones != null) sheet.spiritStones = balance;
    w.items = syncWalletToCurrencyItem(w.items, who, j.currency, balance, w.round);
  }
}

// 抵押的钱物从付款人名下移出，单独保管。给付或退还只认原押物。
function reserve(w: World, j: Pact) {
  const { issuer, reward } = j.terms;
  if (j.payment !== "none" && j.payment !== "owed") fail("该笔报酬已经处理。");
  if (reward.kind === "money") changeMoney(w, issuer, -reward.amount, j);
  else if (reward.kind === "item") {
    const item = itemFor(w, issuer, reward.item);
    if (!item) fail("未找到可给付的「" + reward.item + "」。");
    // 旧存档中的道具可能早于来源和取得轮次字段。押入前补足，防止下一次解析整单丢失。
    j.held = { ...detach(w, item), quantity: 1, source: item.source || "原持有物", category: item.category || "other",
      acquiredRound: number.safeParse(item.acquiredRound).data ?? w.round };
  } else fail("承诺和身份不能交存，请另谈信用担保。");
  j.payment = "held";
}
function release(w: World, j: Pact, refund = false) {
  const { issuer, holder, reward, title } = j.terms;
  const to = refund ? issuer : holder;
  if (j.payment !== "held") fail("任务栏没有这笔押赏。");
  if (reward.kind === "money") changeMoney(w, to, reward.amount, j);
  else if (reward.kind === "item" && j.held?.name === reward.item) {
    if (refund) w.items.push({ ...j.held, owner: issuer });
    else give(w, j.held, holder, issuer, title + " · " + j.id);
    delete j.held;
  } else fail("押赏与原约不符，需要核验。");
  j.payment = refund ? "refunded" : "paid";
}

function canAppoint(w: World, t: PactTerms) {
  const sheet = w.sheets[t.issuer];
  return !!t.faction && !!sheet && chief(sheet) && sheet.faction === t.faction;
}
function payCredit(w: World, j: Pact) {
  const { issuer, holder, faction, reward } = j.terms;
  if (j.payment !== "owed") fail("这笔约定不再欠付。");
  if (reward.kind === "money" || reward.kind === "item") {
    reserve(w, j);
    release(w, j);
  } else if (reward.kind === "promise") {
    const p = makePromise({ by: issuer, to: holder, what: reward.text, madeRound: w.round, assumedDue: true, seed: j.sealedRound || j.round });
    if (!p) fail("承诺缺少可立据的内容。");
    w.ext.promises = [...w.ext.promises || [], { ...p, id: "promise-" + j.id }].slice(-MAX_PROMISES);
  } else {
    if (!faction || !canAppoint(w, j.terms) || reward.forged) fail("尚未取得授予权，伪造的客卿令不能当作正式授职。");
    const token = faction + "客卿令·" + j.id;
    w.book.seals.push({ id: j.id, owner: holder, issuer, item: token, faction, forged: false, exposed: false, seen: [] });
    w.items.push({ name: token, quantity: 1, owner: holder, category: "quest", from: issuer, acquiredRound: w.round,
      source: issuer + "所赠 · " + j.id, bound: "本人凭信", description: faction + "授予的永久客卿凭信。" });
    if (holder === w.me) {
      if (!w.ext.factions?.some(f => f.name === faction) && (w.ext.factions?.length || 0) < 5)
        w.ext.factions = [...w.ext.factions || [], { name: faction, contribution: 0, rank: "永久客卿", joinedRound: w.round }];
    } else {
      const card = w.sheets[holder];
      card.guestFactions = unique([...(Array.isArray(card.guestFactions) ? card.guestFactions : []), faction]);
    }
  }
  j.payment = "paid";
}


function validate(w: World, terms?: PactTerms): PactTerms {
  const parsed = termsSchema.safeParse(terms);
  if (!parsed.success) fail("请补齐双方、地点、目标、凭据和报酬。");
  const t = parsed.data;
  if (t.issuer === t.holder || (t.issuer !== w.me && t.holder !== w.me && !(t.hunt && t.subject===w.me)))
    fail("约定必须由你和另一个人订立。");
  if(t.hunt && (t.exchange || t.kind!=="deed" || t.subject===t.issuer || t.subject===t.holder ||
     t.subject in Object.prototype || t.subject.length>24 || t.subject===t.name))fail("请分开填写地点、当事人和要找的人。");
  if (!exists(w, t.issuer) || (t.holder && !exists(w, t.holder))) fail("找不到可以签下这份约定的当事人。");
  if (t.until != null && t.until < dayOf(w)) fail("所订期限已经过去。");
  if (t.reward.kind === "money" && !Number.isSafeInteger(t.reward.amount)) fail("赏钱数额过大。");
  if(t.exchange){
    if(!t.onsite || !t.holder || t.reward.kind!=="money" || t.returnProof || t.recipient || t.faction)
      fail("交易须当面议定双方和金额。");
    if(t.exchange==="loan"&&(t.kind!=="deed"||t.mode!=="credit"||t.until==null||t.until<=dayOf(w)))
      fail("借款须约定今天以后的还款日。");
    if(t.exchange==="sale"&&(t.kind!=="collect"||t.mode!=="escrow"||!itemFor(w,t.holder,t.subject)))
      fail("卖方已无此物，或物品不可交易。");
    t.title=t.exchange==="loan"?"借款 · "+t.reward.amount+w.currency:"买卖 · "+t.subject;
  }
  if (t.freeform && (t.exchange || t.hunt || t.kind === "delivery"))
    fail("自由约定不能混用交易、追索或送件校验。");
  if (t.kind === "delivery" && (!t.recipient || t.recipient === t.holder || !exists(w, t.recipient)))
    fail("送件须指定真实的收件人。");
  if (t.witnesses) {
    t.witnesses = unique(t.witnesses);
    if (t.witnesses.some(n => !exists(w, n))) fail("请核对见证人的姓名。");
  }
  return t;
}

function witnessHere(w: World, j: Pact, actor: string) {
  return (j.terms.witnesses || []).filter(n => together(w, actor, n));
}
function seal(w: World, j: Pact, cmd: PactCommand) {
  const t = validate(w, j.terms);
  if(t.hunt?.source==="card"&&!j.trail?.incoming){
    const s=w.sheets[t.subject];
    if(!j.trail?.key||s?.pactIdentity!==j.trail.key||!alive(s)||s.relationState?.dead)
      fail("原角色卡已变动，不能按同名者签约。");
  }
  if (!t.holder || !parties(j).every(n => j.agreed.includes(n))) fail("双方尚未同意这一版。");
  if (t.kind === "delivery" && !itemFor(w, t.issuer, t.subject)) fail("委托人手里没有可交付的「" + t.subject + "」。");
  if (t.reward.kind === "guest" && (!canAppoint(w, t) || t.reward.forged)) fail("无法核实客卿身份的授予权。");
  j.origin = location(w, t.issuer) || location(w, w.me) || j.origin;
  if(t.exchange){
    if(t.reward.kind!=="money"||!together(w,t.issuer,t.holder))fail("请双方到场重新确认。");
    const amount=t.reward.amount, sum=amount+j.currency;
    j.sealedRound=w.round;
    const audience=[...parties(j),...witnessHere(w,j,w.me)];
    if(t.exchange==="loan"){
      // 借方是欠付款的 issuer。沿用原来的 pay / breach，还清才结案。
      changeMoney(w,t.holder,-amount,j);
      changeMoney(w,t.issuer,amount,j);
      j.stage="due";
      j.payment="owed";
      return log(w,j,cmd,t.holder+"借给"+t.issuer+sum+"，本金已到账，约定第"+t.until+"日归还。",audience,"promise");
    }
    reserve(w,j);
    const item=itemFor(w,t.holder,t.subject);
    if(!item)fail("卖方已无可交付的物品。");
    give(w,detach(w,item),t.issuer,t.holder,"当面买卖 · "+j.id);
    release(w,j);
    j.stage="done";
    j.settledRound=w.round;
    return log(w,j,cmd,t.issuer+"付给"+t.holder+sum+"，已收下「"+t.subject+"」一件。",audience,"promise_kept");
  }
  if (t.freeform) {
    j.stage = "active";
    j.sealedRound = w.round;
    j.payment = "none";
    const audience = [...parties(j), ...witnessHere(w, j, w.me)];
    return log(w, j, cmd, t.issuer + "与" + t.holder + "立下自由约定「" + t.title + "」第" + j.version + "版。", audience, "promise");
  }
  if ((t.returnProof || t.kind === "delivery" || t.kind === "collect") && !j.origin) fail("先问清委托人的交接地点。");
  if (t.mode !== "credit") {
    reserve(w, j);
    if (t.mode === "advance") release(w, j);
    if (t.kind === "delivery" && !itemFor(w, t.issuer, t.subject)) fail("不能把同一件东西既当押赏又当托送物。");
  }
  j.stage = "active";
  j.sealedRound = w.round;
  const reward = t.reward;
  const value = reward.kind === "money" ? reward.amount + j.currency : reward.kind === "item" ? reward.item :
    reward.kind === "promise" ? reward.text : t.faction + "永久客卿";
  const note = "约定报酬为" + value + (t.mode === "advance" ? "，已先付" : t.mode === "escrow" ? "，已押入任务栏" : "，凭信用完事后再付");
  const audience = [...parties(j), ...witnessHere(w, j, w.me)];
  return log(w, j, cmd, t.issuer + "与" + t.holder + "签下「" + t.title + "」第" + j.version + "版，" + note + "。", audience, "promise");
}
function issuerPresent(w: World, j: Pact) {
  const { issuer, holder } = j.terms;
  if (w.ext.journey && (holder === w.me || issuer === w.me)) return false;
  const where = location(w, issuer) || j.origin;
  return exists(w, issuer) && !!where && location(w, holder) === where;
}
function pickup(w: World, j: Pact, cmd: PactCommand) {
  const { holder, issuer, subject, kind } = j.terms;
  if (kind !== "delivery" || j.picked) fail("这份约定不需要再次取件。");
  if (!issuerPresent(w, j)) fail("取件须与委托人当面交接。");
  const item = itemFor(w, issuer, subject);
  if (!item) fail("委托人手里的托送物已经不在。");
  j.cargo = "托送物 · " + j.id;
  give(w, detach(w, item), holder, issuer, j.cargo);
  j.picked = true;
  return log(w, j, cmd, holder + "从" + issuer + "手中接过「" + subject + "」。", [...parties(j), ...witnessHere(w, j, holder)], "witness");
}

function marked(w: World, owner: string, name: string, source?: string) {
  if (!source) return;
  return w.items.find(i => i.owner === owner && i.name === name && i.source === source && i.quantity === 1
    && !i.damaged && !i.hidden);
}
function receiptSource(j: Pact) { return "原约回执 · " + j.id + " · " + j.version; }

function finish(w: LedgerWorld, j: Pact, cmd: PactCommand, fact: string) {
  const { holder, title, mode } = j.terms;
  if (j.settledRound != null) fail("这份约定已有履约记录。");
  if (j.terms.freeform) {
    j.settledRound = w.round;
    j.stage = "done";
    j.payment = "none";
    const line = fact + "。「" + title + "」已完成。";
    trust(w, j, 3, "如约办成「" + title + "」");
    return log(w, j, cmd, line, [...parties(j), ...witnessHere(w, j, holder)], "promise_kept");
  }
  if (mode === "escrow") release(w, j);
  else if (mode === "credit") j.payment = "owed";
  else if (j.payment !== "paid") fail("未查到先付的转账记录。");
  j.settledRound = w.round;
  j.stage = j.payment === "owed" ? "due" : "done";
  const state = w.ext.townVisit ??= visitState({});
  const xp = state.street.xp[holder] || 0;
  state.street.xp[holder] = Math.min(999, xp + 1);
  j.xp = state.street.xp[holder] - xp;
  const settlement = mode === "escrow" ? "任务栏已自动给付" : mode === "advance" ? "先前已给付" : "等委托人兑现";
  const line = fact + "。「" + title + "」已办成，" + settlement + (j.xp ? "，行旅历练 +1" : "") + "。";
  trust(w, j, 3, "如约办成「" + title + "」");
  return log(w, j, cmd, line, [...parties(j), ...witnessHere(w, j, holder)], "promise_kept");
}

function perform(w: LedgerWorld, j: Pact, cmd: PactCommand) {
  const t = j.terms;
  const { name, subject, kind, issuer, holder, recipient } = t;
  if (t.freeform) {
    return finish(w, j, cmd, holder + "已按自由约定标记完成「" + t.title + "」");
  }
  if (!t.hunt && location(w, holder) !== name) fail("还未抵达「" + name + "」。");
  let fact: string;
  const observers = [holder, ...witnessHere(w, j, holder)];
  if (t.hunt) {
    const h=j.trail, card=w.sheets[subject];
    const self=h?.incoming&&t.hunt.aim==="find"&&subject===w.me&&h.key==="self/"+w.me;
    if(!h?.key || !h.result || !h.identified || (!self&&h.key!==card?.pactIdentity) ||
        (t.hunt.aim==="kill" && (!card.dead || card.exitRound!==h.resultRound)))
      fail("缺少原角色的现场核验或战果，不能凭传闻交差。");
    fact=h.result;
    observers.push(issuer);
  } else if (kind === "delivery") {
    const item = marked(w, holder, subject, j.cargo);
    if (!j.picked || !item || item.from !== issuer) fail("找不到原约经手的托送物，同名物品不能代交。");
    if (!recipient || !together(w, holder, recipient)) fail("指定的收件人不在这里。");
    give(w, detach(w, item), recipient, holder, "送达 · " + j.id);
    observers.push(recipient);
    fact = recipient + "在" + name + "签收了" + holder + "送来的「" + subject + "」";
  } else if (kind === "collect") {
    const item = itemFor(w, holder, subject);
    if (!item) fail("还没有取得可提交的「" + subject + "」。");
    if (t.returnProof) {
      j.cargo = "采集物 · " + j.id;
      const sample = detach(w, item);
      w.items.push({ ...sample, source: j.cargo, owner: holder });
      fact = holder + "在" + name + "备妥了「" + subject + "」";
    } else {
      if (!issuerPresent(w, j)) fail("需要当面交给委托人，请等对方到场。");
      give(w, detach(w, item), issuer, holder, "交获 · " + j.id);
      fact = holder + "把「" + subject + "」交给了" + issuer;
    }
  } else if (kind === "visit") {
    if (subject !== name) {
      if (!together(w, holder, subject) || subject === holder) fail("约定要找的人不在此处。");
      observers.push(subject);
    }
    fact = holder + "已到访" + name + (subject === name ? "" : "，见到" + subject);
  } else {
    const event = clean(cmd.event);
    if (!event || !event.includes(subject) || /没有成功|未能|未死|未完成|只是传言|未找到|未曾|失败告终/.test(event))
      fail("尚无可核实的战果或事迹。");
    fact = holder + "在" + name + "取得凭据：" + event;
  }
  if (!t.returnProof) return finish(w, j, cmd, fact);
  j.stage = "proved";
  j.proof = (kind === "delivery" ? "盖印收条·" : "履约回执·") + j.id;
  w.items.push({ name: j.proof, quantity: 1, category: "quest", owner: holder, source: receiptSource(j),
    acquiredRound: w.round, description: fact, from: kind === "delivery" ? recipient : name, bound: "原约交差" });
  return log(w, j, cmd, fact + "。带回凭据交差。", observers, "witness");
}

function deliver(w: LedgerWorld, j: Pact, cmd: PactCommand) {
  const { holder, issuer, kind, subject, recipient, name } = j.terms;
  if (!issuerPresent(w, j)) fail("须与委托人当面交差。");
  const receipt = marked(w, holder, j.proof || "", receiptSource(j));
  if (!receipt || receipt.custom || receipt.from !== (kind === "delivery" ? recipient : name) || receipt.bound !== "原约交差")
    fail("原约回执缺失或印记不符，暂不结算。");
  if (kind === "collect") {
    const sample = marked(w, holder, subject, j.cargo);
    if (!sample) fail("找不到原先备妥的采集物。");
    give(w, detach(w, sample), issuer, holder, "交获 · " + j.id);
  }
  give(w, detach(w, receipt), issuer, holder, "交差存根 · " + j.id);
  return finish(w, j, cmd, issuer + "核验了" + holder + "交回的「" + j.proof + "」");
}


function breach(w: LedgerWorld, j: Pact, cmd: PactCommand) {
  const { issuer, holder, title } = j.terms;
  if (j.stage === "due" && cmd.actor !== issuer) fail("承接人已经办成，不能再记作违约。");
  // 押赏不能被发榜人单方取回。只有接单人明示弃单或逾期才退押。
  if (j.payment === "held" && cmd.actor === holder) release(w, j, true);
  j.stage = "broken";
  j.breacher = cmd.actor;
  const result = j.payment === "paid" ? "先付款不自动追回" : j.payment === "owed" ? "欠付仍记账" :
    j.payment === "refunded" ? "押赏已退还" : j.payment === "held" ? "押赏继续保管，履约仍可领赏" : "未发生给付";
  const why = clean(cmd.reason).replace(/[。！]+$/u,"");
  const line = cmd.actor + "毁约「" + title + "」" + (why ? "，" + why : "") + "。" + result + "。";
  trust(w, j, -8, cmd.actor + "毁约");
  return log(w, j, cmd, line, [...parties(j), ...witnessHere(w, j, cmd.actor)], "promise_broken");
}

function tell(w: World, j: Pact, cmd: PactCommand) {
  const to = cmd.to;
  if (!to || cmd.actor === to || !together(w, cmd.actor, to)) fail("需要在场的听众。");
  const prev = [...j.log].reverse().find(l => l.knownBy.includes(cmd.actor) && !["draft", "revise"].includes(l.action));
  if (!prev) fail("传话的人不知情。");
  if (prev.knownBy.includes(to)) fail("对方已经知道这条消息。");
  return log(w, j, cmd, cmd.actor + "转述：" + prev.line.slice(0, 240), [cmd.actor, to], "rumor");
}

// 只由追索进度结算调用。反目不能成为发榜人取回押金的捷径。
export function stopPursuit(w: LedgerWorld,j:Pact){
  const n=j.terms.holder;
  if(!j.trail||!n||!["active","proved"].includes(workStage(j))||
     (alive(w.sheets[n])&&!(j.trail.incoming&&j.trail.repelled)))fail("追索尚未中断。");
  const line=n+(j.trail.repelled?"被击退":"已经离场")+"，「"+j.terms.title+"」追索中断。";
  if(j.payment==="held"&&j.breacher!==j.terms.issuer)release(w,j,true);
  j.stage="expired";
  return log(w,j,{action:"expire",actor:j.terms.issuer},line,[...new Set([...parties(j),w.me])],"witness");
}
function transition(w: LedgerWorld, book: PactBook, cmd: PactCommand): Pact {
  const { actor, action } = cmd;
  if (action === "draft") {
    const terms = validate(w, cmd.terms);
    if (actor !== terms.issuer && actor !== terms.holder) fail("只能由当事人提出约定。");
    const id = "pact-" + (++book.sequence);
    const j: Pact = { id, terms, stage: "draft", version: 1, agreed: cmd.pending ? [] : [actor],
      payment: "none", currency: w.currency, origin: location(w, terms.issuer) || location(w, w.me),
      round: w.round, log: [] };
    book.jobs.push(j);
    return log(w, j, cmd, actor + "提出「" + terms.title + "」，待双方确认。");
  }
  const j = book.jobs.find(job => job.id === cmd.id);
  if (!j) fail("找不到这份约定。");
  if (cmd.version !== j.version) fail("条款已经变化，请重读并确认新版本。");
  const t = j.terms;
  const expired = t.until != null && dayOf(w) > t.until;
  if (action === "tell") return tell(w, j, cmd);
  if (action === "take") {
    if (j.stage !== "open" || t.holder || actor === t.issuer || expired) fail("此榜已被揭下或已失效。");
    if (!j.agreed.includes(t.issuer)) fail("发榜人未同意这版。");
    j.terms = { ...t, holder: actor };
    j.agreed = [t.issuer, actor];
    return seal(w, j, cmd);
  }
  if (!parties(j).includes(actor)) fail("你并非这份约定的当事人。");
  if (action === "revise") {
    if (j.stage !== "draft" && j.stage !== "open") fail("原约已封存，不能改写。");
    const terms = validate(w, cmd.terms);
    if (terms.issuer !== t.issuer || (t.holder && terms.holder !== t.holder))
      fail("更换当事人请另立约定。");
    j.history = [...(j.history || []), t].slice(-20);
    j.version++;
    j.agreed = cmd.pending ? [] : [actor];
    j.terms = terms;
    j.stage = "draft";
    return log(w, j, cmd, actor + "修改了条款，之前的同意已失效。");
  }
  if (action === "withdraw") {
    if (!["draft", "open"].includes(j.stage)) fail("已经签下的约定不能撤回。");
    j.stage = "withdrawn";
    return log(w, j, cmd, actor + "撤回了「" + t.title + "」。");
  }
  if (action === "pay") {
    if (actor !== t.issuer || !["due", "broken"].includes(j.stage) || j.payment !== "owed")
      fail("此刻没有需要你给付的欠款。");
    payCredit(w, j);
    if (j.stage === "due") j.stage = "done";
    return log(w, j, cmd, actor + (t.exchange==="loan"?"已归还「"+t.title+"」本金。":"已兑现「"+t.title+"」的报酬。"), parties(j), "promise_kept");
  }
  const protectedClaim = workStage(j) !== j.stage;
  if (action === "expire") {
    if (!expired || (!["draft", "open", "active", "proved"].includes(j.stage) && !protectedClaim))
      fail("这份约定不能按逾期结案。");
    if (j.payment === "held") release(w, j, true);
    if (!protectedClaim) j.stage = "expired";
    return log(w, j, cmd, "「" + t.title + "」已逾期，未按期完成。", parties(j), "witness");
  }
  if (expired) fail("原约期限已过，请核对交期。");
  if (action === "post") {
    if (j.stage !== "draft" || t.holder || actor !== t.issuer) fail("只有未指定承接人的草案可以挂榜。");
    j.stage = "open";
    j.agreed = [actor];
    return log(w, j, cmd, actor + "公开挂出「" + t.title + "」，候人揭榜。");
  }
  if (action === "agree") {
    if (j.stage !== "draft" || !t.holder) fail("这不是待确认的双人草案。");
    if (j.agreed.includes(actor)) fail("你已同意这版，请等对方答复。");
    j.agreed.push(actor);
    if (j.agreed.length === 2) return seal(w, j, cmd);
    return log(w, j, cmd, actor + "同意第" + j.version + "版，仍待另一方确认。");
  }
  if (j.stage === "due" && action === "breach") return breach(w, j, cmd);
  if (!["active", "proved"].includes(j.stage) && !protectedClaim) fail("这份约定当前不能履行或已经结案。");
  if (action === "breach") {
    if (protectedClaim && actor === t.issuer) fail("已经记过这次毁约。");
    return breach(w, j, cmd);
  }
  if (actor !== t.holder) fail("应由承接人本人操作。");
  if (action === "deliver" && j.proof) return deliver(w, j, cmd);
  if (j.proof) fail("已经拿到凭据，请回去交差。");
  if (action === "pickup") return pickup(w, j, cmd);
  if (action === "perform") return perform(w, j, cmd);
  return fail("还没有可交回的凭据。");
}

/** 从已核验的角色、位置和钱包执行一步。只在全部检查成功后发布副本，避免失败半途扣钱。 */
export function pactAction(w: LedgerWorld, cmd: PactCommand): Pact {
  if (!cmd.actor || !exists(w, cmd.actor)) fail("找不到能够履约的当事人。");
  const book = readPacts(w.ext.pacts);
  if (cmd.requestId) {
    if (!word.safeParse(cmd.requestId).success) fail("操作编号有误。");
    const old = book.jobs.find(j => j.requestIds?.includes(cmd.requestId!));
    if (old) {
      if ((cmd.id && cmd.id !== old.id) || !parties(old).includes(cmd.actor)) fail("操作编号与原约不符。");
      return old;
    }
  }
  const copy: LedgerWorld = {
    ...w, ext: { ...w.ext, pacts: book, townVisit: w.ext.townVisit ? structuredClone(w.ext.townVisit) : undefined },
    book: { ...w.book, seals: w.book.seals.slice() },
    items: w.items.map(item => ({ ...item })), sheets: structuredClone(w.sheets),
    relations: w.relations && { ...w.relations },
  };
  const job = transition(copy, book, cmd);
  if (cmd.requestId) job.requestIds = [...job.requestIds || [], cmd.requestId].slice(-48);
  if (!pactSchema.safeParse(job).success) fail("约定数据缺失，本轮未动用钱物。");
  w.ext = copy.ext;
  w.items = copy.items;
  w.sheets = copy.sheets;
  w.book = copy.book;
  if (copy.relations) w.relations = copy.relations;
  return job;
}

