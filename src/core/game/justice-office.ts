/**
 * justice-office.ts —— 巡守卫所「职位与升迁表」纯函数层（非玩家进行）
 *
 * 规则口径（斯瑞 2026-12-28 明确）：
 *  1. 主审法官与堂上高职位代表全是真角色卡（落在 saga.characterSheets 里，带完整背景与履历）；
 *  2. 真实求职、从小做起：每条仕途链分 3 阶（R1 小吏 → R2 执事 → R3 堂上高席），
 *     空缺优先由同链下一阶在世真人逐级升上来（腾出的小位继续向下连锁补齐）；
 *     最底层小吏缺人时，从「投募求职簿」里挑真实求职者入职，不在城里乱拉无关路人；
 *  3. 若上下无人可升、求职簿也没人：才「按需生成」一个背景出身与性情倾向类似该职位（或类似前任）的新角色卡
 *     顶替进来——平时绝不滥造人，卡片里写清来历与顶替渊源；
 *  4. 升迁与任免全部自动结算，玩家只能查看，不能手动任免。
 */

export type OfficeLeaning = "strict" | "lenient" | "greedy" | "evidence";

export const LEANING_LABEL: Record<OfficeLeaning, { label: string; note: string }> = {
  strict: { label: "铁面重典", note: "主审从严：从轻门槛 +2，罪成罚金上浮 15%，从轻发落按七成计。" },
  lenient: { label: "宽仁惜民", note: "主审从宽：从轻门槛 -2，从轻发落刑期罚金减半，罚金九折。" },
  greedy: { label: "贪墨敛财", note: "主审爱财：罚金上浮 25%，但上下打点（反证打点）在堂上更有效。" },
  evidence: { label: "据证慎刑", note: "主审重实证：若控方只有人证没有物证书证，证据分量折减 1。" },
};

export type ChainId = "penal" | "patrol" | "secretary" | "bureau" | "forensic" | "gentry";
export type OfficeRank = 1 | 2 | 3;

export interface ChainDef {
  id: ChainId;
  name: string;
  motto: string;
  color: string;
}

export const OFFICE_CHAINS: ChainDef[] = [
  { id: "penal", name: "刑名正堂线", motto: "誊状小吏熬成主簿，方能登堂问案", color: "#d98b4e" },
  { id: "patrol", name: "武备缉捕线", motto: "从巡夜弓手一步步拿贼挣功到镇抚使", color: "#c95b4f" },
  { id: "secretary", name: "刑名幕府线", motto: "替人抄卷十年，不如通晓律例一纸谳词", color: "#9ab87c" },
  { id: "bureau", name: "案牍通判线", motto: "算盘与官文书堆里熬出的副堂佐审", color: "#7ea7b8" },
  { id: "forensic", name: "勘验仵作线", motto: "从洗骨学徒做起，凭手中尸骨真相说话", color: "#a89fd0" },
  { id: "gentry", name: "乡里公推线", motto: "保正到约正，乡党推出来的地方长老", color: "#c9a96a" },
];

export interface OfficePostDef {
  id: string;
  chain: ChainId;
  rank: OfficeRank;
  title: string;
  rankLabel: string;
  duty: string;
  location: string;
  /** 该职位的典型出身门路（按需生成新角色时参照这个「意思」来） */
  genOrigin: string;
  /** 该职位日常操心的事（角色卡 pursuit） */
  pursuit: string;
}

export const OFFICE_POSTS: OfficePostDef[] = [
  // 刑名正堂线 → 主审推官
  { id: "penal_clerk", chain: "penal", rank: 1, title: "刑房贴书", rankLabel: "未入流 · 衙役书差", duty: "誊写诉状口供、装订薄册", location: "巡守卫所·刑房", genOrigin: "家贫辍学、略识文墨，投在刑房替老书吏誊抄状纸糊口的寒门子弟", pursuit: "把刑房积压的三尺厚状纸誊清，别出半个错字" },
  { id: "penal_registrar", chain: "penal", rank: 2, title: "经历主簿", rankLabel: "正九品 · 刑名佐官", duty: "掌管卫所案卷簿册、画押验印", location: "巡守卫所·签押房", genOrigin: "做过多年刑房书吏、熟悉本朝律例条文与案卷格式的地方老幕职", pursuit: "把每桩命盗案的卷宗证据链理成清册，免得堂上扯皮" },
  { id: "judge", chain: "penal", rank: 3, title: "主审推官", rankLabel: "正六品 · 公堂正主", duty: "高坐明镜匾下，主审断案定罪量刑", location: "巡守卫所·公堂", genOrigin: "科举正途出身、外放或迁调来执掌一方刑名的正印法官", pursuit: "审清一桩积年无头公案，落一个铁案如山的名声" },

  // 武备缉捕线 → 卫所镇抚使
  { id: "patrol_runner", chain: "patrol", rank: 1, title: "巡夜弓手", rankLabel: "未入流 · 夜巡差役", duty: "街巷巡更、守巷把风、缉拿现行", location: "巡守卫所·值房", genOrigin: "土生土长的城中壮丁或猎户出身，熟悉街巷暗道，应募来挣一份守夜的口粮", pursuit: "盯紧夜路上生面孔，争取拿一桩真贼好转正" },
  { id: "patrol_captain", chain: "patrol", rank: 2, title: "巡捕都头", rankLabel: "正九品 · 巡捕统领", duty: "统带捕快班役、签发海捕文书", location: "巡守卫所·值房", genOrigin: "在行伍或镖局滚打过、后因缉盗立功从弓手差役里拔擢上来的干练捕头", pursuit: "拿住外城流窜的一伙踩盘贼，在镇抚使面前挣脸" },
  { id: "commander", chain: "patrol", rank: 3, title: "卫所镇抚使", rankLabel: "正五品 · 卫所武职最高", duty: "总理巡夜缉捕兵马、收押防逃与生死追捕", location: "巡守卫所·镇抚厅", genOrigin: "军户武举或行伍出身、带伤升迁调任卫所的一城最高缉捕长官", pursuit: "整肃卫所军纪，把逃盗与私盐贩子一网打尽" },

  // 刑名幕府线 → 刑名幕友
  { id: "sec_scribe", chain: "secretary", rank: 1, title: "签押书手", rankLabel: "未入流 · 幕房抄手", duty: "替师爷抄清稿本、核对条文页码", location: "巡守卫所·幕僚房", genOrigin: "屡试不第的穷童生，写得一手好馆阁体，来卫所求一份管饭抄书的清闲差", pursuit: "偷师学透《律例笺释》，早日脱去抄手的粗差" },
  { id: "sec_copyist", chain: "secretary", rank: 2, title: "掌案书办", rankLabel: "从九品 · 幕房执事", duty: "拟批词草稿、核卷宗引用法条", location: "巡守卫所·幕僚房", genOrigin: "替人写过状纸、钻研过数年刑名钱谷之学、能独立拟批牍的文案熟手", pursuit: "练成一手连主官也挑不出错的谳牍判语" },
  { id: "advisor", chain: "secretary", rank: 3, title: "刑名幕友", rankLabel: "从五品俸 · 刑名总幕", duty: "坐馆刑名总幕，断狱参谋与拟状辩词之师", location: "巡守卫所·西花厅", genOrigin: "游历数省刑名幕府、靠真学问吃饭、备受地方官礼聘的绍兴或常州刑名师爷", pursuit: "把自己斟酌多年的《断狱百例》注疏写完全" },

  // 案牍通判线 → 卫所通判
  { id: "bur_clerk", chain: "bureau", rank: 1, title: "户房书手", rankLabel: "未入流 · 钱粮书差", duty: "核算罚金入库、登记保释簿册", location: "巡守卫所·库房", genOrigin: "商铺账房学徒出身，算盘精熟却不懂人情世故，来卫所寻一份稳当饭吃", pursuit: "把罚金与赏格账目算得毫厘不差" },
  { id: "bur_keeper", chain: "bureau", rank: 2, title: "档房典吏", rankLabel: "正九品 · 司吏首领", duty: "核查处犯前科、掌管通缉画影文书", location: "巡守卫所·架阁库", genOrigin: "在架阁库管了半辈子户籍黄册、对各坊人丁户籍烂熟于心的资深典吏", pursuit: "重编一册按街坊分门的奸宄前科图册" },
  { id: "vice_judge", chain: "bureau", rank: 3, title: "卫所通判", rankLabel: "从五品 · 副堂佐审", duty: "佐理堂审、复核刑名与死刑案卷", location: "巡守卫所·通判厅", genOrigin: "地方佐贰官科班或幕僚出身，精核吏治与钱粮刑名，擢升为副堂复核长官", pursuit: "核查下属有无收贿枉法，把复核关把牢" },

  // 勘验仵作线 → 仵作首领
  { id: "for_apprentice", chain: "forensic", rank: 1, title: "仵作学徒", rankLabel: "未入流 · 洗骨杂役", duty: "抬尸净板、研末合药、笔录伤处尺寸", location: "巡守卫所·殓房", genOrigin: "穷人家的孩子、胆大心细不怕晦气，被老仵作收为学徒混口饭吃", pursuit: "背熟《洗冤集录》里的验伤口诀，早日出师" },
  { id: "for_coroner", chain: "forensic", rank: 2, title: "在册仵作", rankLabel: "未入流从优 · 勘验差役", duty: "临场验尸验伤、开具验尸格目", location: "巡守卫所·殓房", genOrigin: "跟着老仵作看过上百具尸身、手稳心细、能从骨缝里看出死因的科班仵作", pursuit: "勘破一具看似自缢实为勒杀的疑难尸身" },
  { id: "coroner", chain: "forensic", rank: 3, title: "仵作首领", rankLabel: "正九品赏职 · 刑技首领", duty: "总领勘验诸事，堂上一句验词定物证真假", location: "巡守卫所·公堂", genOrigin: "三十载与尸骨打交道、验过无数奇案、被官府特聘总领一卫勘验的资深老仵作", pursuit: "把手里的验尸秘录整理成册传给后人" },

  // 乡里公推线 → 乡绅议事长老
  { id: "gen_baozheng", chain: "gentry", rank: 1, title: "乡里保正", rankLabel: "无品乡役 · 基层保甲", duty: "编查保甲门牌、调解邻里口角", location: "城南坊巷", genOrigin: "在坊巷里有田产人缘、肯替街坊跑腿说句公道话的本地殷实户主", pursuit: "替街坊讨回被恶霸强占的三分菜地" },
  { id: "gen_yuezheng", chain: "gentry", rank: 2, title: "坊厢约正", rankLabel: "从九品乡职 · 一厢之长", duty: "执掌乡约、举荐本地贤能与听讼公议", location: "巡守卫所·议事厅", genOrigin: "经营多年铺面商号或读书明理、被各坊保正共同推为厢约正人的一方乡望", pursuit: "凑齐乡里义仓的赈粮，防冬天冻死人" },
  { id: "gentry", chain: "gentry", rank: 3, title: "乡绅议事长老", rankLabel: "乡议正席 · 地方士绅代表", duty: "代表城里士绅商会听讼观审、作保具结", location: "巡守卫所·议事厅", genOrigin: "致仕还乡的老官绅或累世书香大族族长，名望极重、能与官府平起平坐说话的地方领袖", pursuit: "保全城里的营商安稳，不叫苛捐杂税拖垮商户" },
];

export const POST_BY_ID: Record<string, OfficePostDef> = Object.fromEntries(OFFICE_POSTS.map((p) => [p.id, p]));
export const CHAIN_BY_ID: Record<ChainId, ChainDef> = Object.fromEntries(OFFICE_CHAINS.map((c) => [c.id, c])) as Record<ChainId, ChainDef>;

/** 堂上六位高职位代表（各链第 3 阶） */
export const HIGH_POST_IDS: string[] = ["judge", "commander", "advisor", "vice_judge", "coroner", "gentry"];

export function chainPosts(chainId: string, includeRanks?: OfficeRank[]): OfficePostDef[] {
  return OFFICE_POSTS.filter((p) => p.chain === chainId && (!includeRanks || includeRanks.includes(p.rank)))
    .sort((a, b) => a.rank - b.rank);
}

// ─── 预写人设底稿：18 位任职者 + 6 位投帖求职者（背景全部写透、含从小做起履历） ───

export interface PersonaTemplate {
  name: string;
  gender: string;
  age: number;
  leaning: OfficeLeaning;
  portrait: string; // 头像路径（空串则用姓氏官印章）
  appearance: string;
  personality: string;
  speech: string;
  background: string;
  core: { want: string; fear: string; toward: string };
  mood: string;
  initPost?: string;      // 初始任职职位 id（18 位）
  initApplicant?: string; // 初始求职者志向链 chainId（6 位）
}

export const PERSONA_TEMPLATES: PersonaTemplate[] = [
  // ===== 刑名正堂线 =====
  {
    name: "裴肃", gender: "男", age: 52, leaning: "strict", portrait: "/portraits/ancient/justice-judge.webp",
    appearance: "五十开外的推官，乌纱展脚帽压得极正，绯色獬豸补子官袍不见一道褶皱；方脸铁青，法令纹像刀刻的，看人像看卷宗。",
    personality: "寡言少笑，最恨当堂翻供与取巧狡辩；断案只看证据链闭合不闭合，谁来求情都只回一句「去堂上说」。",
    speech: "语速极慢，字字砸地；惯用反问，「你说他没去，三更的梆子替他作证么？」",
    background: "原是穷乡落第秀才，二十岁进县衙刑房当贴书抄状纸，寒来暑往抄了九年才升书吏；后因核出一桩富豪买通仵作改验伤的命案，被上官破格荐举入仕，做过主簿、知县，辗转两府才迁来这座卫所主审。他从最底层抄卷里爬上来，太知道案卷里哪一个字能杀人。",
    core: { want: "在致仕前把本卫积年的悬案清出一半", fear: "自己亲手签下的一纸判词里藏着冤魂", toward: "不信眼泪与哀求，只信对得上号的人证物证" },
    mood: "正襟危坐", initPost: "judge",
  },
  {
    name: "谢玄度", gender: "男", age: 44, leaning: "evidence", portrait: "/portraits/ancient/spare-taoist.webp",
    appearance: "四旬清瘦文吏，三缕长须梳得齐整，深竹青直裰外罩玄色比甲，袖口常沾一点朱砂印泥；随身带一册边角翻烂的《律例汇纂》。",
    personality: "谨慎细密，不轻易下断语；但一旦发现证人证词前后矛盾，会毫不留情当场追问到底。",
    speech: "引律例条文张口就来，说话爱留半句：「依《斗讼律》这一条看……只怕还要再验一验。」",
    background: "秀才出身却时运不济，连考三回乡试皆榜上无名，心灰意冷投了刑房当贴书；他比别人多一股钻劲，把刑房十年旧档全翻烂了两遍，硬是从贴书熬成主簿。如今虽未到推官正位，全城都知道论核卷宗没人及得上他。",
    core: { want: "凭真本事在五十岁前补授正印官", fear: "被人情请托逼着签下违心的画押", toward: "看重肯讲实证的人，厌恶空口攀诬" },
    mood: "翻阅卷宗", initPost: "penal_registrar",
  },
  {
    name: "杜兰舟", gender: "女", age: 23, leaning: "evidence", portrait: "",
    appearance: "二十出头的年轻女书手，青布襦裙外罩一件洗得发白的短褙子，发髻用一根磨亮的竹簪挽起，指节有薄茧与墨痕。",
    personality: "安静、记性奇好，对数字和时辰格外敏感；平时不敢大声说话，问起案卷细节却记得一清二楚。",
    speech: "声音不大，条理极清：「回老爷，那页状纸是初三补抄的，墨比原稿深，纸角也有重浆印。」",
    background: "城中书铺账房的女儿，家道中落后父亲病故，铺子被族人收走；她从小在柜台后帮着记流水，识得字也练得一手快字。三个月前托母亲在卫所值房递了保结，考较誊抄拿了头名，做了刑房贴书——这是她平生第一份正经差事，她从最低的小字辈做起，不敢有半分差池。",
    core: { want: "攒够三年俸钱把家里赎回的小院修葺好", fear: "抄错关键证供害案子判歪被革差", toward: "对肯教她律例的前辈格外敬重" },
    mood: "低头誊写", initPost: "penal_clerk",
  },

  // ===== 武备缉捕线 =====
  {
    name: "贺兰铮", gender: "男", age: 41, leaning: "strict", portrait: "/portraits/ancient/spare-general.webp",
    appearance: "四旬行伍汉子，肩背宽厚，左眉骨一道旧刀疤斜入鬓角，常穿暗红扎甲或劲装号衣，腰间挎一柄铁鞘厚背刀，往那儿一站便像半截铁塔。",
    personality: "雷厉风行，赏罚分明；对下属护短，对逃犯狠辣；最看不惯公文扯皮误了拿人的时机。",
    speech: "声如洪钟，短句砸人：「人在哪儿？几时没的？点齐弓手，跟我走！」",
    background: "北地军户出身，十六岁充入行伍守边，身上有七处箭创刀伤；边关裁军后回乡，从卫所最底层的巡夜弓手干起，雪夜里带人追贼三十里夺回被劫官银，一步一步做到巡捕都头。三个月前前任镇抚使调任离城，他凭一身军功与满城捕快的拥戴接掌了镇抚厅。",
    core: { want: "让本卫治下夜里敢让娃娃出门耍", fear: "手下弟兄为保他乌纱去顶罪送死", toward: "敬有种的真汉子，不信油嘴滑舌的说客" },
    mood: "擦拭刀柄", initPost: "commander",
  },
  {
    name: "段铁锋", gender: "男", age: 33, leaning: "strict", portrait: "/portraits/ancient/spare-cold-swordsman.webp",
    appearance: "三十出头的冷面捕头，皂色劲装束袖，护腕磨得发亮，脸颊瘦削颧骨高，眼神像淬了冰，走路没有一丝多余声响。",
    personality: "冷酷干练，查案极有耐性；信奉贼人不会因为你不抓他而自己学好，对惯偷绝不手软。",
    speech: "声音低冷，话极少：「说真话，省一顿板子。」",
    background: "原是走镖趟子手，镖局遭黑道灭门那夜他外出探路捡回一命，此后立誓专拿黑道凶徒。入卫所当巡夜弓手，七年里摔断过一根肋骨、挨过一刀背刺，攒下战功与伤疤爬到巡捕都头；他认人极准，城里过半惯犯都栽在他手里过。",
    core: { want: "亲手拿住当年屠灭镖局的幕后龙头", fear: "因自己托大让手下年轻差役送命", toward: "看你是不是敢跟他一起追进死胡同的人" },
    mood: "巡街查哨", initPost: "patrol_captain",
  },
  {
    name: "石蛋儿", gender: "男", age: 19, leaning: "lenient", portrait: "/portraits/ancient/spare-young-swordsman.webp",
    appearance: "十九岁的壮实后生，圆脸浓眉，皮肤晒得黝黑，新领的红黑号衣肩膀略紧，腰牌还擦得锃亮，走起路来噔噔响。",
    personality: "实诚热血，有点愣头青；路见不平就想管，心肠软，见老人乞丐会把干粮掰一半。",
    speech: "一口地道的本地腔，直来直去：「头儿说不能放，可那老汉冻得直哆嗦……」",
    background: "城外佃户家的二小子，家里四亩薄田交不起租，去年秋收后进城投奔在米行做工的表舅；听说卫所招巡夜弓手管两顿饱饭、月钱还能捎回家，便在乡约保正的名帖担保下应募当了差。他进卫所才半年，规矩刚背全，一门心思盼着多拿两个小偷早些升成正式捕快。",
    core: { want: "转正拿足饷银，把娘从乡下接来治病", fear: "巡夜睡岗被都头打板子革回家", toward: "谁肯教他真本事，他就把谁当恩人" },
    mood: "持棍守巷", initPost: "patrol_runner",
  },

  // ===== 刑名幕府线 =====
  {
    name: "闻人策", gender: "男", age: 46, leaning: "greedy", portrait: "/portraits/ancient/justice-advisor.webp",
    appearance: "四十多岁的师爷，头戴青灰六合方巾，身穿深竹青长衫配玄色比甲，三缕山羊胡修得细长，一手总捏着折扇或蓝布律例册。",
    personality: "世故通透，眼光毒辣，在律例缝里找活路的本事一流；极重身价与礼数，酬金给足才肯尽心。",
    speech: "慢条斯理带着点吴侬软语尾音，笑里藏锋：「这话嘛，换个说法，就通律了。」",
    background: "绍兴水乡人，家里三代做幕。他年轻时跟父亲学过账房，嫌算盘声吵，改学刑名，从邻县一个小衙门的签押书手做起，帮人抄卷改状整整六年才出师坐馆；三十年里伺候过七任知县、两任巡道，什么样的冤案巧案都见过，如今受聘来做卫所刑名总幕。",
    core: { want: "攒下三千两养老银回乡置一片桑园", fear: "替贪赃主官拟状反被御史揪出来连坐", toward: "讲究买卖两清，但对懂规矩又肯出价的客人格外爽快" },
    mood: "摇扇斟酌", initPost: "advisor",
  },
  {
    name: "顾文秉", gender: "男", age: 36, leaning: "evidence", portrait: "",
    appearance: "三十多岁的书办，白净面皮，戴旧方巾，深灰长袍洗得干净，手边常备一方小砚和一支紫毫笔，写起字来腕力极稳。",
    personality: "稳重勤勉，心细如发；不善逢迎拍马，只会在文案上下功夫。",
    speech: "措辞书面化，惯用「依例」「查照」「属实」；私下跟同僚说话才松快些。",
    background: "城中塾师的儿子，从小读律法条文当功课做，二十岁中过一回秀才后便断了科举念头，投到卫所签押房做书手。九年里从誊抄做起，替闻人策打理过三百多本案卷的批词草稿，如今是掌案书办；他最大的心愿是将来能入刑部做个司务。",
    core: { want: "考满铨叙一个正经从九品职衔", fear: "旧档里埋着的假口供哪天炸到自己头上", toward: "喜欢干净明白的卷宗，讨厌涂改不清的烂摊子" },
    mood: "核校字句", initPost: "sec_copyist",
  },
  {
    name: "周砚秋", gender: "女", age: 21, leaning: "lenient", portrait: "",
    appearance: "二十一岁的年轻姑娘，梳简单的双环髻，戴一支素银小簪，灰蓝布衫浆洗得笔挺，怀里总抱着一摞蓝布函套。",
    personality: "聪慧要强，嘴勤腿快；有心机但不坏，懂得在师爷们之间察言观色。",
    speech: "清脆利落，回话带三分笑：「先生要的页子我夹好签了，您翻这儿就成。」",
    background: "城南落第老童生的独女，父亲生前攒下一箱律例书，她从小当闲书看，字也认得全。父亲病逝后家里无米下锅，她把书卖了半箱换来荐书，一个月前刚考进卫所幕府当签押书手；每天给先生磨墨铺纸之余，总把批语草稿偷偷抄一份回去琢磨。",
    core: { want: "有朝一日能像男先生那样自己拟词断案", fear: "被人看轻是个只会端茶研墨的女娃", toward: "谁肯点拨她真学问，她就把谁的稿子伺候得最妥帖" },
    mood: "磨墨理卷", initPost: "sec_scribe",
  },

  // ===== 案牍通判线 =====
  {
    name: "陆秉文", gender: "男", age: 49, leaning: "evidence", portrait: "",
    appearance: "年近半百的清癯官员，方巾平展，浅绯色暗花官袍腰间悬着一枚双鱼玉佩；眉心微蹙，像总在盘算一笔难算的账。",
    personality: "精于核算与制度，护规矩胜过讲情面；对账目造假零容忍，对下属苛严却对百姓惜力。",
    speech: "语气平和却滴水不漏：「数目上差了一文，理法上就偏了一尺，还是再算一回的好。」",
    background: "国子监监生出身，二十余年浮沉州县佐贰，做过仓大使、主簿、县丞；从户房书手的小衙门杂务管起，理过三次荒年赈粮账。两年前因前任通判卷入私盐案去职，上官将他这个口碑最稳的老档房擢补卫所通判，专司副审与复核。",
    core: { want: "离任考功时能落得一个「清慎勤」的考语", fear: "审理积压超出三月考成期限被参一本", toward: "佩服账目清爽的人，警惕递话请托的关系网" },
    mood: "勾核簿册", initPost: "vice_judge",
  },
  {
    name: "牛怀山", gender: "男", age: 47, leaning: "strict", portrait: "",
    appearance: "四旬开外的壮实典吏，微微发福，穿深蓝布袍外罩皮坎肩，手里爱捧个紫砂小茶壶，眼睛半眯着看人。",
    personality: "老油条但不贪大事，消息灵通；对前科犯人的底细如数家珍，心里自有一本账。",
    speech: "慢吞吞的，爱咂嘴：「这人呐，三年前在城南偷过驴，我册子上记着呢。」",
    background: "生在县城典吏世家，祖父就是管户籍黄册的老吏；他十六岁顶父亲缺进档房做杂役，抄了十几年门牌册，城里哪条胡同出过哪些闲人，闭着眼都能数出来。靠着熟悉户籍保甲一路做到档房典吏，没大志，只求守好这一库文书安稳养老。",
    core: { want: "把手底下几个毛躁年轻人教明白规矩", fear: "库里的前科黄册着火被水泡", toward: "只跟办事按册子来的人打交道" },
    mood: "咂茶翻册", initPost: "bur_keeper",
  },
  {
    name: "童算盘", gender: "男", age: 20, leaning: "greedy", portrait: "",
    appearance: "二十岁精瘦小伙，眉眼活络，青灰短打外罩布衫，袖口高高挽起，手指拨算盘快得像飞，指甲修得极短。",
    personality: "精明抠门，爱占小便宜但大账绝不错；嘴甜会来事，见谁都喊哥。",
    speech: "噼里啪啦连珠炮：「交罚金这边签押，保释那边画押，铜板推过来我给您数清楚！」",
    background: "码头米铺账房学徒出身，从小跟着掌柜收碎银子，练出两手一摸辨成色的本事；米铺东家破产跑路后，他拿着算盘来卫所库房门上应聘书手，管事见他心算快当场留用。进卫所刚满一年，天天跟罚金库银打交道，一心想熬到典吏位子。",
    core: { want: "攒本钱在集市口盘下两间铺面自己当东家", fear: "经手的银钱少了找不着主儿要赔", toward: "对阔绰交罚金的主儿笑脸多三分" },
    mood: "拨珠核账", initPost: "bur_clerk",
  },

  // ===== 勘验仵作线 =====
  {
    name: "秦九针", gender: "男", age: 61, leaning: "evidence", portrait: "/portraits/ancient/spare-old-doctor.webp",
    appearance: "花甲老仵作，头发花白挽个紧髻，灰布围裙罩着旧褐袍，双手瘦骨嶙峋指甲极干净，眼窝深陷却目光炯炯。",
    personality: "沉郁冷静，信奉死人不会撒谎；不善言辞，验到疑点会执拗地反复查验，哪怕顶撞上官。",
    speech: "嗓音沙哑低沉，像在自言自语：「喉骨没断，却青了舌尖……这不是吊死的，再验。」",
    background: "祖上三代仵作，十二岁跟着爹进义庄抬席子洗骨，手还没够着桌面高就闻惯了尸臭；三十岁那年遇特大命案，一府仵作都验不出死因，他从死者指甲缝里的半粒朱砂看出端倪翻了铁案，从此名声传开。六年前被卫所重金聘来当仵作首领，如今城里所有命案验格目都要经他的手。",
    core: { want: "趁眼还花把半生验尸异闻写成一册手书", fear: "临死前有一桩冤案因为他没细验而定了罪", toward: "只看死人的证据，不看活人的官衔" },
    mood: "净手研墨", initPost: "coroner",
  },
  {
    name: "何青白", gender: "男", age: 34, leaning: "evidence", portrait: "",
    appearance: "三十多岁的仵作，身量高挑单薄，一身浆洗发硬的灰青布衣，手指修长干净，腰间挂着鹿皮囊与银簪验针。",
    personality: "细致、内向、温和，不怕脏累；面对怨家哭诉时总不知如何安慰，只会把验伤单写得更明白。",
    speech: "平声静气，报尺寸伤情极精确：「左肋下三寸见青紫指痕四处，宽寸半。」",
    background: "乡下赤脚郎中的儿子，会一点草药针理，因考不起正牌医学堂，十五岁进义庄跟秦九针学艺。头一年天天给师傅打下手洗板子，吐了无数次，硬是咬牙熬下来成了在册仵作；他验伤最肯花功夫，从不为了早点交差而草率落笔。",
    core: { want: "得到师傅一句「出师了」的真认可", fear: "遇到膏粱权贵逼他改验尸格目", toward: "对认真听他讲完验伤经过的人有好感" },
    mood: "比对伤痕", initPost: "for_coroner",
  },
  {
    name: "小石头", gender: "男", age: 17, leaning: "lenient", portrait: "",
    appearance: "十七岁的瘦小少年，脸蛋还有未脱的稚气，头发拿布条随意扎在脑后，短打裤脚卷到小腿，袖口总卷着水洗的痕迹。",
    personality: "手脚麻利、胆子比同龄人大，心里其实怕鬼怕黑，但嘴上不肯承认。",
    speech: "带点怯生生的童音，急了就结巴：「师……师傅，净水烧开了，板子也刷好了！」",
    background: "城西药铺杂役的儿子，家里六个兄弟姊妹吃不饱饭；他十三岁经街坊保正作保，拜进秦九针门下做仵作学徒，包吃住、三年出师后另给工钱。如今学徒满三年刚要转正，白天洗板研药，晚上点着油灯背《洗冤录》。",
    core: { want: "早一天转正拿月钱，给家里弟弟交束脩读书", fear: "第一次独立验尸时当场吓软了腿", toward: "敬秦师傅，怕师傅的冷脸又盼着师傅多教两招" },
    mood: "烧水刷板", initPost: "for_apprentice",
  },

  // ===== 乡里公推线 =====
  {
    name: "温敬亭", gender: "男", age: 64, leaning: "lenient", portrait: "/portraits/ancient/justice-elder.webp",
    appearance: "六旬开外的富绅老员外，头戴暗金员外巾，身穿石青团花绸袍，银白长须飘拂胸前，手捻一串沉香木珠，满面红光笑意。",
    personality: "外圆内方，极重乡梓名声与和局；最擅长在公堂火药味最浓时递出一句体面的台阶，但涉及自家宗族利益绝不含糊。",
    speech: "声缓带笑，一口一个「老哥」「贤侄」：「抬头不见低头见的街坊，何必闹到见血？老朽倒有个两全的法子。」",
    background: "本城百年丝行家族出身，年轻时也考取过举人候补，做到府学教授便告老还乡；回来接管宗族义庄后，先带着子弟编保甲、平匪患，四十年来修桥铺路、办义仓施粥，被各坊公推为保正、约正，如今年逾花甲受本城商绅共推为议事长老，公堂遇涉乡情的案子常请他列席。",
    core: { want: "保温家与这座城三代安宁，商贸不断香火不熄", fear: "卷入官场党争被抄没祖业", toward: "重人情礼尚往来，也看对方背后是哪一方势力" },
    mood: "捻珠微笑", initPost: "gentry",
  },
  {
    name: "陶守义", gender: "男", age: 55, leaning: "lenient", portrait: "",
    appearance: "五十多岁的布行老掌柜，圆脸微胖，穿一身半新不旧的酱色绸衫，手戴一枚普通银扳指，笑起来眼角堆满细纹。",
    personality: "和气生财、热心肠；在街坊间威望高，最爱做和事佬，但碰上行骗害人的事也会拉下脸。",
    speech: "嗓门热络，带笑带劝：「消消气消消气，先喝口热茶，多大点事说开了就是了。」",
    background: "白手起家的小布贩，挑担走街串巷十五年才在城南开了间三开间布庄；做了二十多年街坊邻居口中的「老好人」，经他调解的债务田界纠纷没有一百也有八十。两年前老约正病故，一坊百姓联名把他推了上来。",
    core: { want: "让坊里老少都念他一句好，商路平平安安的", fear: "调解不公被人指着脊梁骨骂偏心", toward: "谁讲良心、肯退一步他就向着谁三分" },
    mood: "拱手寒暄", initPost: "gen_yuezheng",
  },
  {
    name: "林阿福", gender: "男", age: 38, leaning: "greedy", portrait: "",
    appearance: "三十多岁的壮实农户兼屠户，膀大腰圆，晒得红亮的脸膛，常穿短褐束腰带，说话中气十足。",
    personality: "直爽、护短、爱面子；认亲不认理的时候多，但对本保甲的乡亲实心实意。",
    speech: "声大如牛，满口语：「俺们保里的规矩就是这样的，外人莫插手！」",
    background: "城里东关肉案出身，家里有半亩菜地和两间瓦房，杀猪卖肉也种粮；因平日里肯为乡里跑腿、逢保甲派差从不推辞，三年前被乡亲推为乡里保正，管着本保八十户的门牌与口角是非，梦想哪天升到坊厢里去。",
    core: { want: "升任坊厢约正，让儿女也能在城里念上私塾", fear: "保里出了人命大案连坐丢了保正帽子", toward: "本乡本土的自己人好说话，外乡人先查路引" },
    mood: "走巷查牌", initPost: "gen_baozheng",
  },

  // ===== 六位初始求职者（在求职簿投帖候缺，背景写清为何从小做起） =====
  {
    name: "沈墨白", gender: "男", age: 24, leaning: "evidence", portrait: "",
    appearance: "二十四岁的清瘦书生，一件青布直裰肘部打了细补丁却洗得干净，背一只旧书箱，神色略带傲气与窘迫。",
    personality: "聪明自负、能吃苦，但在人情场上脸皮薄；一旦得到重用便肯掏死力报答。",
    speech: "先拱手施礼再开口，措辞文绉绉却极有条理，急起来会脸红。",
    background: "邻州书香小家子弟，父亲生前是小私塾先生；连考两届县试都卡在第二榜，家里盘缠耗尽。今日揣着父亲留给他的一方端砚当抵押，又咬牙赎了回来，写了名帖到卫所应募刑房书差——他认得字、读过律例，只求从小小贴书做起，不再回乡吃叔伯的冷眼。",
    core: { want: "入刑房当差，考满后挣一个官身洗刷落第之耻", fear: "名帖石沉大海，只能回乡种田", toward: "赏识他笔墨才学的人，他愿意以死相报" },
    mood: "廊下候召", initApplicant: "penal",
  },
  {
    name: "花向柳", gender: "女", age: 26, leaning: "lenient", portrait: "",
    appearance: "二十六七岁的利落女子，高挽发髻插一支木簪，窄袖短袄束长裤，腰背笔直，看人的时候目光明亮坦荡。",
    personality: "爽朗泼辣、身手灵活，嘴皮子也利索；最看不惯男人欺负妇孺。",
    speech: "声音爽快明亮，半句不绕弯：「捕快能干的我都能干，跑巷子追贼我比汉子快！」",
    background: "城南脚夫头的闺女，自小在码头跟哥哥们练拳脚，十年前家里送她去学戏学了两年，练就一身好身段与好记性；如今戏班散了，哥嫂又嫌她在家白吃饭。她听街坊说卫所招弓手，不怕苦不怕累，特意写了投募帖来求一份巡街守夜的差事，从弓手做起也情愿。",
    core: { want: "自己挣月钱养活自己，不受哥嫂白眼", fear: "被分去干粗活还拿不到全份口粮", toward: "看本事不看男女的领导最对她胃口" },
    mood: "抱臂候缺", initApplicant: "patrol",
  },
  {
    name: "范敬之", gender: "男", age: 31, leaning: "lenient", portrait: "",
    appearance: "三十一岁的方正男子，脸色微黄带点常年伏案的气色，旧蓝衫袖口卷得整齐，怀里揣着几份自己写的说帖。",
    personality: "厚道勤勉，有点书呆气，认死理但心地善良。",
    speech: "一板一眼地讲道理，偶尔引用经书句子把自己绕进去，随后尴尬地笑笑。",
    background: "外县迁来五年的寓公，替人代写书信春联糊口，供养妹妹读书；去年冬染了场风寒把积蓄花光了。听闻卫所幕府常年招签押书手，他写了三页自陈才学的说帖托人递进幕房，只盼着能从小小抄书差事做起，不用再挨冻受饿。",
    core: { want: "谋得一份有月米有炭火的长期幕差", fear: "说帖递上去连管事的面都见不着", toward: "温和待他、肯给他一口热茶的人" },
    mood: "温书等候", initApplicant: "secretary",
  },
  {
    name: "金元宝", gender: "男", age: 28, leaning: "greedy", portrait: "",
    appearance: "二十八岁的圆脸青年，眉眼带笑看着福气相，穿一件半旧绸面袍子，袖子里常备一小把瓜子或铜钱。",
    personality: "机灵滑头，算盘精得很；贪心写在外头，反倒让人放心他不敢赖大账。",
    speech: "嘴巴抹了蜜似的：「管事老爷您瞧好吧，这点数目给我一盏茶功夫准算明白！」",
    background: "赌坊跑堂出身，在赌台边看了十年押注抽头，练就一手闪电心算；因为不肯替赌坊东家暴打欠账穷人，上月被撵了出来。为了糊口想投卫所户房书手差事——他算盘打得好，觉得替官府算钱粮比替赌坊算账干净体面得多。",
    core: { want: "在官府库房里寻个铁饭碗，堂堂正正攒钱娶媳妇", fear: "前头赌坊的旧东家故意寻他晦气", toward: "给好处就勤快，不给好处也能把本分事做完" },
    mood: "掐指算账", initApplicant: "bureau",
  },
  {
    name: "柯小胆", gender: "男", age: 22, leaning: "evidence", portrait: "",
    appearance: "二十二岁的苍白青年，瘦长个子，眼睛生得极亮，穿一身洗得发灰的短衣，袖口露出细长手指。",
    personality: "名字叫小胆，其实胆大心细；安静木讷，观察力惊人，一接触尸体反而比活人镇定。",
    speech: "说话慢半拍，平平静静：「我眼神好，死人指甲里卡着什么，我一眼能看见。」",
    background: "父亲是城外义庄守夜人，母亲早逝，他在乱葬岗边长大，从小就不怕坟头磷火；后来义庄荒了，父亲病亡，他独自进城寻活路。听老仵作那边收学徒有口热饭，他揣着半块干饼来投帖，想从洗板打杂的小学徒从头学起。",
    core: { want: "拜个好师傅学门真手艺，一辈子有饭吃", fear: "被城里人嫌晦气轰出门去", toward: "不嫌他出身、肯教他本事的师傅最亲" },
    mood: "搓手静立", initApplicant: "forensic",
  },
  {
    name: "胡春嫂", gender: "女", age: 34, leaning: "lenient", portrait: "",
    appearance: "三十多岁的健朗妇人，乌发盘得一丝不苟，戴一支银挖耳簪，青布夹袄外系深蓝围裙，手脚麻利爽净。",
    personality: "热辣泼辣、极会协调，东家长西家短的理儿经她一摆就明白；为人仗义。",
    speech: "又快又脆，像炒豆子：「都是街坊邻居，谁家锅底没点黑灰？坐下说开不就完了！」",
    background: "城里开茶馆的寡妇，丈夫过世后独自撑起茶摊八年，把整条胡同三姑六婆的心事听得滚瓜烂熟；前年还帮保甲劝回过两个要投河的小媳妇。如今想进卫所外厢谋一份保甲协理的差事（从小小的保甲杂务做起），求个安稳养老的着落。",
    core: { want: "有份官府差事傍身，不再怕地痞无赖来茶摊收保护钱", fear: "寡妇抛头露面做事被人嚼舌根", toward: "讲公道、不欺负弱女子的人" },
    mood: "笑候传唤", initApplicant: "gentry",
  },
];

export const PERSONA_BY_NAME: Record<string, PersonaTemplate> = Object.fromEntries(PERSONA_TEMPLATES.map((p) => [p.name, p]));

// ─── 按需生成（当无人可升、求职簿也空时才用）的姓名与性情拼接素材 ───

const SURNAME_POOL = ["萧", "韩", "霍", "燕", "容", "卫", "祁", "骆", "樊", "孟", "柏", "蔺", "邬", "乐正", "百里", "淳于", "晁", "蔺", "佘", "夔"];
const GIVEN_MALE = ["观澜", "知白", "守拙", "镜川", "景行", "疏野", "怀瑾", "定之", "既明", "卓然", "砚山", "听松", "济川", "秉衡", "慎之", "伯衍"];
const GIVEN_FEMALE = ["令仪", "清商", "静和", "疏影", "知微", "望舒", "含章", "静姝", "明漪", "书雁", "青梧", "照雪", "令仪", "晚舟"];

/** 生成一个避开当前 sheets 重名的古风人名 */
export function freshPersonName(sheets: Record<string, any>, rand: () => number): string {
  for (let tries = 0; tries < 60; tries++) {
    const s = SURNAME_POOL[Math.floor(rand() * SURNAME_POOL.length)] || "沈";
    const list = rand() < 0.65 ? GIVEN_MALE : GIVEN_FEMALE;
    const g = list[Math.floor(rand() * list.length)] || "知白";
    const n = `${s}${g}`;
    if (!sheets[n]) return n;
  }
  return `新晋吏${Math.floor(rand() * 9000 + 1000)}`;
}

/** 按职位与性情生成「背景类似该职位门路」的新角色卡底稿 */
function buildGeneratedTemplate(
  name: string,
  post: OfficePostDef,
  leaning: OfficeLeaning,
  predecessorName: string | undefined,
  kind: "r1_hire" | "direct_replace" | "applicant",
  rand: () => number,
): Omit<PersonaTemplate, "initPost" | "initApplicant"> & { portrait: string } {
  const female = rand() < 0.3;
  const gender = female ? "女" : "男";
  const ageBase = post.rank === 3 ? 38 + Math.floor(rand() * 18) : post.rank === 2 ? 26 + Math.floor(rand() * 12) : 18 + Math.floor(rand() * 10);
  const traitSentence: Record<OfficeLeaning, string> = {
    strict: "为人刚硬认死理，最恨含糊其辞，办案只认规矩铁证，从不肯给谁留情面。",
    lenient: "心肠软和，做事留三分余地，总替走投无路的苦命人着想，遇事肯听人把隐情说完。",
    greedy: "精明现实，算盘打得很响，极看重俸银赏钱与实际好处，只要价钱到位办事极卖力。",
    evidence: "心思缜密沉静，爱翻旧档对笔迹时辰，不信空口白话，凡事都要亲眼核对凭据。",
  };
  const likeNote = predecessorName ? `脾性与做派上，隐隐有几分前任「${predecessorName}」的路数。` : "";
  const backgroundBase =
    kind === "direct_replace"
      ? `出身门路类似本职位旧任（${post.genOrigin}），此前已在邻县或地方小有历练。` + likeNote
      : kind === "applicant"
        ? `新近从外乡来到本城谋前程的人（${post.genOrigin}），走投门路便递了名帖到卫所应募求职，情愿从小处做起。`
        : `为应募补入「${post.title}」而来的新人，${post.genOrigin}。${likeNote}`;
  return {
    name,
    gender,
    age: ageBase,
    leaning,
    portrait: post.rank === 3
      ? ({ judge: "/portraits/ancient/justice-judge.webp", command: "/portraits/ancient/spare-general.webp", commander: "/portraits/ancient/spare-general.webp", advisor: "/portraits/ancient/justice-advisor.webp", gentry: "/portraits/ancient/justice-elder.webp" } as Record<string, string>)[post.id] || "/portraits/ancient/spare-taoist.webp"
      : "",
    appearance:
      gender === "女"
        ? `约莫${Math.floor(ageBase / 10) * 10}岁上下（实岁${ageBase}）的利落女子，眉目清正，一身整洁青灰或素色衣裳，腰间系着当差用的布带与木牌，举止干练。`
        : `年约${ageBase}的${gender}子，身形挺拔，面容带着风霜历练出的沉稳，常服洁净平整，腰间悬着卫所的木牌与笔墨囊。`,
    personality: traitSentence[leaning],
    speech:
      leaning === "strict" ? "语气沉硬简短，句句落在证据与条文上，不与人虚与委蛇。"
      : leaning === "lenient" ? "语气温厚耐心，惯先安抚再讲规矩，不爱把人往绝路上逼。"
      : leaning === "greedy" ? "说话圆活带笑，总把利弊得失算在人前，谈妥了条件绝不反悔。"
      : "说话不急不缓，惯引用簿册日期与细节作证，不确定的事绝不说满。",
    background: `${backgroundBase}${traitSentence[leaning]}`,
    core: {
      want: post.pursuit,
      fear: post.rank === 3 ? "坐不稳堂上的位子，出冤案被人参倒" : "办砸差事被革出卫所，断了这份养家前程",
      toward: leaning === "strict" ? "敬畏真凭实据，厌恶托关系走后门" : leaning === "greedy" ? "看重懂规矩肯孝敬的人情世故" : "看重坦诚实在、肯配合办案的人",
    },
    mood: kind === "applicant" ? "投帖候差" : "新官履新",
  };
}

// ─── 存储在 extensions.justice.career 的状态 ───

export interface CareerLogItem {
  round: number;
  kind: "appoint" | "promote" | "apply" | "hire" | "generate" | "fallen";
  postId?: string;
  postTitle: string;
  name: string;
  text: string;
}

export interface FallenRecord {
  name: string;
  postTitle: string;
  round: number;
}

export interface JusticeCareerState {
  initialized: boolean;
  seats: Record<string, string>;       // 18 个职位 id -> 现任角色卡姓名
  applicants: string[];                // 求职簿：投帖候差的角色卡姓名
  logs: CareerLogItem[];               // 铨选日志（新条目 push 在末尾，视图倒序展示）
  fallen: FallenRecord[];              // 身故卸任的历任官员
  appointedAt: Record<string, number>; // 当前 seat key（职位id|姓名）上任轮次
}

export function emptyCareerState(): JusticeCareerState {
  return { initialized: false, seats: {}, applicants: [], logs: [], fallen: [], appointedAt: {} };
}

export function normalizeCareer(raw: unknown): JusticeCareerState {
  const base = emptyCareerState();
  if (!raw || typeof raw !== "object") return base;
  const o = raw as Record<string, any>;
  const seats: Record<string, string> = {};
  if (o.seats && typeof o.seats === "object") {
    for (const p of OFFICE_POSTS) {
      const v = o.seats[p.id];
      if (typeof v === "string" && v.trim()) seats[p.id] = v.trim();
    }
  }
  return {
    initialized: Boolean(o.initialized),
    seats,
    applicants: Array.isArray(o.applicants) ? Array.from(new Set(o.applicants.map((x) => String(x || "").trim()).filter(Boolean))).slice(0, 20) : [],
    logs: Array.isArray(o.logs)
      ? o.logs.slice(-80).map((l: any) => ({
          round: Math.max(0, Math.round(Number(l?.round) || 0)),
          kind: (["appoint", "promote", "apply", "hire", "generate", "fallen"].includes(l?.kind) ? l.kind : "appoint") as CareerLogItem["kind"],
          postTitle: String(l?.postTitle || "官职").slice(0, 30),
          ...(l?.postId ? { postId: String(l.postId).slice(0, 30) } : {}),
          name: String(l?.name || "佚名").slice(0, 24),
          text: String(l?.text || "").slice(0, 220),
        })).filter((l: CareerLogItem) => l.text)
      : [],
    fallen: Array.isArray(o.fallen)
      ? o.fallen.slice(-30).map((f: any) => ({
          name: String(f?.name || "").slice(0, 24),
          postTitle: String(f?.postTitle || "").slice(0, 30),
          round: Math.max(0, Math.round(Number(f?.round) || 0)),
        })).filter((f: FallenRecord) => f.name)
      : [],
    appointedAt: (() => {
      const out: Record<string, number> = {};
      if (o.appointedAt && typeof o.appointedAt === "object") {
        for (const [k, v] of Object.entries(o.appointedAt)) {
          if (typeof k === "string" && Number.isFinite(Number(v))) out[k.slice(0, 80)] = Math.max(0, Math.round(Number(v)));
        }
      }
      return out;
    })(),
  };
}

function isDeadSheet(sheet: any): boolean {
  return Boolean(sheet && (sheet.dead === true || sheet.relationState?.dead === true));
}

function cardPortrait(sheet: any): string {
  return String(sheet?.portraitSrc || sheet?.portrait || "").trim();
}

/** 构造一张真人角色卡（与 saga.characterSheets 同形状，CharacterSheetPanel/world/chat 直接认） */
function buildCardFromTemplate(
  name: string,
  tpl: Omit<PersonaTemplate, "initPost" | "initApplicant">,
  post: OfficePostDef | null,
  chain: ChainDef,
  round: number,
  history: Array<{ round: number; title: string; note: string }>,
  kindLabel: string,
): Record<string, any> {
  const isApplicant = !post;
  const title = post ? `巡守卫所 · ${post.title}` : `巡守卫所 · 候差求职`;
  const role = post ? post.title : "候差求职者";
  const careHistory = history.slice(-16);
  const careerText = careHistory.map((h) => h.title).join(" → ");
  return {
    name,
    role,
    title,
    gender: tpl.gender,
    age: tpl.age,
    appearance: tpl.appearance,
    personality: tpl.personality,
    speech: tpl.speech,
    background: tpl.background,
    core: { ...tpl.core },
    notes: `${kindLabel}\n背景：${tpl.background}\n仕途履历：${careerText || "尚未入仕（在求职簿投帖候缺）"}${post ? `\n品秩：${post.rankLabel}` : ""}`,
    status: { location: post ? post.location : "巡守卫所·值房外廊", mood: tpl.mood },
    origin: "ward-career",
    live: true,
    portraitSrc: tpl.portrait || "",
    leaning: tpl.leaning,
    leaningLabel: LEANING_LABEL[tpl.leaning].label,
    careerChain: chain.id,
    careerChainName: chain.name,
    careerPost: post ? post.id : "applicant",
    careerRank: post ? post.rank : 0,
    officialPost: post && post.rank === 3 ? post.id : "",
    careerHistory: careHistory,
    pursuit: { what: isApplicant ? "在求职簿候一个好缺，早日入衙当差" : tpl.core.want, step: 0, of: 4, since: Math.max(1, round), place: post ? post.location : "巡守卫所·值房外廊" },
  };
}

/** 给初始任职者在卡里写出「从小做起」的真实过往履历序列 */
function seedCareerHistory(post: OfficePostDef, round: number): Array<{ round: number; title: string; note: string }> {
  if (post.rank === 1) return [];
  const chainList = chainPosts(post.chain);
  const out: Array<{ round: number; title: string; note: string }> = [];
  for (let r = 1; r < post.rank; r++) {
    const p = chainList.find((x) => x.rank === r);
    if (p) {
      out.push({
        round: Math.max(0, round - (post.rank - r) * 14),
        title: p.title,
        note: r === 1 ? `早年从「${p.title}」入门当差，历练攒功` : `积劳升补「${p.title}」`,
      });
    }
  }
  return out;
}

function assignCardToPost(card: Record<string, any>, post: OfficePostDef, chain: ChainDef, round: number, note: string, kindLabel: string) {
  card.role = post.title;
  card.title = `巡守卫所 · ${post.title}`;
  card.careerPost = post.id;
  card.careerRank = post.rank;
  card.careerChain = chain.id;
  card.careerChainName = chain.name;
  card.officialPost = post.rank === 3 ? post.id : "";
  card.status = { ...(card.status || {}), location: post.location, mood: note || "赴任理事" };
  const hist = Array.isArray(card.careerHistory) ? card.careerHistory : [];
  hist.push({ round, title: post.title, note });
  card.careerHistory = hist.slice(-16);
  const chainLine = card.careerHistory.map((h: any) => h.title).join(" → ");
  card.notes = `${kindLabel}\n背景：${card.background || ""}\n仕途履历：${chainLine}\n品秩：${post.rankLabel}`;
  card.pursuit = { what: card.core?.want || post.pursuit, step: 0, of: 4, since: Math.max(1, round), place: post.location };
}

/**
 * 核心自动铨选结算：不玩家干预，幂等收敛。
 * 返回新的 career、sheets、是否改了角色卡，以及本次发生的动作摘要。
 */
export function reconcileCareer(opts: {
  career: JusticeCareerState | undefined;
  sheets: Record<string, any>;
  me: string;
  round: number;
  rand?: () => number;
}): {
  career: JusticeCareerState;
  sheets: Record<string, any>;
  sheetsChanged: boolean;
  careerChanged: boolean;
  events: string[];
} {
  const rand = opts.rand || Math.random;
  const round = Math.max(0, Math.round(opts.round || 0));
  let career = normalizeCareer(opts.career);
  const sheets: Record<string, any> = JSON.parse(JSON.stringify(opts.sheets && typeof opts.sheets === "object" ? opts.sheets : {}));
  let sheetsChanged = false;
  const events: string[] = [];

  const pushLog = (item: Omit<CareerLogItem, "round">) => {
    career.logs = [...career.logs, { ...item, round }].slice(-80);
  };

  // 1. 初始 24 张官卡/求职卡落进 characterSheets（只补缺，绝不覆盖模型/玩家改过的既有卡）
  for (const p of PERSONA_TEMPLATES) {
    if (sheets[p.name]) continue;
    if (p.initPost) {
      const post = POST_BY_ID[p.initPost];
      const chain = CHAIN_BY_ID[post.chain];
      sheets[p.name] = buildCardFromTemplate(
        p.name, p, post, chain, round,
        [...seedCareerHistory(post, round), { round, title: post.title, note: "开衙铨选授职" }],
        "巡守卫所官署任职底稿",
      );
    } else if (p.initApplicant) {
      const chain = CHAIN_BY_ID[p.initApplicant as ChainId] || CHAIN_BY_ID.penal;
      sheets[p.name] = buildCardFromTemplate(
        p.name, p, null, chain, round,
        [{ round, title: "投帖求职", note: `志向${chain.name}` }],
        "巡守卫所投募求职卡",
      );
    } else continue;
    sheetsChanged = true;
  }

  // 2. 首次初始化职位表：18 个职位按底稿就位，6 名求职者入求职簿
  if (!career.initialized) {
    for (const p of PERSONA_TEMPLATES) {
      if (p.initPost) {
        career.seats[p.initPost] = p.name;
        career.appointedAt[`${p.initPost}|${p.name}`] = round;
      }
      if (p.initApplicant && sheets[p.name] && !isDeadSheet(sheets[p.name])) {
        career.applicants.push(p.name);
      }
    }
    career.initialized = true;
    pushLog({
      kind: "appoint", postTitle: "巡守卫所官署", name: "六堂同莅",
      text: "卫所开衙整饬铨选：十八阶大小官职由在册真人授职就位，另有六名应募者投帖进入求职簿候缺（升迁自动按年资与空缺流转）。",
    });
    for (const hid of HIGH_POST_IDS) {
      const hname = career.seats[hid];
      if (hname) {
        pushLog({
          kind: "appoint", postId: hid, postTitle: POST_BY_ID[hid].title, name: hname,
          text: `「${POST_BY_ID[hid].title}」授由 ${hname}（${LEANING_LABEL[(sheets[hname]?.leaning as OfficeLeaning) || "evidence"].label}），本官自「${seedCareerHistory(POST_BY_ID[hid], round)[0]?.title || "小吏"}」一路积功而升。`,
        });
      }
    }
  }

  // 3. 检查堂上/各阶现任是否身故、被玩家占据（非玩家进行）或卡消失 → 撤职出缺
  for (const post of OFFICE_POSTS) {
    const cur = career.seats[post.id];
    if (!cur) continue;
    const sh = sheets[cur];
    const dead = !sh || isDeadSheet(sh);
    const isPlayer = cur === opts.me;
    if (dead || isPlayer) {
      if (isDeadSheet(sh)) {
        if (!career.fallen.some((f) => f.name === cur && f.postTitle === post.title)) {
          career.fallen = [...career.fallen, { name: cur, postTitle: post.title, round }].slice(-30);
        }
        pushLog({
          kind: "fallen", postId: post.id, postTitle: post.title, name: cur,
          text: `「${post.title}」${cur}身故，官缺出缺，即行办理递补铨选。`,
        });
        events.push(`「${post.title}」${cur}身故卸任`);
      } else if (!sh) {
        pushLog({ kind: "fallen", postId: post.id, postTitle: post.title, name: cur, text: `「${post.title}」原任 ${cur} 已不在城籍档案，职位出缺。` });
      }
      delete career.seats[post.id];
    }
  }
  // 求职簿里的死者也要除名（死了就没了）
  const beforeApplicants = career.applicants.join("|");
  career.applicants = career.applicants.filter((n) => sheets[n] && !isDeadSheet(sheets[n]) && n !== opts.me);
  const applicantsChanged = beforeApplicants !== career.applicants.join("|");

  // 辅助：本链尚未担任任何职位的存活人员名单（避免一人身兼两职）
  const occupiedNames = () => new Set(Object.values(career.seats));

  const applyCardAssignment = (name: string, post: OfficePostDef, note: string, kindLabel: string) => {
    const sh = sheets[name];
    if (!sh) return;
    career.applicants = career.applicants.filter((n) => n !== name);
    const prevTitle = sh.role || post.title;
    assignCardToPost(sh, post, CHAIN_BY_ID[post.chain], round, note, kindLabel);
    career.appointedAt[`${post.id}|${name}`] = round;
    void prevTitle;
    sheetsChanged = true;
  };

  /** 按需生成：无求职者可入 R1 时，生成一个新求职者；或高阶无人顶替时直接生成类似前任者 */
  const generateNewCard = (post: OfficePostDef, prevHolder: string | undefined, mode: "r1_hire" | "direct_replace" | "applicant", targetChain?: ChainId): string => {
    const name = freshPersonName(sheets, rand);
    const leanings: OfficeLeaning[] = ["strict", "lenient", "greedy", "evidence"];
    // 倾向与前任/该职位相近的性情：有前任时六成沿用前任性情倾向，否则随机
    const prevLean = prevHolder && sheets[prevHolder]?.leaning;
    const leaning: OfficeLeaning = prevLean && LEANING_LABEL[prevLean as OfficeLeaning] && rand() < 0.6
      ? (prevLean as OfficeLeaning)
      : (post.id === "judge" ? (leanings[Math.floor(rand() * leanings.length)]) : leanings[Math.floor(rand() * leanings.length)]);
    const chain = CHAIN_BY_ID[mode === "applicant" && targetChain ? targetChain : post.chain];
    const tpl = buildGeneratedTemplate(name, post, leaning, prevHolder, mode, rand);
    const hist = mode === "direct_replace"
      ? [{ round, title: post.title, note: `无人可升且求职簿空，按前任「${prevHolder || "旧任"}」出身倾向特补此缺` }]
      : [];
    const card = buildCardFromTemplate(name, tpl, mode === "applicant" ? null : post, chain, round, hist, "按需生成官职补位真人角色卡");
    sheets[name] = card;
    sheetsChanged = true;
    return name;
  };

  /** 第 1 阶入职：优先从求职簿挑人（志向优先），求职簿没人了才按需生成新人入职 */
  const hireIntoRank1 = (post: OfficePostDef, vacatedHolder: string | undefined) => {
    const chain = CHAIN_BY_ID[post.chain];
    // 求职者中先挑本链志向，再挑任意在世求职者（排除正在被其它过程使用的名字）
    const used = occupiedNames();
    let applicant: string | undefined;
    const idxPrefer = career.applicants.findIndex((n) => sheets[n]?.careerChain === post.chain && !used.has(n));
    const idxAny = career.applicants.findIndex((n) => !used.has(n));
    const pickIdx = idxPrefer >= 0 ? idxPrefer : idxAny;
    if (pickIdx >= 0) {
      applicant = career.applicants[pickIdx];
      career.applicants.splice(pickIdx, 1);
      applyCardAssignment(applicant, post, `应募入职（从「${post.title}」做起）`, "求职者应募入职");
      pushLog({
        kind: "hire", postId: post.id, postTitle: post.title, name: applicant,
        text: `求职者「${applicant}」应募入职，从「${post.title}」当差起步（从小做起）。`,
      });
      events.push(`求职者 ${applicant} 入职 ${post.title}`);
      return applicant;
    }
    // 求职簿已空 → 按需生成新人（背景类似该入门职位的典型门路）
    const newcomer = generateNewCard(post, vacatedHolder, "r1_hire");
    applyCardAssignment(newcomer, post, `按需补募新人入职「${post.title}」`, "无人投帖时按需补募");
    pushLog({
      kind: "generate", postId: post.id, postTitle: post.title, name: newcomer,
      text: `第 1 阶缺差且求职簿无投帖者，按需补募新人「${newcomer}」从「${post.title}」做起。`,
    });
    events.push(`无人投帖，按需补募新人 ${newcomer} 任 ${post.title}`);
    return newcomer;
  };

  // 4. 按链自动升迁/补位，数学收敛（每次晋升令在任官秩总和严格递增）
  const aliveHolder = (pid: string) => {
    const n = career.seats[pid];
    return n && sheets[n] && !isDeadSheet(sheets[n]) && n !== opts.me ? n : undefined;
  };
  for (const chain of OFFICE_CHAINS) {
    for (let pass = 0; pass < 30; pass++) {
      let changed = false;
      const chainPostList = chainPosts(chain.id);
      // 4a. 断链直补（严格按需生成）：高阶出缺，且其下所有阶位全无活人、求职簿亦无一人可募时，
      //     才生成一个「出身倾向与性情类似该职位/前任」的人直接顶替上任，不让他从小吏身份跳三级。
      if (career.applicants.length === 0) {
        for (const post of [...chainPostList].sort((a, b) => b.rank - a.rank)) {
          if (post.rank === 1 || aliveHolder(post.id)) continue;
          const lowerAllEmpty = chainPostList.filter((p) => p.rank < post.rank).every((p) => !aliveHolder(p.id));
          if (!lowerAllEmpty) continue;
          const prevName = [...career.fallen].reverse().find((f) => f.postTitle === post.title)?.name;
          const newcomer = generateNewCard(post, prevName, "direct_replace");
          career.seats[post.id] = newcomer;
          pushLog({
            kind: "generate", postId: post.id, postTitle: post.title, name: newcomer,
            text: `「${post.title}」出缺且下属各阶无人可升、求职簿亦告罄：按「${prevName || "旧任"}」之背景性情倾向，按需生成新人「${newcomer}」（${LEANING_LABEL[(sheets[newcomer]?.leaning as OfficeLeaning) || "evidence"].label}）顶替上任。`,
          });
          events.push(`无人可升，按需生成类似人选 ${newcomer} 顶替上任 ${post.title}`);
          changed = true;
          break; // 每轮 pass 每条链最多做一次高阶断链直补，下一趟再处理剩余断链
        }
      }
      if (changed) continue;
      for (const post of chainPostList) {
        const cur = career.seats[post.id];
        if (cur && sheets[cur] && !isDeadSheet(sheets[cur]) && cur !== opts.me) continue;
        if (post.rank === 1) {
          // 找刚身故前任名（便于新人倾向参照）
          const recentFallen = [...career.fallen].reverse().find((f) => f.postTitle === post.title);
          const newHire = hireIntoRank1(post, recentFallen?.name);
          career.seats[post.id] = newHire;
          changed = true;
          continue;
        }
        // rank 2 或 3：优先由紧邻下一阶在世真人升任
        const lower = chainPostList.find((p) => p.rank === post.rank - 1)!;
        const lowerHolder = career.seats[lower.id];
        if (lowerHolder && sheets[lowerHolder] && !isDeadSheet(sheets[lowerHolder]) && lowerHolder !== opts.me) {
          const prevInTarget = [...career.fallen].reverse().find((f) => f.postTitle === post.title);
          delete career.seats[lower.id];
          career.seats[post.id] = lowerHolder;
          const note = prevInTarget ? `前任「${prevInTarget.name}」身故，积功递补升任` : "积功升迁补任";
          applyCardAssignment(lowerHolder, post, note, "官署铨选升迁");
          pushLog({
            kind: "promote", postId: post.id, postTitle: post.title, name: lowerHolder,
            text: `原「${lower.title}」${lowerHolder}自${lower.title}积功升任「${post.title}」（${note}），所遗「${lower.title}」另由下层补入。`,
          });
          events.push(`${lowerHolder} 由 ${lower.title} 升任 ${post.title}`);
          changed = true;
          continue;
        }
        // 下阶也没人了：留给下一趟先补下层（从下往上走，绝不跳级乱塞路人）
        continue;
      }
      if (!changed) break;
    }
  }

  // 5. 求职簿自然补充：职官表运转后，保持候缺池有少量活人生意（低于 4 人时按概率来 1 名新投帖者，且最多 1 人/次）
  if (career.applicants.length < 4 && rand() < 0.45) {
    const chain = OFFICE_CHAINS[Math.floor(rand() * OFFICE_CHAINS.length)] || OFFICE_CHAINS[0];
    const r1Post = chainPosts(chain.id)[0];
    const used = occupiedNames();
    // 候选名挑求职者卡已在 sheets 中且不在任的人？仅按需生成一张新求职卡（卡就是人）
    const name = freshPersonName(sheets, rand);
    // 挑一个未被占用的现存求职卡（如果有游离卡则复用，不重复造人）
    const freeApplicant = Object.keys(sheets).find((n) =>
      sheets[n]?.origin === "ward-career" && sheets[n]?.careerPost === "applicant" && !career.applicants.includes(n) && !used.has(n) && !isDeadSheet(sheets[n]),
    );
    if (freeApplicant) {
      career.applicants.push(freeApplicant);
    } else {
      const tpl = buildGeneratedTemplate(name, r1Post, (["lenient", "evidence", "strict", "greedy"] as OfficeLeaning[])[Math.floor(rand() * 4)], undefined, "applicant", rand);
      sheets[name] = buildCardFromTemplate(name, tpl, null, chain, round, [{ round, title: "投帖求职", note: `应募${chain.name}方向差事` }], "巡守卫所投募求职卡");
      career.applicants.push(name);
      sheetsChanged = true;
    }
    pushLog({
      kind: "apply", postTitle: "求职簿", name: freeApplicant || name,
      text: `求职者「${freeApplicant || name}」向卫所递上应募名帖，进入求职簿候缺（志在用功「${chain.name}」方向）。`,
    });
  }

  const careerChanged = true; // career 内含日志与座位；由调用方比对 JSON 决定是否落库
  void careerChanged;
  return {
    career,
    sheets,
    sheetsChanged,
    careerChanged: JSON.stringify(career) !== JSON.stringify(normalizeCareer(opts.career)) || applicantsChanged,
    events,
  };
}

// ─── 视图：给公堂官席与「职位与升迁表」UI 用 ───

export interface CareerHolderView {
  name: string;
  gender: string;
  age: number | null;
  leaning: string;
  leaningLabel: string;
  role: string;
  title: string;
  background: string;
  appearance: string;
  personality: string;
  speech: string;
  core: { want: string; fear: string; toward: string };
  avatarUrl: string;
  portraitSrc: string;
  appointedRound: number;
  careerHistory: Array<{ round: number; title: string; note: string }>;
  isApplicant: boolean;
  aspireChain?: string;
}

export interface OfficeView {
  initialized: boolean;
  highSeats: Array<{
    postId: string; postTitle: string; rankLabel: string; duty: string; chainId: string; chainName: string;
    chainColor: string; holder: CareerHolderView | null;
  }>;
  chains: Array<{
    id: string; name: string; motto: string; color: string;
    ranks: Array<{
      postId: string; title: string; rank: number; rankLabel: string; duty: string;
      holder: CareerHolderView | null;
      recentFallen?: FallenRecord | null;
    }>;
  }>;
  applicants: CareerHolderView[];
  logs: CareerLogItem[];
  fallen: FallenRecord[];
  judge: { name: string; title: string; leaning: string; leaningLabel: string; leaningNote: string; avatarUrl: string } | null;
  advisor: { name: string; title: string; leaning: string; leaningLabel: string; speech: string; background: string; avatarUrl: string } | null;
}

export function buildOfficeView(
  careerRaw: JusticeCareerState | undefined,
  sheets: Record<string, any>,
  resolveAvatar: (name: string, sheet: any) => string,
  round: number,
): OfficeView {
  const career = normalizeCareer(careerRaw);
  const holderView = (name: string | undefined, isApplicant = false, postId?: string): CareerHolderView | null => {
    if (!name) return null;
    const sh = sheets[name];
    if (!sh || isDeadSheet(sh)) return null;
    const leaning: OfficeLeaning = LEANING_LABEL[sh.leaning as OfficeLeaning] ? (sh.leaning as OfficeLeaning) : "evidence";
    return {
      name,
      gender: String(sh.gender || ""),
      age: Number.isFinite(Number(sh.age)) ? Number(sh.age) : null,
      leaning,
      leaningLabel: LEANING_LABEL[leaning].label,
      role: String(sh.role || "候差求职者"),
      title: String(sh.title || sh.role || "城中人物"),
      background: String(sh.background || ""),
      appearance: String(sh.appearance || ""),
      personality: String(sh.personality || ""),
      speech: String(sh.speech || ""),
      core: {
        want: String(sh.core?.want || ""),
        fear: String(sh.core?.fear || ""),
        toward: String(sh.core?.toward || ""),
      },
      avatarUrl: resolveAvatar(name, sh),
      portraitSrc: cardPortrait(sh),
      appointedRound: Number(postId ? (career.appointedAt[`${postId}|${name}`] ?? round) : round),
      careerHistory: Array.isArray(sh.careerHistory) ? sh.careerHistory.slice(-8) : [],
      isApplicant,
      aspireChain: sh.careerChain ? CHAIN_BY_ID[sh.careerChain as ChainId]?.name : undefined,
    };
  };

  const judgeSeatName = career.seats.judge;
  const judgeHolder = holderView(judgeSeatName);
  const judgeLean = (judgeHolder?.leaning || "evidence") as OfficeLeaning;
  const advSeatName = career.seats.advisor;
  const advHolder = holderView(advSeatName);

  return {
    initialized: career.initialized,
    highSeats: HIGH_POST_IDS.map((pid) => {
      const p = POST_BY_ID[pid];
      return {
        postId: p.id, postTitle: p.title, rankLabel: p.rankLabel, duty: p.duty,
        chainId: p.chain, chainName: CHAIN_BY_ID[p.chain].name, chainColor: CHAIN_BY_ID[p.chain].color,
        holder: holderView(career.seats[p.id], false, p.id),
      };
    }),
    chains: OFFICE_CHAINS.map((c) => ({
      id: c.id, name: c.name, motto: c.motto, color: c.color,
      ranks: chainPosts(c.id).map((p) => ({
        postId: p.id, title: p.title, rank: p.rank, rankLabel: p.rankLabel, duty: p.duty,
        holder: holderView(career.seats[p.id], false, p.id),
        recentFallen: career.fallen.filter((f) => f.postTitle === p.title).slice(-1)[0] || null,
      })),
    })),
    applicants: career.applicants.map((n) => holderView(n, true)).filter((x): x is CareerHolderView => Boolean(x)),
    logs: career.logs.slice(-24).reverse(),
    fallen: career.fallen.slice(-12).reverse(),
    judge: judgeHolder
      ? {
          name: judgeHolder.name, title: POST_BY_ID.judge.title, leaning: judgeLean,
          leaningLabel: LEANING_LABEL[judgeLean].label, leaningNote: LEANING_LABEL[judgeLean].note,
          avatarUrl: judgeHolder.avatarUrl,
        }
      : null,
    advisor: advHolder
      ? {
          name: advHolder.name, title: POST_BY_ID.advisor.title, leaning: advHolder.leaning,
          leaningLabel: advHolder.leaningLabel, speech: advHolder.speech, background: advHolder.background,
          avatarUrl: advHolder.avatarUrl,
        }
      : null,
  };
}
