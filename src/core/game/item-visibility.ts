/**
 * 物品的可见性 —— 「你看见过」才在你那儿（2026-11-27 用户定）
 *
 * 用户原话：
 *   「背包系统是相同的，我的界面查看别人角色的背包可以看到的，有的比较隐蔽的信息
 *     可能需要探查知道消息才知道别人背包有这个东西」
 *   「我说的是**语义物品**，探查按钮不重要，是**随着正文去发现情报**，
 *     LLM 检索到物品与情报信息，探查按钮效果是投骰子，效果不一定。」
 *
 * 所以这一层不做一个"背包浏览器"，只做一件事：**正文里点到了，才算你看见了。**
 *
 *   他腰间那把刀 → 你见过他，正文里写过，卡上就有
 *   他袖里那把匕首 → 你没见过，卡上就没有（连"还有几件"都不该提示）
 *   探查 → 掷骰，成了才看得清；不成就是没看见（不是"系统不给你看"）
 *
 * 为什么用"正文里出现名字"当判据，而不是再调一次模型：
 * 正文本来就是模型写的——它在正文里写出了那件东西，说明它已经"检索"到了；
 * 再问一次纯属重复花钱，还会跟正文对不上。
 */

export interface HiddenItemLike {
  name: string;
  owner?: string;
  hidden?: boolean;
}

export interface SeenPick {
  owner: string;
  name: string;
}

/** 短于这个长度的名字不进判据："刀""剑""药"这种字在正文里到处都是，认了等于全露。 */
const MIN_NAME = 2;

function clean(v: unknown, max = 40): string {
  return String(v ?? "").trim().slice(0, max);
}

/**
 * 这一轮正文里，玩家看见了谁身上的什么隐藏物。
 *
 * 判据（三条同时成立）：
 *   ① 藏品沿用正文点名规则，普通物品需要同时提到持有人与持有事实；
 *    ② 它的名字**完整出现在正文里**（≥2 字，避免"刀"这种泛称误认）；
 *   ③ 玩家还没有它（不在 `known` 里）。
 *
 * 返回的是**可以记进"你已知"的**，调用方负责写进 `revealed.inventory`。
 * 纯函数、零 IO、确定性。
 */
export function unseenHiddenPicks(input: {
  narrative: string;
  items: HiddenItemLike[];
  playerName: string;
  /** 已经知道的：`{ owner: [物名] }` */
  known?: Record<string, string[]>;
}): SeenPick[] {
  const text = String(input.narrative || "");
  if (!text.trim()) return [];
  const me = clean(input.playerName);
  const out: SeenPick[] = [];
  const seen = new Set<string>();

  for (const it of input.items || []) {
    if (!it) continue;
    const owner = clean(it.owner);
    const name = clean(it.name);
    if (!owner || !name || name.length < MIN_NAME) continue;
    // 玩家自己的东西不算"发现"
    if (me && owner === me) continue;
    // 已经在"你已知"里的不重复记
    if ((input.known?.[owner] || []).includes(name)) continue;
    if (seen.has(`${owner}|${name}`)) continue;
    if (!text.includes(name)) continue;
    // 普通随身物按人物认领，不能因为一人亮出手巾就揭开全城的口袋。
    if (!it.hidden && !text.split(/[。！？\n]/).some(line => {
      const actor = line.indexOf(owner);
      const pos = line.indexOf(name, actor + owner.length);
      if (actor < 0 || pos < 0 || pos - actor > 45) return false;
      const mention = line.slice(actor + owner.length, pos);
      return !/没有|并无|没带|不会|未曾|想买|想要|打算|假如|若有|借来|并未/.test(mention) &&
        /拿|取|掏|抽出|展示|亮出|露出|带着|藏着|揣着|持有|怀里|袖中|身上|手中|包里|的/.test(mention);
    })) continue;
    seen.add(`${owner}|${name}`);
    out.push({ owner, name });
  }
  return out;
}

/** 把这一轮的发现并进"你已知"（按 owner 分组，去重，cap 每个 20 条）。 */
export function mergeSeen(
  known: Record<string, string[]> | undefined,
  picks: SeenPick[]
): Record<string, string[]> {
  const next: Record<string, string[]> = { ...(known || {}) };
  for (const p of picks) {
    const list = next[p.owner] ? [...next[p.owner]] : [];
    if (!list.includes(p.name)) list.push(p.name);
    next[p.owner] = list.slice(-20);
  }
  return next;
}
