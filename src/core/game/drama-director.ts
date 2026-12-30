/**
 * drama-director.ts —— 金庸群侠风骨戏剧导演与高随机母题引擎
 *
 * 职责：
 *   1. 提供 12 套金庸群侠级原创人物原型（反差、执念、怪癖、绝学意境、器物宿命）与 10 套强张力奇局，
 *      按 WorldTone 自动转译修仙/武侠/古风权谋/奇幻/现代，严禁照抄任何原著人名。
 *   2. 8 套实装器物/秘籍/奇药宿命方向，推动神人、神兵、秘籍与江湖恩怨高流通流转。
 *   3. 三种导演模式：
 *        - build_tower（平地起高楼）：空白/平淡局势下主动立起精彩神人、绝学、异宝与连环悬念；
 *        - ride_momentum（顺势借局势）：把现有宗门冲突、已知大事与旧闻卷进更大风波；
 *        - familiar_return（故人归来 · 新局交织）：让已相识的活角色带着新变化、好酒或新风云自然返场，
 *          绝不把随机剧情里塑造过的角色当成用完即弃的废品。
 *   4. 基于 recentMotifs 做跨轮反重复抽签，确保高随机、不撞题。
 *
 * 纯函数、零运行时依赖。
 */

import type { FieldItemKind, ItemRarity, WorldTone, WorldToneInfo } from "./world-substance";

export type DramaMode = "build_tower" | "ride_momentum" | "familiar_return";

export interface DramaArchetype {
  id: string;
  label: string;
  essence: string;
  signatureHook: string;
  artFlavor: string;
  itemFlavor: string;
  toneRoles: Readonly<Record<WorldTone, string>>;
}

export interface DramaSpark {
  id: string;
  label: string;
  setup: string;
  tension: string;
}

export interface SubstanceHook {
  id: string;
  label: string;
  itemKind: FieldItemKind;
  itemRarity: ItemRarity;
  directive: string;
}

export interface ReturningCandidate {
  name: string;
  role?: string;
  place?: string;
  inPlace?: boolean;
  lastMemory?: string;
  skill?: string;
  item?: string;
}

export const DRAMA_ARCHETYPES: readonly DramaArchetype[] = [
  {
    id: "sweeping_sage",
    label: "藏锋隐世怪才",
    essence: "外表市井寒酸、干着最卑微的杂活，实则眼力毒辣、武学底蕴深不可测。",
    signatureHook: "只肯用一句半疯半醒的闲话点破别人死穴，不轻出手。",
    artFlavor: "返璞归真、借势卸力，忌讳情绪动怒",
    itemFlavor: "看似寻常却暗藏印记的旧器物或手抄笔记",
    toneRoles: { xianxia: "杂役扫庭老修", wuxia: "旧寺扫阶老仆", historical: "书院看门老人", fantasy: "钟楼修灯老者", modern: "老街修表师傅" },
  },
  {
    id: "mad_grandmaster",
    label: "半疯执念宗师",
    essence: "为一道未解心结或残缺绝学痴魔半生，时而清醒豪气冲天，时而癫狂难测。",
    signatureHook: "会因一句合胃口的见解倾囊相授，也会因违逆旧誓骤然翻脸。",
    artFlavor: "刚猛破局或奇诡绝伦，副作用是神思易乱或经脉反噬",
    itemFlavor: "缺页秘卷、沾血旧信物或亲手刻改的兵刃",
    toneRoles: { xianxia: "走火散修大能", wuxia: "癫狂武学宿老", historical: "失势狂士", fantasy: "疯癫星象大师", modern: "偏执退役传奇" },
  },
  {
    id: "fallen_heir",
    label: "名门弃徒孤臣",
    essence: "出身显赫大派却被诬陷逐出，骨子里仍守着比掌门更正的道义与骄傲。",
    signatureHook: "宁可饿死也不肯向昔日同门低头，却愿意为懂他的外人押上性命。",
    artFlavor: "堂堂正正的家传绝学被他改出惨烈变式，耗气极大",
    itemFlavor: "被追讨的宗门信物、祖传佩兵或清白账册",
    toneRoles: { xianxia: "废籍真传弟子", wuxia: "逐门世家公子", historical: "贬谪旧臣之后", fantasy: "被除名圣殿骑士", modern: "遭排挤的前首席" },
  },
  {
    id: "twin_rivals",
    label: "昔日双璧反目",
    essence: "曾与一位名动一方的旧友并肩生死，因理念分歧一正一邪各自走远，嘴上狠绝心里仍记挂。",
    signatureHook: "总在不经意间露出对方招式的破绽，提起旧友时神色最复杂。",
    artFlavor: "成对相克的双生招法，单使易露空门",
    itemFlavor: "刻着旧约的对半信物、同源兵刃或合璧残谱",
    toneRoles: { xianxia: "旧盟剑修", wuxia: "江湖旧双骄", historical: "同窗政敌", fantasy: "昔日搭档魔导师", modern: "决裂的合伙王牌" },
  },
  {
    id: "eccentric_physician",
    label: "怪医毒圣",
    essence: "嘴毒心软或亦正亦邪，救人与害人全看规矩顺不顺眼，视庸俗权贵如草芥。",
    signatureHook: "出手治伤必提一个古怪但有深意的条件（试心、带话或换一味奇药）。",
    artFlavor: "点穴施针、以毒攻毒或控脉绝学，需精准辨势否则伤己",
    itemFlavor: "保命奇丹、解毒圣药、银针暗器或药方孤本",
    toneRoles: { xianxia: "谷外怪丹师", wuxia: "隐世怪医", historical: "江湖走方郎中", fantasy: "炼金异端药师", modern: "地下外科奇人" },
  },
  {
    id: "blade_obsessive",
    label: "痴武试招狂客",
    essence: "不贪财不好色，一生只追三件事：好对手、好兵器、一招痛快的胜负。",
    signatureHook: "见人有真本事立刻眼亮邀战，胜负皆爽快认账，输了也可能当场交朋友喝酒。",
    artFlavor: "锋锐凌厉、攻势如潮，重在气势不坠，一旦受挫极难收势",
    itemFlavor: "千锤百炼的佩兵、磨刃奇石或战后心得残谱",
    toneRoles: { xianxia: "求道刀修", wuxia: "踏江试剑狂客", historical: "游侠军中刀客", fantasy: "决斗剑圣", modern: "格斗地下拳王" },
  },
  {
    id: "velvet_schemer",
    label: "笑面奇商邪客",
    essence: "永远留着三分笑意，把人心、恩怨、秘辛都当筹码盘算，看似冷漠却有不可触碰的底线。",
    signatureHook: "开价狠辣但言出必践，最喜欢在别人以为胜券在握时掀开底牌。",
    artFlavor: "暗器、身法、借力打力，正面硬拼不是强项",
    itemFlavor: "密信凭据、防身古宝、珍稀令牌或暗市拍卖图录",
    toneRoles: { xianxia: "黑市客卿", wuxia: "笑面情报商", historical: "暗桩掌柜", fantasy: "游商大经纪", modern: "幕后风险中间人" },
  },
  {
    id: "relic_smith",
    label: "落魄神匠器痴",
    essence: "脾气倔如顽石，为了铸成/修好一件绝世器物宁愿倾家荡产，最恨别人糟蹋好铁好玉。",
    signatureHook: "看人先看手里兵器保养得好不好，赏识懂行之人愿免费淬锋。",
    artFlavor: "锤法、控火或拆解机关绝技，近身爆发强但转折偏慢",
    itemFlavor: "未开锋胚刃、护心宝甲、破甲古器或铸造孤谱",
    toneRoles: { xianxia: "废弃炼器师", wuxia: "隐姓铸剑名匠", historical: "前御用军械师", fantasy: "放逐符文矮人匠", modern: "隐退改装大师" },
  },
  {
    id: "orphan_avenger",
    label: "孤客携信物寻仇",
    essence: "背负灭门或冤案活到今日，性子冷峻寡言，却会在路见不平时露出一瞬柔软。",
    signatureHook: "追查一条咬住不放的线索，手里握着真凶留下的半件证物。",
    artFlavor: "搏命快招、孤注一掷，蓄势越久破绽越大",
    itemFlavor: "凶手遗留的残片、染血信封、绝命短刃或密册",
    toneRoles: { xianxia: "遗孤散修", wuxia: "背剑遗孤", historical: "旧案幸存者", fantasy: "血誓猎魔人", modern: "独行调查者" },
  },
  {
    id: "secret_messenger",
    label: "危途密使托付",
    essence: "受人之托忠人之事，哪怕重伤被围也咬牙护住怀里的密物，极重诺言。",
    signatureHook: "急需判断眼前人值不值得托付，一旦认准就敢把整条后路交给玩家。",
    artFlavor: "逃遁身法、护心闭气绝技，持久护身但杀伤有限",
    itemFlavor: "封印密令、急递铜符、藏图锦囊或护身软甲",
    toneRoles: { xianxia: "宗门暗使", wuxia: "急驿密使", historical: "八百里密差", fantasy: "信使斥候", modern: "加密情报递送员" },
  },
  {
    id: "fallen_saintess",
    label: "离宗奇女亦敌亦友",
    essence: "曾被奉为高岭之花或魔教妖女，如今看穿虚伪规矩潇洒出走，行事随心却恩怨分明。",
    signatureHook: "说话带刺又让人忍不住想接话，能一起豪饮，也会在关键时刻反手试探你的立场。",
    artFlavor: "轻灵飘逸、奇正相生，靠步法与气机压人，忌讳死斗消耗",
    itemFlavor: "镇教旧佩、奇香解药、秘传心法或机关玉铃",
    toneRoles: { xianxia: "叛出圣女", wuxia: "离教奇女", historical: "脱籍名伶谋士", fantasy: "出逃神谕女祭", modern: "反叛天才黑客" },
  },
  {
    id: "treasure_auctioneer",
    label: "奇局设庄引群雄",
    essence: "天生爱看天下英雄齐聚一堂较量，擅长把一桩棘手宝物或悬案摆成一场人人欲入的局。",
    signatureHook: "笑着抛出三选一的赌约或规矩，让人明知有坑也忍不住迈进来。",
    artFlavor: "控场卸力、借势护身，擅长以退为进",
    itemFlavor: "暗拍请柬、古宝阵盘、奇珍孤本或护身玉印",
    toneRoles: { xianxia: "秘境牙行庄主", wuxia: "风云局主", historical: "地下牙行东家", fantasy: "异宝拍卖主持", modern: "私人暗盘操盘手" },
  },
];

export const DRAMA_SPARKS: readonly DramaSpark[] = [
  { id: "entrust_secret", label: "托孤密令", setup: "身负重托者被追兵逼至此处，急需辨清谁可信。", tension: "接下就卷入大势力风暴，推开则秘密落入歹人。" },
  { id: "wager_heart", label: "奇赌试心", setup: "怪客摆下一局看似荒唐实则考较心性与眼力的赌约。", tension: "赢了得真传或信物，输了须替他办一件棘手事。" },
  { id: "rival_crossroad", label: "宿敌狭路", setup: "两名积怨多年的人恰在此地撞面，各自带着不为人知的苦衷。", tension: "帮哪一方都会彻底改变双方命运与当地格局。" },
  { id: "old_case_turn", label: "旧案翻供", setup: "一桩早已定论的陈年冤案突然冒出关键活证人或证物。", tension: "揭开真相可能得罪名门正派，捂住则良心难安。" },
  { id: "manual_contention", label: "秘卷争锋", setup: "一卷失传绝学刚露风声，数股明暗势力已悄悄盯上。", tension: "得卷容易守卷难，懂行之人还看出卷中藏着陷阱或残缺。" },
  { id: "poison_trade", label: "奇毒求药", setup: "强人或奇女中了罕见暗算，只有特定奇物或怪医能解。", tension: "救下多一位过命之交，却要承接下毒幕后黑手的怒火。" },
  { id: "sect_purge", label: "师门清门", setup: "大派派出执法者追捕被定性为叛徒的高手，真相却没那么简单。", tension: "是当场替天行道、暗中保人，还是趁乱各取所需。" },
  { id: "shadow_auction", label: "暗拍设局", setup: "有人放出风声要把件要命的宝贝暗中出手，引来各路鬼胎。", tension: "真假难辨，买主、卖主与劫道者可能全是同一批棋手。" },
  { id: "blade_material", label: "神兵寻材", setup: "奇匠刚差最后一样引材便可成器，却发现材料已被恶霸或险地占住。", tension: "协力夺材有望获赠或共分重器，也可反过来与对手谈价。" },
  { id: "forced_truce", label: "危局联手", setup: "素不相识甚至彼此提防的两人被同一股狠辣势力堵死退路。", tension: "临时结盟破围后，是就此结为知己喝酒叙旧，还是各奔前程。" },
];

export const SUBSTANCE_HOOKS: readonly SubstanceHook[] = [
  { id: "manual_rare", label: "珍品可练孤本", itemKind: "manual", itemRarity: "rare", directive: "来人可携带一卷真实可参悟的功法/剑谱/心法残卷（itemKind:\"manual\"，附 artGrade 与 limit 代价）。" },
  { id: "weapon_fine", label: "有来历的良兵", itemKind: "weapon", itemRarity: "fine", directive: "来人佩有一件有旧主恩怨的实装兵器（itemKind:\"weapon\"），并非无名铁片。" },
  { id: "weapon_rare", label: "名动一方的珍兵", itemKind: "weapon", itemRarity: "rare", directive: "来人手持珍品兵刃（itemKind:\"weapon\", itemRarity:\"rare\"），可触发切磋、托付或夺兵。" },
  { id: "artifact_break", label: "破局古宝", itemKind: "artifact", itemRarity: "rare", directive: "来人携一件可破防/震敌或护体的限次古宝/机关/符器（itemKind:\"artifact\"）。" },
  { id: "artifact_shield", label: "护体奇器", itemKind: "artifact", itemRarity: "fine", directive: "来人备有护身阵盘、铜镜或机关护器（itemKind:\"artifact\"），关键时刻能保命。" },
  { id: "armor_rare", label: "保命宝甲", itemKind: "armor", itemRarity: "rare", directive: "来人穿有一件暗藏来历的护身宝甲/软衣（itemKind:\"armor\"），防身极佳。" },
  { id: "pill_fine", label: "怪医奇丹", itemKind: "consumable", itemRarity: "fine", directive: "来人备有可解危急救伤或回气的稀罕灵药（itemKind:\"consumable\"）。" },
  { id: "manual_legend", label: "绝品残篇", itemKind: "manual", itemRarity: "legend", directive: "可露出一卷足以掀起风波的绝品秘籍残篇（itemKind:\"manual\", itemRarity:\"legend\"，必须写清严重副作用或修炼门槛）。" },
];

const RETURN_SPARKS = [
  "提着一壶当地罕见的好酒来找玩家叙旧，顺便带回一股江湖新生势力的真实动向。",
  "分别一段时日后武学或手艺又精进了几分，重逢第一句话便是想与玩家喝两杯或切磋两招。",
  "在外面办旧事时撞见了新麻烦或旧敌同党，第一时间想到回头找玩家并肩商议。",
  "如今已在新势力或新地界站稳脚跟，恰巧因一桩交易或风波与玩家在此地意外重逢。",
] as const;

export interface DramaPlan {
  mode: DramaMode;
  motifKey: string;
  archetype: DramaArchetype;
  spark: DramaSpark;
  substanceHook: SubstanceHook;
  featuredReturnee?: ReturningCandidate;
  promptDirective: string;
}

function pickFrom<T>(list: readonly T[], rng: () => number): T {
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * list.length);
  return list[idx];
}

function parseMotifIds(recentMotifs: readonly string[] = []): { archetypes: Set<string>; sparks: Set<string>; returnCount: number } {
  const archetypes = new Set<string>();
  const sparks = new Set<string>();
  let returnCount = 0;
  for (const m of recentMotifs.slice(-6)) {
    const parts = String(m || "").split(":");
    if (parts[0] === "familiar_return") returnCount++;
    if (parts[1]) archetypes.add(parts[1]);
    if (parts[2]) sparks.add(parts[2]);
  }
  return { archetypes, sparks, returnCount };
}

/** 规划本轮游历等待/推进的戏剧导演种子 */
export function planDramaSeed(input: {
  toneInfo: WorldToneInfo;
  activeThreadCount: number;
  knownEventCount: number;
  knownLeadCount: number;
  recentMotifs?: readonly string[];
  returningCast?: readonly ReturningCandidate[];
  playerHighlights?: { rareItems?: string[]; knownArts?: string[]; currentAutoEvent?: string };
  rng?: () => number;
}): DramaPlan {
  const rng = input.rng ?? Math.random;
  const recent = parseMotifIds(input.recentMotifs);
  const availArch = DRAMA_ARCHETYPES.filter((a) => !recent.archetypes.has(a.id));
  const availSparks = DRAMA_SPARKS.filter((s) => !recent.sparks.has(s.id));
  const archetype = pickFrom(availArch.length ? availArch : DRAMA_ARCHETYPES, rng);
  const spark = pickFrom(availSparks.length ? availSparks : DRAMA_SPARKS, rng);
  const substanceHook = pickFrom(SUBSTANCE_HOOKS, rng);

  const hasReturning = Boolean(input.returningCast && input.returningCast.length > 0);
  const blankWorld =
    input.activeThreadCount === 0 &&
    input.knownEventCount < 2 &&
    input.knownLeadCount === 0 &&
    !input.playerHighlights?.currentAutoEvent;

  let mode: DramaMode;
  let featuredReturnee: ReturningCandidate | undefined;
  if (hasReturning && (rng() < 0.35 || (recent.returnCount === 0 && (input.recentMotifs?.length ?? 0) >= 2))) {
    mode = "familiar_return";
    featuredReturnee = pickFrom(input.returningCast!, rng);
  } else if (blankWorld) {
    mode = "build_tower";
  } else {
    mode = "ride_momentum";
  }

  const motifKey = `${mode}:${archetype.id}:${spark.id}`;
  const roleHint = archetype.toneRoles[input.toneInfo.tone];

  let directive: string;
  if (mode === "familiar_return" && featuredReturnee) {
    const rSpark = pickFrom(RETURN_SPARKS, rng);
    const arrivalHint = featuredReturnee.inPlace
      ? "此人就在本地，可直接携新话头或好酒登场"
      : `此人此前在「${featuredReturnee.place || "外地"}」，line中必须写清她/他如何收到风声或赶路到此重逢，严禁凭空瞬移`;
    directive = [
      `【故人归来】本轮优先让已相识的活角色「${featuredReturnee.name}」（${featuredReturnee.role || "旧友"}）自然返场，${rSpark}`,
      arrivalHint,
      featuredReturnee.lastMemory ? `须承接共同记忆：${featuredReturnee.lastMemory.slice(0, 48)}` : "",
      `若另添新势力/新人物，可采用原型「${archetype.label}」（参考身份：${roleHint}），与故人形成张力。`,
      "严禁照抄知名小说原著人名。",
    ].filter(Boolean).join("。");
  } else if (mode === "build_tower") {
    directive = [
      `【平地起高楼】当前局势较平淡，请大胆立起一位有血有肉、反差鲜明的精彩神人！原型「${archetype.label}」（参考身份：${roleHint}）：${archetype.essence}${archetype.signatureHook}`,
      `奇局「${spark.label}」：${spark.setup}${spark.tension}`,
      `武功倾向：${archetype.artFlavor}。${substanceHook.directive}`,
      "并借台词自然抛出1条让人心痒的未出场传奇人物 mentions（附逐字 quote），为后续风云埋钩。严禁照抄任何原著人名。",
    ].join(" ");
  } else {
    const highlightBits = [
      input.playerHighlights?.currentAutoEvent ? `聚焦当前地奇遇「${input.playerHighlights.currentAutoEvent}」` : "",
      input.playerHighlights?.rareItems?.length ? `可牵动玩家所持珍物「${input.playerHighlights.rareItems[0]}」` : "",
      input.playerHighlights?.knownArts?.length ? `可与玩家所学「${input.playerHighlights.knownArts[0]}」呼应试招` : "",
    ].filter(Boolean).join("；");
    directive = [
      `【顺势借局势】${highlightBits || "结合已有局势、势力与旧闻推进更高一层的矛盾"}。`,
      `若引入新人物，原型「${archetype.label}」（参考身份：${roleHint}）：${archetype.essence}`,
      `奇局「${spark.label}」：${spark.tension}${substanceHook.directive}`,
      "严禁照抄任何原著人名，确保角色有鲜明口吻与个人执念。",
    ].join(" ");
  }

  return { mode, motifKey, archetype, spark, substanceHook, featuredReturnee, promptDirective: directive.slice(0, 320) };
}

/** 为月度动态世界大事生成防重复的金庸群侠风骨种子 */
export function planWorldEventDrama(input: {
  toneInfo: WorldToneInfo;
  recentMotifs?: readonly string[];
  rng?: () => number;
}): { motifKey: string; archetype: DramaArchetype; spark: DramaSpark; substanceHook: SubstanceHook; directive: string } {
  const rng = input.rng ?? Math.random;
  const recent = parseMotifIds(input.recentMotifs);
  const availArch = DRAMA_ARCHETYPES.filter((a) => !recent.archetypes.has(a.id));
  const availSparks = DRAMA_SPARKS.filter((s) => !recent.sparks.has(s.id));
  const archetype = pickFrom(availArch.length ? availArch : DRAMA_ARCHETYPES, rng);
  const spark = pickFrom(availSparks.length ? availSparks : DRAMA_SPARKS, rng);
  const substanceHook = pickFrom(SUBSTANCE_HOOKS, rng);
  const roleHint = archetype.toneRoles[input.toneInfo.tone];
  const directive = `奇局「${spark.label}」：${spark.setup}${spark.tension} 守关活人参考「${archetype.label}」（${roleHint}）：${archetype.essence} 宝物方向：${substanceHook.label}。严禁照抄任何原著人名，严禁把原型标签名「${archetype.label}」当作人名，必须起2-3字真实原创姓名。`;
  return { motifKey: `event:${archetype.id}:${spark.id}`, archetype, spark, substanceHook, directive };
}
