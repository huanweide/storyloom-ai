/**
 * attribute-bonus.ts —— 五层属性接判定（2026-12-16）
 *
 * 底线（见 attribute-layers.ts 同源口径）：
 *   1. 只在档案真写了对应内容时才给加成——不凭空造能力；
 *   2. 只认 agency / craft 两层参与判定，survival 等层只做门槛提示不加成；
 *   3. 本层封顶：craft 最高 +4、agency 最高 +2，总计最多 +6，免得卡写满就无敌。
 *
 * 纯函数，零 IO，可单测。
 */

export interface BonusAdjustment {
  value: number;
  reason: string;
}

export interface BonusLine {
  label?: string;
  value?: string;
}

export interface BonusLayer {
  key?: string;
  lines?: BonusLine[];
}

/** 能力词 → 行动同义词表。能力词命中行动里的任一语义等价词即算对得上 */
const CRAFT_SYNONYMS: Array<{ word: RegExp; action: RegExp }> = [
  { word: /剑/, action: /剑/ },
  { word: /刀/, action: /刀/ },
  { word: /枪/, action: /枪/ },
  { word: /拳|掌|腿|搏/, action: /拳|掌|腿|搏|缠斗|搏杀|打斗/ },
  { word: /轻功/, action: /轻功|翻墙|潜入|跃|屋脊|飞跃|轻身|腾空|越墙|窜/ },
  { word: /暗器/, action: /暗器|镖|飞针/ },
  { word: /医术|医/, action: /医|疗伤|解毒|治疗|伤者|包扎|丹药/ },
  { word: /炼丹/, action: /炼丹|丹炉|炼药|丹药/ },
  { word: /阵法/, action: /阵/ },
  { word: /符/, action: /符/ },
  { word: /弓|箭/, action: /弓|箭/ },
  { word: /毒/, action: /毒/ },
];

/** 本层能力词（value 冒号前 / 整段） */
function craftWord(value: string): string {
  const v = value.trim();
  const m = v.match(/^([^：:]{1,12})[：:]/);
  return (m ? m[1] : v).trim();
}

/** 能力词是否对得上行动 */
function craftMatches(word: string, action: string): boolean {
  if (!word) return false;
  // 直接包含（如行动里真写了能力名）
  if (action.includes(word)) return true;
  for (const { word: w, action: a } of CRAFT_SYNONYMS) {
    if (w.test(word) && a.test(action)) return true;
  }
  return false;
}

/** 身法类 agency 条目：对得上行动里的机动词 */
const AGENCY_MOVE = /轻功|身法|翻墙|潜入|跃|屋脊|飞跃|闪|躲|避|飞|追|窜|潜行|攀/;

/**
 * 把角色真实档案层级转成判定加成。
 * @param layers 五层属性（attribute-layers 的 LayerKey 结构，容错缺字段）
 * @param action 玩家要做的行动原文
 */
export function attributeAdjustment(layers: unknown, action: unknown): BonusAdjustment[] {
  const act = typeof action === "string" ? action : "";
  if (!act.trim() || !Array.isArray(layers)) return [];
  const out: BonusAdjustment[] = [];

  const byKey = (key: string): BonusLayer | undefined =>
    layers.find((l): l is BonusLayer => !!l && typeof l === "object" && (l as BonusLayer).key === key);

  const craft = byKey("craft");
  if (craft && Array.isArray(craft.lines)) {
    for (const line of craft.lines) {
      const value = line && typeof line.value === "string" ? line.value.trim() : "";
      if (!value) continue;
      const word = craftWord(value);
      if (!word) continue;
      if (craftMatches(word, act)) {
        out.push({ value: 4, reason: `本事「${word}」对得上当前行动` });
        break; // 本层封顶 +4：多条命中只记一条
      }
    }
  }

  const agency = byKey("agency");
  if (agency && Array.isArray(agency.lines)) {
    for (const line of agency.lines) {
      const value = line && typeof line.value === "string" ? line.value.trim() : "";
      if (!value) continue;
      const label = line && typeof line.label === "string" ? line.label.trim() : "";
      if (label === "身法") {
        if (AGENCY_MOVE.test(act) || act.includes(value)) {
          out.push({ value: 2, reason: `身法「${value}」对得上当前行动` });
          break;
        }
      } else if (/^此刻在[：:]/.test(value)) {
        const place = value.replace(/^此刻在[：:]/, "").trim();
        if (place && /地形|近路|熟悉|路|绕|抄近/.test(act)) {
          out.push({ value: 2, reason: `身处「${place}」，熟悉地形占得先手` });
          break;
        }
      }
    }
  }

  return out;
}
