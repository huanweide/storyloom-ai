/**
 * ability-ledger.ts —— 能力体系账本（纯函数，零 IO）
 *
 * 用户令（2026-12-16）：「我修炼了剑法，就有了剑法的能力；功法升级了，也会升级能力。
 * 一些不需要的，可以分成生活技能和战斗技能，而不是什么都放进去。通过语义判断就行了，
 * 这其实也是一种填表。」
 *
 * 设计口径（务必守住）：
 *   1. 能力是**角色卡上的结构化事实**，不是数值面板。抽出来的能力经 toSheetLines 写回
 *      角色卡 abilities(生活) / moves(战斗)，再由 sheetBrief 喂给检定官——最终用不用得上，
 *      由 LLM 结合整件事判断（见 background-leverage.ts 的用户否决理由），这里绝不做正则数值碾压。
 *   2. 「语义判断」那一步交给填表/快模型（本模块只消费它的结果），能力名零杜撰：只接受
 *      从正文抽来的原文名字；本模块只做合并、分类、封顶、去重。
 *   3. insert/update 就是填表的行操作协议：修炼＝insert 新能力，功法升级＝update 同一条 level。
 */

export type AbilityCategory = "combat" | "life" | "misc";

export interface AbilityEntry {
  /** 能力名：必须逐字来自正文，禁止杜撰 */
  name: string;
  category: AbilityCategory;
  /** 等级 1-10；功法每升一层 +1 */
  level: number;
  /** 来源：修炼/传授/前传…（人话，仅记录用） */
  source: string;
  /** 首次获得/最近升级的轮次 */
  round: number;
}

export interface AbilityOp {
  op: "insert" | "update";
  name: string;
  category?: AbilityCategory | string;
  level?: number;
  source?: string;
  round?: number;
  /** update 时可选：按旧名匹配后改名（功法改名/进阶） */
  fromName?: string;
}

const MAX_ABILITIES = 24;
const MAX_LEVEL = 10;
const MAX_NAME = 20;

/** 战斗类：功法 / 武技 / 兵刃 / 术法 / 身法 —— 用于"打不打得过、躲不躲得开" */
const COMBAT = /剑|刀|枪|棍|拳|掌|腿|指|爪|戟|斧|鞭|弓|暗器|功|诀|法|术|招|式|阵|身法|轻功|遁|步|劲|气|罡|煞|战|武|技|斗|杀|斩|击|防|御|炼体|硬功|内功|心法|真经|宝鉴|神通|异能|血脉|天赋|衫|罩|甲|钟罩|铁布/;
/** 生活类：琴棋书画 / 医厨 / 手艺 / 经营 —— 用于"懂不懂、会不会"，不是战力 */
const LIFE = /琴|棋|书|画|医|药|厨|烹|茶|酒|织|绣|裁|缝|木|匠|铁匠|炼丹|炼器|阵法|符|鉴|辨|识|赌|医术|针灸|农|渔|猎|商|账|算|经营|理财|训兽|驭兽|驾|骑|舞|乐|唱|曲|诗|文|史|经|礼|易|卜|卦|星|历|舆|图|测绘|语言|译|辩|说服|谈判|易容|伪装|潜行|窃|开锁|机关/;

/** 语义分类（供填表 prompt 直接复用）：战斗 / 生活 / 判不出归杂项 */
export function classifyAbility(name: string, evidence = ""): AbilityCategory {
  const text = `${name || ""} ${evidence || ""}`.trim();
  if (!text) return "misc";
  // 生活优先：像「琴音剑法」这种既有琴又有剑的，按主用途归——出现明确生活动词先归生活
  if (LIFE.test(text)) return "life";
  if (COMBAT.test(text)) return "combat";
  return "misc";
}

function normalizeCategory(raw: AbilityCategory | string | undefined, name: string, evidence: string): AbilityCategory {
  if (raw === "combat" || raw === "life" || raw === "misc") return raw;
  return classifyAbility(name, evidence);
}

function clampLevel(raw: number | undefined, fallback: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  return Math.max(1, Math.min(MAX_LEVEL, Math.round(raw)));
}

function cleanName(raw: string | undefined): string {
  return String(raw || "").trim().slice(0, MAX_NAME);
}

/**
 * 把一次语义抽取的 insert/update 落进账本。
 * - update 命中同名（或 fromName）→ 就地升级等级，不新增行；等级只升不降；未命中 → 当作 insert。
 * - insert 空白名/超长名丢弃；总数封顶 24，超出的新能力丢弃（旧能力不被挤掉）。
 * - 纯函数：不 mutate 输入，返回新数组。
 */
export function applyAbilityOps(base: AbilityEntry[] | undefined, ops: AbilityOp[] | undefined): AbilityEntry[] {
  const out: AbilityEntry[] = (base || []).map((e) => ({ ...e }));
  if (!Array.isArray(ops)) return out;

  for (const op of ops) {
    if (!op || (op.op !== "insert" && op.op !== "update")) continue;
    // 名称零杜撰：空白或超长原始名直接丢弃，不靠截断凑一个能力出来
    const rawName = String(op.name || "");
    if (!rawName.trim() || rawName.trim().length > MAX_NAME) continue;
    const name = cleanName(rawName);
    if (!name) continue;

    const matchKey = cleanName(op.fromName) || name;
    const hit = out.find((e) => e.name === matchKey);

    if (op.op === "update" && hit) {
      const nextLevel = clampLevel(op.level, hit.level);
      if (nextLevel > hit.level) {
        hit.level = nextLevel;
        hit.round = typeof op.round === "number" ? op.round : hit.round;
        if (op.source) hit.source = String(op.source).slice(0, 24);
      } else if (nextLevel === hit.level && cleanName(op.fromName) && cleanName(op.name) !== matchKey) {
        // 等级没变但改名（功法进阶换名）：允许改名，不重复建行
        hit.name = name;
      }
      continue;
    }

    // insert（或 update 未命中 → 新能力）
    if (out.length >= MAX_ABILITIES) continue;
    if (out.some((e) => e.name === name)) continue;
    const category = normalizeCategory(op.category, name, op.source || "");
    out.push({
      name,
      category,
      level: clampLevel(op.level, 1),
      source: String(op.source || "").slice(0, 24),
      round: typeof op.round === "number" ? op.round : 0,
    });
  }
  return out;
}

const CN_NUM = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
function levelText(level: number): string {
  const n = Math.max(1, Math.min(MAX_LEVEL, level));
  return `${n <= 10 ? CN_NUM[n] : String(n)}层`;
}

/**
 * 写回角色卡的两行文本：
 *   combat → abilities（本事，检定加成依据）/ moves 由主代理择一写回
 *   life   → abilities（生活技能）
 *   misc   → 不写回（用户：不需要的分出去，不是什么都放进去）
 */
export function toSheetLines(entries: AbilityEntry[] | undefined): { combat: string[]; life: string[] } {
  const combat: string[] = [];
  const life: string[] = [];
  for (const e of entries || []) {
    const line = `${e.name}（${levelText(e.level)}）`;
    if (e.category === "combat") combat.push(line);
    else if (e.category === "life") life.push(line);
    // misc 故意不写回
  }
  return { combat, life };
}
