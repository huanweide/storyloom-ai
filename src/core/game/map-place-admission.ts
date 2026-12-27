import { BOOKISH_PLACE_NAME, TITLE_ONLY_PLACE } from "./place-ledger";
import { isNameablePlace } from "./world-places";

// 口供登记与地图展示共用同一组地名尾词。只有类别、缺少名称的线索还需追问。
const PLACE_NAME_TAIL = /(界|域|洲|郡|城|镇|村|村子|村落|关|堡|寨|门|厅|殿|阁|楼|塔|桥|井|庙|寺|观|窟|洞|谷|林|园|台|崖|涧|坡|渡|坊|巷|街|市|店|铺|馆|斋|居|山|河|江|溪|河流|河道|河岸|江岸|溪岸|河边|江边|溪边|渡口|码头|湖|海|原|荒|漠|疆|境|区|墓|墙|碑|库|房|房子|屋子|地窖|堂|院|狱|渊|坑|穴|棚|屋|舍|栈|驿|墟|滩|岛|峰|岭|川|泉|泽|港|湾|矿|场|厂|营|哨|站|座|地|处|所|圃|宫|府|宅|宗|派|教|帮|盟|庄|坪|阶|梁|亭|池|坛|陵|室|廊|司|署)$/;
const CATEGORY_ONLY = /^(?:宗门|村子|村落|房子|屋子|屋舍|河流|河道|河岸|江岸|溪岸|河边|江边|溪边|渡口|码头|地窖)$/;
const UNSPECIFIED = /^(?:某个?|那个|这个|一座|一个|一条|一栋|一间|一处|附近的|不知名的|未命名)/;

/** 旧档当前位置可保留不常见的尾词，人物和书名仍不入图。 */
export function acceptPlaceName(
  name: string,
  peopleNames: ReadonlySet<string> = new Set<string>(),
  forceKeep = false,
): boolean {
  if (!name || BOOKISH_PLACE_NAME.test(name) || TITLE_ONLY_PLACE.test(name) || peopleNames.has(name)) return false;
  if (forceKeep) return true;
  if (!isNameablePlace(name) || CATEGORY_ONLY.test(name) || UNSPECIFIED.test(name)) return false;
  if (/[。！？!?，,·・\s]/u.test(name)) return false;
  return PLACE_NAME_TAIL.test(name);
}
