import { houseLook } from "./rain-salon";
/**
 * brothel.ts —— 青楼（城镇青楼建筑）：状态、分区与骨架纯函数（v3.105.0 · 青楼 M1）
 *
 * 只做一件事：让「青楼」在老存档里可以零迁移地出现，并且**可进、可出、可在九区之间走动**。
 * 评估 / 契约 / 项目 / 班表 / 赎身 / 回执留给后续里程碑；本文件不碰任何既有玩法。
 *
 * 并账口径（协作台批注 m_qmwith）：整栋楼只保留一份状态 `extensions.brothel`。
 *   - 入楼/看守/逃跑 → 复用 brothel-custody.ts 的 judgeIntake / custodyPatchOf（补丁抄进 member.custody）；
 *   - 亲密账 → 复用 brothel-intimacy.ts 的 recordIntimacy（写在人物卡与 worldStats）；
 *   - 九区 id 与 brothel-scene.ts 的 BrothelRoom 一一对应：hall/chamber/loft/yard/bath/room/ledger/alley/quiet。
 * 纯函数，零 IO，零模型调用。
 */
import type { BrothelCustodyPatch } from "./brothel-custody";

export const BROTHEL_NAME = "青楼";
export const BROTHEL_KEEPER = "九娘";

/** 九区 id —— 与 brothel-scene.ts 的 BrothelRoom 完全一致（语义切景、面板与状态同一套词）。 */
export const BROTHEL_ROOM_IDS = ["hall", "chamber", "loft", "yard", "bath", "room", "ledger", "alley", "quiet"] as const;
export type BrothelRoomId = (typeof BROTHEL_ROOM_IDS)[number];

export type BrothelTone = "hall" | "warm" | "gold" | "yard" | "bath" | "rest" | "ledger" | "dark" | "quiet";

export interface BrothelZoneDef {
  id: BrothelRoomId;
  name: string;
  glyph: string;
  eyebrow: string;
  blurb: string;
  /** 写给人看的一句：在这里能做什么（是推演提示，不是按钮清单） */
  cue: string;
  tone: BrothelTone;
}

export const BROTHEL_ZONES: ReadonlyArray<BrothelZoneDef> = Object.freeze([
  {
    id: "hall",
    name: "花厅",
    glyph: "厅",
    eyebrow: "前厅 · 迎客",
    blurb:
      "红灯半卷，琵琶声从屏风后漫出来。九娘坐在柜台边嗑瓜子，小满提着裙角给客人续茶。想进楼、想挂牌、想赎人，第一句话都在这里说。",
    cue: "听曲 · 看客 · 问规矩",
    tone: "hall",
  },
  {
    id: "chamber",
    name: "雅间",
    glyph: "雅",
    eyebrow: "四间 · 听雨 / 留香 / 藏月 / 醉春",
    blurb:
      "四间小雅间只隔一道屏风：听雨临窗、留香靠花影、藏月最暗、醉春最软。谈得拢才掀帘，谈不拢只喝一盏茶。",
    cue: "私谈 · 试探 · 定约",
    tone: "warm",
  },
  {
    id: "loft",
    name: "花阁",
    glyph: "阁",
    eyebrow: "三层 · 花魁居",
    blurb:
      "白蘅的花阁在三层：一炉沉香、一架没弹完的琴，窗外看得见整条街的灯。她的帘子不是谁都能掀。",
    cue: "见花魁 · 听琴 · 论价",
    tone: "gold",
  },
  {
    id: "yard",
    name: "后院教习院",
    glyph: "院",
    eyebrow: "后院 · 教习",
    blurb:
      "云姑在后院教新人：琴棋书画要学，席间怎么看人眼色、怎么守楼里的规矩也要学。院墙不高，门外有人看着。",
    cue: "学艺 · 训话 · 试规矩",
    tone: "yard",
  },
  {
    id: "bath",
    name: "梳妆浴房",
    glyph: "浴",
    eyebrow: "热汤 · 灯影",
    blurb:
      "水汽把铜镜熏得模糊，胭脂、发簪与换下的衣裳搭在屏风上。出门迎客前要在这里上妆，回来先在这里洗去一身脂粉气。",
    cue: "更衣 · 上妆 · 洗尘",
    tone: "bath",
  },
  {
    id: "room",
    name: "厢房",
    glyph: "厢",
    eyebrow: "住夜 · 歇息",
    blurb:
      "楼里人住的地方：窄榻、旧木箱、一盏不灭的小灯。夜太深、客走尽之后，廊下才有人慢慢回房。",
    cue: "留宿 · 等人 · 歇下",
    tone: "rest",
  },
  {
    id: "ledger",
    name: "账房",
    glyph: "账",
    eyebrow: "银钱 · 账册",
    blurb:
      "钱算子把人情和银钱算得一清二楚：谁欠楼里多少、谁的分成攒了几轮、赎身还差多少，都写在那一摞账簿上。",
    cue: "看账 · 问价 · 算赎身",
    tone: "ledger",
  },
  {
    id: "alley",
    name: "后门暗巷",
    glyph: "暗",
    eyebrow: "后门 · 不点灯",
    blurb:
      "从黑市那头绕来的人不走正门。铁牛抱着臂靠在门边：谁送人进楼、谁想从这儿把人带走，都得先过他这一眼。",
    cue: "送人进楼 · 带人离楼 · 递消息",
    tone: "dark",
  },
  {
    id: "quiet",
    name: "静室",
    glyph: "静",
    eyebrow: "静室 · 规矩房",
    blurb:
      "一间几乎没有摆设的小屋，门一合上只剩呼吸声。守不住楼规的人来这里，被罚过的人从这里出去；楼里的人都不爱多提。",
    cue: "立规矩 · 受罚 · 独自待着",
    tone: "quiet",
  },
]);

export const BROTHEL_TIERS = ["粗使", "清倌", "红倌", "头牌", "花魁"] as const;
export type BrothelTier = (typeof BROTHEL_TIERS)[number];

/** 怎么进的楼 —— 与 custody.ts 的 CustodyEntry 同一套词（brothel-custody.ts 的 IntakeMethod）。 */
export const BROTHEL_ENTRIES = ["knockout", "drugged", "tricked", "willing", "bought", "sold", "debt"] as const;
export type BrothelEntryKind = (typeof BROTHEL_ENTRIES)[number];

export interface BrothelContract {
  kind: "活契" | "死契" | "学徒契";
  /** 楼里抽成（0–1），默认 0.7 */
  shareHouse: number;
  /** 她自己留的（0–1），默认 0.3，入 privatePurse */
  shareSelf: number;
  /** 赎身银（灵石） */
  redeemPrice: number;
  /** 活契/学徒契的期限（日）；死契无期限 */
  termDays?: number;
}

export interface BrothelMember {
  name: string;
  tier: BrothelTier;
  entry: BrothelEntryKind;
  joinedRound: number;
  /** 此刻所在分区（默认 hall） */
  room: BrothelRoomId;
  contract: BrothelContract;
  /** 由 brothel-custody.ts 的 judgeIntake / custodyPatchOf 产出的补丁抄进来；不另存第二份整包 custody */
  custody?: BrothelCustodyPatch["custody"];
  note?: string;
  /** 已接客次数（M4 班表结算写） */
  served?: number;
  /** 她自己的私账（分成所得，可抵赎身） */
  privatePurse?: number;
}

export interface BrothelProject {
  id: string;
  name: string;
  customer: "男客" | "女客" | "不限";
  /** 用的调教按钮 id / 规矩 / 道具（从既有表拼出来，不另造一套性技） */
  tags: string[];
  intensity: 1 | 2 | 3;
  price: number;
  /** 每个时段最多接几位（限次） */
  limitPerShift?: number;
  active: boolean;
  note?: string;
}

export interface BrothelShift {
  day: number;
  period: number;
  members: string[];
  income: number;
  houseShare: number;
  selfShare: number;
  note?: string;
}

export interface BrothelLedgerEntry {
  at: number;
  round: number;
  kind: "income" | "redeem" | "advance" | "fine" | "other";
  amount: number;
  note: string;
}

export interface BrothelEvent {
  at: number;
  round: number;
  kind: "enter" | "leave" | "move" | "intake" | "assess" | "project" | "tick" | "redeem" | "expel" | "other";
  text: string;
}

export interface BrothelState {
  houseName: string;
  /** 玩家此刻是否在青楼里 */
  entered: boolean;
  enteredRound: number;
  /** 外界推演落了逐客令：此轮之前不许再进青楼（0 = 没被禁） */
  bannedUntilRound: number;
  /** 此刻所在分区 */
  room: BrothelRoomId;
  /** 楼里登记在册的人（种子驻场人物不算在内，见 BROTHEL_PEOPLE） */
  members: BrothelMember[];
  projects: BrothelProject[];
  shifts: BrothelShift[];
  ledger: BrothelLedgerEntry[];
  events: BrothelEvent[];
  updatedAt: number;
}

export const BROTHEL_CAPS = { members: 80, projects: 48, shifts: 120, ledger: 200, events: 60 } as const;

export interface BrothelPersona {
  name: string;
  role: string;
  room: BrothelRoomId;
  tier?: BrothelTier;
  motif: string;
}

/** 驻场的八位种子人物（真 NPC；名字、性子与所在分区以这里为正本，后续入卡沿用同一份）。 */
export const BROTHEL_PEOPLE: ReadonlyArray<BrothelPersona> = Object.freeze([
  { name: "九娘", role: "青楼掌事", room: "hall", motif: "青楼当家的。什么客都见过，什么价都敢压；嘴上带笑，算盘比谁都响。" },
  { name: "小满", role: "小婢", room: "hall", tier: "粗使", motif: "提着一把大茶壶满楼跑的小丫鬟。嘴甜，也藏不住话。" },
  { name: "云姑", role: "教习", room: "yard", motif: "后院教习，最讲究规矩。教琴也教人怎么在席间低头、怎么把话接得漂亮。" },
  { name: "钱算子", role: "账房", room: "ledger", motif: "一支秃笔一本死账，每笔分成、每笔欠款都记着；情面归情面，账不能乱。" },
  { name: "白蘅", role: "花魁", room: "loft", motif: "住在三层的花魁。轻易不见客，帘子一掀，价就不是寻常价了。" },
  { name: "柳眠", role: "红倌 · 可赎身", room: "chamber", motif: "听雨临窗那间的红倌。攒着私账，嘴上不说，心里一直记着赎身还差多少。" },
  { name: "谢折枝", role: "男侍", room: "bath", motif: "在梳妆浴房听召的男侍，眉眼温顺，做事比别人都细。" },
  { name: "铁牛", role: "护院", room: "alley", motif: "守后门的汉子，话不多。楼里出了乱子，或有人想从后门带人走，他先站出来。" },
]);

/**
 * 青楼驻场八人的「人物小传底稿」（v3.105.1）。
 *
 * 口径（斯瑞 2026-12-25）：「NPC 是真实 NPC 依旧是一样的，有角色卡——当然你可设定他们，你可内置。」
 * 所以这八个人不是贴在面板上的名字：第一次打开青楼时，底稿会被落成 saga.characterSheets 里的
 * 真实角色卡，从此 world/chat、world/memory、PersonPanel、CharacterSheetPanel 等原系统全都认他们。
 * 只补「还没有卡」的人，已有档案（玩家改过的、模型长出来的）一律不覆盖。
 * 每张卡的来历只给模糊的底子（「从不细说」「只说……」），深处的事留给他们自己在剧情里慢慢露。
 */
export interface BrothelCastDetail {
  gender: string;
  appearance: string;
  personality: string;
  speech: string;
  background: string;
  core: { want: string; fear: string; toward: string };
  mood: string;
}

export const BROTHEL_CAST_DETAILS: Readonly<Record<string, BrothelCastDetail>> = Object.freeze({
  九娘: {
    gender: "女",
    appearance: "三十许的当家娘子，乌发挽得一丝不乱，鸦青长衫外罩绛红比甲，鬓边只簪一支旧银簪；常倚在柜台边嗑瓜子，眼风一扫，满厅动静都在心里。",
    personality: "见惯世面的当家娘子，嘴上带笑、心里拨算盘；护短，也最护青楼的规矩。",
    speech: "软中带硬，先笑着说，再把价钱和规矩摆出来；从不把话说死。",
    background: "从教坊乐籍里一路熬出来的，旁的旧事她从不细说；城里三教九流都要卖她三分面子。",
    core: { want: "把青楼平平安安撑下去", fear: "楼里姑娘再被人当成货物折价卖掉", toward: "先看你懂不懂规矩、出不出得起价" },
    mood: "倚栏待客",
  },
  小满: {
    gender: "女",
    appearance: "十八九岁的圆脸小婢，双丫髻上缠着褪色红头绳，袖子挽到肘弯，提一把大铜茶壶满楼跑。",
    personality: "嘴甜、腿快、好奇心重；爱听墙角，也藏不住话。",
    speech: "脆生生，一句接一句；说高兴了添油加醋，被瞪一眼就吐舌头。",
    background: "小时候被九娘从人牙子手里领回来，只记得那年下了很大的雪；楼里哪间屋有几块砖她都门儿清。",
    core: { want: "讨九娘欢心，多攒几个赏钱", fear: "做错事被赶出楼去", toward: "谁待她和气、肯给赏钱就亲谁" },
    mood: "提壶小跑",
  },
  云姑: {
    gender: "女",
    appearance: "四十上下的教习娘子，身段仍窈窕，素色罗衫外系一条墨绿长裙，手里常拈一把檀香扇。",
    personality: "最重规矩，面上温和，罚起人来也笑盈盈的；眼光毒，谁偷懒一眼看穿。",
    speech: "慢条斯理，爱说「站有站相，坐有坐相」，一句话能绕着弯敲打人。",
    background: "年轻时也是城里叫得上名号的清倌人，后来洗手做了教习；从前的事她不提，只在酒后叹一句「那时候啊」。",
    core: { want: "把楼里的姑娘都教成能自己立住的人", fear: "自己调教出来的人走了歪路", toward: "看你肯不肯学、懂不懂敬重" },
    mood: "摇扇冷眼",
  },
  钱算子: {
    gender: "男",
    appearance: "五十来岁的干瘦账房，青灰直裰洗得发亮，鼻梁上架一副旧铜边小眼镜，手不离算盘与秃笔。",
    personality: "抠、细、认死理；嘴上刻薄，账上却从不短人一文。",
    speech: "三句不离本行：「这笔怎么算？」「先说清分成。」",
    background: "替九娘管了十几年账，来历没人问过；只听他自己说，年轻时走南闯北见过大钱。",
    core: { want: "账上每一文都归位", fear: "一笔烂账坏了他半辈子名声", toward: "看你是不是个肯按规矩结账的人" },
    mood: "拨着算盘",
  },
  白蘅: {
    gender: "女",
    appearance: "二十二三岁，眉目如画却神色清冷，一袭月白广袖长裙，指尖常带琴弦磨出的薄痕；三层花阁的帘子多半垂着。",
    personality: "清冷孤傲，不轻易见客，见了也不多话；心里有一杆秤，最厌人拿银子砸她。",
    speech: "话少而淡，常常只答半句，剩下半句让人自己品。",
    background: "出身没落的书香门第，家道中落后被卖进楼里，琴艺是云姑一手调教；从前的事，她连九娘也不全告诉。",
    core: { want: "有一天能自己选见谁、不见谁", fear: "被人当成只值一个价码的花瓶", toward: "听你说话是听声、听琴，还是只听价" },
    mood: "帘后抚琴",
  },
  柳眠: {
    gender: "女",
    appearance: "二十出头，杏眼含波，鬓边簪一朵新折的绢花，红绡半臂衬着素白中衣；笑起来有两个浅浅的梨涡。",
    personality: "伶牙俐齿、会看眼色，面上一团和气，心里最会算自己的退路；嘴上不提赎身，私账却攒得紧。",
    speech: "带点江南软调，爱拿话逗人，惯于把真话掺在玩笑里说。",
    background: "原是小户人家的女儿，因家里欠债被典进楼里，只说过家里还有个弟弟；到底欠了多少、还差多少，她从不与人说全。",
    core: { want: "攒够银子把自己赎出去", fear: "一辈子被一张身契拴在楼里", toward: "看你是只想着买她一夜，还是肯听她把话说完" },
    mood: "倚窗攒银",
  },
  谢折枝: {
    gender: "男",
    appearance: "二十来岁的清秀男子，眉眼柔和，青布短衫浆洗得干净，袖口束着，走路脚步轻。",
    personality: "温顺、细心、手巧，说话有分寸；在楼里见多了人精，也学会了把话留三分。",
    speech: "轻声细语，惯称「姑娘」「客人」；被夸了也只是低头一笑。",
    background: "外乡逃荒来的，病倒在楼门口被九娘收留，先做跑堂后调去浴房伺候；只说自己家里没人了，再多问便只摇头。",
    core: { want: "安安稳稳在楼里有个容身之处", fear: "再被赶到街上去", toward: "看你待下人是真客气，还是只当他们物件" },
    mood: "垂手听召",
  },
  铁牛: {
    gender: "男",
    appearance: "三十来岁的壮实汉子，古铜脸膛，旧短褂绷着宽肩，腰间别一根短棍；守在后门暗巷里，像一堵墙。",
    personality: "寡言、认死理、手上有分寸；喝了酒更沉默。",
    speech: "能点头就不开口，开口也是短句：「嗯。」「站住。」「后门不许带人。」",
    background: "早年打过擂台，也跟过镖，手上见过血；为什么落到青楼守门，他不说，只把酒壶揣在怀里。",
    core: { want: "守住青楼的后门，不叫九娘失望", fear: "夜里再出那桩自己没拦住的事", toward: "看你有没有把楼里的规矩放在眼里" },
    mood: "抱臂靠门",
  },
});

/** 生成八张「青楼驻场」角色卡底稿（key = 名字，形状与 saga.characterSheets 一致）。 */
/**
 * 八位驻场「手上真正在办的事」——接进原系统的 Pursuit（npc-line / 镜头挑人 / 自主章）：
 *   · 引擎只给 `sheet.live === true`（或世界全开）且 `sheet.pursuit` 存在的人过日子、排自主章；
 *   · 有 pursuit 的人每轮零模型往前走一步（advancePursuit），走到份上被镜头拍到写成一章；
 *   · 那一章由主引擎的 noteNpcChapter 追加进 `sl_npc_${name}` 的暗线 —— 线才会自己长。
 * 这里只给每个人一件「行当里的事」（不是剧情预设，也不写结果）；他怎么办、办成什么，交给推演。
 */
export const BROTHEL_LIFE_PURSUITS: Readonly<Record<string, { what: string; of: number }>> = Object.freeze({
  九娘: { what: "盘清楼里这本越写越糊涂的私账", of: 4 },
  小满: { what: "偷偷把白蘅那支新曲子的谱记全", of: 3 },
  云姑: { what: "给新来的姑娘排一支拿得出手的新舞", of: 4 },
  钱算子: { what: "把这个月的流水与私账对平", of: 3 },
  白蘅: { what: "赶在挂花牌前写出一首不落俗套的新词", of: 3 },
  柳眠: { what: "一厘一厘攒够给自己赎身的银子", of: 5 },
  谢折枝: { what: "备好今晚茶席要用的器物与曲子", of: 3 },
  铁牛: { what: "夜里沿后门暗巷走一圈，看谁总在门外探头", of: 4 },
});

export function brothelSheetsSeed(): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const p of BROTHEL_PEOPLE) {
    const d = BROTHEL_CAST_DETAILS[p.name];
    if (!d) continue;
    const zone = zoneDefOf(p.room);
    const life = BROTHEL_LIFE_PURSUITS[p.name];
    out[p.name] = {
      name: p.name,
      role: p.role,
      title: p.name===BROTHEL_KEEPER ? "青楼 · 掌事" : `青楼 · ${p.role}`,
      gender: d.gender,
      ...houseLook(p.name,d.gender),
      personality: d.personality,
      appearance: d.appearance,
      speech: d.speech,
      background: d.background,
      core: { ...d.core },
      notes: `${p.motif}\n来历：${d.background}`,
      status: { location: `青楼·${zone.name}`, mood: d.mood },
      origin: "brothel-seed",
      // 过日子 + 手上有件事：原系统挑自主章的两道硬门槛（shouldLive / focusList 的 `s.pursuit`）
      live: true,
      ...(life
        ? { pursuit: { what: life.what, step: 0, of: life.of, since: 1, place: `青楼·${zone.name}` } }
        : {}),
    };
  }
  return out;
}

/** 把青楼驻场落成角色卡：只补缺，不覆盖已有档案；返回新 sheets 与本次补进的名字。 */
export function ensureBrothelCast(sheets: Record<string, any> | null | undefined): {
  sheets: Record<string, any>;
  added: string[];
  /** 老存档里已补过、但缺了「过日子 / 手上有件事」的 brothel-seed 卡：本次补齐的名字 */
  upgraded: string[];
} {
  const base = sheets && typeof sheets === "object" && !Array.isArray(sheets) ? sheets : {};
  const out: Record<string, any> = { ...base };
  const added: string[] = [];
  const upgraded: string[] = [];
  const seed = brothelSheetsSeed();
  for (const [name, card] of Object.entries(seed)) {
    if (!out[name]) {
      out[name] = card;
      added.push(name);
    } else if (out[name]?.origin === "brothel-seed") {
      // 只修自己种下的卡（origin === "brothel-seed"），且只在缺字段时补——绝不覆盖推演已经改过的东西
      const cur = out[name] as Record<string, any>;
      let touched = false;
      const next = { ...cur };
      // 只迁移原驻场种子的旧默认值，保留自订头衔、经历、金额与关系。
      const oldName="听雨楼";
      if(name===BROTHEL_KEEPER && cur.role==="楼主") { next.role=card.role;touched=true; }
      if(cur.title===oldName+" · "+(name===BROTHEL_KEEPER?"楼主":card.role)){
        next.title=card.title;touched=true;
      }
      const oldSite=String((card.status as {location:string}).location).replace(/^青楼/,oldName);
      if(cur.status?.location===oldSite){
        next.status={...cur.status,location:(card.status as {location:string}).location};touched=true;
      }
      if(cur.pursuit?.place===oldSite){
        next.pursuit={...cur.pursuit,place:(card.status as {location:string}).location};touched=true;
      }
      for(const key of ["personality","notes","background","core"]){
        if(card[key] && JSON.stringify(cur[key])===JSON.stringify(card[key]).replaceAll("青楼",oldName)){
          if(JSON.stringify(cur[key])!==JSON.stringify(card[key])){next[key]=card[key];touched=true;}
        }
      }
      if(cur.live!==false)for(const field of ["name","role","title","gender","age","personality","appearance","background","speech","core","rainHair","attire"]){
        if((cur[field]==null||cur[field]==="")&&card[field]!=null){next[field]=card[field];touched=true;}
      }
      if (typeof cur.live !== "boolean") {
        next.live = true;
        touched = true;
      }
      if (!cur.pursuit && (card as Record<string, any>).pursuit) {
        next.pursuit = (card as Record<string, any>).pursuit;
        touched = true;
      }
      if (touched) {
        out[name] = next;
        upgraded.push(name);
      }
    }
  }
  return { sheets: out, added, upgraded };
}

export function peopleInRoom(room: BrothelRoomId): BrothelPersona[] {
  return BROTHEL_PEOPLE.filter((p) => p.room === room);
}

export function zoneDefOf(room: BrothelRoomId): BrothelZoneDef {
  return BROTHEL_ZONES.find((z) => z.id === room) || BROTHEL_ZONES[0];
}

export function isBrothelRoomId(v: unknown): v is BrothelRoomId {
  return typeof v === "string" && (BROTHEL_ROOM_IDS as readonly string[]).includes(v);
}

// ---------- 归一化 ----------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 80): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown, fallback: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const int = (v: unknown, fallback: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.round(num(v, fallback))));
const clamp = (v: unknown, fallback: number, min: number, max: number): number => Math.min(max, Math.max(min, num(v, fallback)));
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function normalizeMember(raw: unknown): BrothelMember | null {
  if (!isObj(raw)) return null;
  const name = str(raw.name, 40);
  if (!name) return null;
  const tier: BrothelTier = (BROTHEL_TIERS as readonly string[]).includes(String(raw.tier)) ? (raw.tier as BrothelTier) : "粗使";
  const entry: BrothelEntryKind = (BROTHEL_ENTRIES as readonly string[]).includes(String(raw.entry)) ? (raw.entry as BrothelEntryKind) : "willing";
  const cRaw = isObj(raw.contract) ? raw.contract : {};
  const kindRaw = str(cRaw.kind, 8);
  const contract: BrothelContract = {
    kind: kindRaw === "死契" || kindRaw === "学徒契" || kindRaw === "活契" ? kindRaw : "活契",
    shareHouse: clamp(cRaw.shareHouse, 0.7, 0, 1),
    shareSelf: clamp(cRaw.shareSelf, 0.3, 0, 1),
    redeemPrice: int(cRaw.redeemPrice, 0, 0, 1_000_000_000),
    ...(cRaw.termDays != null ? { termDays: int(cRaw.termDays, 0, 0, 100_000) } : {}),
  };
  let custody: BrothelMember["custody"];
  if (isObj(raw.custody)) {
    const methodRaw = str(raw.custody.method, 20);
    const method: BrothelCustodyPatch["custody"]["method"] = (BROTHEL_ENTRIES as readonly string[]).includes(methodRaw)
      ? (methodRaw as BrothelCustodyPatch["custody"]["method"])
      : (entry as BrothelCustodyPatch["custody"]["method"]);
    custody = {
      held: raw.custody.held === true,
      guarded: raw.custody.guarded === true,
      guardStrength: int(raw.custody.guardStrength, 0, 0, 100),
      escapeRisk: int(raw.custody.escapeRisk, 0, 0, 100),
      method,
      place: str(raw.custody.place, 30) || "brothel",
      satiety: int(raw.custody.satiety, 60, 0, 100),
      health: int(raw.custody.health, 80, 0, 100),
    };
  }
  return {
    name,
    tier,
    entry,
    joinedRound: int(raw.joinedRound, 0, 0, 1_000_000_000),
    room: isBrothelRoomId(raw.room) ? raw.room : "hall",
    contract,
    ...(custody ? { custody } : {}),
    ...(str(raw.note, 120) ? { note: str(raw.note, 120) } : {}),
    ...(raw.served != null ? { served: int(raw.served, 0, 0, 1_000_000) } : {}),
    ...(raw.privatePurse != null ? { privatePurse: int(raw.privatePurse, 0, 0, 1_000_000_000) } : {}),
  };
}

function normalizeProject(raw: unknown): BrothelProject | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id, 40) || `p_${str(raw.name, 24).replace(/\s+/g, "_")}`;
  const name = str(raw.name, 40);
  if (!name) return null;
  const customer = raw.customer === "男客" || raw.customer === "女客" ? raw.customer : "不限";
  const intensity = [1, 2, 3].includes(Number(raw.intensity)) ? (Number(raw.intensity) as 1 | 2 | 3) : 1;
  return {
    id,
    name,
    customer,
    tags: arr(raw.tags).map((t) => str(t, 40)).filter(Boolean).slice(0, 24),
    intensity,
    price: int(raw.price, 0, 0, 1_000_000_000),
    ...(raw.limitPerShift != null ? { limitPerShift: int(raw.limitPerShift, 0, 0, 999) } : {}),
    active: raw.active !== false,
    ...(str(raw.note, 160) ? { note: str(raw.note, 160) } : {}),
  };
}

function normalizeShift(raw: unknown): BrothelShift | null {
  if (!isObj(raw)) return null;
  return {
    day: int(raw.day, 1, 1, 1_000_000),
    period: int(raw.period, 0, 0, 3),
    members: arr(raw.members).map((m) => str(m, 40)).filter(Boolean).slice(0, 80),
    income: int(raw.income, 0, 0, 1_000_000_000),
    houseShare: int(raw.houseShare, 0, 0, 1_000_000_000),
    selfShare: int(raw.selfShare, 0, 0, 1_000_000_000),
    ...(str(raw.note, 160) ? { note: str(raw.note, 160) } : {}),
  };
}

function normalizeLedgerEntry(raw: unknown): BrothelLedgerEntry | null {
  if (!isObj(raw)) return null;
  const kindRaw = str(raw.kind, 12);
  const kind: BrothelLedgerEntry["kind"] =
    kindRaw === "income" || kindRaw === "redeem" || kindRaw === "advance" || kindRaw === "fine" ? kindRaw : "other";
  return {
    at: int(raw.at, 0, 0, Number.MAX_SAFE_INTEGER),
    round: int(raw.round, 0, 0, 1_000_000_000),
    kind,
    amount: int(raw.amount, 0, -1_000_000_000, 1_000_000_000),
    note: str(raw.note, 160),
  };
}

function normalizeEvent(raw: unknown): BrothelEvent | null {
  if (!isObj(raw)) return null;
  const kindRaw = str(raw.kind, 12);
  const kinds: ReadonlyArray<BrothelEvent["kind"]> = ["enter", "leave", "move", "intake", "assess", "project", "tick", "redeem"];
  const kind: BrothelEvent["kind"] = (kinds as readonly string[]).includes(kindRaw) ? (kindRaw as BrothelEvent["kind"]) : "other";
  const text = str(raw.text, 200);
  if (!text) return null;
  return { at: int(raw.at, 0, 0, Number.MAX_SAFE_INTEGER), round: int(raw.round, 0, 0, 1_000_000_000), kind, text };
}

const compact = <T>(list: Array<T | null>, cap: number): T[] => list.filter((x): x is T => x !== null).slice(-cap);

/**
 * 读存档 -> 青楼状态。未写过（或不是对象）返回 null：老存档不凭空多出这个键。
 * 字段缺失/被写坏时不抛错：回到保守默认（分区回花厅、分成楼七她三、契约活契）。
 */
export function normalizeBrothelState(raw: unknown): BrothelState | null {
  if (!isObj(raw)) return null;
  return {
    houseName: str(raw.houseName,30)==="听雨楼" ? BROTHEL_NAME : str(raw.houseName, 30) || BROTHEL_NAME,
    entered: raw.entered === true,
    enteredRound: int(raw.enteredRound, 0, 0, 1_000_000_000),
    bannedUntilRound: int(raw.bannedUntilRound, 0, 0, 1_000_000_000),
    room: isBrothelRoomId(raw.room) ? raw.room : "hall",
    members: compact(arr(raw.members).map(normalizeMember), BROTHEL_CAPS.members),
    projects: compact(arr(raw.projects).map(normalizeProject), BROTHEL_CAPS.projects),
    shifts: compact(arr(raw.shifts).map(normalizeShift), BROTHEL_CAPS.shifts),
    ledger: compact(arr(raw.ledger).map(normalizeLedgerEntry), BROTHEL_CAPS.ledger),
    events: compact(arr(raw.events).map(normalizeEvent), BROTHEL_CAPS.events),
    updatedAt: int(raw.updatedAt, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

export function emptyBrothelState(): BrothelState {
  return { houseName: BROTHEL_NAME, entered: false, enteredRound: 0, bannedUntilRound: 0, room: "hall", members: [], projects: [], shifts: [], ledger: [], events: [], updatedAt: 0 };
}

// ---------- 进出与走动（M1 的全部动作） ----------

export interface BrothelActionOutcome {
  state: BrothelState;
  changed: boolean;
  note: string;
  error?: string;
}

function stamp(round: number, now?: number): { round: number; now: number } {
  const r = Math.max(1, Math.round(Number(round) || 1));
  return { round: r, now: typeof now === "number" && Number.isFinite(now) ? now : Date.now() };
}

function withEvent(state: BrothelState, e: BrothelEvent): BrothelState {
  return { ...state, events: [...state.events, e].slice(-BROTHEL_CAPS.events) };
}

/** 进楼：只从正门进，落在花厅。已在楼里则原样返回（幂等，不刷事件）。 */
export function enterBrothel(state: BrothelState, opts: { round: number; now?: number }): BrothelActionOutcome {
  const { round, now } = stamp(opts.round, opts.now);
  if (state.entered) return { state, changed: false, note: `你已经在${state.houseName}里了。` };
  if (state.bannedUntilRound > round) {
    return {
      state,
      changed: false,
      note: "",
      error: `九娘拦在门内：闹过事的人，${state.bannedUntilRound - round + 1} 轮之内不许再踏进青楼。`,
    };
  }
  const next = withEvent(
    { ...state, entered: true, enteredRound: round, bannedUntilRound: 0, room: "hall", updatedAt: now },
    { at: now, round, kind: "enter", text: "推门进了青楼，落在花厅。" },
  );
  return { state: next, changed: true, note: "你推开了青楼的门，暖香与琵琶声扑面而来。" };
}

/** 出楼：保留此刻所在分区作「上次离开的地方」，下次再进仍从花厅起。 */
export function leaveBrothel(state: BrothelState, opts: { round: number; now?: number }): BrothelActionOutcome {
  const { round, now } = stamp(opts.round, opts.now);
  if (!state.entered) return { state, changed: false, note: "你本就不在楼里。" };
  const next = withEvent({ ...state, entered: false, updatedAt: now }, { at: now, round, kind: "leave", text: "掀帘出了青楼。" });
  return { state: next, changed: true, note: "你掀帘出了青楼，身后的琵琶声渐远。" };
}

/** 在楼里换一处走动：必须是九区之一；原地踏步不写事件。 */
export function moveRoom(state: BrothelState, room: string, opts: { round: number; now?: number }): BrothelActionOutcome {
  const { round, now } = stamp(opts.round, opts.now);
  if (!isBrothelRoomId(room)) return { state, changed: false, note: "", error: "楼里没有这处地方。" };
  if (!state.entered) return { state, changed: false, note: "", error: "还没进楼，先推开青楼的门。" };
  const target = zoneDefOf(room);
  if (state.room === room) return { state, changed: false, note: `你已在${target.name}。` };
  const from = zoneDefOf(state.room).name;
  const next = withEvent(
    { ...state, room, updatedAt: now },
    { at: now, round, kind: "move", text: `从${from}走到了${target.name}。` },
  );
  return { state: next, changed: true, note: `你走进了${target.name}。` };
}

// ---------- 外界推演的后果：大闹青楼 → 被赶出去、禁入几轮 ----------

/** 这人是不是青楼驻场（九娘、铁牛、小满……）——外界推演回执里点到他/她们，才可能触发逐客。 */
export function isBrothelCastName(name: string): boolean {
  const n = String(name || "").trim();
  return BROTHEL_PEOPLE.some((p) => p.name === n);
}

/** 这一轮是不是还被青楼的逐客令关在门外。 */
export function isBrothelBanned(state: BrothelState | null | undefined, round: number): boolean {
  const r = Math.max(1, Math.round(Number(round) || 1));
  return !!state && state.bannedUntilRound > r;
}

export interface BrothelOutburstOutcome {
  state: BrothelState;
  /** 这一回真的被赶出去了（人本来就在楼里） */
  expelled: boolean;
  note: string;
}

/**
 * 在楼里闹到九娘/铁牛都翻了脸：当场逐出青楼，往后 BROTHEL_BAN_ROUNDS 轮不许再进。
 * 由 game-engine 的 `<world_patch>` 落地（bias 里青楼的人 tone=negative、strength≥2）+ alertDelta（地区关注度）
 * 触发；这里只改青楼自己的状态，不碰别家的键。
 */
export const BROTHEL_BAN_ROUNDS = 8;

export function applyBrothelOutburst(
  state: BrothelState,
  opts: { round: number; now?: number; reason?: string },
): BrothelOutburstOutcome {
  const { round, now } = stamp(opts.round, opts.now);
  if (!state.entered) {
    return { state, expelled: false, note: "人不在青楼里，这一闹没落在楼里。" };
  }
  const reason = String(opts.reason || "").trim() || "在楼里闹事";
  const until = Math.max(state.bannedUntilRound || 0, round + BROTHEL_BAN_ROUNDS);
  const next = withEvent(
    { ...state, entered: false, bannedUntilRound: until, updatedAt: now },
    {
      at: now,
      round,
      kind: "expel",
      text: `${reason}——被护院铁牛请出门去；九娘放了话：${BROTHEL_BAN_ROUNDS} 轮之内不许再踏进青楼。`,
    },
  );
  return {
    state: next,
    expelled: true,
    note: `你被赶出了青楼。九娘冷着脸放话：${BROTHEL_BAN_ROUNDS} 轮之内不许再踏进门。`,
  };
}

/**
 * 把外界推演 `<world_patch>.bias` 翻成青楼的逐客判定（纯函数）：
 * 人在楼里 + 回执里点了青楼驻场（九娘/铁牛/小满……）+ tone=negative + strength≥2 + 未和解 → 逐出、禁入八轮。
 * 只是口角、没闹到翻脸（strength 1 / 非 negative / resolved）不逐；不在楼里的人不逐。没触发返回 null。
 */
export function brothelOutburstFromBias(
  state: BrothelState | null | undefined,
  bias: ReadonlyArray<unknown> | null | undefined,
  round: number,
  now?: number,
): BrothelOutburstOutcome | null {
  if (!state || !state.entered) return null;
  const list = Array.isArray(bias) ? bias : [];
  const offending: string[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const b = raw as Record<string, unknown>;
    if (b.resolved === true) continue;
    const who = String(b.who || "").trim();
    if (!isBrothelCastName(who)) continue;
    if (String(b.tone || "").toLowerCase() !== "negative") continue;
    if (Number(b.strength || 0) < 2) continue;
    offending.push(who);
  }
  if (offending.length === 0) return null;
  const out = applyBrothelOutburst(state, {
    round,
    now,
    reason: `在青楼闹事，${Array.from(new Set(offending)).join("、")}都翻了脸`,
  });
  return out.expelled ? out : null;
}
