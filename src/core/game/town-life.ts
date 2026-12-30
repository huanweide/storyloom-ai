/**
 * town-life.ts —— 百业志 · 城镇铺面与斗兽场的「活法」（v3.106.0 · 商店系统 + 斗兽场 M1）
 *
 * 青楼「听雨楼」先把一条支线做成「一座会过日子的楼」：单一状态、分区、驻场人、可打工可接活、
 * 事件自己长、账自己记。这一份把同一套做法搬给**所有铺面**（回春堂 / 周伯茶摊 / 青砚剑斋 /
 * 行商百货 / 霓裳阁 / 幽阁 / 黑门暗铺 / 奴隶市场）与**斗兽场**：
 *
 *   1. 单一状态 `extensions.townLife`（老档没有这个键 = 没进过百业志，零迁移、不凭空生成）；
 *   2. 每间铺子：口碑、人气、分区、班次、打工岗位、开场线索、流水、近事；斗兽场：热度、榜、赛程、岗位、线索；
 *   3. 真 NPC：掌柜与场子里的人都是真角色卡（ensureLifeNpcSheets：补 老赵 / 锦娘 / 老瘸 三位种子，其余沿用城镇真 NPC）；
 *   4. 打工（workShift）：按市道工钱指数与口碑/热度算工钱，同铺同岗同班次只结一次，做满会顺手听到一桩事；
 *   5. 可无限延展的剧情（generatePlot / closePlot / addCustomPlot）：
 *      - **只给开场**：一条线的开场、起头人、能去问的相关 NPC（各带一句模糊记忆）、深层缘由（只给叙事上帝视角）；
 *        后头怎么展开、问到什么、谁在说谎，全由推演（LLM）决定，不设固定步骤；
 *      - 其他 NPC 也有自己的随机开场线（settle 每日在街面上长出来，source:"npc"），只是显示在工作台；
 *      - 收线：可以「记为了结」给一份薄赏，顺手再长出一条新的开场——无限续；
 *      - 玩家自述一句也能直接立一条开场（source:"custom"）；
 *   6. 闹事（causeTrouble）：在铺子/斗兽场里掀摊大闹 → 当场被轰出去、一阵子进不了门、口碑/热度掉、主角声望掉；
 *      路由把它同步写进 repute / consequences(transgression) / npcEvents，主推演板上也写明这条规矩；
 *   7. 时段结算（settleTownLife）：铺子按人气进账、斗兽场按时段开赛记分、街面自己长线索——世界自己会动。
 *
 * 纯函数：零 IO、零模型调用、零 React；所有写操作返回新状态，失败原样返回，便于单测与路由补丁写回。
 * 买卖、盘铺、上台比斗仍是原接口的事——这里只添「铺子活着、人打过工、线索会自己长」这层。
 */
import { ensureAllTownNpcs, ensureTownNpcSheet, type TownNpcSeed } from "./town-npc";

// ============================================================================
// 一、名录与定义（界面也从这里读，单源）
// ============================================================================

export const SHOP_IDS = ["shop", "tea", "sword", "merchant", "cloth", "erotic", "black", "slave"] as const;
export type ShopId = (typeof SHOP_IDS)[number];
export type LifeBuildingId = ShopId | "arena";
export const LIFE_BUILDING_IDS: ReadonlyArray<LifeBuildingId> = [...SHOP_IDS, "arena"];

import { formatCalendarClock, formatCalendarDay, PERIOD_NAMES, PERIODS_PER_DAY } from "./world-clock";
export const PERIOD_LABELS = PERIOD_NAMES;

export interface LifeZoneDef {
  id: string;
  name: string;
  glyph: string;
  blurb: string;
  cue: string;
}

export interface LifeJobDef {
  id: string;
  name: string;
  /** 基准工钱（灵石），实际按 wageIndex 与口碑/热度修正 */
  pay: number;
  line: string;
  zone?: string;
}

/**
 * 一条线索的开场模板：**只写开场**。
 * 后续发展、问到什么、谁在撒谎，全部由主推演的 LLM 自己长出来。
 *   - related：能去问的相关 NPC（都是真角色卡）
 *   - fragments：每条只够一个相关人拿着，是模糊的、可能前后不一致的记忆碎片（条数 ≥ related 长度）
 *   - deep：深层缘由——只给叙事当上帝视角，不写进任何人物卡，让它慢慢浮出来
 */
export interface LifePlotTemplate {
  id: string;
  title: string;
  giver: string;
  related: string[];
  opening: string;
  hook: string;
  fragments: string[];
  deep: string;
  rewardMoney: number;
  rewardRep: number;
  tags: string[];
}

export interface ShopDef {
  id: ShopId;
  name: string;
  glyph: string;
  kind: string;
  keeper: string;
  keeperTitle: string;
  keepMotif: string;
  blurb: string;
  baseRep: number;
  baseBustle: number;
  /** 单时段人气进账基数（灵石） */
  income: number;
  zones: LifeZoneDef[];
  jobs: LifeJobDef[];
  plots: LifePlotTemplate[];
}

/** 通用铺面线索：任何一间铺子都可能撞上，保证每间铺子的线索池都够用 */
export const COMMON_SHOP_PLOTS: ReadonlyArray<LifePlotTemplate> = Object.freeze([
  {
    id: "common:price_war",
    title: "街对角压价",
    giver: "隔壁掌柜",
    related: ["老赵", "陆九爷"],
    opening: "街对面新支了个摊子，同样的货，价钱压得比本钱还低——明摆着不让人做生意。",
    hook: "去对面摊子上看看货色，或问问老赵、陆九爷认不认得摆摊的。",
    fragments: [
      "老赵说那摊子架上货色杂得很，不像正经进货来的，问他哪家牙行的货，他只摇头说记不清。",
      "陆九爷只淡淡丢一句「有人手脚不干净」，再多问就笑而不答。",
    ],
    deep: "对面压价不是为了抢生意，是有人替背后东家把整条街的货价先压下来，好低价盘铺；摆摊的只是枚棋子。",
    rewardMoney: 16, rewardRep: 3, tags: ["行情"],
  },
  {
    id: "common:inspection",
    title: "官差查牌",
    giver: "巡守卫所",
    related: ["老赵", "周伯"],
    opening: "巡守卫所的人夹着簿子挨家查铺面牌号，脚步声已经走到这条街了。",
    hook: "问问街坊怎么应付，或看老赵、周伯如何答话。",
    fragments: [
      "老赵说该备的都备了，只是有一张旧牌上的字对不上号——哪张、怎么个对不上，他含糊过去。",
      "周伯说昨儿就有人来问过一嘴，问的是「牌还在不在」，他答了又觉得不对劲。",
    ],
    deep: "查牌是假、找人是真；官差手里那张牌号名单，是替城里某位有头脸的人递的。",
    rewardMoney: 10, rewardRep: 4, tags: ["官面"],
  },
  {
    id: "common:night_knock",
    title: "夜半叩门",
    giver: "夜客",
    related: ["陆九爷", "周伯"],
    opening: "打烊后有人叩门，三长两短，说有一笔不走明账的生意，只肯隔着门说。",
    hook: "问陆九爷夜里有没有人也去叩过他的门，或向周伯打听这敲门声的暗号。",
    fragments: [
      "陆九爷说夜里有叩门的，他没应——「不该应的不应」，再多一个字也没有。",
      "周伯说这暗号他年轻时在码头听过，是走水货的行话，如今是谁在用，说不上来。",
    ],
    deep: "夜半叩门的是替码头上一批「无主货」找下家的中人；货不是他的，他只是想找个人替他把账背走。",
    rewardMoney: 20, rewardRep: 1, tags: ["暗账"],
  },
  {
    id: "common:apprentice",
    title: "学徒求艺",
    giver: "半大孩子",
    related: ["锦娘", "沈老三"],
    opening: "一个半大孩子站在柜外头，说想留下来学门手艺，管饭就行。",
    hook: "考一考这孩子的底子，或问锦娘、沈老三肯不肯收人。",
    fragments: [
      "锦娘说这孩子针线拿得稳，只是家里人来问过两回，像是不同意的样子。",
      "沈老三说这孩子来柜前站过三天，问他住哪儿只摇头，别的都含糊过去。",
    ],
    deep: "这孩子是从家里偷跑出来的，家里给他定了一门亲事；他躲的不只是学艺的苦。",
    rewardMoney: 8, rewardRep: 3, tags: ["人情"],
  },
  {
    id: "common:bad_debt",
    title: "赊账不还",
    giver: "柜上账房",
    related: ["陆九爷", "老赵"],
    opening: "有人赊了货，到了日子却躲着不见，账条压在柜板底下快发霉了。",
    hook: "照着欠条寻人，或问问陆九爷这人是不是也欠着他的账。",
    fragments: [
      "陆九爷说欠账那位的名字耳熟，似乎也赊过他的东西，数目记不真了。",
      "老赵说前阵子见过那人往城外走，背着个包袱，是不是躲债，他不清楚。",
    ],
    deep: "赊账的人不是还不起，是有人让他「再等等」，他等的那句话一直没来——那个人才是真正欠账的。",
    rewardMoney: 14, rewardRep: 2, tags: ["银钱"],
  },
  {
    id: "common:rain_damage",
    title: "雨夜漏货",
    giver: "伙计",
    related: ["老赵", "铁疤"],
    opening: "一夜大雨，后头堆货的地方进了水，压仓的货泡了一角。",
    hook: "清点损失，或问问铁疤昨夜雨里有没有人来过后墙。",
    fragments: [
      "老赵说漏的地方年年补，今年补的时候多了一处说不清的窟窿。",
      "铁疤说雨最大那阵子见后墙外有灯影一晃——是人还是猫，他没在意。",
    ],
    deep: "后墙的窟窿是有人夜里掏开的，一场雨正好替那人遮了动静；被泡的货里，有一箱本来就不该在那儿。",
    rewardMoney: 12, rewardRep: 2, tags: ["货损"],
  },
]);

export const SHOPS: ReadonlyArray<ShopDef> = Object.freeze([
  {
    id: "shop",
    name: "回春堂",
    glyph: "药",
    kind: "药铺 · 生药丹散",
    keeper: "沈老三",
    keeperTitle: "回春堂掌柜",
    keepMotif: "秤杆子压得准，心里也有杆秤；熟客赊三回，第四回他脸就难看了。",
    blurb: "半条街的药香都从这门里飘出来。柜上一杆小秤、一摞油纸包，后头晒着满院子的药材。",
    baseRep: 42, baseBustle: 54, income: 9,
    zones: [
      { id: "counter", name: "柜台 · 抓药", glyph: "柜", blurb: "一杆小秤、一摞油纸包，抓药、问方、讲价都在这张柜台前。", cue: "抓药 · 问方 · 讲价" },
      { id: "cabinet", name: "百子柜", glyph: "柜", blurb: "一墙小抽屉从地面通到梁下，当归黄芪各归各位，错一格就是方子错。", cue: "拣药 · 认药 · 翻抽屉" },
      { id: "yard", name: "后院晒药场", glyph: "晒", blurb: "竹匾一排排摊在日头下，新收的药材潮不得，翻匾比什么都急着。", cue: "晾晒 · 翻匾 · 看天色" },
      { id: "still", name: "灶房 · 熬膏", glyph: "膏", blurb: "三只砂锅文火坐一夜，药香顺着后墙根一直飘到街上。", cue: "看火 · 熬膏 · 帮厨" },
    ],
    jobs: [
      { id: "pick_herbs", name: "拣药上手", pay: 7, line: "把新到的药材按根、叶、花分开，潮的挑出来摊在竹匾上。", zone: "cabinet" },
      { id: "watch_fire", name: "看火熬膏", pay: 8, line: "三只砂锅不离人，火大了发苦，火小了不成膏。", zone: "still" },
      { id: "grind", name: "踩药碾打杂", pay: 5, line: "踩着药碾子把粗药碾成细面，末子沾一身，呛得人直打喷嚏。", zone: "yard" },
    ],
    plots: [
      {
        id: "shop:debt_patient",
        title: "赊账的老病号",
        giver: "沈老三",
        related: ["沈老三", "周伯"],
        opening: "西街的老病号赊了三回药钱，人却半个月没露面了。沈老三翻账本翻到那一页，手指头在纸上压了压，没吭声。",
        hook: "问问沈老三这老病号是什么来路，或去街口听周伯说起过没有。",
        fragments: [
          "沈老三只记得那人姓什么来得含糊，像是住西街尽头，旁的记不全了。",
          "周伯说前些日子见过一个面生的老头在茶摊坐了半日，没说几句话就走了——是不是那人，他也拿不准。",
        ],
        deep: "老病号早被城外的亲戚接走了；药钱家里人偷偷来还过一半，剩下那一半压在沈老三自己都没看明白的一笔旧账里。",
        rewardMoney: 15, rewardRep: 3, tags: ["账"],
      },
      {
        id: "shop:wrong_herb",
        title: "一包配错的药",
        giver: "沈老三",
        related: ["沈老三", "陆青砚"],
        opening: "有人抓了药回去，煎出来直说味不对，端着药碗找上门来，把药渣往柜台上一倒。",
        hook: "翻翻百子柜，或者问问常来柜上坐的陆青砚有没有见过那味药。",
        fragments: [
          "沈老三嘴上说「我的方子错不了」，可眼神往百子柜最下层飘了一下。",
          "陆青砚说那日见学徒在柜前手忙脚乱，倒了一格药又扫回去，是不是抓错了他也说不准。",
        ],
        deep: "抓错的不是药，是百子柜最下层的抽屉被人换过——换抽屉的人还没露面。",
        rewardMoney: 12, rewardRep: 4, tags: ["药"],
      },
    ],
  },
  {
    id: "tea",
    name: "周伯茶摊",
    glyph: "茶",
    kind: "茶摊 · 粗茶点心",
    keeper: "周伯",
    keeperTitle: "茶摊老翁",
    keepMotif: "炉子上的水一开，整条街的闲话就跟着冒热气；他在街口坐了二十年，谁家的事都听了一耳朵。",
    blurb: "一张旧木桌、几条长凳、一炉旺水。两文钱的粗茶能坐一下午，坐得越久听到的越多。",
    baseRep: 30, baseBustle: 62, income: 5,
    zones: [
      { id: "stall", name: "长凳 · 茶棚", glyph: "棚", blurb: "几张长凳磨得发亮，南来北往的人都在这儿歇脚搭话。", cue: "喝茶 · 歇脚 · 搭话" },
      { id: "stove", name: "炉灶 · 烧水", glyph: "炉", blurb: "铜壶坐炉上咕嘟作响，茶博士冲茶的手艺全在这一壶水上。", cue: "烧水 · 冲茶 · 添炭" },
      { id: "corner", name: "棚角 · 闲话", glyph: "角", blurb: "棚角风小，最招那些不想让人听见的人。", cue: "听闲话 · 递眼色 · 压低声" },
    ],
    jobs: [
      { id: "serve", name: "跑堂送茶", pay: 5, line: "提着大壶满棚跑，哪桌的碗浅了先添哪桌。", zone: "stall" },
      { id: "boil", name: "烧水看炉", pay: 4, line: "守着炉子添炭扇风，水不滚不开壶。", zone: "stove" },
      { id: "hawker", name: "街口吆喝", pay: 6, line: "站在摊前吆喝，嗓门亮一亮，街上的人就往这边看。", zone: "stall" },
    ],
    plots: [
      {
        id: "tea:stranger_regular",
        title: "茶客是生面孔",
        giver: "周伯",
        related: ["周伯", "陆九爷"],
        opening: "这几天总有个生面孔坐在棚角，一壶粗茶喝到凉，眼睛却盯着街对面。周伯添了两回水，那人连眼皮都没抬。",
        hook: "去棚角同周伯打听那人的样貌、时辰，或问陆九爷熟不熟这张脸。",
        fragments: [
          "周伯只记得那人手上有层旧茧、进门先看后门——旁的再问，他就笑说「人老了记性差」。",
          "陆九爷一听就说「兴许是行里跑腿的」，可问细了又摆手，说不认得、不沾边。",
        ],
        deep: "那生面孔是来踩点的，踩的是回春堂后墙那条道；他背后有人，等人出面再说。",
        rewardMoney: 9, rewardRep: 2, tags: ["闲话"],
      },
    ],
  },
  {
    id: "sword",
    name: "青砚剑斋",
    glyph: "剑",
    kind: "兵器铺 · 兵刃磨砺",
    keeper: "陆青砚",
    keeperTitle: "剑斋主人",
    keepMotif: "剑不轻卖，磨过的剑才配挂在架子上；他不问客人的名姓，只看那人握剑的手稳不稳。",
    blurb: "半间铺子半间炉房，剑架上寒光排开，炉台边火星子溅得满地。",
    baseRep: 38, baseBustle: 44, income: 8,
    zones: [
      { id: "counter", name: "剑架 · 柜台", glyph: "剑", blurb: "长短兵器一字排开，标价写在木牌上，不还价。", cue: "看剑 · 问价 · 论手艺" },
      { id: "forge", name: "炉台 · 磨剑", glyph: "炉", blurb: "磨石一沾水，铁声就细了；刀刃是否卷口，全听见了。", cue: "磨剑 · 淬火 · 识刃" },
      { id: "rack", name: "内室 · 藏锋", glyph: "藏", blurb: "几把不外卖的旧剑挂着，剑穗积了薄灰，看起来都比铺面上的更要紧。", cue: "看旧剑 · 听来历 · 说规矩" },
    ],
    jobs: [
      { id: "grind_blade", name: "炉台磨剑", pay: 9, line: "磨石吃水，顺着刃口一寸寸走，磨到能削起浮纸才算好。", zone: "forge" },
      { id: "watch_shop", name: "看铺守架", pay: 6, line: "守着剑架，来客问哪一把，就取下哪一把给人瞧。", zone: "counter" },
      { id: "haul_iron", name: "搬铁坯添炉", pay: 9, line: "铁坯一块块搬进炉房，肩头压得生疼，炉火映得人脸通红。", zone: "forge" },
    ],
    plots: [
      {
        id: "sword:broken_blade",
        title: "半截断刃",
        giver: "陆青砚",
        related: ["陆青砚", "铁疤"],
        opening: "有人送来半截断刃，出钱要接上，却不肯说这是谁的兵刃，也不肯留姓名。陆青砚收下银子时，多看了一眼断口。",
        hook: "问问陆青砚那断口像什么兵器留下的，或拿这事问问场子里见多识广的铁疤。",
        fragments: [
          "陆青砚说断口像从中间崩开的，不像寻常失手——再多他不肯讲，只说「接了就是」。",
          "铁疤瞥了一眼，说不像台上折断的，倒像江湖里私斗留下的，至于是谁，他嘿嘿一笑不接话。",
        ],
        deep: "断刃的主人还活着，躲在城外养伤；送来接刃的，是替他跑腿办事的旧仆。",
        rewardMoney: 25, rewardRep: 4, tags: ["兵刃"],
      },
    ],
  },
  {
    id: "merchant",
    name: "行商百货",
    glyph: "行",
    kind: "行商摊 · 百货杂货",
    keeper: "老赵",
    keeperTitle: "行商摊主",
    keepMotif: "走南闯北的行脚商，货箱里什么都塞得下，嘴上说赔本，算盘却打得比谁都精。",
    blurb: "一摊摆开针头线脑、铁锅陶碗、干粮干货，货箱后面还堆着没拆封的箱笼。",
    baseRep: 28, baseBustle: 50, income: 7,
    zones: [
      { id: "stall", name: "摊面 · 百货", glyph: "摊", blurb: "摊布上摆得满满当当，从顶针到铁锅，路过的人总要看两眼。", cue: "挑货 · 问价 · 讲搭头" },
      { id: "wagon", name: "货栈 · 行装箱", glyph: "箱", blurb: "棚后堆着几只从南边一路押来的箱子，封条还没揭。", cue: "拆箱 · 搬货 · 清点" },
      { id: "ledger", name: "棚后 · 记货", glyph: "簿", blurb: "一张矮案、一本货簿，进了什么出了什么，一样一样往上记。", cue: "记账 · 对货单 · 盘库" },
    ],
    jobs: [
      { id: "carry", name: "搬货上手", pay: 6, line: "把新到的箱子从摊后搬到摊前，一箱一箱码齐。", zone: "wagon" },
      { id: "tally", name: "记货单", pay: 7, line: "帮着把货名、件数、进价一项一项誊进货簿。", zone: "ledger" },
      { id: "hawk", name: "吆喝揽客", pay: 8, line: "扯开嗓子揽客，货是死的人是活的，嘴皮子就是本钱。", zone: "stall" },
    ],
    plots: [
      {
        id: "merchant:stale_stock",
        title: "压仓的陈货",
        giver: "老赵",
        related: ["老赵", "周伯"],
        opening: "棚后那批陈货压了小半年，老赵边翻晒边叹气：「再压下去，本钱都要霉了。」",
        hook: "问问老赵这批货的来路与进价，或向周伯打听街面上最近谁在收这类货。",
        fragments: [
          "老赵只说是从南边贩来的、当时看着好，具体哪一趟、哪个牙行，他含糊过去。",
          "周伯说前阵子有个北边来的皮货商在街口收杂货——那商队走没走，周伯也说不准。",
        ],
        deep: "货卖不动不是因为成色，是因为这批货里混着几件来路说不清的东西，有人在暗处等着它烂在棚里。",
        rewardMoney: 18, rewardRep: 3, tags: ["货"],
      },
      {
        id: "merchant:caravan",
        title: "商队缺个搭伙的",
        giver: "老赵",
        related: ["老赵", "铁疤"],
        opening: "一支过路的商队想找个本地人搭伙走趟短途，出价不低；老赵把话递到你跟前，话只说了一半。",
        hook: "问清老赵商队的路线与货单，或去问铁疤这条道近来安不安静。",
        fragments: [
          "老赵说商队首领是个生面孔，只说走北线，名字没记全。",
          "铁疤说北线近来夜里有火光，是谁点的他不清楚——「总之别贪那点脚钱」。",
        ],
        deep: "商队要送的货里夹着一封不该送进城的信；丢信的麻烦，比丢货大得多。",
        rewardMoney: 22, rewardRep: 3, tags: ["行路"],
      },
    ],
  },
  {
    id: "cloth",
    name: "霓裳阁",
    glyph: "裳",
    kind: "布庄 · 成衣裁缝",
    keeper: "锦娘",
    keeperTitle: "霓裳阁掌柜",
    keepMotif: "一匹布到她手里，先摸三下再说话；她裁衣裳只认尺子与眼光，不认人情。",
    blurb: "柜上码着一卷卷布料，屋里一架老织机、一张长裁案，剪刀响得清脆。",
    baseRep: 34, baseBustle: 46, income: 7,
    zones: [
      { id: "hall", name: "铺面 · 布匹", glyph: "布", blurb: "布卷按花色码了半面墙，摸一把就知道是粗麻还是细绫。", cue: "看布 · 问价 · 配色" },
      { id: "fitting", name: "试衣间", glyph: "试", blurb: "一面铜镜、一架衣桁，新裁的衣裳要上身才知道合不合。", cue: "试衣 · 改尺寸 · 照镜" },
      { id: "pattern", name: "后间 · 裁案", glyph: "裁", blurb: "裁案上摊着纸样与粉线，剪刀、竹尺、针线笸箩各占一角。", cue: "裁样 · 缝边 · 绣活" },
    ],
    jobs: [
      { id: "stitch", name: "缝边下手", pay: 7, line: "顺着裁好的边一针一针缝，针脚要密得看不出线头。", zone: "pattern" },
      { id: "dye", name: "染布晾晒", pay: 6, line: "把染好的布一条条搭上竹竿，手上沾得半青半蓝。", zone: "hall" },
      { id: "model", name: "试衣走样", pay: 9, line: "套上未完工的样衣在铜镜前走几步，让裁缝看衣褶落在哪里。", zone: "fitting" },
    ],
    plots: [
      {
        id: "cloth:wedding_gown",
        title: "赶不上的嫁衣",
        giver: "锦娘",
        related: ["锦娘", "老赵"],
        opening: "有人订了一身嫁衣，日子就在三天后，可绣样才起了一半。锦娘对着那半幅绣样坐到天黑，剪子搁在案上没动。",
        hook: "问问锦娘这嫁衣是谁家订的、缺哪几样绣样，或向老赵打听那户人家的底细。",
        fragments: [
          "锦娘只记得来订嫁衣的是个丫鬟，说自己家小姐姓什么，支吾两声没说清。",
          "老赵提过街上最近有人在急寻绣娘，是不是为这身嫁衣，他没细问。",
        ],
        deep: "那小姐压根不想嫁——嫁衣是给家里一个「体面」看的，绣不完才是她指望的。",
        rewardMoney: 20, rewardRep: 4, tags: ["人情"],
      },
    ],
  },
  {
    id: "erotic",
    name: "幽阁",
    glyph: "幽",
    kind: "情趣铺 · 器具试戴",
    keeper: "柳姨",
    keeperTitle: "幽阁当家",
    keepMotif: "什么话都敢听，什么货都敢卖；只是帘子后头的事，出了门谁也不许乱说。",
    blurb: "帘子半垂，暗红的光里货架排得齐整，细绳、玉器、香气都收在格子里，不摆在明面上。",
    baseRep: 26, baseBustle: 44, income: 10,
    zones: [
      { id: "shopfront", name: "铺面 · 柜台", glyph: "柜", blurb: "柜台上摆的都是能见光的货，真正的好东西在帘子后头。", cue: "问货 · 讲价 · 听规矩" },
      { id: "backroom", name: "暗室 · 试戴", glyph: "室", blurb: "一道厚帘隔出的暗室，灯压得极低，买了才许进去试一试。", cue: "试戴 · 量尺寸 · 小声说话" },
      { id: "tailor", name: "缝阁 · 改衣", glyph: "缝", blurb: "细绳、带扣、薄纱都在这里裁改，柳姨的手艺比铺面上的货还值钱。", cue: "改尺寸 · 缝带 · 配扣" },
    ],
    jobs: [
      { id: "tidy", name: "理货掸尘", pay: 6, line: "货架上的东西按格归位，掸去灰尘，一件一件摆正。", zone: "shopfront" },
      { id: "sew_cord", name: "缝带改衣", pay: 8, line: "照着量好的尺寸改带子、缝暗扣，手要稳，嘴要紧。", zone: "tailor" },
      { id: "curtain", name: "掀帘迎客", pay: 5, line: "守在帘边，来客看一眼就知道该往里请还是往外让。", zone: "shopfront" },
    ],
    plots: [
      {
        id: "erotic:cloaked_guest",
        title: "不肯露面的客人",
        giver: "柳姨",
        related: ["柳姨", "陆九爷"],
        opening: "有人披着斗篷来买器具，放下银子就走，连脸都不肯露。柳姨说那人只留了一句「下回还来」。",
        hook: "问柳姨那斗篷的料子、说话口音，或问陆九爷近来街上有没有这样打扮的人。",
        fragments: [
          "柳姨只记得斗篷是旧料子、起了毛边，口音像城北的——旁的她不问也不记。",
          "陆九爷嗤了一声，说城北来的蒙脸客他一年能见七八个，谁是谁，早混在一堆里了。",
        ],
        deep: "那客人是城里某位有头脸人物的内眷；出门买这些，是不想让家里知道。",
        rewardMoney: 15, rewardRep: 2, tags: ["暗事"],
      },
    ],
  },
  {
    id: "black",
    name: "黑门暗铺",
    glyph: "黑",
    kind: "黑市 · 禁物奇货",
    keeper: "陆九爷",
    keeperTitle: "黑门掌柜",
    keepMotif: "只认银子不认人；可你要敢在他铺子里动手，后门的铁牛先不答应。",
    blurb: "一张暗柜台压着半间屋，货窖里不见天日，后门的门闩一年四季都插着。",
    baseRep: 22, baseBustle: 36, income: 14,
    zones: [
      { id: "counter", name: "暗柜台", glyph: "柜", blurb: "柜台后头点着一盏罩子灯，照得见银子，照不见人脸。", cue: "问货 · 递话 · 谈暗价" },
      { id: "vault", name: "货窖 · 禁物", glyph: "窖", blurb: "一排排木匣贴着黄符似的条子，不见光的货都在里头。", cue: "理货 · 认货 · 搬箱" },
      { id: "door", name: "后门 · 望风", glyph: "门", blurb: "后门通向暗巷，铁牛常年抱着臂靠在门边。", cue: "望风 · 递消息 · 挡闲人" },
    ],
    jobs: [
      { id: "haul_crate", name: "搬箱入窖", pay: 10, line: "把沉甸甸的木箱搬进暗窖，箱角磕出响来都要挨瞪。", zone: "vault" },
      { id: "lookout", name: "后门望风", pay: 8, line: "守在后门巷口，见着生脸就咳嗽一声。", zone: "door" },
      { id: "sort_goods", name: "认货打杂", pay: 9, line: "照着条子把匣子码齐，认不清的货不许乱问。", zone: "vault" },
    ],
    plots: [
      {
        id: "black:mystery_box",
        title: "来路不明的木匣",
        giver: "陆九爷",
        related: ["陆九爷", "老赵"],
        opening: "昨夜有人把一只上锁的木匣寄存在铺子里，说三日后自会来取，连寄存钱都付了双份。陆九爷把匣子往暗柜里一推，锁都没看。",
        hook: "问陆九爷那人的样貌与话风，或向老赵打听最近有没有异乡客在仓储货。",
        fragments: [
          "陆九爷只记得那人压着嗓子、出手阔绰，留的化名像是随口编的。",
          "老赵说前两日有个生客问过棚后能不能寄放「一口箱子」，他没应声——是不是一伙的，说不准。",
        ],
        deep: "木匣里装的是半本没烧完的旧账簿；取匣的人只是个跑腿的，真正在意这本账的另有其人。",
        rewardMoney: 24, rewardRep: 2, tags: ["暗事"],
      },
    ],
  },
  {
    id: "slave",
    name: "奴隶市场",
    glyph: "奴",
    kind: "牙行 · 人市",
    keeper: "陆九爷",
    keeperTitle: "人市牙行",
    keepMotif: "牙行的规矩是：牌价写得明明白白，人是人，货是货，可账上从不见血。",
    blurb: "木栏围出一方场子，牌子上写着名字与身价，栏边有人候着、有人被候着。",
    baseRep: 18, baseBustle: 38, income: 11,
    zones: [
      { id: "floor", name: "场子 · 牌价", glyph: "场", blurb: "场子中央立着牌架，一张张木牌写着名姓、年岁与身价。", cue: "看牌 · 问价 · 认人" },
      { id: "pen", name: "栏边 · 候卖", glyph: "栏", blurb: "木栏边站着的、坐着的，都等着有人多看一眼。", cue: "看人 · 递水 · 听口风" },
      { id: "book", name: "牙行 · 账簿", glyph: "簿", blurb: "牙行的账簿压在一方镇纸下，谁的契、谁的债，都落在这儿。", cue: "翻契 · 记账 · 对牌价" },
    ],
    jobs: [
      { id: "marshal", name: "场子看场", pay: 9, line: "站在场子边盯着，谁要动手抢人闹事，先吼一嗓子。", zone: "floor" },
      { id: "lead", name: "牵人挂牌", pay: 7, line: "照着名册把人领到牌架前，把木牌挂正。", zone: "pen" },
      { id: "write_tag", name: "写牌价", pay: 10, line: "蘸墨把名字、年岁、身价一项项写上新牌，笔画要工整。", zone: "book" },
    ],
    plots: [
      {
        id: "slave:originless_contract",
        title: "没来历的卖身契",
        giver: "陆九爷",
        related: ["陆九爷", "周伯"],
        opening: "牙行账上多了一张没写籍贯的卖身契，纸是新的，墨却旧得发黑。陆九爷翻到那张，眼皮跳了一下。",
        hook: "问陆九爷这张契是谁递来的，或向周伯打听最近有没有牙子在街口拉人。",
        fragments: [
          "陆九爷说经手的是个二道牙子，名字含糊，递完契就没再露过面。",
          "周伯说前些天确实有人在街口转来转去，像是寻人，寻谁他记不清了。",
        ],
        deep: "这张契照的是另一张旧契的笔迹；被卖的名字背后，有人在替自己脱身。",
        rewardMoney: 22, rewardRep: 2, tags: ["契"],
      },
      {
        id: "slave:night_escape",
        title: "夜里想跑的人",
        giver: "陆九爷",
        related: ["陆九爷", "周伯"],
        opening: "有人半夜在栏边磨断了半截绳头，天没亮就被更夫按住了，嘴却硬得很。",
        hook: "去看那半截绳头，问陆九爷这人什么来历，或听周伯怎么说道。",
        fragments: [
          "陆九爷说这人是前日才进的栏，契上写得很潦草，来历问不出。",
          "周伯说天不亮时听见街口有人跑过，脚步声轻——是不是从市场那头出来的，他没敢探头。",
        ],
        deep: "磨绳头的人其实在等的不是逃跑的机会，而是等在墙外接应的兄弟找错了门。",
        rewardMoney: 16, rewardRep: 2, tags: ["人市"],
      },
    ],
  },
]);

// ============================================================================
// 二、斗兽场（场子、赛程、榜、打工、开场线索）+ 真 NPC 角色卡种子
// ============================================================================

export const ARENA_NAME = "斗兽场";

export const ARENA_ZONES: ReadonlyArray<LifeZoneDef> = Object.freeze([
  { id: "stand", name: "看台", glyph: "台", blurb: "一层层木凳围出半圈，押注的去处、喝彩的位子都在这儿；台上人一倒，整片看台就炸开。", cue: "看客 · 押注 · 喝彩" },
  { id: "ring", name: "铁栅擂台", glyph: "斗", blurb: "地上一圈青石，四周是碗口粗的铁栅。切磋可以点到为止，生死斗签了字就怪不得别人。", cue: "上台 · 切磋 · 生死斗" },
  { id: "backstage", name: "后台", glyph: "候", blurb: "汗味、铁锈味、膏药味混在一处。拳手们缠着手布候场，教头低声交代哪一记该落在哪里。", cue: "候场 · 缠手 · 听教头交待" },
  { id: "clinic", name: "医棚", glyph: "医", blurb: "柳姨守着一口药箱和一坛药酒：断骨、破皮、裂开的眉骨，都先从这顶上。", cue: "上药 · 包扎 · 讨口药酒" },
  { id: "box", name: "账房 · 盘口", glyph: "帐", blurb: "陆九爷的算盘珠子一夜响到天亮：谁押了谁、抽水几成、输赢两个时辰内结清，不赊不欠。", cue: "下注 · 结账 · 打听盘口" },
  { id: "wall", name: "榜墙", glyph: "榜", blurb: "花红、连赢、谁又破了相，一张张写着贴在木板墙上。日头一晒，旧的名字就卷了边。", cue: "看排位 · 揭花红 · 听风声" },
]);

export const ARENA_STAFF: ReadonlyArray<{ name: string; role: string; zone: string; motif: string }> = Object.freeze([
  { name: "铁疤", role: "场主 · 裁判", zone: "ring", motif: "左脸一道刀疤从眉骨拉到嘴角；他说停手，就没人敢再补一拳。" },
  { name: "陆九爷", role: "账房 · 盘口", zone: "box", motif: "算盘珠子拨得比谁都快，只认银子不认情面。" },
  { name: "柳姨", role: "医棚", zone: "clinic", motif: "一坛药酒、一箱草药；嘴上骂得凶，下手却轻。" },
  { name: "老瘸", role: "教头 · 陪练", zone: "backstage", motif: "瘸了一条腿的老拳师，教人挨打比教人打人还凶。" },
]);

export const ARENA_DEF = Object.freeze({
  name: ARENA_NAME,
  keeper: "铁疤",
  keeperTitle: "场主 · 裁判",
  blurb: "地下挖出来的一方青石场子，铁栅一围，就是一整夜的喝彩与血。",
  zones: ARENA_ZONES,
  staff: ARENA_STAFF,
});

export const ARENA_JOBS: ReadonlyArray<LifeJobDef> = Object.freeze([
  { id: "spar", name: "当陪练", pay: 12, line: "陪候场的拳手过招，挨打也要挨出个样子来。", zone: "backstage" },
  { id: "guard", name: "护场", pay: 10, line: "站在铁栅边盯着，谁要翻脸闹事，先迎上去。", zone: "ring" },
  { id: "tout", name: "拉客押注", pay: 9, line: "在场子口招揽看客下注，嘴皮子利索，赏钱另算。", zone: "stand" },
  { id: "tally", name: "记分记账", pay: 9, line: "帮着记回合、记押注、算抽水，一笔都不能错。", zone: "box" },
  { id: "aid", name: "医棚帮手", pay: 8, line: "替柳姨递药、烧酒、按住乱挣的伤号。", zone: "clinic" },
  { id: "crew", name: "搭台搬铁", pay: 7, line: "赛前搬铁栅、擦血迹、换垫子，赛散了还得收场。", zone: "ring" },
]);

export const ARENA_PLOTS: ReadonlyArray<LifePlotTemplate> = Object.freeze([
  {
    id: "arena:fake_fight",
    title: "打假拳的递话",
    giver: "铁疤",
    related: ["铁疤", "老瘸"],
    opening: "有人往后台递了句话：想买一场「体面的输」，开价够寻常人吃半年。铁疤听完，脸上一道疤扯了扯。",
    hook: "问问铁疤话是谁递的、说的是哪一场，或看老瘸怎么评这句话。",
    fragments: [
      "铁疤只说「钱不少」，递话的人是谁他眯着眼没答。",
      "老瘸冷笑一声，说当年也有人在赛前找过他，话术一模一样，后来怎样他没往下说。",
    ],
    deep: "递话的不是庄家，是一个想借这场输赢抵债的拳手自己的师兄。",
    rewardMoney: 30, rewardRep: 5, tags: ["黑哨"],
  },
  {
    id: "arena:challenge_letter",
    title: "血书挑战",
    giver: "老瘸",
    related: ["老瘸", "铁疤"],
    opening: "有人把一封血书钉在榜墙上，指名要挑一个刚连赢三场的拳手。围观的人散了，钉痕还新鲜。",
    hook: "揭下血书看那三指印，问问老瘸、铁疤这路数是谁的。",
    fragments: [
      "老瘸端详那血书半晌，只说字写得「有架子」，像军里出来的手笔。",
      "铁疤说城里近来没听说有这么号狠人，别是外头来的。",
    ],
    deep: "血书是一个女扮男装的人写的——她的兄长曾死在那拳手拳下。",
    rewardMoney: 25, rewardRep: 4, tags: ["挑战"],
  },
  {
    id: "arena:bad_book",
    title: "盘口烂账",
    giver: "陆九爷",
    related: ["陆九爷", "铁疤"],
    opening: "盘口上挂着一笔烂账：下注的人找不到，彩头还压在账上不许动。陆九爷的算盘停了一瞬。",
    hook: "翻押注的旧条子，问陆九爷那人押的是哪一场，或听铁疤怎么说。",
    fragments: [
      "陆九爷说押注的签子上是枚不常见的私印，名字埋了，只留一个姓。",
      "铁疤瞥了那签子一眼，说这姓在场上以前也出现过，人早就不来了。",
    ],
    deep: "那笔押注是奔着洗银子去的——输赢不重要，只要把账走完。",
    rewardMoney: 22, rewardRep: 2, tags: ["账"],
  },
  {
    id: "arena:old_champ",
    title: "断过三次骨的老拳王",
    giver: "柳姨",
    related: ["柳姨", "老瘸"],
    opening: "医棚里住着个断过三次骨的老拳王，说什么也不肯再抬头看一眼擂台。柳姨把他的药碗往桌上一顿，骂了一句。",
    hook: "端碗热汤去医棚坐坐，或问问老瘸认不认得他。",
    fragments: [
      "柳姨说他从前是条硬汉，如今夜里常被梦惊醒，梦里喊的谁，听不清。",
      "老瘸说他俩以前同场较量过，「那会儿他拳比现在快多了」——为什么不再上台，老瘸叹气不说。",
    ],
    deep: "老人不肯再上台，是因为当年最后一场，他打的是自己亲手带出来的徒弟。",
    rewardMoney: 20, rewardRep: 4, tags: ["旧人"],
  },
  {
    id: "arena:poached_star",
    title: "邻城来挖角",
    giver: "铁疤",
    related: ["铁疤", "阿蛮"],
    opening: "邻城的场子来人看了一场，转头就私下递银子，要挖走台上刚起势的新秀。铁疤把银子推了回去，人没拦。",
    hook: "问问铁疤来人开了什么价、说辞是什么，或问阿蛮场上人怎么议论。",
    fragments: [
      "铁疤说价码不低，可对方那句「在这儿打不出名堂」更扎心。",
      "阿蛮说场上的人都在传，说那新秀早动心了，是真是假他也说不清。",
    ],
    deep: "新秀的寡母欠着邻城场子的钱——人家不是来挖人，是来收账。",
    rewardMoney: 26, rewardRep: 4, tags: ["挖角"],
  },
  {
    id: "arena:suspicious_injury",
    title: "昨夜断得蹊跷",
    giver: "柳姨",
    related: ["柳姨", "老瘸"],
    opening: "昨夜台上有人伤得蹊跷：看着像失手，可骨头断的方向不太对。柳姨给伤处上了夹板，眉头一直没松。",
    hook: "问清当时是哪一记、从哪个方向来的，或琢磨老瘸的评语。",
    fragments: [
      "柳姨说这断法不像擂台上摔的，倒像是被支着的地上的旧伤又挨了一下。",
      "老瘸回忆说那一合台下有人喝了声倒彩，是谁喝的，他没看清。",
    ],
    deep: "动手脚的不是对手，是场边卖跌打药的人——伤得越重，他的药越好卖。",
    rewardMoney: 28, rewardRep: 3, tags: ["血债"],
  },
]);

/** 榜上种子拳手（名字取自场上常用叫法，不占人物卡） */
export const ARENA_SEED_FIGHTERS: ReadonlyArray<{ name: string; points: number; wins: number; losses: number }> = Object.freeze([
  { name: "铁疤", points: 42, wins: 9, losses: 2 },
  { name: "徐猛", points: 36, wins: 8, losses: 3 },
  { name: "独眼乔", points: 30, wins: 6, losses: 4 },
  { name: "铁牛", points: 24, wins: 5, losses: 3 },
  { name: "阿蛮", points: 18, wins: 4, losses: 4 },
  { name: "赵四", points: 12, wins: 2, losses: 5 },
]);

/**
 * 百业志补的三位真 NPC 种子（其余掌柜/场主沿用 DEFAULT_TOWN_NPCS 已有的真角色卡）。
 * 背景只写「模糊记忆」：他们记得事的影子，不记得事的全貌——问起来随口给，越问越乱，真相靠推演慢慢摸。
 */
export const LIFE_NPC_SEEDS: ReadonlyArray<TownNpcSeed> = Object.freeze([
  {
    name: "老赵",
    age: 47,
    title: "行商百货摊主",
    role: "行脚商 · 百货摊主",
    gender: "male",
    bio: "行商百货的摊主，走南闯北见得多，记性却像蒙了层雾——好些事只记得个大概，问急了就随口给一句半句，自己也分不清哪句真哪句假。",
    townVenue: "shop",
    style: "圆滑含糊",
    initialAxes: { affection: 14, trust: 16, desire: 0, fear: 8 },
  },
  {
    name: "锦娘",
    age: 32,
    title: "霓裳阁掌柜",
    role: "成衣裁缝 · 霓裳阁当家",
    gender: "female",
    bio: "霓裳阁的掌柜，一手好针线，眼里只认尺子与布纹。她记得许多事的开头，却说不清后来怎样了——记忆像没熨平的布，一扯就起褶。",
    townVenue: "shop",
    style: "清冷挑剔",
    initialAxes: { affection: 10, trust: 20, desire: 0, fear: 6 },
  },
  {
    name: "老瘸",
    age: 55,
    title: "斗兽场教头",
    role: "断腿老拳师 · 陪练教头",
    gender: "male",
    bio: "斗兽场后台教人挨打的老拳师，瘸了一条腿，嘴上凶。旧事记得七零八落，唯独拳怎么挨、伤怎么落还记得清，别的都含含糊糊。",
    townVenue: "arena",
    style: "嘴硬心软",
    initialAxes: { affection: 12, trust: 18, desire: 0, fear: 10 },
  },
]);

/**
 * 幂等确保百业志里的真 NPC 都有角色卡：城镇默认 NPC（沈老三/周伯/陆青砚/陆九爷/柳姨/铁疤/…）
 * + 老赵 / 锦娘 / 老瘸 三位补种。已有真卡绝不覆盖（只补缺失的 townVenue 标记）。
 * changed=true 表示有新建、或已有卡被补了 townVenue——调用方要凭这个落盘（只看 createdNames 会丢掉补标）。
 */
export function ensureLifeNpcSheets(
  sheets: Record<string, any>,
  nowIso = new Date().toISOString(),
): { sheets: Record<string, any>; createdNames: string[]; changed: boolean } {
  const out = ensureAllTownNpcs(sheets, nowIso);
  let next = out.sheets as Record<string, any>;
  const created = [...out.createdNames];
  for (const seed of LIFE_NPC_SEEDS) {
    const r = ensureTownNpcSheet(next, seed, nowIso);
    next = r.sheets;
    if (r.created) created.push(seed.name);
  }
  return { sheets: next, createdNames: created, changed: next !== sheets };
}

// ============================================================================
// 三、状态类型
// ============================================================================

export interface LifeClock {
  day: number;
  period: number;
}

export interface LifeEvent {
  at: number;
  round: number;
  kind: "enter" | "leave" | "move" | "work" | "plot" | "trouble" | "tick" | "other";
  text: string;
}

export interface LifeLedgerEntry {
  at: number;
  round: number;
  kind: "wage" | "income" | "reward" | "other";
  amount: number;
  note: string;
}

/** 一条「开场线索」：只写开场 + 相关人各自模糊的记忆 + 深层缘由（上帝视角）；结局不写，交给推演。 */
export interface LifePlot {
  id: string;
  building: LifeBuildingId;
  template: string;
  title: string;
  giver: string;
  related: string[];
  opening: string;
  hook: string;
  /** 每个相关人只拿一条模糊记忆（真相的影子，不必一致、不必为真） */
  fuzzy: Array<{ name: string; knows: string }>;
  /** 深层缘由（只给叙事的上帝视角，不写进任何人的人物卡） */
  deep: string;
  tags: string[];
  source: "template" | "npc" | "custom";
  status: "open" | "done";
  reward: { money?: number; rep?: number; note?: string };
  createdAtRound: number;
  updatedAtRound?: number;
}

export interface ShopLifeState {
  entered: boolean;
  zone: string;
  reputation: number;
  bustle: number;
  /** jobId -> 已结过的班次 key（"day:period"） */
  worked: Record<string, string>;
  jobsDone: number;
  plots: LifePlot[];
  ledger: LifeLedgerEntry[];
  events: LifeEvent[];
  lastSettled: LifeClock | null;
  /** 闹事被轰出去后的一段冷脸期：时钟在此刻之前，伙计不认人 */
  bannedUntil: LifeClock | null;
  updatedAt: number;
}

export interface ArenaCard {
  id: string;
  day: number;
  period: number;
  left: string;
  right: string;
  stake: number;
  /** 赛完后的胜者；未赛为空 */
  winner?: string;
  note?: string;
}

export interface ArenaFighterEntry {
  name: string;
  points: number;
  wins: number;
  losses: number;
}

export interface ArenaLifeState {
  entered: boolean;
  zone: string;
  heat: number;
  circuit: ArenaFighterEntry[];
  cards: ArenaCard[];
  worked: Record<string, string>;
  jobsDone: number;
  plots: LifePlot[];
  ledger: LifeLedgerEntry[];
  events: LifeEvent[];
  lastSettled: LifeClock | null;
  bannedUntil: LifeClock | null;
  updatedAt: number;
}

export interface TownLifeState {
  version: 1;
  shops: Record<ShopId, ShopLifeState>;
  arena: ArenaLifeState;
  updatedAt: number;
}

export const TOWN_LIFE_CAPS = {
  plotsPerBuilding: 8,
  openPlotsPerBuilding: 4,
  events: 40,
  ledger: 60,
  cards: 9,
  circuit: 16,
  settlePeriodsMax: 8,
} as const;

export const TROUBLE_REP_DROP = 8;
export const TROUBLE_ARENA_HEAT_DROP = 6;
export const TROUBLE_BAN_PERIODS = 2;
export const TROUBLE_FAME_DROP = 6;

// ============================================================================
// 四、小工具（确定性、无 IO）
// ============================================================================

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const asStr = (v: unknown, max = 120): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const asNum = (v: unknown, fallback: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const asInt = (v: unknown, fallback: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.round(asNum(v, fallback))));
const asBool = (v: unknown): boolean => v === true;
const clamp100 = (n: number): number => Math.min(100, Math.max(0, Math.round(n)));

function hashStr(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normClock(input: unknown): LifeClock {
  const o = isObj(input) ? input : {};
  return { day: Math.max(1, Math.round(asNum(o.day, 1))), period: ((Math.round(asNum(o.period, 0)) % PERIODS_PER_DAY) + PERIODS_PER_DAY) % PERIODS_PER_DAY };
}
function clockTotal(c: LifeClock): number {
  return (c.day - 1) * PERIODS_PER_DAY + c.period;
}
function clockKey(c: LifeClock): string {
  return `${c.day}:${c.period}`;
}
function shiftClock(c: LifeClock, periods: number): LifeClock {
  const total = Math.max(0, clockTotal(c) + Math.round(periods));
  return { day: Math.floor(total / PERIODS_PER_DAY) + 1, period: total % PERIODS_PER_DAY };
}

export function periodLabel(period: number): string {
  return PERIOD_LABELS[((Math.round(Number(period) || 0) % PERIODS_PER_DAY) + PERIODS_PER_DAY) % PERIODS_PER_DAY];
}

function clampWageIndex(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.min(2, Math.max(0.5, Math.round(n * 100) / 100));
}

/** 工钱公式（导出给界面与测试）：basePay × 工钱指数 × (0.75 + 口碑或热度 / 200)，至少 1。 */
export function jobPayOf(basePay: number, wageIndex: number, statValue: number): number {
  const wi = clampWageIndex(wageIndex);
  const stat = Math.min(100, Math.max(0, Number(statValue) || 0));
  return Math.max(1, Math.round(basePay * wi * (0.75 + stat / 200)));
}

export function shopDefOf(id: string): ShopDef | undefined {
  return SHOPS.find((s) => s.id === id);
}
export function shopDef(id: string): ShopDef {
  return shopDefOf(id) || SHOPS[0];
}
export function arenaJobDef(id: string): LifeJobDef | undefined {
  return ARENA_JOBS.find((j) => j.id === id);
}
export function isLifeBuildingId(v: unknown): v is LifeBuildingId {
  return typeof v === "string" && (LIFE_BUILDING_IDS as readonly string[]).includes(v);
}
export function isShopId(v: unknown): v is ShopId {
  return typeof v === "string" && (SHOP_IDS as readonly string[]).includes(v);
}
export function isArenaZoneId(v: unknown): boolean {
  return typeof v === "string" && ARENA_ZONES.some((z) => z.id === v);
}

/**
 * 面板舞台的开源实拍背景（public/game/ward/，Pexels License，署名见 public/game/ward/CREDITS.md）。
 * 沿用既有素材不新增图：药铺/布庄/剑斋用旧药铺那盏暖灯；街摊/行商用主街；幽阁/暗铺/人市用红灯暗巷；斗兽场用夜场。
 */
export const LIFE_BACKDROPS: Record<LifeBuildingId, string> = {
  shop: "/game/ward/shop-apothecary.jpg",
  tea: "/game/ward/town-street.jpg",
  sword: "/game/ward/shop-apothecary.jpg",
  merchant: "/game/ward/town-street.jpg",
  cloth: "/game/ward/shop-apothecary.jpg",
  erotic: "/game/ward/blackmarket-alley.jpg",
  black: "/game/ward/blackmarket-alley.jpg",
  slave: "/game/ward/blackmarket-alley.jpg",
  arena: "/game/ward/arena-night.jpg",
};

export function backdropOf(building: LifeBuildingId): string {
  return LIFE_BACKDROPS[building] || "/game/ward/town-street.jpg";
}

export function jobDefOf(building: LifeBuildingId, jobId: string): LifeJobDef | undefined {
  if (building === "arena") return arenaJobDef(jobId);
  return shopDef(building).jobs.find((j) => j.id === jobId);
}

export function jobsOf(building: LifeBuildingId): ReadonlyArray<LifeJobDef> {
  return building === "arena" ? ARENA_JOBS : shopDef(building).jobs;
}

export function plotsPoolOf(building: LifeBuildingId): ReadonlyArray<LifePlotTemplate> {
  if (building === "arena") return ARENA_PLOTS;
  const def = shopDef(building);
  return [...def.plots, ...COMMON_SHOP_PLOTS];
}

/** 这处地方的相关 NPC 名字（掌柜 + 场子里的人）——立卡与「去问谁」都从这儿取。 */
export function staffNamesOf(building: LifeBuildingId): string[] {
  if (building === "arena") return ARRAY_UNIQUE(["铁疤", ...ARENA_STAFF.map((s) => s.name)]);
  const keeps = SHOPS.filter((s) => s.id === building).map((s) => s.keeper);
  return ARRAY_UNIQUE(keeps);
}
function ARRAY_UNIQUE(list: string[]): string[] {
  return Array.from(new Set(list.filter(Boolean)));
}

// ============================================================================
// 五、空状态与归一化
// ============================================================================

function emptyShopLife(def: ShopDef): ShopLifeState {
  return {
    entered: false,
    zone: def.zones[0]?.id || "",
    reputation: def.baseRep,
    bustle: def.baseBustle,
    worked: {},
    jobsDone: 0,
    plots: [],
    ledger: [],
    events: [],
    lastSettled: null,
    bannedUntil: null,
    updatedAt: 0,
  };
}

export function emptyArenaLife(): ArenaLifeState {
  return {
    entered: false,
    zone: "stand",
    heat: 24,
    circuit: ARENA_SEED_FIGHTERS.map((f) => ({ ...f })),
    cards: [],
    worked: {},
    jobsDone: 0,
    plots: [],
    ledger: [],
    events: [],
    lastSettled: null,
    bannedUntil: null,
    updatedAt: 0,
  };
}

export function emptyTownLifeState(): TownLifeState {
  const shops = {} as Record<ShopId, ShopLifeState>;
  for (const def of SHOPS) shops[def.id] = emptyShopLife(def);
  return { version: 1, shops, arena: emptyArenaLife(), updatedAt: 0 };
}

function normEvent(raw: unknown): LifeEvent | null {
  if (!isObj(raw)) return null;
  const text = asStr(raw.text, 200);
  if (!text) return null;
  const kindRaw = asStr(raw.kind, 12);
  const kinds: ReadonlyArray<LifeEvent["kind"]> = ["enter", "leave", "move", "work", "plot", "trouble", "tick", "other"];
  return {
    at: asInt(raw.at, 0, 0, Number.MAX_SAFE_INTEGER),
    round: asInt(raw.round, 0, 0, 1_000_000_000),
    kind: (kinds as readonly string[]).includes(kindRaw) ? (kindRaw as LifeEvent["kind"]) : "other",
    text,
  };
}

function normLedger(raw: unknown): LifeLedgerEntry | null {
  if (!isObj(raw)) return null;
  const kindRaw = asStr(raw.kind, 12);
  const kinds: ReadonlyArray<LifeLedgerEntry["kind"]> = ["wage", "income", "reward", "other"];
  return {
    at: asInt(raw.at, 0, 0, Number.MAX_SAFE_INTEGER),
    round: asInt(raw.round, 0, 0, 1_000_000_000),
    kind: (kinds as readonly string[]).includes(kindRaw) ? (kindRaw as LifeLedgerEntry["kind"]) : "other",
    amount: asInt(raw.amount, 0, 0, 1_000_000_000),
    note: asStr(raw.note, 120),
  };
}

function normFuzzy(raw: unknown): Array<{ name: string; knows: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ name: string; knows: string }> = [];
  for (const r of raw.slice(0, 6)) {
    if (!isObj(r)) continue;
    const name = asStr(r.name, 24);
    const knows = asStr(r.knows, 200);
    if (name && knows) out.push({ name, knows });
  }
  return out;
}

function normPlot(raw: unknown, fallbackBuilding?: LifeBuildingId): LifePlot | null {
  if (!isObj(raw)) return null;
  const id = asStr(raw.id, 48);
  const title = asStr(raw.title, 60);
  if (!id || !title) return null;
  const buildingRaw = asStr(raw.building, 20);
  const building = isLifeBuildingId(buildingRaw) ? buildingRaw : fallbackBuilding;
  if (!building) return null;
  const related = Array.isArray(raw.related) ? raw.related.map((x) => asStr(x, 24)).filter(Boolean).slice(0, 5) : [];
  const fuzzy = normFuzzy(raw.fuzzy);
  const rewardRaw = isObj(raw.reward) ? raw.reward : {};
  const tags = Array.isArray(raw.tags) ? raw.tags.map((t) => asStr(t, 16)).filter(Boolean).slice(0, 6) : [];
  const srcRaw = asStr(raw.source, 10);
  const source: LifePlot["source"] = srcRaw === "custom" ? "custom" : srcRaw === "npc" ? "npc" : "template";
  const opening = asStr(raw.opening, 400) || asStr(raw.summary, 400) || title;
  return {
    id,
    building,
    template: asStr(raw.template, 48) || id,
    title,
    giver: asStr(raw.giver, 24) || "街坊",
    related: related.length ? related : fuzzy.map((f) => f.name),
    opening,
    hook: asStr(raw.hook, 200) || "顺着这句往下问，看能问出什么。",
    fuzzy,
    deep: asStr(raw.deep, 300),
    tags,
    source,
    status: raw.status === "done" ? "done" : "open",
    reward: {
      ...(rewardRaw.money !== undefined ? { money: asInt(rewardRaw.money, 0, 0, 1_000_000) } : {}),
      ...(rewardRaw.rep !== undefined ? { rep: asInt(rewardRaw.rep, 0, 0, 100) } : {}),
      ...(asStr(rewardRaw.note, 80) ? { note: asStr(rewardRaw.note, 80) } : {}),
    },
    createdAtRound: asInt(raw.createdAtRound, 0, 0, 1_000_000_000),
    ...(raw.updatedAtRound !== undefined ? { updatedAtRound: asInt(raw.updatedAtRound, 0, 0, 1_000_000_000) } : {}),
  };
}

function normPlots(raw: unknown, building: LifeBuildingId): LifePlot[] {
  if (!Array.isArray(raw)) return [];
  const list = raw.map((p) => normPlot(p, building)).filter((p): p is LifePlot => p !== null);
  return list.slice(-TOWN_LIFE_CAPS.plotsPerBuilding);
}

function normWorked(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isObj(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    const key = asStr(k, 32);
    const val = asStr(v, 16);
    if (key && val) out[key] = val;
  }
  return out;
}

function normBan(raw: unknown): LifeClock | null {
  return isObj(raw) ? normClock(raw) : null;
}

function normShopLife(raw: unknown, def: ShopDef): ShopLifeState {
  const o = isObj(raw) ? raw : {};
  const zoneRaw = asStr(o.zone, 24);
  const zone = def.zones.some((z) => z.id === zoneRaw) ? zoneRaw : def.zones[0]?.id || "";
  const lastRaw = isObj(o.lastSettled) ? o.lastSettled : null;
  return {
    entered: asBool(o.entered),
    zone,
    reputation: asInt(o.reputation, def.baseRep, 0, 100),
    bustle: asInt(o.bustle, def.baseBustle, 0, 100),
    worked: normWorked(o.worked),
    jobsDone: asInt(o.jobsDone, 0, 0, 1_000_000_000),
    plots: normPlots(o.plots, def.id),
    ledger: (Array.isArray(o.ledger) ? o.ledger : []).map(normLedger).filter((x): x is LifeLedgerEntry => x !== null).slice(-TOWN_LIFE_CAPS.ledger),
    events: (Array.isArray(o.events) ? o.events : []).map(normEvent).filter((x): x is LifeEvent => x !== null).slice(-TOWN_LIFE_CAPS.events),
    lastSettled: lastRaw ? normClock(lastRaw) : null,
    bannedUntil: normBan(o.bannedUntil),
    updatedAt: asInt(o.updatedAt, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

function normArenaCard(raw: unknown): ArenaCard | null {
  if (!isObj(raw)) return null;
  const id = asStr(raw.id, 48);
  const left = asStr(raw.left, 24);
  const right = asStr(raw.right, 24);
  if (!id || !left || !right) return null;
  const winner = asStr(raw.winner, 24);
  return {
    id,
    day: asInt(raw.day, 1, 1, 1_000_000),
    period: asInt(raw.period, 2, 0, 3),
    left,
    right,
    stake: asInt(raw.stake, 20, 0, 1_000_000),
    ...(winner ? { winner } : {}),
    ...(asStr(raw.note, 60) ? { note: asStr(raw.note, 60) } : {}),
  };
}

function normCircuit(raw: unknown): ArenaFighterEntry[] {
  const src = Array.isArray(raw) ? raw : [];
  const list: ArenaFighterEntry[] = [];
  for (const r of src.slice(0, TOWN_LIFE_CAPS.circuit)) {
    if (!isObj(r)) continue;
    const name = asStr(r.name, 24);
    if (!name) continue;
    list.push({
      name,
      points: asInt(r.points, 0, 0, 1_000_000),
      wins: asInt(r.wins, 0, 0, 1_000_000),
      losses: asInt(r.losses, 0, 0, 1_000_000),
    });
  }
  return list.length ? list : ARENA_SEED_FIGHTERS.map((f) => ({ ...f }));
}

function normArenaLife(raw: unknown): ArenaLifeState {
  const o = isObj(raw) ? raw : {};
  const zoneRaw = asStr(o.zone, 24);
  const zone = isArenaZoneId(zoneRaw) ? zoneRaw : "stand";
  const lastRaw = isObj(o.lastSettled) ? o.lastSettled : null;
  return {
    entered: asBool(o.entered),
    zone,
    heat: asInt(o.heat, 24, 0, 100),
    circuit: normCircuit(o.circuit),
    cards: (Array.isArray(o.cards) ? o.cards : []).map(normArenaCard).filter((x): x is ArenaCard => x !== null).slice(-TOWN_LIFE_CAPS.cards),
    worked: normWorked(o.worked),
    jobsDone: asInt(o.jobsDone, 0, 0, 1_000_000_000),
    plots: normPlots(o.plots, "arena"),
    ledger: (Array.isArray(o.ledger) ? o.ledger : []).map(normLedger).filter((x): x is LifeLedgerEntry => x !== null).slice(-TOWN_LIFE_CAPS.ledger),
    events: (Array.isArray(o.events) ? o.events : []).map(normEvent).filter((x): x is LifeEvent => x !== null).slice(-TOWN_LIFE_CAPS.events),
    lastSettled: lastRaw ? normClock(lastRaw) : null,
    bannedUntil: normBan(o.bannedUntil),
    updatedAt: asInt(o.updatedAt, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

/** 读存档 → 百业志；没写过（或不是对象）返回 null：老档不凭空多出这个键。字段坏了回默认不抛错。 */
export function normalizeTownLifeState(raw: unknown): TownLifeState | null {
  if (!isObj(raw)) return null;
  const rawShops = isObj(raw.shops) ? raw.shops : {};
  const shops = {} as Record<ShopId, ShopLifeState>;
  for (const def of SHOPS) shops[def.id] = normShopLife(rawShops[def.id], def);
  return {
    version: 1,
    shops,
    arena: normArenaLife(raw.arena),
    updatedAt: asInt(raw.updatedAt, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

// ============================================================================
// 六、进出与换区（只做位移，不给数值；被轰出去的人有一段冷脸期）
// ============================================================================

export interface LifeMoveOutcome {
  ok: boolean;
  changed: boolean;
  state: TownLifeState;
  note: string;
  error?: string;
}

function stamp(opts: { round?: number; now?: number } = {}): { round: number; now: number } {
  const round = Math.max(1, Math.round(Number(opts.round) || 1));
  const now = typeof opts.now === "number" && Number.isFinite(opts.now) ? opts.now : Date.now();
  return { round, now };
}

function withEvent<T extends { events: LifeEvent[] }>(life: T, e: LifeEvent, at: number): T {
  return { ...life, events: [...life.events, e].slice(-TOWN_LIFE_CAPS.events), updatedAt: at };
}

function banText(life: { bannedUntil: LifeClock | null }, clock?: Partial<LifeClock>): string | null {
  if (!life.bannedUntil || !clock) return null;
  if (clockTotal(normClock(clock)) < clockTotal(life.bannedUntil)) return formatCalendarClock({ day: life.bannedUntil.day, period: life.bannedUntil.period });
  return null;
}

/**
 * 进一处就离开别处：人在城里同一时间只待在一处（一间铺子或斗兽场）。
 * 换地方时把别处的 entered 落下，并在那处留一笔「离开」——不然会出现同时「在回春堂里」又「在斗兽场里」。
 */
function vacateOthers(state: TownLifeState, keep: LifeBuildingId, round: number, now: number): TownLifeState {
  let next = state;
  for (const id of SHOP_IDS) {
    if (id === keep) continue;
    const s = next.shops[id];
    if (!s.entered) continue;
    const def = shopDef(id);
    next = {
      ...next,
      shops: {
        ...next.shops,
        [id]: withEvent({ ...s, entered: false }, { at: now, round, kind: "leave", text: `出了${def.name}，回到街上。` }, now),
      },
    };
  }
  if (keep !== "arena" && next.arena.entered) {
    next = {
      ...next,
      arena: withEvent({ ...next.arena, entered: false }, { at: now, round, kind: "leave", text: "出了斗兽场，回到街上。" }, now),
    };
  }
  return next;
}

export function enterShop(
  state: TownLifeState,
  shopId: string,
  opts: { round?: number; now?: number; clock?: Partial<LifeClock> } = {},
): LifeMoveOutcome {
  const def = shopDefOf(shopId);
  if (!def) return { ok: false, changed: false, state, note: "", error: "城里没有这间铺子。" };
  const { round, now } = stamp(opts);
  const cur = state.shops[def.id];
  const until = banText(cur, opts.clock);
  if (until) return { ok: false, changed: false, state, note: "", error: `上回在${def.name}闹过一场，${def.keeper}还没消气——${until}之前，伙计只当没看见你。` };
  if (cur.entered) return { ok: true, changed: false, state, note: `你已经在${def.name}里了。` };
  const next = withEvent({ ...cur, entered: true }, { at: now, round, kind: "enter", text: `推门进了${def.name}，${def.keeper}抬了下眼皮。` }, now);
  const opened: TownLifeState = { ...state, shops: { ...state.shops, [def.id]: next } };
  return { ok: true, changed: true, state: { ...vacateOthers(opened, def.id, round, now), updatedAt: now }, note: `你推开了${def.name}的门。` };
}

export function leaveShop(state: TownLifeState, shopId: string, opts: { round?: number; now?: number } = {}): LifeMoveOutcome {
  const def = shopDefOf(shopId);
  if (!def) return { ok: false, changed: false, state, note: "", error: "城里没有这间铺子。" };
  const { round, now } = stamp(opts);
  const cur = state.shops[def.id];
  if (!cur.entered) return { ok: true, changed: false, state, note: `你本就不在${def.name}里。` };
  const next = withEvent({ ...cur, entered: false }, { at: now, round, kind: "leave", text: `出了${def.name}，街上的天光晃了下眼。` }, now);
  return { ok: true, changed: true, state: { ...state, shops: { ...state.shops, [def.id]: next }, updatedAt: now }, note: `你出了${def.name}，回到街上。` };
}

export function moveShopZone(state: TownLifeState, shopId: string, zone: string, opts: { round?: number; now?: number } = {}): LifeMoveOutcome {
  const def = shopDefOf(shopId);
  if (!def) return { ok: false, changed: false, state, note: "", error: "城里没有这间铺子。" };
  const { round, now } = stamp(opts);
  const cur = state.shops[def.id];
  if (!cur.entered) return { ok: false, changed: false, state, note: "", error: `还没进${def.name}，先推门进去。` };
  const target = def.zones.find((z) => z.id === zone);
  if (!target) return { ok: false, changed: false, state, note: "", error: `${def.name}里没有这一处。` };
  if (cur.zone === target.id) return { ok: true, changed: false, state, note: `你已在${target.name}。` };
  const from = def.zones.find((z) => z.id === cur.zone)?.name || "铺面";
  const next = withEvent({ ...cur, zone: target.id }, { at: now, round, kind: "move", text: `从${from}走到了${target.name}。` }, now);
  return { ok: true, changed: true, state: { ...state, shops: { ...state.shops, [def.id]: next }, updatedAt: now }, note: `你走进了${target.name}。` };
}

export function enterArena(state: TownLifeState, opts: { round?: number; now?: number; clock?: Partial<LifeClock> } = {}): LifeMoveOutcome {
  const { round, now } = stamp(opts);
  const cur = state.arena;
  const until = banText(cur, opts.clock);
  if (until) return { ok: false, changed: false, state, note: "", error: `上回在斗兽场闹过一场，铁疤还没消气——${until}之前，看场的不会放你进去。` };
  if (cur.entered) return { ok: true, changed: false, state, note: "你已经在斗兽场里了。" };
  const next = withEvent({ ...cur, entered: true }, { at: now, round, kind: "enter", text: "掀开厚重的布帘，斗兽场的声浪一下子涌了出来。" }, now);
  const opened: TownLifeState = { ...state, arena: next };
  return { ok: true, changed: true, state: { ...vacateOthers(opened, "arena", round, now), updatedAt: now }, note: "你走进了斗兽场，看台上的人声压过铜锣。" };
}

export function leaveArena(state: TownLifeState, opts: { round?: number; now?: number } = {}): LifeMoveOutcome {
  const { round, now } = stamp(opts);
  const cur = state.arena;
  if (!cur.entered) return { ok: true, changed: false, state, note: "你本就不在斗兽场里。" };
  const next = withEvent({ ...cur, entered: false }, { at: now, round, kind: "leave", text: "出了斗兽场，身后的喝彩声隔了一层布帘。" }, now);
  return { ok: true, changed: true, state: { ...state, arena: next, updatedAt: now }, note: "你出了斗兽场，回到街上。" };
}

export function moveArenaZone(state: TownLifeState, zone: string, opts: { round?: number; now?: number } = {}): LifeMoveOutcome {
  const { round, now } = stamp(opts);
  const cur = state.arena;
  if (!cur.entered) return { ok: false, changed: false, state, note: "", error: "还没进斗兽场，先掀帘进去。" };
  const target = ARENA_ZONES.find((z) => z.id === zone);
  if (!target) return { ok: false, changed: false, state, note: "", error: "斗兽场里没有这一处。" };
  if (cur.zone === target.id) return { ok: true, changed: false, state, note: `你已在${target.name}。` };
  const from = ARENA_ZONES.find((z) => z.id === cur.zone)?.name || "看台";
  const next = withEvent({ ...cur, zone: target.id }, { at: now, round, kind: "move", text: `从${from}走到了${target.name}。` }, now);
  return { ok: true, changed: true, state: { ...state, arena: next, updatedAt: now }, note: `你走到了${target.name}。` };
}

// ============================================================================
// 七、开场线索（只给开场；展开全权交给推演）
// ============================================================================

function plotOfState(state: TownLifeState, plotId: string): { building: LifeBuildingId; plot: LifePlot } | null {
  for (const id of SHOP_IDS) {
    const p = state.shops[id].plots.find((x) => x.id === plotId);
    if (p) return { building: id, plot: p };
  }
  const pa = state.arena.plots.find((x) => x.id === plotId);
  if (pa) return { building: "arena", plot: pa };
  return null;
}

function openPlots(life: { plots: LifePlot[] }): LifePlot[] {
  return life.plots.filter((p) => p.status === "open");
}

function nextPlotId(state: TownLifeState, building: LifeBuildingId, base: string): string {
  const existing = new Set<string>();
  for (const id of SHOP_IDS) state.shops[id].plots.forEach((p) => existing.add(p.id));
  state.arena.plots.forEach((p) => existing.add(p.id));
  let id = `lp_${base}`;
  let i = 1;
  while (existing.has(id)) {
    id = `lp_${base}_${i}`;
    i += 1;
  }
  return id;
}

function shuffleWith<T>(list: T[], seed: number): T[] {
  const rng = mulberry32(seed);
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function withPlotLife(state: TownLifeState, building: LifeBuildingId, life: ShopLifeState | ArenaLifeState, now: number): TownLifeState {
  if (building === "arena") {
    return { ...state, arena: { ...(life as ArenaLifeState), updatedAt: now }, updatedAt: now };
  }
  return {
    ...state,
    shops: { ...state.shops, [building]: { ...(life as ShopLifeState), updatedAt: now } },
    updatedAt: now,
  };
}

/**
 * 按模板长出一条「开场线索」：只挑当前没有开场中的模板；确定性种子决定挑哪一条、
 * 哪句模糊记忆落到哪个相关人头上（同一模板换一局/换一次种子，各人说的就不一样）。
 * 开了 4 条还没收，就不再堆；池子占满返回 null（不改状态）。
 */
export function generatePlot(
  state: TownLifeState,
  building: LifeBuildingId,
  opts: { round?: number; seed?: number; now?: number; source?: "template" | "npc" } = {},
): { state: TownLifeState; plot: LifePlot | null } {
  const round = Math.max(1, Math.round(Number(opts.round) || 1));
  const now = typeof opts.now === "number" ? opts.now : Date.now();
  const life = building === "arena" ? state.arena : state.shops[building];
  if (openPlots(life).length >= TOWN_LIFE_CAPS.openPlotsPerBuilding) return { state, plot: null };
  const openTemplates = new Set(openPlots(life).map((p) => p.template));
  const recentDone = new Set(life.plots.filter((p) => p.status === "done").slice(-3).map((p) => p.template));
  const pool = plotsPoolOf(building);
  let candidates = pool.filter((t) => !openTemplates.has(t.id) && !recentDone.has(t.id));
  if (candidates.length === 0) candidates = pool.filter((t) => !openTemplates.has(t.id));
  if (candidates.length === 0) return { state, plot: null };

  const seed = (opts.seed !== undefined ? Math.round(Number(opts.seed)) : hashStr(`${building}|${life.jobsDone}|${round}|${Date.now()}`)) >>> 0;
  const tpl = candidates[Math.floor(mulberry32(seed)() * candidates.length) % candidates.length];
  const related = tpl.related.length ? tpl.related : staffNamesOf(building);
  const frags = shuffleWith(
    tpl.fragments.length ? tpl.fragments : ["只记得个影影绰绰，说不出所以然。"],
    hashStr(`${seed}|frag|${tpl.id}`),
  );
  const fuzzy = related.map((name, i) => ({ name, knows: frags[i % frags.length] }));
  const source: LifePlot["source"] = opts.source === "npc" ? "npc" : "template";
  const plot: LifePlot = {
    id: nextPlotId(state, building, seed.toString(36)),
    building,
    template: tpl.id,
    title: tpl.title,
    giver: tpl.giver,
    related,
    opening: tpl.opening,
    hook: tpl.hook,
    fuzzy,
    deep: tpl.deep,
    tags: [...tpl.tags],
    source,
    status: "open",
    reward: { money: tpl.rewardMoney, rep: tpl.rewardRep, note: "开场线索收尾" },
    createdAtRound: round,
    updatedAtRound: round,
  };
  const nextLife = { ...life, plots: [...life.plots, plot].slice(-TOWN_LIFE_CAPS.plotsPerBuilding) };
  return { state: withPlotLife(state, building, nextLife, now), plot };
}

/**
 * 收线：玩家在推演里把这条线走完/收住了，来工作台「记为了结」——给一份薄赏、口碑回一点，
 * 顺手续一条新的开场（无限延展）。不预设这条线该有什么结局。
 */
export function closePlot(
  state: TownLifeState,
  plotId: string,
  opts: { round?: number; now?: number; note?: string } = {},
): { ok: boolean; state: TownLifeState; plot?: LifePlot; rewardMoney: number; followUp?: LifePlot; error?: string } {
  const round = Math.max(1, Math.round(Number(opts.round) || 1));
  const now = typeof opts.now === "number" ? opts.now : Date.now();
  const found = plotOfState(state, plotId);
  if (!found) return { ok: false, state, rewardMoney: 0, error: "找不到这条线索。" };
  if (found.plot.status === "done") return { ok: false, state, rewardMoney: 0, error: "这条线索已经了结了。" };
  const { building, plot } = found;
  const rewardMoney = Math.max(0, Math.round(Number(plot.reward?.money) || 0));
  const rewardRep = Math.max(0, Math.round(Number(plot.reward?.rep) || 0));
  const updated: LifePlot = { ...plot, status: "done", updatedAtRound: round };
  const life0 = building === "arena" ? state.arena : state.shops[building];
  const noteTxt = asStr(opts.note, 80);
  const ev: LifeEvent = { at: now, round, kind: "plot", text: `线索了结：「${plot.title}」${noteTxt ? `——${noteTxt}` : ""}${rewardMoney > 0 ? `，得赏 ${rewardMoney}` : ""}。` };
  let nextLife: ShopLifeState | ArenaLifeState = {
    ...life0,
    plots: life0.plots.map((p) => (p.id === plotId ? updated : p)),
    events: [...life0.events, ev].slice(-TOWN_LIFE_CAPS.events),
    ...(rewardMoney > 0
      ? { ledger: [...life0.ledger, { at: now, round, kind: "reward" as const, amount: rewardMoney, note: `线索了结 · ${plot.title}` }].slice(-TOWN_LIFE_CAPS.ledger) }
      : {}),
  };
  if (rewardRep > 0) {
    if (building === "arena") nextLife = { ...(nextLife as ArenaLifeState), heat: clamp100((nextLife as ArenaLifeState).heat + rewardRep) };
    else nextLife = { ...(nextLife as ShopLifeState), reputation: clamp100((nextLife as ShopLifeState).reputation + rewardRep) };
  }
  let nextState = withPlotLife(state, building, nextLife, now);

  // 无限延展：收了一条，街面上顺手又长出一条新的开场
  let followUp: LifePlot | undefined;
  const more = generatePlot(nextState, building, {
    round,
    seed: hashStr(`${plot.id}|next|${round}`),
    now,
    source: plot.source === "npc" ? "npc" : "template",
  });
  if (more.plot) {
    followUp = more.plot;
    nextState = more.state;
    const l2 = building === "arena" ? nextState.arena : nextState.shops[building];
    const ev2: LifeEvent = { at: now, round, kind: "plot", text: `街面上又起一桩事：「${more.plot.title}」——${more.plot.giver}起的头。` };
    nextState = withPlotLife(
      nextState,
      building,
      { ...l2, events: [...l2.events, ev2].slice(-TOWN_LIFE_CAPS.events) },
      now,
    );
  }
  return { ok: true, state: nextState, plot: updated, rewardMoney, ...(followUp ? { followUp } : {}) };
}

/** 玩家自述一句 → 立一条开放的开场线索（任意延展，和庭院同一路数）。 */
export function addCustomPlot(
  state: TownLifeState,
  building: LifeBuildingId,
  text: string,
  opts: { round?: number; now?: number } = {},
): { state: TownLifeState; plot: LifePlot | null; error?: string } {
  if (!isLifeBuildingId(building)) return { state, plot: null, error: "城里没有这处地方。" };
  const raw = asStr(text, 160);
  if (raw.length < 2) return { state, plot: null, error: "写一句想追查或想办的事（至少两三个字）。" };
  const round = Math.max(1, Math.round(Number(opts.round) || 1));
  const now = typeof opts.now === "number" ? opts.now : Date.now();
  const life = building === "arena" ? state.arena : state.shops[building];
  if (openPlots(life).length >= TOWN_LIFE_CAPS.openPlotsPerBuilding) {
    return { state, plot: null, error: "手上没了的开场线已经够多了（4 条），先收一两条再说。" };
  }
  const seed = hashStr(`custom|${raw}|${life.plots.length}|${round}|${now}`);
  const keeper = building === "arena" ? ARENA_DEF.keeper : shopDef(building).keeper;
  const plot: LifePlot = {
    id: nextPlotId(state, building, `c${seed.toString(36)}`),
    building,
    template: "custom",
    title: raw.slice(0, 24),
    giver: "自开一线",
    related: [keeper],
    opening: raw,
    hook: "顺着这句话往下追问，或先找相关的人搭个话——后头怎么走，由推演自己长。",
    fuzzy: [{ name: keeper, knows: `只像听人提过一嘴「${raw.slice(0, 18)}…」，再多就含糊了，说不明白。` }],
    deep: "没人说得清。这条线是自己起的头，深层缘由留给推演慢慢揭开。",
    tags: ["自开"],
    source: "custom",
    status: "open",
    reward: { money: 20, rep: 2, note: "自开一线收尾" },
    createdAtRound: round,
    updatedAtRound: round,
  };
  const nextLife = { ...life, plots: [...life.plots, plot].slice(-TOWN_LIFE_CAPS.plotsPerBuilding) };
  return { state: withPlotLife(state, building, nextLife, now), plot };
}

// ============================================================================
// 八、闹事：大闹一场 → 被轰出去 + 冷脸期 + 口碑/声望掉的本地一半
//   （主角声望 repute、越界 consequences、事件流 npcEvents 由路由同步写进别的后端系统）
// ============================================================================

export interface TroubleResult {
  ok: boolean;
  state: TownLifeState;
  repDrop: number;
  error?: string;
  note?: string;
}

export function causeTrouble(
  state: TownLifeState,
  building: string,
  opts: { round?: number; clock?: Partial<LifeClock>; now?: number; note?: string } = {},
): TroubleResult {
  if (!isLifeBuildingId(building)) return { ok: false, state, repDrop: 0, error: "城里没有这处地方。" };
  const round = Math.max(1, Math.round(Number(opts.round) || 1));
  const now = typeof opts.now === "number" ? opts.now : Date.now();
  const clock = normClock(opts.clock);
  const noteTxt = asStr(opts.note, 80);
  const life = building === "arena" ? state.arena : state.shops[building];
  const name = building === "arena" ? ARENA_NAME : shopDef(building).name;
  const keeper = building === "arena" ? ARENA_DEF.keeper : shopDef(building).keeper;
  if (!life.entered) return { ok: false, state, repDrop: 0, error: `你又不在这${building === "arena" ? "场子里" : "铺子里"}，闹给谁看？` };
  const bannedUntil = shiftClock(clock, TROUBLE_BAN_PERIODS);
  const repDrop = building === "arena" ? TROUBLE_ARENA_HEAT_DROP : TROUBLE_REP_DROP;
  const ev: LifeEvent = {
    at: now,
    round,
    kind: "trouble",
    text: `在${name}大闹了一场${noteTxt ? `——${noteTxt}` : ""}，被${keeper}当场轰了出来；这地方认脸，好一阵子不会再给你好脸色。`,
  };
  let nextLife: ShopLifeState | ArenaLifeState = {
    ...life,
    entered: false,
    bannedUntil,
    events: [...life.events, ev].slice(-TOWN_LIFE_CAPS.events),
  };
  if (building === "arena") {
    nextLife = { ...(nextLife as ArenaLifeState), heat: clamp100((nextLife as ArenaLifeState).heat - repDrop) };
  } else {
    const s = nextLife as ShopLifeState;
    nextLife = { ...s, reputation: clamp100(s.reputation - repDrop), bustle: clamp100(s.bustle - 5) };
  }
  const nextState = withPlotLife(state, building, nextLife, now);
  return {
    ok: true,
    state: nextState,
    repDrop,
    note: `你在${name}大闹了一场，被${keeper}轰出门去；口碑 -${repDrop}，主角声望也要跟着掉。`,
  };
}

// ============================================================================
// 九、打工
// ============================================================================

export interface WorkOpts {
  round?: number;
  clock?: Partial<LifeClock>;
  wageIndex?: number;
  now?: number;
}

export interface WorkResult {
  ok: boolean;
  state: TownLifeState;
  pay: number;
  note: string;
  error?: string;
  plot?: LifePlot;
}

/**
 * 打工：按岗位基准工钱 × 工钱指数 ×（0.75 + 口碑/热度 ÷ 200）。
 * 同一间铺子同一个岗位同一班次只结一次；下一时段可再做。做满偶数班时若手上开场线不满，会顺手听到一桩事（只给开场）。
 */
export function workShift(state: TownLifeState, building: string, jobId: string, opts: WorkOpts = {}): WorkResult {
  if (!isLifeBuildingId(building)) return { ok: false, state, pay: 0, note: "", error: "城里没有这处地方。" };
  const job = jobDefOf(building, jobId);
  if (!job) return { ok: false, state, pay: 0, note: "", error: "这间铺子没有这号活计。" };
  const clock = normClock(opts.clock);
  const key = clockKey(clock);
  const { round, now } = stamp({ round: opts.round, now: opts.now });
  const wi = clampWageIndex(opts.wageIndex);
  const def = building === "arena" ? ARENA_DEF : shopDef(building);
  const life = building === "arena" ? state.arena : state.shops[building];
  if (!life.entered) {
    return { ok: false, state, pay: 0, note: "", error: `还没进${def.name}，先推门进去再找活。` };
  }
  if ((life.worked[job.id] || "") === key) {
    return { ok: false, state, pay: 0, note: "", error: "这一班刚做过，换个时段再来。" };
  }
  const stat = building === "arena" ? state.arena.heat : state.shops[building].reputation;
  const pay = jobPayOf(job.pay, wi, stat);
  const jobsDone = life.jobsDone + 1;
  const evText = `在${def.name}${job.name}：${job.line}（${periodLabel(clock.period)}班，工钱 +${pay}）`;
  const ev: LifeEvent = { at: now, round, kind: "work", text: evText };
  const ledger: LifeLedgerEntry = { at: now, round, kind: "wage", amount: pay, note: `${def.name} · ${job.name}` };
  let nextLife: ShopLifeState | ArenaLifeState = {
    ...life,
    worked: { ...life.worked, [job.id]: key },
    jobsDone,
    ledger: [...life.ledger, ledger].slice(-TOWN_LIFE_CAPS.ledger),
    events: [...life.events, ev].slice(-TOWN_LIFE_CAPS.events),
    updatedAt: now,
  };
  if (building === "arena") {
    nextLife = { ...(nextLife as ArenaLifeState), heat: clamp100((nextLife as ArenaLifeState).heat + 1) };
  } else {
    nextLife = { ...(nextLife as ShopLifeState), bustle: clamp100((nextLife as ShopLifeState).bustle + 1) };
  }
  let nextState = withPlotLife(state, building, nextLife, now);
  let spawned: LifePlot | undefined;
  const openCount = openPlots(nextLife).length;
  if (jobsDone % 2 === 0 && openCount < 3) {
    const more = generatePlot(nextState, building, { round, seed: hashStr(`${building}|${job.id}|${jobsDone}|${round}`), now });
    if (more.plot) {
      spawned = more.plot;
      nextState = more.state;
      const l2 = building === "arena" ? nextState.arena : nextState.shops[building];
      const hint: LifeEvent = { at: now, round, kind: "plot", text: `做活时顺耳听到一桩事：「${more.plot.title}」。` };
      nextState = withPlotLife(nextState, building, { ...l2, events: [...l2.events, hint].slice(-TOWN_LIFE_CAPS.events) }, now);
    }
  }
  return {
    ok: true,
    state: nextState,
    pay,
    note: `一${periodLabel(clock.period)}的活计做完了，工钱 +${pay}${spawned ? `；顺耳听到一桩事：「${spawned.title}」。` : "。"}`,
    ...(spawned ? { plot: spawned } : {}),
  };
}

// ============================================================================
// 十、时段结算（铺子进账、斗兽场开赛记分、街面上自己长开场线索）
// ============================================================================

const PERIOD_FACTOR = [0.45, 0.75, 0.95, 1.15, 0.95, 0.65] as const;

function buildCardsForDay(circuit: ArenaFighterEntry[], day: number): ArenaCard[] {
  const names = circuit.map((c) => c.name);
  if (names.length < 2) return [];
  const rng = mulberry32(hashStr(`arena-cards|${day}`));
  const cards: ArenaCard[] = [];
  const used = new Set<number>();
  const periods = [1, 2, 3];
  for (let i = 0; i < 3; i += 1) {
    let a = Math.floor(rng() * names.length);
    let b = Math.floor(rng() * names.length);
    let guard = 0;
    while ((b === a || (used.has(a) && used.has(b))) && guard < 20) {
      a = Math.floor(rng() * names.length);
      b = Math.floor(rng() * names.length);
      guard += 1;
    }
    if (a === b) b = (a + 1) % names.length;
    used.add(a);
    used.add(b);
    const stake = 15 + Math.floor(rng() * 8) * 5;
    cards.push({
      id: `ac_${day}_${i + 1}`,
      day,
      period: periods[i],
      left: names[a],
      right: names[b],
      stake,
      note: i === 2 ? "夜场 · 压轴" : i === 0 ? "午场 · 暖场" : "暮场 · 正赛",
    });
  }
  return cards;
}

function resolveCard(card: ArenaCard): string {
  return hashStr(`${card.id}|${card.left}|${card.right}|result`) % 2 === 0 ? card.left : card.right;
}

function applyCardResult(circuit: ArenaFighterEntry[], card: ArenaCard, winner: string): ArenaFighterEntry[] {
  return circuit.map((f) => {
    if (f.name === winner) return { ...f, points: f.points + 3, wins: f.wins + 1 };
    if (f.name === card.left || f.name === card.right) return { ...f, losses: f.losses + 1 };
    return f;
  });
}

function addLedger(list: LifeLedgerEntry[], e: LifeLedgerEntry): LifeLedgerEntry[] {
  return [...list, e].slice(-TOWN_LIFE_CAPS.ledger);
}
function addEvent(list: LifeEvent[], e: LifeEvent): LifeEvent[] {
  return [...list, e].slice(-TOWN_LIFE_CAPS.events);
}

/** 晨时街面自己长出来的开场线索（别的 NPC 自己的线；只给开场，后头由推演决定）。 */
function spawnStreetPlot(state: TownLifeState, building: LifeBuildingId, day: number, round: number, now: number): TownLifeState {
  const life = building === "arena" ? state.arena : state.shops[building];
  if (openPlots(life).length >= 2) return state;
  const roll = mulberry32(hashStr(`street-plot|${building}|${day}`))();
  if (roll >= 0.72) return state;
  const r = generatePlot(state, building, { round, seed: hashStr(`street-open|${building}|${day}`), now, source: "npc" });
  if (!r.plot) return state;
  const l2 = building === "arena" ? r.state.arena : r.state.shops[building];
  const name = building === "arena" ? ARENA_NAME : shopDef(building).name;
  const ev: LifeEvent = { at: now, round, kind: "plot", text: `街面上传来一桩事：「${r.plot.title}」——${r.plot.giver}起的头（${name}）。` };
  return withPlotLife(r.state, building, { ...l2, events: addEvent(l2.events, ev) }, now);
}

export interface SettleResult {
  state: TownLifeState;
  changed: boolean;
  periods: number;
}

/**
 * 把百业志推到指定时钟：逐时段结算（一次最多追 8 个时段，免得旧档回城补算爆表）。
 * 首次结算只对齐时钟、不追补历史；同一时钟重复调用不改变状态（幂等）。
 */
export function settleTownLife(
  state: TownLifeState,
  clockInput: Partial<LifeClock>,
  opts: { round?: number; wageIndex?: number; now?: number } = {},
): SettleResult {
  const clock = normClock(clockInput);
  const target = clockTotal(clock);
  const { round, now } = stamp(opts);
  const wi = clampWageIndex(opts.wageIndex);
  const nowTs = now;
  let changed = false;
  let next = state;

  const firstNull = SHOP_IDS.some((id) => next.shops[id].lastSettled === null) || next.arena.lastSettled === null;
  if (firstNull) {
    const shops = {} as Record<ShopId, ShopLifeState>;
    for (const id of SHOP_IDS) {
      const s = next.shops[id];
      shops[id] = s.lastSettled ? s : { ...s, lastSettled: clock, updatedAt: nowTs };
    }
    const arena = next.arena.lastSettled ? next.arena : { ...next.arena, lastSettled: clock, updatedAt: nowTs };
    next = { ...next, shops, arena, updatedAt: nowTs };
    changed = true;
  }
  const allLast: number[] = [
    ...SHOP_IDS.map((id) => clockTotal(next.shops[id].lastSettled || clock)),
    clockTotal(next.arena.lastSettled || clock),
  ];
  let from = Math.min(...allLast);
  if (target <= from) return { state: next, changed, periods: 0 };
  if (target - from > TOWN_LIFE_CAPS.settlePeriodsMax) from = target - TOWN_LIFE_CAPS.settlePeriodsMax;

  let periods = 0;
  for (let t = from + 1; t <= target; t += 1) {
    const day = Math.floor(t / PERIODS_PER_DAY) + 1;
    const period = t % PERIODS_PER_DAY;
    const cursorClock: LifeClock = { day, period };
    periods += 1;
    changed = true;

    // ── 铺子 ──
    const shops = { ...next.shops };
    for (const def of SHOPS) {
      const cur = shops[def.id];
      const rep = cur.reputation;
      const bustleTarget = clamp100(def.baseBustle + (rep - def.baseRep) * 0.5);
      const bustle = clamp100(cur.bustle * 0.72 + bustleTarget * 0.28);
      const income = Math.max(0, Math.round(def.income * wi * (PERIOD_FACTOR[period] ?? 0.65) * (0.5 + bustle / 100) * (0.7 + rep / 200)));
      let l = { ...cur, bustle, lastSettled: cursorClock, updatedAt: nowTs };
      if (income > 0) {
        l = {
          ...l,
          ledger: addLedger(l.ledger, { at: nowTs, round, kind: "income", amount: income, note: `${def.name} · ${periodLabel(period)}市进账` }),
        };
      }
      const mood = bustle >= 65 ? "客人挤得转不开身" : bustle >= 40 ? "三三两两有人在柜前站着" : "冷冷清清守着一柜货";
      l = {
        ...l,
        events: addEvent(l.events, { at: nowTs, round, kind: "tick", text: `${formatCalendarClock({ day, period })} · ${def.name}${mood}，柜上进账 ${income}。` }),
      };
      shops[def.id] = l;
    }
    next = { ...next, shops, updatedAt: nowTs };

    // ── 斗兽场 ──
    let arena = { ...next.arena, lastSettled: cursorClock, updatedAt: nowTs };
    if (period === 0) {
      const fresh = buildCardsForDay(arena.circuit, day);
      arena = { ...arena, cards: fresh.slice(-TOWN_LIFE_CAPS.cards) };
      if (fresh.length) {
        arena = {
          ...arena,
          events: addEvent(arena.events, {
            at: nowTs,
            round,
            kind: "tick",
            text: `${formatCalendarDay(day)}赛程贴上榜墙：${fresh.map((c) => `${periodLabel(c.period)} ${c.left} 对 ${c.right}`).join("；")}。`,
          }),
        };
      }
    }
    const due = arena.cards.filter((c) => c.day === day && c.period === period && !c.winner);
    if (due.length) {
      let circuit = arena.circuit;
      let cards = arena.cards;
      let events = arena.events;
      let ledger = arena.ledger;
      for (const card of due) {
        const winner = resolveCard(card);
        circuit = applyCardResult(circuit, card, winner);
        cards = cards.map((c) => (c.id === card.id ? { ...c, winner, note: `${c.note || ""} · ${winner} 胜` } : c));
        events = addEvent(events, {
          at: nowTs,
          round,
          kind: "tick",
          text: `${formatCalendarClock({ day, period })} · ${card.left} 对 ${card.right}：${winner} 收下这一场，彩头 ${card.stake} 归台下押对的人。`,
        });
        if (period >= 2) {
          const cut = Math.max(2, Math.round(card.stake * 0.1 * wi));
          ledger = addLedger(ledger, { at: nowTs, round, kind: "income", amount: cut, note: `斗兽场抽水 · ${card.left} 对 ${card.right}` });
        }
      }
      arena = { ...arena, circuit, cards, events, ledger };
    }
    const heatTarget = period === 3 ? 46 : period === 4 ? 42 : period === 5 ? 34 : period === 2 ? 32 : period === 1 ? 24 : 16;
    arena = { ...arena, heat: clamp100(arena.heat * 0.8 + heatTarget * 0.2) };
    next = { ...next, arena, updatedAt: nowTs };

    // ── 晨：街面上自己长出来的开场线索（别的 NPC 的线） ──
    if (period === 0) {
      for (const def of SHOPS) next = spawnStreetPlot(next, def.id, day, round, nowTs);
      next = spawnStreetPlot(next, "arena", day, round, nowTs);
    }
  }
  return { state: next, changed, periods };
}

// ============================================================================
// 十一、提示词板（给主叙事读）与摘要
// ============================================================================

export function openPlotsOf(state: TownLifeState, building: LifeBuildingId): LifePlot[] {
  const life = building === "arena" ? state.arena : state.shops[building];
  return openPlots(life);
}

function plotBoardLines(plot: LifePlot): string[] {
  const asks = plot.fuzzy.length
    ? plot.fuzzy.map((f) => `${f.name}只记得：「${f.knows}」`).join("；")
    : `${plot.related.join("、")}都说不上来。`;
  const out = [
    `  - 「${plot.title}」（${plot.giver}起的头）**开场**：${plot.opening}`,
    `    可去问：${plot.related.join("、") || "说不上谁能问"} —— ${asks}`,
  ];
  if (plot.hook) out.push(`    引子：${plot.hook}`);
  if (plot.deep) out.push(`    上帝视角·深层缘由（别一口说破，让它在推演里慢慢浮出来）：${plot.deep}`);
  return out;
}

/**
 * 百业志提示词板：只写「你真做过 / 真踩过」的地方（打过工、手上有开场线索），没去过的一字不写；
 * 空板返回空串。线索只给开场 + 相关人的模糊记忆 + 上帝视角的深层缘由 + 闹事规矩——
 * 后头怎么发展、谁在撒谎、问到什么，全交给主推演的 LLM 自己长。
 */
export function buildTownLifeBoard(raw: unknown, opts: { who?: string; maxPlots?: number } = {}): string {
  const state = normalizeTownLifeState(raw);
  if (!state) return "";
  const maxPlots = Math.max(1, Math.min(8, Math.round(Number(opts.maxPlots) || 3)));
  const lines: string[] = [];

  const touchedShops = SHOP_IDS.filter((id) => {
    const s = state.shops[id];
    return s.jobsDone > 0 || s.plots.length > 0 || !!s.bannedUntil;
  });
  const arenaTouched = state.arena.jobsDone > 0 || state.arena.plots.length > 0 || !!state.arena.bannedUntil;
  if (!touchedShops.length && !arenaTouched) return "";

  lines.push("## 市井生涯（百业志 · 铺面与斗兽场——正文必须认得，别写成没这回事）");

  for (const id of touchedShops) {
    const def = shopDef(id);
    const s = state.shops[id];
    if (s.jobsDone > 0) {
      const lastLedger = [...s.ledger].reverse().find((l) => l.kind === "wage");
      lines.push(
        `- 打工：你在${def.name}做过 ${s.jobsDone} 班活${lastLedger ? `，最近一班工钱 ${lastLedger.amount} 灵石（${lastLedger.note}）` : ""}。`,
      );
    }
    if (s.bannedUntil) {
      lines.push(
        `- 闹过事：你在${def.name}大闹了一场，被${def.keeper}当场轰出门、口碑掉了；冷脸期到${formatCalendarClock({ day: s.bannedUntil.day, period: s.bannedUntil.period })}，那之前再上门也进不去门。`,
      );
    }
    const acts = s.plots.filter((p) => p.status === "open").slice(0, maxPlots);
    if (acts.length) {
      lines.push(`- ${def.name}的开场线索（${def.keeper}的铺子；只给了开场，后头怎么走由叙事自己接，没有写好的剧本）：`);
      for (const p of acts) lines.push(...plotBoardLines(p));
    }
  }

  if (arenaTouched) {
    const a = state.arena;
    const parts: string[] = [`热度 ${a.heat}`];
    if (a.jobsDone > 0) parts.push(`你在这儿做过 ${a.jobsDone} 班活`);
    lines.push(`- 斗兽场：${parts.join("；")}。`);
    if (a.bannedUntil) {
      lines.push(
        `- 闹过事：你在斗兽场大闹了一场，被${ARENA_DEF.keeper}当场轰出门、场子热度掉了；冷脸期到${formatCalendarClock({ day: a.bannedUntil.day, period: a.bannedUntil.period })}，那之前再上门也进不去。`,
      );
    }
    for (const p of a.plots.filter((x) => x.status === "open").slice(0, maxPlots)) lines.push(...plotBoardLines(p));
  }

  lines.push(
    "规矩：在铺子/斗兽场里大闹（砸货、动手、赖账、掀摊）会被当场轰出去，铺子口碑/斗兽场热度与主角声望一起掉，冷脸期里连门都进不去。",
  );
  lines.push(
    "写法：线索只有开场、没有写好的结局；相关的人只带着一句模糊的记忆——问起来可以随口给、可以各说各的、前后对不上，每次答的都可以不一样；深层缘由按线索在推演里慢慢揭开，别在旁白里直接交代。",
  );
  return lines.join("\n");
}

/** 给界面/路由用的轻量摘要（不进提示词）。 */
export function summarizeTownLife(state: TownLifeState) {
  const shopSummary = SHOP_IDS.map((id) => {
    const def = shopDef(id);
    const s = state.shops[id];
    return {
      id,
      name: def.name,
      entered: s.entered,
      zone: s.zone,
      reputation: s.reputation,
      bustle: s.bustle,
      jobsDone: s.jobsDone,
      openPlots: s.plots.filter((p) => p.status === "open").length,
    };
  });
  return {
    shops: shopSummary,
    arena: {
      entered: state.arena.entered,
      zone: state.arena.zone,
      heat: state.arena.heat,
      jobsDone: state.arena.jobsDone,
      openPlots: state.arena.plots.filter((p) => p.status === "open").length,
      openCards: state.arena.cards.filter((c) => !c.winner).length,
    },
  };
}
