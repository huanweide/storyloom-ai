/**
 * party-encounter.ts —— 组队「由头」生成器（2027-01-02 用户令）
 *
 * 用户原话：
 *   「组队必须合理：我去组队，或者他邀请我组队，都得有个理由，不能随便就说'确定'。
 *     应该先聊起来，相当于进入聊天环节，而不是直接说'我想和你一起去旅游'。
 *     (a) 触发机制：点击时出现问号、叹号等随机事件作为开头。
 *     (b) 发展流程：只给一个开头，后续就是聊起来，然后才有各种各样的发展。」
 *
 * 根因：旧交互把「结伴」当成一次表态（点一下就成、或直接弹确认），既无由头也堵死了发展。
 * 正解：点下去只揭出一张「由头卡」——一个带 ? / ! 的客观事件开头 + 一句把球递回对方的问话，
 * 玩家就此进入往来，往哪走由聊天自己长出来。这里不替玩家表态、不造组队存档、不烧一次 LLM。
 *
 * 纯函数、确定性（同 name+camp+salt 同结果）、零 IO，可单测。
 */

import type { Camp } from "./party";

export type { Camp } from "./party";

export type EncounterSigil = "?" | "!";

export interface OpeningTemplate {
  sigil: EncounterSigil;
  /** 事件题名（如「街角偶遇」） */
  title: string;
  /** 客观由头：那一瞬间到底发生了什么，含 {name}，给「为什么搭话」一个理由 */
  line: string;
  /** 起手一句：把球递回对方的问话，只开话题不表态 */
  opener: string;
}

export interface PartyOpening extends OpeningTemplate {
  name: string;
  camp: Camp;
  /** 变体序号，供「换个由头」轮换 */
  variant: number;
}

export interface PartyOpeningInput {
  name: string;
  camp: Camp;
  /** 换由头的盐：同一对人和阵营，换 salt 即揭另一张开头 */
  salt?: number | string;
}

/** 三个阵营各自的由头池：措辞跟着立场走，绝不串味 */
const POOLS: Record<Camp, OpeningTemplate[]> = {
  ally: [
    {
      sigil: "?",
      title: "并肩旧话",
      line: "{name}与你曾一道闯过事，方才在坊市照面，欲言又止。",
      opener: "上回那桩事，你如今怎么打算？",
    },
    {
      sigil: "!",
      title: "快步寻来",
      line: "{name}快步寻到你跟前，像是得了什么要紧的风声。",
      opener: "看你神色不对，是出了什么事？",
    },
    {
      sigil: "?",
      title: "整装同路",
      line: "{name}正整点行装，望向你的方向停了一停。",
      opener: "你也往那边去么？不如一道走？",
    },
    {
      sigil: "!",
      title: "身后有影",
      line: "{name}侧身挡在你前半步，压低了声。",
      opener: "后面有人跟了一路，先寻处说话的地方？",
    },
  ],
  neutral: [
    {
      sigil: "?",
      title: "一面之缘",
      line: "{name}在摊前认出了你，似乎拿不准该不该招呼。",
      opener: "我们是不是在哪处见过？",
    },
    {
      sigil: "?",
      title: "问路回望",
      line: "{name}正与人打听路径，听见动静回过头来。",
      opener: "这坊市里近来可有什么新鲜事？",
    },
    {
      sigil: "!",
      title: "伸手同处",
      line: "{name}与你同时去取架上一件东西，手顿在半空。",
      opener: "这一件，你是先看上的？",
    },
    {
      sigil: "?",
      title: "隔街点头",
      line: "{name}隔着半条街朝你点了点头，却没有再走近。",
      opener: "看模样，你也是为那桩事来的？",
    },
  ],
  hostile: [
    {
      sigil: "!",
      title: "拦在道口",
      line: "{name}横身挡住去路，语气不善。",
      opener: "今日拦我，是为何故？",
    },
    {
      sigil: "?",
      title: "按刃未发",
      line: "{name}盯着你，手按上了腰间，却没先动手。",
      opener: "上回的账，你打算怎么算？",
    },
    {
      sigil: "!",
      title: "当众提名",
      line: "{name}当着坊市众人的面提起了你的名号。",
      opener: "你当众说这些，是想让谁听见？",
    },
    {
      sigil: "?",
      title: "擦肩带刺",
      line: "{name}擦肩时丢下一句，脚步却慢了半拍。",
      opener: "你这话，是冲我说的？",
    },
  ],
};

/** 确定性字符串散列（FNV-1a 变体），不依赖 Math.random */
function hash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rollPartyOpening(input: PartyOpeningInput): PartyOpening {
  const name = typeof input.name === "string" ? input.name.trim() || "此人" : "此人";
  const camp: Camp = input.camp === "ally" || input.camp === "hostile" ? input.camp : "neutral";
  const salt = input.salt ?? 0;
  const pool = POOLS[camp];
  const variant = hash(`${name}|${camp}|${salt}`) % pool.length;
  const tpl = pool[variant];
  return {
    ...tpl,
    line: tpl.line.replace(/\{name\}/g, name),
    name,
    camp,
    variant,
  };
}

/** 供「换个由头」轮换：在上一variant基础上顺延，保证一定换到不同的一张 */
export function nextPartyOpening(prev: PartyOpening): PartyOpening {
  const camp = prev.camp;
  const pool = POOLS[camp];
  const next = (prev.variant + 1) % pool.length;
  const tpl = pool[next];
  return {
    ...tpl,
    line: tpl.line.replace(/\{name\}/g, prev.name),
    name: prev.name,
    camp,
    variant: next,
  };
}

export const PARTY_OPENING_POOL_SIZE = 4;

/** 一阵由头最多涌几张（井喷簇大小） */
export const PARTY_BURST_SIZE = 3;

/**
 * 井喷式一簇由头（2027-01-02 二轮 · 用户令：「问号和叹号必须是井喷式慢慢涌入的，
 * 现在纯随机太没意思」）。
 *
 * 从「抽一张」改为「涌一阵」：以 salt 定起点，顺着池子取连续 count 张、互不重复——
 * 像街面上几件事同时凑到眼前，界面按序错峰（每张隔 110ms）淡入。
 * 玩家从里面挑一张就着聊，也可以「换个由头」整簇重掷。
 * 仍然确定性（同 name+camp+salt 同结果）、零 IO、零 LLM。
 */
export function rollPartyOpeningBurst(input: PartyOpeningInput & { count?: number }): PartyOpening[] {
  const name = typeof input.name === "string" ? input.name.trim() || "此人" : "此人";
  const camp: Camp = input.camp === "ally" || input.camp === "hostile" ? input.camp : "neutral";
  const salt = input.salt ?? 0;
  const pool = POOLS[camp];
  const want = Math.max(1, Math.min(Math.floor(input.count ?? PARTY_BURST_SIZE), pool.length));
  const start = hash(`${name}|${camp}|${salt}`) % pool.length;
  const out: PartyOpening[] = [];
  for (let k = 0; k < want; k++) {
    const variant = (start + k) % pool.length;
    const tpl = pool[variant];
    out.push({ ...tpl, line: tpl.line.replace(/\{name\}/g, name), name, camp, variant });
  }
  return out;
}
