/**
 * closing-negotiation.ts —— 场所打烊时店员请离与玩家自由 LLM 商量留宿
 *
 * 原则：
 *   - 绝无固定成功概率或固定买通价码，完全由当前有效故事模型结合角色、关系、随身物与玩家说辞裁决；
 *   - 模型失败/超时/断线绝不误扣钱囊、不误放行；
 *   - 允许留宿后记录在 townVisit.closingStay（限当前日与时段）。
 */
import { createLLMClient, getEffectiveConfig } from "@/core/llm/game-client";
import { townWriter } from "@/core/llm/town-gemini";

export type ClosingOutcome = "allow" | "refuse" | "counter";

export interface ClosingDecision {
  outcome: ClosingOutcome;
  reply: string;
  cost: number;
}

export interface ClosingStayRecord {
  venue: string;
  day: number;
  period: number;
  host: string;
  reply: string;
}

const DEFAULT_HOSTS: Record<string, string> = {
  brothel: "九娘",
  inn: "掌柜",
  workshop: "东家",
  market: "铺中伙计",
  "erotic-shop": "掌柜",
  arena: "值守教头",
};

export function closingHostOf(venue: string, presentPeople: string[] = []): string {
  const preferred = DEFAULT_HOSTS[venue];
  if (preferred && presentPeople.includes(preferred)) return preferred;
  const shopkeeper = presentPeople.find((n) => /掌柜|九娘|东家|老板|主事|伙计|管事/.test(n));
  if (shopkeeper) return shopkeeper;
  return preferred || "值守伙计";
}

export function isClosingStayAllowed(
  rawStay: unknown,
  venue: string,
  day: number,
  period: number,
): ClosingStayRecord | null {
  if (!rawStay || typeof rawStay !== "object") return null;
  const r = rawStay as Record<string, unknown>;
  if (r.venue !== venue) return null;
  if (r.day !== day || r.period !== period) return null;
  if (typeof r.host !== "string" || !r.host.trim()) return null;
  return {
    venue,
    day,
    period,
    host: r.host.trim(),
    reply: typeof r.reply === "string" ? r.reply.trim() : "",
  };
}

export function parseClosingDecision(raw: string): ClosingDecision {
  const cleaned = String(raw || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw Error("对方一时没听清你的话，请再说一遍。");
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw Error("对方一时没听清你的话，请再说一遍。");
  }
  const outcome = String(obj.outcome || "").trim();
  if (outcome !== "allow" && outcome !== "refuse" && outcome !== "counter") {
    throw Error("对方一时拿不定主意，请换个说法再商量。");
  }
  const reply = typeof obj.reply === "string" && obj.reply.trim() ? obj.reply.trim().slice(0, 220) : "";
  if (!reply) throw Error("对方没有应声，请再说一遍。");
  const rawCost = Number(obj.cost ?? 0);
  const cost = Number.isSafeInteger(rawCost) && rawCost > 0 ? Math.min(rawCost, 99999) : 0;
  return { outcome, reply, cost };
}

export async function negotiateClosingStay(input: {
  venue: string;
  place: string;
  host: string;
  playerName: string;
  words: string;
  itemNames: string[];
  balance: number;
  currency: string;
  relationHint?: string;
  signal?: AbortSignal;
}): Promise<ClosingDecision> {
  const words = input.words.trim();
  if (!words) throw Error("先写下你想商量的话。");
  const cfg = townWriter(true) ?? (await getEffectiveConfig().catch(() => null));
  if (!cfg) throw Error("尚未配置故事模型，对方一时无法回应。");

  const payload = {
    place: input.place,
    host: input.host,
    player: input.playerName,
    words: words.slice(0, 500),
    carriedItems: input.itemNames.slice(0, 24),
    wallet: `${input.balance} ${input.currency}`,
    relation: input.relationHint || "寻常客主",
  };

  const result = await createLLMClient(cfg).chat({
    model: cfg.writerModel,
    signal: input.signal,
    json: true,
    temperature: 0.85,
    maxTokens: 320,
    messages: [
      {
        role: "system",
        content:
          "扮演刚打烊的店铺掌柜/值守人员（host），客人想商量留宿一晚或再待片刻。" +
          "根据对方说辞、随身之物（carriedItems）、钱囊与交情自主裁决。" +
          "不要用固定价码或固定概率；若对方真带了你有用的东西、情面够或说服了你，可以 allow；" +
          "若条件不够但愿意谈，可以 counter 并说明你想要什么（cost 可写期望金额，否则 0）；否则 refuse 并礼貌请对方离店。" +
          "只返回 JSON：{outcome:\"allow\"|\"refuse\"|\"counter\", reply:\"角色口吻一两句自然回应\", cost:0}。",
      },
      { role: "user", content: JSON.stringify(payload) },
    ],
  });
  input.signal?.throwIfAborted();
  return parseClosingDecision(result.content);
}
