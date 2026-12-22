/**
 * 详细互动 · 结缘/双修/论道/索要/洞房大婚（v3.43.0）
 *
 * 斯瑞：「互动界面可以点击详细互动——内部对应角色的头像（角色卡界面的升级）
 *   + 可以双修 + 结缘 + 论道提升 + 索要
 *   + 结缘可以选择：道侣、师父、徒弟、兄弟姐妹；道侣再次结缘才可选择夫妻
 *   —— 夫妻才会进行洞房大婚 —— 像是游戏结算一样，正在双修中」。
 *
 * 这个文件只有纯函数：给定「现在是什么关系、修为多少、情分几分、一颗种子」，
 * 算出这一手的结算（成败、所得、破境、台词）。落库在 app/api/game/world/bond/route.ts。
 * 同一颗种子结算完全相同——单测可回放，界面也能照着演「正在… / 礼成」。
 */
import type { BondKind } from "./world-contacts";
import { cultivationRealmOf, CULTIVATION_REALMS } from "./seclusion";

export type DetailedBondId = "lover" | "master" | "disciple" | "sibling" | "spouse";

export const DETAILED_BOND_LABEL: Record<DetailedBondId, string> = {
  lover: "道侣",
  master: "师父",
  disciple: "徒弟",
  sibling: "兄弟姐妹",
  spouse: "夫妻",
};

/** 界面上的名分 → 关系账里真正落下的关系种别（兄弟姐妹落「结义」sworn；夫妻落 spouse） */
export const DETAILED_BOND_KIND: Record<DetailedBondId, BondKind> = {
  lover: "lover",
  master: "master",
  disciple: "disciple",
  sibling: "sworn",
  spouse: "spouse",
};

const DETAILED_BOND_HINT: Record<DetailedBondId, string> = {
  lover: "许下道侣名分，从此可以双修",
  master: "拜对方为师，受其教导；论道时更有心得",
  disciple: "收对方为徒，传道解惑；论道时更有心得",
  sibling: "结为兄弟姐妹（结义），有福同享、有难同当",
  spouse: "只有道侣再次结缘，才能结为夫妻——之后才可以洞房大婚",
};

export interface DetailedBondOption {
  id: DetailedBondId;
  label: string;
  hint: string;
}

/** 结缘可选的名分：道侣/师父/徒弟/兄弟姐妹常驻；只有当前已是道侣时，才多出「夫妻」。 */
export function bondChoicesFor(currentKind?: string | null): DetailedBondOption[] {
  const ids: DetailedBondId[] = ["lover", "master", "disciple", "sibling"];
  if (currentKind === "lover") ids.push("spouse");
  return ids.map((id) => ({ id, label: DETAILED_BOND_LABEL[id], hint: DETAILED_BOND_HINT[id] }));
}

/** 关系账里的种别回推成界面名分（没有对应名分时返回 null）。 */
export function detailedBondOfKind(kind?: string | null): DetailedBondId | null {
  switch (kind) {
    case "lover": return "lover";
    case "spouse": return "spouse";
    case "master": return "master";
    case "disciple": return "disciple";
    case "sworn": return "sibling";
    default: return null;
  }
}

const KIND_LABEL: Record<string, string> = {
  kin: "血亲", sworn: "结义", master: "师父", disciple: "徒弟", peer: "同门", comrade: "战友",
  lover: "道侣", spouse: "夫妻", ally: "盟友", rival: "对手", enemy: "仇敌", acquaintance: "相识", friend: "朋友",
};

export function kindLabel(kind?: string | null): string {
  return KIND_LABEL[String(kind || "acquaintance")] || String(kind || "相识");
}

export type DetailActionId = "dual" | "discuss" | "ask" | "bond" | "wedding";
export const DETAIL_ACTIONS: DetailActionId[] = ["dual", "discuss", "ask", "bond", "wedding"];

export type DetailVerdict = "great" | "good" | "plain" | "refused";

export interface DetailSettlement {
  action: DetailActionId;
  title: string;
  verdict: DetailVerdict;
  /** 结算印章上的话：大成 / 圆满 / 若有所得 / 未允 … */
  verdictLabel: string;
  /** 进行时的字：正在双修中… */
  opening: string;
  /** 落定后的大标题 */
  headline: string;
  /** 一段描写（结算卡里的正文） */
  narrative: string;
  /** 结算条目：修为 +36 / 情分 +4 / 破境！… */
  lines: string[];
  gains: { cultivation?: number; relation?: number; item?: { name: string; quantity: number } };
  before?: { realm: string; points: number };
  after?: { realm: string; points: number; nextAt: number | null; nextName: string | null; progressPct: number; breakthrough: boolean };
  bond?: { id: DetailedBondId; label: string; kind: BondKind };
  reason?: string;
}

export interface DetailedActionInput {
  action: DetailActionId;
  me: string;
  target: string;
  /** 当前关系种别（links.bond，缺省 acquaintance） */
  currentKind?: string | null;
  /** 主角当前修为点 */
  playerPoints?: number;
  /** 当前情分（关系阶分） */
  score?: number;
  /** 确定性种子 */
  seed: string;
  /** action === "bond" 时选的名分 */
  bond?: DetailedBondId;
}

/** 字符串 → [0,1) 的稳定散列（FNV-1a），不依赖任何随机源 */
export function hashUnit(seed: string): number {
  let h = 2166136261 >>> 0;
  const s = String(seed || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // 再搅一次，避免低位规律
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995) >>> 0;
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function safePoints(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

function progressView(points: number) {
  const info = cultivationRealmOf(points);
  return { realm: info.realm, points, nextAt: info.nextAt, nextName: info.nextName, progressPct: info.progressPct };
}

function settleGrowth(input: DetailedActionInput, gain: number, relation: number | undefined, opts: { verdict: DetailVerdict; verdictLabel: string; title: string; opening: string; headline: string; narrative: string; lines: string[]; relationLabel?: string }): DetailSettlement {
  const beforePoints = safePoints(input.playerPoints);
  const before = progressView(beforePoints);
  const afterPoints = beforePoints + gain;
  const afterRaw = progressView(afterPoints);
  const breakthrough = afterRaw.realm !== before.realm;
  const lines = [...opts.lines];
  if (gain > 0) lines.unshift(`修为 +${gain}`);
  if (typeof relation === "number") lines.push(`${opts.relationLabel || "情分"} +${relation}`);
  lines.push(breakthrough ? `破境！${before.realm} → ${afterRaw.realm}` : `${afterRaw.realm} · 修为 ${afterPoints}${afterRaw.nextAt ? ` / ${afterRaw.nextAt}` : ""}`);
  return {
    action: input.action,
    title: opts.title,
    verdict: opts.verdict,
    verdictLabel: opts.verdictLabel,
    opening: opts.opening,
    headline: opts.headline,
    narrative: opts.narrative,
    lines,
    gains: { ...(gain > 0 ? { cultivation: gain } : {}), ...(typeof relation === "number" ? { relation } : {}) },
    before: { realm: before.realm, points: before.points },
    after: { ...afterRaw, breakthrough },
  };
}

function refused(input: DetailedActionInput, title: string, opening: string, headline: string, narrative: string, reason: string, lines?: string[]): DetailSettlement {
  return {
    action: input.action,
    title,
    verdict: "refused",
    verdictLabel: "未允",
    opening,
    headline,
    narrative,
    lines: lines || [reason],
    gains: {},
    reason,
  };
}

const ASK_POOL = [
  "养气玉简", "半瓶培元丹", "青纹护身符", "素心玉佩", "一柄旧木剑", "一包云雾灵茶",
] as const;

const CLOSE_KINDS = new Set(["kin", "sworn", "master", "disciple", "peer", "lover", "spouse", "ally", "friend", "comrade"]);

function pick<T>(arr: readonly T[], r: number): T {
  const i = Math.max(0, Math.min(arr.length - 1, Math.floor(r * arr.length)));
  return arr[i];
}

/**
 * 结一手：给定现状与这颗种子，算出这一手的完整结算。
 */
export function settleDetailedAction(input: DetailedActionInput): DetailSettlement {
  const me = (input.me || "").trim() || "你";
  const target = (input.target || "").trim() || "对方";
  const kind = String(input.currentKind || "acquaintance");
  const score = Number.isFinite(Number(input.score)) ? Number(input.score) : 0;
  const seed = String(input.seed || "");
  const r = hashUnit(`${seed}|${input.action}`);
  const points = safePoints(input.playerPoints);

  switch (input.action) {
    case "dual": {
      if (kind !== "lover" && kind !== "spouse") {
        return refused(
          input, "双修", "正在双修中…", "缘分未到",
          `双修须是道侣或夫妻。你与${target}如今只是${kindLabel(kind)}——先把名分定下，再谈同修。`,
          "需先结为道侣（或夫妻）",
        );
      }
      const spouse = kind === "spouse";
      const gain = Math.round((18 + r * 22) * (spouse ? 1.4 : 1));
      const relation = 2 + Math.floor(r * 4) + (spouse ? 2 : 0);
      const verdict: DetailVerdict = spouse || gain >= 30 ? "great" : "good";
      const narrative = spouse
        ? `灵台交映，气机相引。${target}与你十指相扣，真气如春水回环——夫妻同修，阴阳相济，一个周天又一个周天，经脉里像落了一场暖雪。`
        : pick([
            `灵台交映，气机相引。${target}与你掌心相对，真气如春水回环，一个周天又一个周天。`,
            `洞府寂然，只余两道呼吸渐合为一。${target}的灵力渡入你经脉深处，所过之处如新雪初融。`,
          ], r);
      return settleGrowth(input, gain, relation, {
        verdict, verdictLabel: verdict === "great" ? "大成" : "圆满", title: "双修",
        opening: "正在双修中…", headline: verdict === "great" ? "双修大成" : "双修圆满", narrative, lines: [],
      });
    }
    case "discuss": {
      const friendly = CLOSE_KINDS.has(kind) || score >= 10;
      const hostile = kind === "enemy" || kind === "rival";
      const bonus = friendly ? 5 : 0;
      const gain = Math.round(6 + r * 8) + bonus;
      const relation = hostile ? 0 : 1 + (r > 0.6 ? 1 : 0);
      const narrative = hostile
        ? `话不投机。${target}冷笑一声：「你的道，与我不同。」——可你仍从那几句驳难里，听出了自己道法上的裂缝。`
        : pick([
            `一盏茶，一卷经。你与${target}各执一词，辩到月上柳梢，谁也没说服谁，胸中那层窗纸却薄了。`,
            `谈到妙处，${target}眼中忽亮：「这一句，倒像替我把堵着的地方说通了。」`,
            `${target}为你拆解了一段旧典，又反问一句。你答到一半，忽然明白了自己一直绕不过的那个坎。`,
          ], r);
      const verdict: DetailVerdict = hostile ? "plain" : gain >= 15 ? "great" : gain >= 8 ? "good" : "plain";
      const verdictLabel = hostile ? "不欢而散" : verdict === "great" ? "豁然开朗" : verdict === "good" ? "颇有心得" : "若有所得";
      return settleGrowth(input, gain, relation, {
        verdict, verdictLabel, title: "论道", opening: "正在论道中…",
        headline: hostile ? "不欢而散，亦有所得" : verdict === "great" ? "论道 · 豁然开朗" : "论道有悟",
        narrative, lines: [],
      });
    }
    case "ask": {
      const hostile = kind === "enemy" || score <= -6;
      const close = CLOSE_KINDS.has(kind);
      const success = !hostile && (close || score >= 8 || r < 0.3);
      if (!success) {
        return refused(
          input, "索要", "正在索要中…", "对方没答应",
          pick([
            `${target}摇了摇头：「这个我眼下不能给。」`,
            `「你倒会开口。」${target}似笑非笑，没再往下接。`,
            `${target}把手一收：「我凭什么给你？」`,
          ], r),
          "对方未应允",
        );
      }
      const item = pick(ASK_POOL, r);
      const lines = [`获得「${item}」×1`];
      return {
        action: "ask", title: "索要", verdict: "good", verdictLabel: "应允",
        opening: "正在索要中…", headline: `${target}给了你一件东西`,
        narrative: pick([
          `${target}看了你片刻，从袖中取出一件东西，推到你面前：「拿去吧。」`,
          `你张了张口，${target}便已明白。他转身翻出一物，递过来：「早说便是。」`,
        ], r),
        lines,
        gains: { item: { name: item, quantity: 1 } },
      };
    }
    case "bond": {
      const want = input.bond;
      if (!want || !(want in DETAILED_BOND_LABEL)) {
        return refused(input, "结缘", "正在结缘中…", "名分不明", "要结什么样的缘？道侣、师父、徒弟、兄弟姐妹——说定一个。", "先选一个名分");
      }
      if (want === "spouse" && kind !== "lover") {
        return refused(
          input, "结缘", "正在结缘中…", "名分不可越级",
          `只有道侣再次结缘，才能选择「夫妻」。${me}与${target}如今是${kindLabel(kind)}——先结道侣，再谈夫妻。`,
          "只有道侣再次结缘，才能选择夫妻",
        );
      }
      const label = DETAILED_BOND_LABEL[want];
      const nextKind = DETAILED_BOND_KIND[want];
      const relation = want === "spouse" ? 6 : want === "lover" ? 5 : 3;
      const narrativeMap: Record<DetailedBondId, string> = {
        lover: `花落无声。${target}望着你，先说出口的是：「那便……结为道侣罢。」从今往后，同修同渡，风雨不弃。`,
        master: `你执弟子礼，向${target}深深一拜，唤了一声「师父」。${target}坦然受了：「既入我门，当守我道。」`,
        disciple: `${target}行过拜师礼，唤你一声「师父」。你点了点头，把这一脉的规矩与本事，慢慢交到对方手上。`,
        sibling: `你与${target}对天盟誓，从此以兄弟姐妹相称——有福同享，有难同当。`,
        spouse: `红烛结彩，交杯合卺。${target}的指尖在你掌心轻轻一扣：「从今日起，是夫妻了。」`,
      };
      const before = kindLabel(kind);
      const lines = [`关系：${before} → ${label}`, `情分 +${relation}`];
      if (want === "lover") lines.push("从此可以双修；道侣再次结缘，可选夫妻");
      if (want === "spouse") lines.push("夫妻名分既定——可以洞房大婚了");
      return {
        action: "bond", title: "结缘", verdict: "great", verdictLabel: "缘定",
        opening: "正在结缘中…", headline: `你们结缘 · ${label}`,
        narrative: narrativeMap[want], lines,
        gains: { relation },
        bond: { id: want, label, kind: nextKind },
      };
    }
    case "wedding": {
      if (kind !== "spouse") {
        return refused(
          input, "洞房大婚", "正在洞房大婚中…", "名分未到",
          `只有夫妻才能洞房大婚。${me}与${target}如今只是${kindLabel(kind)}——先成为道侣，再由道侣结缘为夫妻。`,
          "只有夫妻才能洞房大婚",
        );
      }
      const gain = 20 + Math.round(r * 15);
      return settleGrowth(input, gain, 8, {
        verdict: "great", verdictLabel: "礼成", title: "洞房大婚",
        opening: "正在洞房大婚中…", headline: "洞房花烛 · 礼成",
        narrative: `红烛高照，合卺酒暖。众人散尽，洞房里只余你们二人。${target}替你取下凤冠，指尖有些凉，声音却稳：「从今往后，荣辱同担。」`,
        lines: ["夫妻之名既定，同修共渡"],
      });
    }
    default:
      return refused(input, "互动", "正在互动中…", "不知此意", "没有这一种互动。", "未知的互动");
  }
}

/** 把结算压成一行行可读的条目（界面/测试共用）：已含修为、情分、破境；未成时就是原因。 */
export function detailSettlementLines(s: DetailSettlement): string[] {
  return s.lines;
}

/** 修为境界一览（界面展示用） */
export function cultivationLadder(): Array<{ name: string; min: number }> {
  return CULTIVATION_REALMS.map((r) => ({ name: r.name, min: r.min }));
}
