/**
 * 固定人物头像资源库（本机资源）
 *
 * 图片本体在 public/portraits/<分类>/<slug>.webp（512×512，由 data/portrait-library/originals 原图裁切）。
 * 分类：ancient 古风 / fantasy 奇幻 / modern 现代。
 * npc 有值 = 已分配给固定人物（姓名须与 brothel.ts / inn-cast.ts / manor-cast.ts / rain-salon.ts / town-npc.ts 一致）；
 * npc 为空 = 候补，留给尚未定妆的人物或其它题材游戏本，界面照旧走各自的回退占位。
 *
 * 优先级（城镇与头像接口共用）：玩家/模型为该人物生成或导入过的头像（档案里有 avatarVersion）>
 * 这里的固定人物头像 > 城镇居民/夜话立绘旧规则 > 本地绘制头像。
 */
import { normalizeGender } from "./character-gender";
import { parseAge } from "./family-life";
import { cityPortrait } from "./city-portraits";
import { silhouetteForCharacter } from "./appearance-profile";

export type PortraitCategory = "ancient" | "fantasy" | "modern";

export type PortraitEntry = {
  /** 站内路径（public 下的静态文件） */
  src: string;
  category: PortraitCategory;
  gender: "男" | "女";
  /** 已分配的固定人物名；null = 候补 */
  npc: string | null;
  note: string;
};

export const PORTRAIT_LIBRARY: readonly PortraitEntry[] = [
  { src: "/portraits/ancient/baiheng.webp", category: "ancient", gender: "女", npc: "白蘅", note: "青楼·花魁" },
  { src: "/portraits/ancient/chilu.webp", category: "ancient", gender: "女", npc: "池鹭", note: "客栈·镖师" },
  { src: "/portraits/ancient/cuiyanzhou.webp", category: "ancient", gender: "男", npc: "崔砚舟", note: "青楼·巡演棋师" },
  { src: "/portraits/ancient/duwenzhou.webp", category: "ancient", gender: "男", npc: "杜闻舟", note: "客栈·说书人" },
  { src: "/portraits/ancient/jiangxiu.webp", category: "ancient", gender: "女", npc: "江绣", note: "客栈·绣娘" },
  { src: "/portraits/ancient/jiuniang.webp", category: "ancient", gender: "女", npc: "九娘", note: "青楼·掌事" },
  { src: "/portraits/ancient/liumian.webp", category: "ancient", gender: "女", npc: "柳眠", note: "青楼·红倌" },
  { src: "/portraits/ancient/luozhanggui.webp", category: "ancient", gender: "男", npc: "罗掌柜", note: "客栈·酒楼掌柜" },
  { src: "/portraits/ancient/luqing.webp", category: "ancient", gender: "男", npc: "陆青", note: "庄园·裴府男佣" },
  { src: "/portraits/ancient/peiyanting.webp", category: "ancient", gender: "男", npc: "裴砚庭", note: "庄园·裴府家主" },
  { src: "/portraits/ancient/peizhiwei.webp", category: "ancient", gender: "女", npc: "裴知微", note: "庄园·裴家女儿" },
  { src: "/portraits/ancient/qiansuanzi.webp", category: "ancient", gender: "男", npc: "钱算子", note: "青楼·账房" },
  { src: "/portraits/ancient/sangxing.webp", category: "ancient", gender: "男", npc: "桑行", note: "客栈·退职捕快" },
  { src: "/portraits/ancient/shentinglan.webp", category: "ancient", gender: "女", npc: "沈听澜", note: "青楼·巡演花魁" },
  { src: "/portraits/ancient/shenzhaotang.webp", category: "ancient", gender: "女", npc: "沈照棠", note: "庄园·裴夫人" },
  { src: "/portraits/ancient/songqiyun.webp", category: "ancient", gender: "女", npc: "宋绮云", note: "青楼·巡演舞师" },
  { src: "/portraits/ancient/spare-assassin.webp", category: "ancient", gender: "女", npc: "柳姨", note: "古风·蒙面刺客 · 柳姨" },
  { src: "/portraits/ancient/spare-beggar-elder.webp", category: "ancient", gender: "男", npc: "周伯", note: "古风·乞者/老者 · 周伯" },
  { src: "/portraits/ancient/spare-blacksmith.webp", category: "ancient", gender: "男", npc: "陆青砚", note: "古风·铁匠 · 陆青砚" },
  { src: "/portraits/ancient/spare-cold-swordsman.webp", category: "ancient", gender: "男", npc: "厉行云", note: "古风·冷面剑客 · 厉行云" },
  { src: "/portraits/ancient/spare-emperor.webp", category: "ancient", gender: "男", npc: null, note: "古风·帝王（候补）" },
  { src: "/portraits/ancient/spare-general.webp", category: "ancient", gender: "男", npc: "陆九爷", note: "古风·重甲武将 · 陆九爷" },
  { src: "/portraits/ancient/spare-monk.webp", category: "ancient", gender: "男", npc: "铁疤", note: "古风·武僧 · 铁疤" },
  { src: "/portraits/ancient/spare-old-doctor.webp", category: "ancient", gender: "男", npc: "沈老三", note: "古风·老医师 · 沈老三" },
  { src: "/portraits/ancient/spare-red-heroine.webp", category: "ancient", gender: "女", npc: "阿蛮", note: "古风·红衣女侠 · 阿蛮" },
  { src: "/portraits/ancient/spare-taoist.webp", category: "ancient", gender: "男", npc: null, note: "古风·道长（候补）" },
  { src: "/portraits/ancient/spare-white-swordswoman.webp", category: "ancient", gender: "女", npc: "苏婉", note: "古风·白衣女侠 · 苏婉" },
  { src: "/portraits/ancient/spare-young-swordsman.webp", category: "ancient", gender: "男", npc: null, note: "古风·少年剑客（候补）" },
  { src: "/portraits/ancient/tangbi.webp", category: "ancient", gender: "女", npc: "唐璧", note: "客栈·玉匠" },
  { src: "/portraits/ancient/tieniu.webp", category: "ancient", gender: "男", npc: "铁牛", note: "青楼·护院" },
  { src: "/portraits/ancient/wenlan.webp", category: "ancient", gender: "女", npc: "闻澜", note: "客栈·商号东家" },
  { src: "/portraits/ancient/wenzhaoying.webp", category: "ancient", gender: "女", npc: "温照影", note: "青楼·巡演书画名伎" },
  { src: "/portraits/ancient/xiaoman.webp", category: "ancient", gender: "女", npc: "小满", note: "青楼·小婢" },
  { src: "/portraits/ancient/xiezhezhi.webp", category: "ancient", gender: "男", npc: "谢折枝", note: "青楼·男侍" },
  { src: "/portraits/ancient/yungu.webp", category: "ancient", gender: "女", npc: "云姑", note: "青楼·教习" },
  { src: "/portraits/fantasy/spare-elf-ranger.webp", category: "fantasy", gender: "男", npc: null, note: "奇幻·精灵游侠（候补）" },
  { src: "/portraits/fantasy/spare-shaman.webp", category: "fantasy", gender: "男", npc: null, note: "奇幻·萨满（候补）" },
  { src: "/portraits/modern/spare-barista.webp", category: "modern", gender: "女", npc: null, note: "现代·咖啡师（候补）" },
  { src: "/portraits/modern/spare-detective.webp", category: "modern", gender: "男", npc: null, note: "现代·维多利亚侦探（候补）" },
  { src: "/portraits/modern/spare-executive.webp", category: "modern", gender: "女", npc: null, note: "现代·女高管（候补）" },
  { src: "/portraits/modern/spare-hacker.webp", category: "modern", gender: "女", npc: null, note: "现代·赛博黑客（候补）" },
  { src: "/portraits/modern/spare-professor.webp", category: "modern", gender: "男", npc: null, note: "现代·教授（候补）" },
  { src: "/portraits/modern/spare-skater.webp", category: "modern", gender: "男", npc: null, note: "现代·滑板少年（候补）" },
  { src: "/portraits/modern/spare-wanderer.webp", category: "modern", gender: "男", npc: null, note: "现代·废土旅人（候补）" },
];

/** 固定人物名 → 头像路径（只收 npc 有值的条目） */
export const FIXED_NPC_PORTRAITS: Readonly<Record<string, string>> = Object.fromEntries(
  PORTRAIT_LIBRARY.filter((x) => x.npc).map((x) => [x.npc as string, x.src]),
);

/** 查固定人物头像；没有登记或名字为空时返回空串，调用方继续走原回退逻辑。 */
export function fixedPortraitOf(name?: string | null): string {
  const key = typeof name === "string" ? name.trim() : "";
  return key && Object.hasOwn(FIXED_NPC_PORTRAITS, key) ? FIXED_NPC_PORTRAITS[key] : "";
}

/** 把站内路径还原为本机文件路径（头像接口兜底读盘用）；不合法路径返回空串。 */
export function portraitDiskPath(src: string): string {
  if (/^[/]portraits[/]rain-inner[/](shenzhaowei|lin|pei|wen|yan)[.]webp$/.test(src)) return src.slice(1);
  const m = /^[/]portraits[/](ancient|fantasy|modern)[/]([a-z0-9-]+[.]webp)$/.exec(src);
  return m ? `portraits/${m[1]}/${m[2]}` : "";
}

interface PortraitSheet {
  streetId?: unknown;
  id?: unknown;
  characterId?: unknown;
  ageYears?: unknown;
  age?: unknown;
  gender?: unknown;
  role?: unknown;
  title?: unknown;
  origin?: unknown;
  portrait?: unknown;
  isTownNpc?: unknown;
  family?: { childId?: unknown; stage?: unknown; age?: unknown };
}

/** 仅固定白名单图址能从 public 读盘，角色档案不能指定任意路径。 */
export function localPortraitOf(name: string, sheet?: PortraitSheet | null): string {
  const fixed = fixedPortraitOf(name);
  if (fixed) return fixed;
  if (sheet?.isTownNpc) {
    if (name === "锦娘") return cityPortrait("female", 4);
    if (name === "老赵") return cityPortrait("male", 3);
    if (name === "老瘸") return cityPortrait("male", 5);
  }
  const src = typeof sheet?.portrait === "string" ? sheet.portrait : "";
  if (/^\/weaver\/ward\/city\/(?:female|male)-[0-5]\.webp$/.test(src)) return src;
  if (sheet?.origin === "town-night" && /^\/weaver\/ward\/night\/portrait-[a-z]+\.webp$/.test(src)) return src;
  return portraitDiskPath(src) ? src : "";
}

const occupations = [/铁匠|锻|铸|匠师/, /绣|裁|织|制衣/, /剑|刀|镖|捕|守卫|武师|军|巡守/, /医|药|郎中/, /商|掌柜|账房|东家/];

/** 只传头像所需的造型编号。优先用人物身份，老档按姓名稳定取样。 */
export function residentPortraitKey(name: string, sheet: PortraitSheet): string {
  const id = [sheet.family?.childId, sheet.characterId, sheet.streetId, sheet.id, name]
    .find((v): v is string => typeof v === "string" && !!v.trim()) || name;
  let seed = 2166136261;
  for (const ch of id.trim()) seed = Math.imul(seed ^ ch.codePointAt(0)!, 16777619);
  const gender = normalizeGender(sheet.gender);
  const style = gender === "女" ? 1 : gender === "男" ? 2 : 0;
  const age = parseAge(sheet.family?.age ?? sheet.ageYears ?? sheet.age);
  const stage = age == null ? (sheet.family?.stage === "child" ? 0 : sheet.family?.stage === "youth" ? 1 : 2)
    : age < 12 ? 0 : age < 18 ? 1 : age < 40 ? 2 : age < 60 ? 3 : 4;
  const role = [sheet.role, sheet.title].filter(v => typeof v === "string").join(" ");
  const career = occupations.findIndex(pattern => pattern.test(role)) + 1;
  return `v1-${style}${stage}${career}-${(seed >>> 0).toString(16).padStart(8, "0")}`;
}

/** 查未开自动生图且无专属立绘时的 6 套古风剪影兜底路径 */
export function silhouetteFallbackOf(sheet?: PortraitSheet | null): string {
  return silhouetteForCharacter({
    gender: sheet?.gender,
    age: sheet?.family?.age ?? sheet?.ageYears ?? sheet?.age,
  });
}

/** 优先专属固定/本地立绘；无则直接走 6 套年龄×性别古风剪影 */
export function portraitOrSilhouette(name: string, sheet?: PortraitSheet | null): string {
  return localPortraitOf(name, sheet) || silhouetteFallbackOf(sheet);
}

/** 调用方先查玩家上传或生成的人物卡立绘。占位图绝不回写档案。 */
export function residentPortraitUrl(raw: string | undefined | null, sheet?: PortraitSheet | null): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name) return "";
  return localPortraitOf(name, sheet) || (sheet ? "/api/game/portraits/" + residentPortraitKey(name, sheet) : "");
}
