/**
 * closing-negotiation.ts —— 全楼盘打烊请离/赶人、自由 LLM 商量留宿与求职入职引擎（服务端）
 *
 * 纯类型与前后端通用纯函数见 ./closing-types.ts（避免客户端打包泄漏 better-sqlite3 / prisma）。
 */
import { createLLMClient, getEffectiveConfig } from "@/core/llm/game-client";
import { townWriter } from "@/core/llm/town-gemini";
import { emptyBrothelState, normalizeBrothelState, type BrothelState } from "./brothel";
import { pactContext, readPacts } from "./pact-ledger";
import {
  cleanClosingStr,
  normalizeClosingLog,
  normalizeTownJobs,
  parseClosingDecision,
  type ClosingDeal,
  type ClosingDecision,
  type ClosingMode,
  type TownJobRecord,
} from "./closing-types";

export * from "./closing-types";

/**
 * 快速聚合同楼盘/同一角色的全部实时记忆（零额外 LLM 调用，纯内存汇总）
 */
export function collectClosingMemory(input: {
  venue: string;
  place: string;
  host: string;
  me: string;
  ext: Record<string, any>;
  v: Record<string, any>;
  sheets: Record<string, any>;
}): string[] {
  const { venue, place, host, me, ext, v, sheets } = input;
  const out: string[] = [];
  const push = (s: unknown) => {
    const t = cleanClosingStr(s, 180);
    if (t && !out.includes(t)) out.push(t);
  };
  const placeKey = place.split(" · ")[0].trim();

  // 1. 进行中或刚结束但未清除的随机交谈（绝不因切出而失忆）
  const scene = v?.night?.scene;
  if (scene && typeof scene === "object") {
    const guest = cleanClosingStr(scene.guest, 40);
    if (!guest || guest === host || host.includes(guest) || guest.includes(host)) {
      const hist = Array.isArray(scene.history) ? scene.history.slice(-4) : [];
      if (hist.length) push(`刚才对话前情：${hist.map((h: unknown) => cleanClosingStr(h, 80)).filter(Boolean).join(" / ")}`);
      if (scene.text) push(`刚才对话最新（${cleanClosingStr(scene.title, 24) || "交谈"}）：${cleanClosingStr(scene.text, 120)}`);
      if (scene.proposal) push(`尚未敲定的条件：${cleanClosingStr(scene.proposal, 100)}`);
    }
  }

  // 2. 本楼盘已有职役 / 契约
  const jobs = normalizeTownJobs(v?.jobs).filter((j) => j.venue === venue && j.holder === me);
  for (const j of jobs.slice(-2)) {
    push(`既有职役：${j.holder}已在${j.place}任「${j.role}」（工钱${j.sharePct}%${j.indenture ? "·死契" : "·活契"}）— ${j.terms}`);
  }
  const br = normalizeBrothelState(ext?.brothel);
  if (venue === "brothel" && br) {
    const member = br.members.find((m) => m.name === me);
    if (member) {
      push(`听雨楼花册在册：${member.name}（${member.tier} · ${member.contract.kind} · 自留${Math.round(member.contract.shareSelf * 100)}%）`);
    }
  }

  // 3. 本楼盘最近赶人/赖着不走记录
  const closingLogs = normalizeClosingLog(v?.closingLog).filter((e) => e.venue === venue || e.host === host);
  for (const e of closingLogs.slice(-4)) {
    push(`第${e.day}日赶人往来（${e.mode === "linger" ? "赖着不走" : "商量"}）：${e.player}说「${e.playerWords}」→ ${e.host}答「${e.reply}」${e.dealTerms ? `［${e.dealTerms}］` : ""}`);
  }

  // 4. 约定账本
  const pactNote = pactContext(readPacts(ext?.pacts), host);
  if (pactNote) push(pactNote.replace(/\s+/g, " ").slice(0, 180));

  // 5. 人物专属记忆（city.people / inn.people）
  const cityMem = v?.city?.people?.[host]?.memory;
  if (Array.isArray(cityMem)) cityMem.slice(-5).forEach((m: unknown) => push(`${host}记得：${cleanClosingStr(m, 120)}`));
  const innNotes = v?.inn?.people?.[host]?.notes;
  if (Array.isArray(innNotes)) innNotes.slice(-4).forEach((m: unknown) => push(`${host}笔记：${cleanClosingStr(m, 120)}`));

  // 6. 双方共知世界事件（npcEvents）
  const events = Array.isArray(ext?.npcEvents) ? ext.npcEvents : [];
  for (const e of events.slice(-40).reverse()) {
    const line = cleanClosingStr(e?.line, 130);
    if (!line) continue;
    const known = Array.isArray(e?.knownBy) ? e.knownBy : [];
    const who = Array.isArray(e?.who) ? e.who : [];
    const hitHost =
      known.includes(host) ||
      who.includes(host) ||
      line.includes(host) ||
      (placeKey && line.includes(placeKey));
    if (hitHost) push(`共知事件：${line}`);
    if (out.length >= 16) break;
  }

  // 7. 角色卡 cityMemory（host 与 me）
  const hostMem = sheets?.[host]?.cityMemory;
  if (Array.isArray(hostMem)) {
    for (const m of hostMem.slice(-5).reverse()) push(`${host}记忆：${cleanClosingStr(m, 120)}`);
  }
  const selfMem = sheets?.[me]?.cityMemory;
  if (Array.isArray(selfMem)) {
    for (const m of selfMem.slice(-12).reverse()) {
      const t = cleanClosingStr(m, 120);
      if (t && (t.includes(host) || (placeKey && t.includes(placeKey)))) push(`主角经历：${t}`);
    }
  }

  return out.slice(0, 16);
}

/**
 * 将已谈妥的求职 / 卖身 / 分成约定真实落盘（兼容听雨楼 brothel.members 与全楼盘 townVisit.jobs）
 */
export function applyTownDeal(input: {
  venue: string;
  place: string;
  host: string;
  me: string;
  day: number;
  round: number;
  deal: ClosingDeal;
  ext: Record<string, any>;
  v: Record<string, any>;
}): {
  jobs: TownJobRecord[];
  brothel?: BrothelState;
  dealNote: string;
  jobLabel?: string;
} {
  const { venue, place, host, me, day, round, deal, ext, v } = input;
  const role = deal.role || (venue === "brothel" ? "楼中杂役" : "帮工");
  const sharePct =
    typeof deal.sharePct === "number" ? Math.max(0, Math.min(100, Math.round(deal.sharePct))) : 30;
  const indenture = deal.indenture === true;
  const placeShort = place.split(" · ")[0].trim() || venue;

  let jobs = normalizeTownJobs(v?.jobs);
  let brothel: BrothelState | undefined;
  let dealNote = `已达成约定：${deal.terms}`;
  let jobLabel: string | undefined;

  if (deal.kind === "hire") {
    const rec: TownJobRecord = {
      venue,
      place: placeShort,
      host,
      holder: me,
      role,
      sharePct,
      indenture,
      terms: deal.terms,
      day,
      round,
    };
    jobs = [...jobs.filter((j) => !(j.venue === venue && j.holder === me)), rec].slice(-24);
    jobLabel = `${placeShort}·${role}（${sharePct}%${indenture ? "·死契" : "·活契"}）`;
    dealNote = `已谈妥入职：${jobLabel} — ${deal.terms}`;

    if (venue === "brothel") {
      const base = normalizeBrothelState(ext?.brothel) ?? emptyBrothelState();
      const shareSelf = Math.round(sharePct) / 100;
      const shareHouse = Math.max(0, Math.min(1, Number((1 - shareSelf).toFixed(2))));
      const nextMember = {
        name: me,
        tier: (indenture ? "清倌" : "粗使") as "清倌" | "粗使",
        entry: (indenture ? "sold" : "willing") as "sold" | "willing",
        joinedRound: Math.max(1, round),
        room: "hall" as const,
        contract: {
          kind: (indenture ? "死契" : "活契") as "死契" | "活契",
          shareHouse,
          shareSelf,
          redeemPrice: indenture ? 200 : 80,
          ...(indenture ? {} : { termDays: 30 }),
        },
        note: `${host}准予入职：${deal.terms}`.slice(0, 160),
      };
      const existingIdx = base.members.findIndex((m) => m.name === me);
      const nextMembers =
        existingIdx >= 0
          ? base.members.map((m, i) => (i === existingIdx ? { ...m, ...nextMember, served: m.served, privatePurse: m.privatePurse } : m))
          : [...base.members, nextMember];
      brothel = {
        ...base,
        members: nextMembers,
        events: [
          ...base.events,
          {
            at: Date.now(),
            round: Math.max(1, round),
            kind: "intake" as const,
            text: `${host}与${me}谈妥入楼：${role}，自留${sharePct}%，${indenture ? "死契" : "活契"}。`.slice(0, 200),
          },
        ].slice(-100),
        updatedAt: Date.now(),
      };
    }
  } else if (deal.kind === "stay") {
    dealNote = `已准暂留：${deal.terms}`;
  }

  return { jobs, ...(brothel ? { brothel } : {}), dealNote, ...(jobLabel ? { jobLabel } : {}) };
}

export async function negotiateClosingStay(input: {
  venue: string;
  room?: string;
  place: string;
  host: string;
  playerName: string;
  words: string;
  itemNames: string[];
  balance: number;
  currency: string;
  relationHint?: string;
  recentMemory?: string[];
  mode?: ClosingMode;
  signal?: AbortSignal;
}): Promise<ClosingDecision> {
  const mode: ClosingMode = input.mode === "linger" ? "linger" : "negotiate";
  const words =
    input.words.trim() ||
    (mode === "linger" ? "我赖在这儿不走了，哪怕打地铺打杂也行，求你别赶我。" : "");
  if (!words) throw Error("先写下你想商量的话。");
  const cfg = townWriter(true) ?? (await getEffectiveConfig().catch(() => null));
  if (!cfg) throw Error("尚未配置故事模型，对方一时无法回应。");

  const payload = {
    place: input.place,
    host: input.host,
    player: input.playerName,
    mode: mode === "linger" ? "赖着不走/软磨硬泡" : "当面商量",
    words: words.slice(0, 500),
    carriedItems: input.itemNames.slice(0, 24),
    wallet: `${input.balance} ${input.currency}`,
    relation: input.relationHint || "寻常客主",
    recentMemory: (input.recentMemory || []).slice(0, 16),
  };

  const result = await createLLMClient(cfg).chat({
    model: cfg.writerModel,
    signal: input.signal,
    json: true,
    temperature: 0.85,
    maxTokens: 520,
    messages: [
      {
        role: "system",
        content:
          "扮演刚打烊的楼盘/店铺掌柜或值守人（host）。客人想留宿、求职、卖身抵工钱、或赖着不走。" +
          "【铁律1·绝不失忆】recentMemory 里写的是你和客人刚发生的全部对话、求职意向、约定与前次赶人往来——你必须明确记得并回应，绝不许装作不认识或忘掉刚才谈过的话！" +
          "【铁律2·干脆有结果】别打太极绕圈子。结合对方开出的实际条件（例如愿只要一成工钱、愿签活契/死契卖身、带了有用物件、情面够或说动了你），直接推进到明确结果：可以 allow 并爽快敲定；若条件差一点可 counter 开出明确价码/条件（cost 写期望金额，否则 0）；若确实不合可 refuse，但也留话口不锁死。" +
          "【铁律3·赖着不走】若 mode 是「赖着不走/软磨硬泡」，按角色性格鲜活回应（心软、拿扫帚唬人、趁机压价收留干活等），可继续纠缠，不要机械赶人。" +
          "若双方当场谈妥了工作/卖身/分成/留店条件，务必填写 deal：{kind:\"hire\"|\"stay\"|\"pact\", role:\"职位\", sharePct:数字0到100表示客人自留分成比例, indenture:true或false是否卖身死契, terms:\"一句话条款\", accepted:true或false}。" +
          "只返回 JSON：{outcome:\"allow\"|\"refuse\"|\"counter\", reply:\"角色口吻1-3句自然回应\", cost:0, memory:\"不超过70字的本次诉求+结果总结\"}（deal 可选，仅在涉及留店/雇佣/约定时填写）。",
      },
      { role: "user", content: JSON.stringify(payload) },
    ],
  });
  input.signal?.throwIfAborted();
  return parseClosingDecision(result.content);
}
