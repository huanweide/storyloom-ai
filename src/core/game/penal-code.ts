/**
 * penal-code.ts —— 公共《罪名书》全典（纯函数与静态律典正本）
 *
 * 6 卷共 54 条古代律典，兼含明确罪名与模糊口袋重罪（如谋逆罪、大不敬、妖言惑众）。
 * 与 justice.ts 的 CrimeKind、justice-trial.ts 的 CRIME_NAME 无缝兼容映射。
 * 街面普通百姓对话提示词必须遵守 VERNACULAR_STREET_PROMPT_RULE：只讲土话、不背法条。
 */

import type { CrimeKind } from "./justice";

export type PenalVolumeId =
  | "treason"
  | "palace"
  | "homicide"
  | "theft"
  | "official"
  | "contract";

export interface PenalVolumeDef {
  id: PenalVolumeId;
  code: string;
  title: string;
  shortTitle: string;
}

export interface PenalArticle {
  id: string;
  volume: PenalVolumeId;
  volumeName: string;
  name: string;
  clause: string;
  penaltyRange: string;
  severity: 1 | 2 | 3;
  capital: boolean;
  /** 是否口袋罪 / 弹性重罪 */
  vague: boolean;
  /** 对应的旧案卷 CrimeKind（兼容老案卷） */
  legacyCrime?: CrimeKind;
}

/** 街面普通百姓对话约束：绝不让平头百姓背法条 */
export const VERNACULAR_STREET_PROMPT_RULE =
  "【百姓口风】普通街坊与旁听百姓只讲土话、街谈巷议，不背法条、不报律典条款名与罪名号。";

export const PENAL_VOLUMES: readonly PenalVolumeDef[] = Object.freeze([
  { id: "treason", code: "卷一", title: "卷一 · 十恶谋逆", shortTitle: "十恶谋逆" },
  { id: "palace", code: "卷二", title: "卷二 · 宫禁宿卫", shortTitle: "宫禁宿卫" },
  { id: "homicide", code: "卷三", title: "卷三 · 人命伤残", shortTitle: "人命伤残" },
  { id: "theft", code: "卷四", title: "卷四 · 盗抢欺诈", shortTitle: "盗抢欺诈" },
  { id: "official", code: "卷五", title: "卷五 · 官吏渎职", shortTitle: "官吏渎职" },
  { id: "contract", code: "卷六", title: "卷六 · 风化契约", shortTitle: "风化契约" },
]);

const VOL_NAME: Record<PenalVolumeId, string> = Object.fromEntries(
  PENAL_VOLUMES.map((v) => [v.id, v.title]),
) as Record<PenalVolumeId, string>;

const def = (
  id: string,
  volume: PenalVolumeId,
  name: string,
  clause: string,
  penaltyRange: string,
  severity: 1 | 2 | 3,
  capital: boolean,
  vague: boolean,
  legacyCrime?: CrimeKind,
): PenalArticle => ({
  id,
  volume,
  volumeName: VOL_NAME[volume],
  name,
  clause,
  penaltyRange,
  severity,
  capital,
  vague,
  ...(legacyCrime ? { legacyCrime } : {}),
});

/** 6 卷 × 9 条 = 54 条公共古代律典 */
export const PENAL_CODE: readonly PenalArticle[] = Object.freeze([
  // 卷一 · 十恶谋逆（9）
  def("pc_101", "treason", "谋逆罪", "图谋社稷、私聚兵甲或密谋废立者，皆以谋逆论。", "斩决 / 凌迟", 3, true, true),
  def("pc_102", "treason", "大逆不道", "毁坏宗庙陵寝、僭用舆服礼器及违逆纲常大节者。", "斩监候 / 抄没", 3, true, true),
  def("pc_103", "treason", "大不敬", "亵渎圣谕、冲撞仪仗或言辞轻慢朝廷体统者。", "绞监候 / 流三千里", 3, true, true),
  def("pc_104", "treason", "妖言惑众", "妄造符谶灾异、散播谣言煽动坊市惶恐者。", "杖一百至徒二年", 1, false, true, "rumor_panic"),
  def("pc_105", "treason", "不臣之心", "暗蓄异志、私议朝政并有图谋不轨之迹者。", "流放 / 斩监候", 3, true, true),
  def("pc_106", "treason", "私结党羽", "擅立盟社、纠集死士或互结密党抗衡官府者。", "徒三年至绞监候", 3, true, true),
  def("pc_107", "treason", "毁谤圣躬", "妄撰匿名帖、造语谤议上意与皇室清誉者。", "流三千里 / 斩监候", 3, true, true),
  def("pc_108", "treason", "暗通外藩", "私传关防军情、密函往来外境敌国者。", "斩决 / 夷族追连", 3, true, false),
  def("pc_109", "treason", "左道乱政", "假托鬼神邪术蛊惑民众、聚众敛财扰乱地方者。", "徒三年至绞决", 2, false, true),

  // 卷二 · 宫禁宿卫（9）
  def("pc_201", "palace", "擅闯禁宫", "无符牌谕旨擅越宫门、潜入禁苑内廷者。", "斩监候 / 死刑复核", 3, true, false, "palace_intrusion"),
  def("pc_202", "palace", "宫闱私通", "私通宫娥内侍、秽乱禁中礼法门禁者。", "斩监候 / 死刑复核", 3, true, false, "palace_affair"),
  def("pc_203", "palace", "私制宫服", "擅自缝制、藏匿或私售宫廷服制器物者。", "斩监候 / 抄没罚没", 3, true, false, "palace_tailoring"),
  def("pc_204", "palace", "冒充内侍", "伪饰内廷服色、假托传宣入值宫门者。", "绞监候 / 流三千里", 3, true, false),
  def("pc_205", "palace", "盗用宫牌", "窃取或伪造腰牌关符以混越宫禁关卡者。", "斩监候 / 徒三年", 3, true, false),
  def("pc_206", "palace", "夜越皇城", "宵禁之后攀越皇城墙垣、窥伺禁苑灯火者。", "流三千里 / 绞监候", 3, true, false),
  def("pc_207", "palace", "窥探御驾", "混入仪仗近旁窥视御驾行止或妄冲銮舆者。", "杖一百至流放", 2, false, false),
  def("pc_208", "palace", "挟刃入禁", "未奉旨携利器暗器踏入禁地殿庑者。", "斩决 / 斩监候", 3, true, false),
  def("pc_209", "palace", "泄密宫禁", "将宫中换班口令、布防及密旨外泄于人者。", "流三千里 / 绞监候", 3, true, false),

  // 卷三 · 人命伤残（9）
  def("pc_301", "homicide", "杀人罪", "故意杀害人命，无论谋害、故杀或殴毙者。", "斩监候 / 死刑复核", 3, true, false, "homicide"),
  def("pc_302", "homicide", "谋杀罪", "预谋设局、买凶埋伏或纠众伺机害人性命者。", "斩决 / 凌迟", 3, true, false),
  def("pc_303", "homicide", "故杀罪", "临时起意持械狠击、明知致死而决意行凶者。", "斩监候", 3, true, false),
  def("pc_304", "homicide", "斗殴伤人", "口角厮打致人皮肉骨折或流血伤残者。", "杖八十至徒一年", 2, false, false, "assault"),
  def("pc_305", "homicide", "误杀罪", "无杀心而因争斗失手、过失致人丧命者。", "流二千里 / 罚银赎埋", 2, false, false),
  def("pc_306", "homicide", "下毒谋害", "于茶饭药汤中暗投毒物意图伤人致死者。", "斩决 / 绞监候", 3, true, false),
  def("pc_307", "homicide", "殴伤官吏", "公堂差办之际殴打朝廷命官或当值差役者。", "徒二年至流三千里", 3, false, false),
  def("pc_308", "homicide", "纵火伤人", "蓄意纵火焚毁屋舍并危及人命财物者。", "绞监候 / 赔银抄没", 3, true, false),
  def("pc_309", "homicide", "逼人致死", "仗势欺凌、设债逼迫或恶意毁誉致人自尽者。", "杖一百至流二千里", 2, false, true),

  // 卷四 · 盗抢欺诈（9）
  def("pc_401", "theft", "盗窃罪", "暗窃公私财物、银钱货袋未持械行凶者。", "笞五十至徒一年", 1, false, false, "theft"),
  def("pc_402", "theft", "擅入屋舍", "未经允许翻墙撬锁潜入民宅库房者。", "杖九十至徒二年", 2, false, false, "burglary"),
  def("pc_403", "theft", "强盗劫掠", "白日拦路或夜持兵刃明抢钱财货物者。", "流三千里 / 斩监候", 3, true, false),
  def("pc_404", "theft", "诈骗钱财", "设局诓骗、冒充牙人字号骗取他人银货者。", "杖七十至徒一年半", 2, false, false),
  def("pc_405", "theft", "伪造凭据", "私刻印章、篡改契约账册或伪立字据者。", "杖一百至徒二年", 2, false, false),
  def("pc_406", "theft", "夜闯侵扰", "入夜擅闯门庭、纠缠恐吓侵扰居民安宁者。", "杖八十至徒一年半", 2, false, false, "stalking"),
  def("pc_407", "theft", "拐卖人口", "诱拐贩卖良家妇孺或私卖他人奴婢者。", "流三千里 / 绞监候", 3, true, false),
  def("pc_408", "theft", "勒索敲诈", "借把柄威吓强索财物或逼签不公凭据者。", "杖八十至徒二年", 2, false, false),
  def("pc_409", "theft", "窝藏赃物", "明知贼赃盗物仍为之藏匿销赃分利者。", "杖六十至徒一年", 1, false, false),

  // 卷五 · 官吏渎职（9）
  def("pc_501", "official", "受贿枉法", "审官吏役收受银钱请托而曲法偏断者。", "革职流放 / 绞监候", 3, true, false),
  def("pc_502", "official", "贪墨公银", "侵吞库银罚没款项、虚报账目中饱私囊者。", "革职追赃至徒三年", 3, false, false),
  def("pc_503", "official", "滥用私刑", "未经律许擅动严刑逼供致人残伤冤屈者。", "杖一百至徒三年", 2, false, false),
  def("pc_504", "official", "纵放罪囚", "私收好处或玩忽致已押要犯越逃脱罪者。", "革职徒一年至流放", 2, false, false),
  def("pc_505", "official", "失察失职", "辖下疏于查验致案情久拖、卷宗散佚者。", "罚俸降级 / 杖六十", 1, false, false),
  def("pc_506", "official", "捏造案卷", "抽换供状、添改勘验格目或罗织假证者。", "流二千里 / 斩监候", 3, true, false),
  def("pc_507", "official", "徇私偏断", "畏权势或顾私情而违背实证偏袒一方者。", "革职罚银 / 徒二年", 2, false, true),
  def("pc_508", "official", "苛索民财", "借办差名义私设摊派、勒索商户茶水钱者。", "杖七十至徒一年", 2, false, false),
  def("pc_509", "official", "擅离职守", "当值坐堂或值守监牢时擅自脱岗误事者。", "罚俸 / 杖六十", 1, false, false),

  // 卷六 · 风化契约（9）
  def("pc_601", "contract", "契约违约", "签押契纸后无故毁约欠银、拒不交割者。", "赔银了结 / 杖四十", 1, false, false, "contract"),
  def("pc_602", "contract", "诬告反坐", "明知无实而恶意构陷他人罪名者，按所诬反坐。", "依所诬减一等 / 罚银", 2, false, false),
  def("pc_603", "contract", "咆哮公堂", "庭审未准而大声喧哗、冲撞堂规辱及衙署者。", "惊堂训诫 / 罚银二十", 1, false, false),
  def("pc_604", "contract", "作伪证罪", "画押具结后故意隐瞒实情或编造假证言者。", "罚银二十至杖八十", 2, false, false),
  def("pc_605", "contract", "毁谤清名", "无据编造流言毁人名节、损毁商号信誉者。", "赔礼罚银 / 杖五十", 1, false, false),
  def("pc_606", "contract", "失踪寻人", "报案寻访去向不明之人，官府立册协查。", "协查登记（无刑）", 1, false, false, "missing"),
  def("pc_607", "contract", "拒捕抗官", "抗拒衙役传唤拿捕或当众夺逃抗命者。", "杖九十至徒二年", 2, false, false, "defiance"),
  def("pc_608", "contract", "聚众闹事", "纠集众人堵门滋事、殴砸铺面扰乱坊市者。", "杖八十至徒一年半", 2, false, true),
  def("pc_609", "contract", "私斗扰坊", "街头约架械斗、惊扰邻里行商营生者。", "笞五十至杖八十", 1, false, false),
]);

const ARTICLE_BY_ID: Map<string, PenalArticle> = new Map(PENAL_CODE.map((a) => [a.id, a]));

/** 旧 CrimeKind → 公共《罪名书》条目 ID 无缝映射 */
export const CRIME_TO_ARTICLE_ID: Record<CrimeKind, string> = {
  palace_intrusion: "pc_201",
  palace_affair: "pc_202",
  palace_tailoring: "pc_203",
  theft: "pc_401",
  burglary: "pc_402",
  assault: "pc_304",
  defiance: "pc_607",
  homicide: "pc_301",
  contract: "pc_601",
  stalking: "pc_406",
  missing: "pc_606",
  rumor_panic: "pc_104",
};

export function getArticleById(id: string | undefined): PenalArticle | undefined {
  if (!id) return undefined;
  return ARTICLE_BY_ID.get(id);
}

export function articleForCrime(crime: CrimeKind): PenalArticle {
  const id = CRIME_TO_ARTICLE_ID[crime];
  return ARTICLE_BY_ID.get(id) || ARTICLE_BY_ID.get("pc_401")!;
}

export function listArticlesByVolume(volume?: PenalVolumeId): PenalArticle[] {
  if (!volume) return [...PENAL_CODE];
  return PENAL_CODE.filter((a) => a.volume === volume);
}

export function searchPenalCode(query: string, volume?: PenalVolumeId): PenalArticle[] {
  const scope = listArticlesByVolume(volume);
  const q = String(query || "").trim().toLowerCase();
  if (!q) return scope;
  return scope.filter((a) =>
    a.name.toLowerCase().includes(q)
    || a.clause.toLowerCase().includes(q)
    || a.penaltyRange.toLowerCase().includes(q)
    || a.volumeName.toLowerCase().includes(q)
    || a.id.toLowerCase().includes(q)
    || (q === "口袋" && a.vague)
    || (q === "死罪" && a.capital),
  );
}

export function isPocketCrime(idOrCrime: string): boolean {
  const byId = ARTICLE_BY_ID.get(idOrCrime);
  if (byId) return byId.vague;
  const byName = PENAL_CODE.find((a) => a.name === idOrCrime);
  if (byName) return byName.vague;
  const mapped = CRIME_TO_ARTICLE_ID[idOrCrime as CrimeKind];
  if (mapped) return Boolean(ARTICLE_BY_ID.get(mapped)?.vague);
  return false;
}
