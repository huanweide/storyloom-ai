/**
 * 人名准入 · 静态地板（纯函数，零 IO，客户端安全）
 *
 * 从 name-gate.ts 拆出的原因：name-gate.ts 顶部 import 了 llm/client（服务端），
 * 而「此地人物」页面（客户端）只需要 isClearlyNotName。若直接引用会把
 * better-sqlite3/fs 拖进浏览器 bundle（Turbopack Module not found: 'fs'）。
 * 与 d20.ts 从 roll-arbiter 拆出是同一个纪律：判据归判据，IO 归 IO。
 */
import { looksLikePersonName } from "@/core/game/character-admission";

/** 切分碎片首字（从/终/当/他…）——「从那封信」「终前」「当下」 */
const FRAGMENT_HEAD = /^[从终临随此彼当每先后便即他说她它我你您咱谁众有无不没这那哪什怎但却又也就才都再很太更最还已将把让使令一两几某另各全半多少好请]/;
/** 组织/地点/时间后缀——「书门」「青云门」「松风阁」「次日」 */
const NON_PERSON_TAIL = /(?:门|派|宗|教|阁|楼|殿|堂|盟|会|帮|队|军|师|团|司|局|院|寺|观|宫|府|谷|庄|堡|城|山|海|江|河|路|街|巷|村|镇|县|州|国|朝|代|年|月|日|时|分|秒)$/;

/**
 * 这个名字是不是「一眼就能确定不是人名」。
 *
 * 复用角色卡准入的概念词/泛称判据，再加三类碎片。
 * 只挡「明确不是」，不确定一律放行给模型复核——误杀真名比漏挡碎片更伤。
 */
export function isClearlyNotName(raw: string): boolean {
  const n = (raw || "").trim();
  if (!n || n.length > 12) return true;
  if (!looksLikePersonName(n)) return true;
  if (FRAGMENT_HEAD.test(n)) return true;
  if (n.length <= 5 && NON_PERSON_TAIL.test(n)) return true;
  return false;
}
