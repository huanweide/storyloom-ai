// 与地图登记解耦。解析真实地点的后缀，只选背景，不改变位置或判定任务完成。
export type QuestScene = { key: string; label: string; url: string };

const catalog = {
  sanctum: ["圣地", "/quest-scenes/sanctum.webp"],
  "sky-isle": ["空岛", "/quest-scenes/sky-isle.webp"],
  ruins: ["遗迹", "/quest-scenes/ruins.webp"],
  forest: ["森林", "/quest-scenes/forest.webp"],
  stronghold: ["关堡", "/quest-scenes/stronghold.webp"],
  wilds: ["野外", "/quest-scenes/wilds.webp"],
  sect: ["宗门", "/dungeon-scenes/sect.webp"],
  river: ["河岸", "/dungeon-scenes/river.webp"],
  home: ["屋舍", "/dungeon-scenes/house.webp"],
  village: ["村落", "/dungeon-scenes/village.webp"],
  town: ["城镇", "/dungeon-scenes/town.webp"],
  chamber: ["内堂", "/weaver/ward/night/hall.webp"],
} as const;

type SceneKey = keyof typeof catalog;

// 具体复合词放在单字前。无须把新宗派、新城镇的名字逐个登记。
const suffixes: ReadonlyArray<readonly [SceneKey, RegExp]> = [
  ["sanctum", /(?:圣地|圣域|圣境|圣山|圣殿|神殿|神庙|神坛|仙境|仙宫|圣坛|祖庭|灵脉|天坛|玉阶)$/u],
  ["sky-isle", /(?:空岛|浮岛|浮空城|天宫|云海|天阙|浮空山|云中城|天空城|悬空城|悬空岛|登云台|悬峰|天阶|浮桥|岛心|飞瀑)$/u],
  ["ruins", /(?:遗迹|遗址|废墟|秘境|机缘|祭坛|地宫|禁地|洞府|石门|神迹|断碑|残垣|墓地|墟|冢|陵|墓|窟|洞|穴|渊|碑)$/u],
  ["river", /(?:渡口|码头|河岸|江岸|溪岸|海岸|水岸|河畔|江畔|湖畔|水畔|河边|江边|溪边|湖边|水边|河流|河道|港口|瀑布|河口|水潭|水榭|渡|河|江|溪|湖|海|湾|泉|桥|涧|滩|港|泽|池|岛)$/u],
  ["forest", /(?:林地|竹海|林间|林子|林|林场|林海|幽谷|药谷|溪谷|林中|林口|林边|林荫道)$/u],
  ["stronghold", /(?:营寨|山寨|要塞|烽火台|校场|隘口|边关|营地|关口|卫所|矿场|哨所|关|堡|营|哨|矿)$/u],
  ["village", /(?:村庄|村子|村落|农庄|农舍|晒场|柴门|村|寨|屯|农场|田园|牧场|乡|菜圃)$/u],
  ["town", /(?:城门|东门|西门|南门|北门|钱庄|医馆|药堂|商行|商会|官署|府衙|衙门|城池|城内|城中|城墙|城|镇|街|巷|市|坊|集|铺|店|驿|栈|署|司)$/u],
  ["sect", /(?:宗|派|教|帮|盟|寺院|书院|观|寺|庙|宫|殿|祠|庵|书阁|藏经阁|照水阁|山门|宗门|剑门|仙门)$/u],
  ["home", /(?:山庄|屋舍|人家|宅院|家中|家里|家门|房子|屋子|扉门|家|屋|宅|舍|居|府|院|厢|房|庄|庭|园|廊|灶间)$/u],
  ["chamber", /(?:暗格|雅间|公堂|厅|堂|室|库)$/u],
  ["wilds", /(?:野外|荒野|郊外|山野|山下|旷野|山口|岔口|路口|原|崖|谷|岭|山|峰|坡|川|漠|荒|峡|道|路|亭|疆|洲|郡|原野)$/u],
];

// 少数已备独立室内图的场所保留大类，按用途切换更贴近的画面。
function byName(value: string): QuestScene | undefined {
  const name = value.trim().replace(/[\s」』》】）)。，！？、：]+$/u, "")
    .replace(/(?:附近区域|附近|一带|外围|周边|深处|里头|入口处|外侧)+$/u, "");
  if (/(?:客栈|驿站|酒楼|酒馆|酒肆|食肆|茶楼|茶馆|客舍|饭馆|旅店)$/u.test(name)) {
    return { key: "town", label: "客栈", url: "/weaver/ward/night/inn.webp" };
  }
  if (/(?:刑房|地牢|大牢|暗牢|牢房|囚室|监牢|水牢|地窖|监狱|牢狱|囚牢|狱)$/u.test(name)) {
    return { key: "chamber", label: "牢狱", url: "/weaver/ward/80.webp" };
  }
  const key = suffixes.find(([, pattern]) => pattern.test(name))?.[0];
  return key && entry(key);
}

function entry(key: SceneKey): QuestScene {
  const [label, url] = catalog[key];
  return { key, label, url };
}

// 生僻地名优先沿用父级；连父级都陌生时，同一地点始终抽到同一张。
const scenery = ["wilds", "village", "forest", "river", "town", "sect", "ruins"] as const;
export function resolveScene(name: string, parent = ""): QuestScene {
  const leaf = name?.trim() || "";
  const found = byName(leaf) ?? byName(parent || "");
  if (found) return found;
  let seed = 0;
  for (const char of leaf || parent || "") seed = (Math.imul(seed, 31) + char.charCodeAt(0)) >>> 0;
  return entry(scenery[seed % scenery.length] ?? "wilds");
}

