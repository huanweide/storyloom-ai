/**
 * 传音 · 少传音 / 转述失真（v3.39.0）
 *
 * 用户原话（2026-12-20）：
 *   「注意传音目前太频繁了，没什么事就这样吧，与故事目前进行无关就少传音，
 *    主角产生互动后可以再传音，比如主角传音 A，告诉神君，我 tm 跑了，有没有追我，
 *    那么 A 有可能假装传音 / 夸大事实 / 很急赶紧通知神君——这样的信息传递不是原话 1:1，人机感……
 *    一个他们暗中的阴谋：C 认可，并且让 A 盯着他，她跑就抓住。」
 *
 * 这个模块不替模型写台词：它只提供三样确定性的东西——
 *   ① 降噪闸：哪些刚发生的话「值得被转述」（与故事正在推进的事有关、够重），
 *      无关紧要的寒暄不问、不递、不转；
 *   ② 失真清单：一个人把听来的话传给第三人时，可能「压下不报 / 夸大 / 急报 / 嘲讽 / 说谎 / 如实」；
 *   ③ 提示词片段：把「少传音」「不是原话 1:1」写成明确的规矩，交给 drama 提示词。
 */

import type { RemoteThread } from "./world-inbox";

export const GOSSIP_DISTORTIONS = ["truth", "downplay", "exaggerate", "urgent", "mock", "lie"] as const;
export type GossipDistortion = (typeof GOSSIP_DISTORTIONS)[number];

export const GOSSIP_LABELS: Record<GossipDistortion, string> = {
  truth: "如实",
  downplay: "压下不报 / 轻描淡写",
  exaggerate: "夸大",
  urgent: "急着报信",
  mock: "冷嘲 / 当笑话讲",
  lie: "说谎",
};

/** 值得转述的「重事」：逃跑、杀、抓、秘密、去处、钱、东西、身份…… */
const HEAVY_TALK_RE = /跑|逃|走人|离开|走了|动手|杀|死|抓|截住|截|追|盯着|跟住|知道|发现|秘密|阴谋|圣殿|去处|东西|拿到|偷|藏|救|药|毒|债|身份|真相|下落|出事|危险|救命|别告诉|别说出去|只告诉你|出逃|出关|闭关|不见了|失踪/;

/**
 * 这句话值不值得被传出去：只有「重事」才值得，寒暄、问安、闲聊一律不值得。
 * 宁缺毋滥：不确定就不传（返回 false）。
 */
export function isWorthGossip(text: string): boolean {
  const s = String(text || "").trim();
  if (s.length < 4) return false;
  return HEAVY_TALK_RE.test(s);
}

/** 把「主角传给谁的话」挑出来给传音房看：只带与故事有关的、最近几条。 */
export function recentPlayerChats(
  threads: RemoteThread[] | undefined,
  playerName: string,
  max = 4
): Array<{ from: string; to: string; text: string; round: number }> {
  const me = String(playerName || "").trim();
  if (!me) return [];
  const all: Array<{ from: string; to: string; text: string; round: number }> = [];
  for (const t of threads || []) {
    const msgs = Array.isArray(t.messages) ? t.messages : [];
    for (const m of msgs) {
      if (!m || !m.text) continue;
      if (m.from !== me && (t.kind === "dm" ? t.with !== me : !(t.members || []).includes(me))) continue;
      // 收信人：私聊取对方；群聊不猜（只记「群」）
      const to = t.kind === "dm" ? (t.with === me ? m.from : t.with) : t.with || "群";
      if (m.from === me) all.push({ from: me, to, text: String(m.text).slice(0, 120), round: Number(m.round) || 0 });
    }
  }
  return all
    .filter((l) => l.from === me) // 只取主角自己说出去的话——NPC 之间的转述在正文/最近传音里
    .filter((l) => isWorthGossip(l.text))
    .slice(-max);
}

/** 传音房的三条新规矩：拼进 buildNpcDramaPrompt 的 system。 */
export const GOSSIP_RULES: string[] = [
  "12. 传音要少而准：绝大多数拍，人都在过自己的日子——没有新的、与收信人切身相关的事，就一条也不写（输出 []）。宁缺毋滥，别为了交差硬凑；同一件事不要重复通报；没有由头的寒暄、问安、闲话不写。",
  "13. 传音不是把话原样搬一遍：主角或旁人刚说的话，经一个人的嘴传到另一个人那里时，会带上这个人的立场与私心——他可能压下不报、轻描淡写、夸大其词、急着报信、冷嘲热讽，甚至说谎。写的是他会说出口的话，不是原话复述。",
  "14. 若传出的话里藏着一件「事」（例如：把某人送去圣殿、先盯着谁、她一跑就截住、把消息瞒下来），请在该条上加一个 plot 对象：{\"target\":\"被图谋的人\",\"goal\":\"一句话说清他们要做什么\"}。plot 是暗中的盘算，不写进 text 里明说。没有暗中的事就不要带 plot。",
];

/** 给提示词的小节：最近主角传出去的话（只列重的；给转述与暗谋当原料）。 */
export function gossipMaterialLines(
  lines: Array<{ from: string; to: string; text: string; round: number }>
): string[] {
  if (!lines.length) return [];
  return [
    "【主角最近传出去的几句话（旁人可能已经听见/被转告——但谁听说了什么，要按他们认得的人与立场来定，不可全知）】",
    ...lines.map((l) => `- ${l.round ? `第${l.round}轮 ` : ""}${l.from} → ${l.to}：「${l.text}」`),
  ];
}

/** 校验失真标签（模型漏写或不认识 → 不猜，返回 undefined）。 */
export function normalizeDistortion(raw: unknown): GossipDistortion | undefined {
  const s = String(raw ?? "").trim();
  if (!s) return undefined;
  if ((GOSSIP_DISTORTIONS as readonly string[]).includes(s)) return s as GossipDistortion;
  // 中文别名
  if (s === "如实" || s === "原样") return "truth";
  if (s === "压下" || s === "轻描淡写" || s === "不报") return "downplay";
  if (s === "夸大" || s === "添油加醋") return "exaggerate";
  if (s === "急报" || s === "急着报信") return "urgent";
  if (s === "嘲讽" || s === "冷嘲") return "mock";
  if (s === "说谎" || s === "撒谎") return "lie";
  return undefined;
}
