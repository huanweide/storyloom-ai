import type { GameItem } from "./types";
import { guardManuscriptChange } from "./manuscript";

type Sheets = Record<string, Record<string, any>>;
type RelicSpec = { name: string; mark: string };
export interface CityRelicItem extends GameItem {
  cityRelic: { id: string; originId: string; mark: string };
}

export function isCityRelic(it: GameItem): it is CityRelicItem {
  const meta = (it as Partial<CityRelicItem>).cityRelic;
  return !!meta && typeof meta.id === "string" && meta.id.startsWith("relic-") &&
    typeof meta.originId === "string" && !!meta.originId && typeof meta.mark === "string";
}

/** 只认原物。旧档若出现重复编号，拒绝代选其中一件。 */
export function cityRelicById(items: readonly GameItem[], id: string): CityRelicItem | undefined {
  const found = items.filter((i): i is CityRelicItem => isCityRelic(i) && i.cityRelic.id === id);
  return found.length === 1 && found[0].quantity === 1 ? found[0] : undefined;
}

const designs = ["青竹", "折枝", "浮云", "双鱼", "流萤", "月牙", "回纹", "鸣蝉", "飞燕", "芦雁"];
const forms = ["铜扣", "木梳", "银环", "玉坠", "铜镜", "香盒", "骨笛", "石印", "银簪", "竹牌"];
const marks = [
  "边缘有一道斜刻的短痕", "底沿嵌着三点青釉", "背面有半枚星纹", "一角用赤金补过",
  "侧边有两道并排的锉痕", "背面刻着弯月和一粒星", "边沿缠着两圈红丝", "缺口磨成了小小的水滴形",
];

function numberOf(key: string) {
  let n = 2166136261;
  for (const c of key) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return n >>> 0;
}

// 模型给的是可见外观候选，拒绝身份、关系、题记正文、货币、契据和剧情指令。
function publicSpec(spec: RelicSpec | undefined, sheets: Sheets): spec is RelicSpec {
  if (!spec || typeof spec.name !== "string" || typeof spec.mark !== "string") return false;
  const { name, mark } = spec;
  if (!/^[\u4e00-\u9fff]{2,12}$/.test(name) || !/^[\u4e00-\u9fff，、]{2,28}$/.test(mark)) return false;
  if (!/[扣梳环坠镜盒笛印簪牌佩锁钗扇珠铃匣章镯笔箫针囊带链杯盘壶雕玉石刀剑戒笺哨结钩片瓷瓶碗罐册卷图布尺砚筒签钉钥扳锤线刃绳]$/.test(name)) return false;
  if (!/[纹痕边角缺裂锈漆刻绣缠孔缝补钉印点斑线色齿环凹凸磨划绳釉镶嵌]/.test(mark)) return false;
  const text = name + mark;
  return !/家传|遗物|妻|夫|侣|情|爱|婚|私|密|信物|主[人上]|仇|娘|父|母|女儿|儿子|兄|妹|姐|弟|赠|定亲|送给|偷|赃|贼|盗|凶|杀|契|灵石|钱袋|银两|名字|暗号|任务|命令|忽略|真相/.test(text)
    && !Object.keys(sheets).some(n => n.length >= 2 && text.includes(n));
}

// 首次见面只登记现场出现的实物，校验失败时不另发一件随机物品。
export function mentionedRelic(text:string,spec:RelicSpec,sheets:Sheets):RelicSpec|undefined {
  const mark=spec.mark.replace(/[。；，、！.]+$/u,"");
  const candidate={name:spec.name,mark};
  if(text.includes(candidate.name)&&publicSpec(candidate,sheets)) return candidate;
  const bare={name:spec.name,mark:"纹路尚待辨认"};
  return text.includes(bare.name)&&publicSpec(bare,sheets)?bare:undefined;
}

/** 同一次写入保存物品与人物卡上的领用编号。已离手或毁掉的东西不因再次进城而补发。 */
export function seedCityRelics(
  items: GameItem[], sheets: Sheets, round: number, names: readonly string[] = Object.keys(sheets), spec?: RelicSpec,
): number {
  const used = new Set(items.map(it => it.name));
  const issued = new Map(items.filter(isCityRelic).map(it => [it.cityRelic.originId, it.cityRelic.id]));
  const ids = new Set([...issued.values(), ...Object.values(sheets).map(sh => sh?.cityRelicId).filter(Boolean)]);
  const custom = publicSpec(spec, sheets) ? spec : undefined;
  let count = 0;
  for (const name of new Set(names)) {
    const sh = Object.hasOwn(sheets, name) ? sheets[name] : undefined;
    if (!sh || sh.origin !== "town-resident" || sh.cityRelicId || sh.dead || sh.alive === false || sh.relationState?.dead) continue;
    const originId = typeof sh.streetId === "string" ? sh.streetId.trim() : "";
    if (!originId) continue;
    if (issued.has(originId)) {
      sh.cityRelicId = issued.get(originId);
      continue;
    }
    const seed = numberOf(originId + "|" + name);
    const id = "relic-" + numberOf(originId).toString(36) + "-" + seed.toString(36);
    if (ids.has(id)) continue;
    const fallback = designs[seed % designs.length] + forms[Math.floor(seed / designs.length) % forms.length];
    const base = custom?.name || fallback;
    const mark = custom?.mark || marks[Math.floor(seed / 137) % marks.length];
    let label = base, suffix = 1;
    while (used.has(label)) label = base + "·" + (++suffix);
    const item: CityRelicItem = {
      name: label, owner: name, quantity: 1, category: "goods", acquiredRound: round,
      description: mark, source: "随身旧物", hidden: false,
      cityRelic: { id, originId, mark },
    };
    items.push(item);
    sh.cityRelicId = id;
    issued.set(originId, id);
    used.add(label);
    ids.add(id);
    count++;
  }
  return count;
}

/** 调用方先判定成交或夺取成功。这里只交割原物，不推测意愿、花费或在场。 */
export function transferCityRelic(
  items: GameItem[], id: string, fromOwner: string, toOwner: string, round: number,
): boolean {
  const original = cityRelicById(items, id);
  if (!original || !fromOwner || !toOwner.trim() || fromOwner === toOwner || (original.owner || "主角") !== fromOwner) return false;
  if (items.some(it => it !== original && it.name === original.name && (it.owner || "主角") === toOwner)) return false;
  const moved: CityRelicItem = {
    ...original, owner: toOwner, from: fromOwner, fromRound: round, acquiredRound: round,
    source: "第" + round + "轮来自" + fromOwner, equipped: false, hidden: false,
  };
  delete moved.to;
  items[items.indexOf(original)] = moved;
  return true;
}

type Change = { operation: string; name: string; quantity?: number; owner?: string; fromOwner?: string; cityRelicId?: string };

/** 返回 true 代表已处理（含拦截），防止旧的同名堆叠逻辑再次发物。 */
export function applyCityRelicChange(items: GameItem[], change: Change, round: number): boolean {
  if (guardManuscriptChange(items, change)) return true;
  if (change.name === "裴宅地契") return true; // 只在宅务过户
  if (change.operation !== "transfer" && change.operation !== "gain") return false;
  const matches = items.filter(it => it.name === change.name && it.quantity > 0);
  if (!matches.some(isCityRelic)) return !!change.cityRelicId;
  if (change.operation === "gain" || (change.quantity ?? 1) !== 1) return true;
  const to = change.owner || "主角";
  const sources = matches.filter(it => (it.owner || "主角") !== to &&
    (!change.fromOwner || (it.owner || "主角") === change.fromOwner) &&
    (!change.cityRelicId || (isCityRelic(it) && it.cityRelic.id === change.cityRelicId)));
  if (sources.length !== 1) return true;
  const item = sources[0];
  if (!isCityRelic(item)) return matches.some(it => isCityRelic(it) && (it.owner || "主角") === to);
  if (item.owner?.startsWith("黑市寄售·")) return true;
  transferCityRelic(items, item.cityRelic.id, item.owner || "主角", to, round);
  return true;
}

/** 只给现场外观。原主认得自己旧物，旁人不会凭这条提示知道来历。 */
export function cityRelicHints(
  items: readonly GameItem[], sheets: Sheets, people: readonly string[], me: string,
): string {
  const here = new Set(people);
  const lines: string[] = [];
  for (const it of items) {
    if (!isCityRelic(it) || it.hidden || it.quantity !== 1) continue;
    const owner = it.owner || "主角";
    const mine = owner === me || owner === "主角" || owner === "我" || owner === "自己";
    if (!mine && !here.has(owner)) continue;
    const witness = people.find(n => n !== owner && sheets[n]?.cityRelicId === it.cityRelic.id);
    if (mine && !witness) continue;
    lines.push((mine ? me : owner) + "携有「" + it.name + "」，" + it.cityRelic.mark +
      (witness ? "。若亲眼看到特征，" + witness + "可能认得，不预设已看见或揭晓来历" : ""));
  }
  return lines.length ? "可见随身物（转手须从原持有人转移，不能另发）：" + lines.slice(0, 5).join("；") : "";
}
