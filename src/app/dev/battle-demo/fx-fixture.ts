import type { FieldView } from "@/core/game/battle-formation";
import type { BattleRound } from "@/core/game/battle-types";

const HERO = "/portraits/ancient/spare-cold-swordsman.webp";
const RIVAL = "/portraits/ancient/spare-red-heroine.webp";
const ALLY = "/portraits/ancient/spare-cold-swordsman.webp";
const GUZHOU = "/portraits/ancient/baiheng.webp";
const MOYING = "/portraits/ancient/cuiyanzhou.webp";

/**
 * 战斗特效专项固定夹具（仅开发演示 /dev/battle-demo?mode=showcase&fixture=fx 用）。
 * 严格使用现有 FieldView / BattleRound 字段，不触碰正式路由、存档或判定逻辑。
 *
 * 默认四镜：
 *  1. 试探（虚招 feint，小伤）
 *  2. 格挡（招架 + 护体被动金钟罩吸收）
 *  3. 破防（phase: break，重创压退）
 *  4. 绝技（ultimate: true + signature 透劲 + technique.triggered: true）
 *
 * 扩展场景通过 ?scene= 指定（不传默认 main 四镜）：
 *  - swap：左右互换
 *  - protect：三人代挡（ally）
 *  - counter：反击接追击
 *  - hidden：暗器落空（闪避）+ 擦中
 *  - forms：四种绝技（透劲/追影/回澜/摧锋）各成功与失败
 *  - realm：高冲量压制（stagger）vs 低冲量护体散开（brace + absorbed）
 *  - spar：切磋收势（hp 归零但不演死亡）
 *  - masked：蒙面敌（未知境界、无底牌泄露）
 *  - heal：濒血后回血（前后 field 对比）
 *  - outfit：时装换装（portrait URL 变化）
 */
export type FxScene =
  | "main"
  | "ultimates"
  | "swap"
  | "protect"
  | "counter"
  | "hidden"
  | "forms"
  | "realm"
  | "spar"
  | "masked"
  | "heal"
  | "outfit";

export const FOUR_ULTIMATES = [
  {
    actor: "沈青",
    target: "陆云",
    portrait: HERO,
    opponent: RIVAL,
    art: "穿云掌",
    title: "透岳穿云",
    tone: "sun" as const,
    form: "透劲" as const,
    declaration: "这一掌，替旧账讨个公道。",
    scene: "沈青沉腰拧胯，劲力凝成一线直贯掌心。",
    reaction: "guard" as const,
  },
  {
    actor: "陆云",
    target: "沈青",
    portrait: RIVAL,
    opponent: HERO,
    art: "飞花剑谱",
    title: "落樱斩月",
    tone: "petal" as const,
    form: "追影" as const,
    declaration: "花落之前，你已无路可退。",
    scene: "陆云挽剑旋身，花瓣裹挟冷锋折返。",
    reaction: "dodge" as const,
  },
  {
    actor: "顾舟",
    target: "沈青",
    portrait: GUZHOU,
    opponent: HERO,
    art: "断山刀",
    title: "沧澜断空",
    tone: "tide" as const,
    form: "回澜" as const,
    declaration: "浪起千丈，一刀平海。",
    scene: "顾舟横刀蓄潮，刀锋劈落卷起回澜。",
    reaction: "break" as const,
  },
  {
    actor: "墨影",
    target: "顾舟",
    portrait: MOYING,
    opponent: GUZHOU,
    art: "一阳指",
    title: "玄霜贯日",
    tone: "frost" as const,
    form: "摧锋" as const,
    declaration: "别眨眼，这一指已经到了。",
    scene: "墨影敛息凝指，寒芒聚于一点直透眉心。",
    reaction: "heavy" as const,
  },
];

const mainRounds: BattleRound[] = [
  {
    index: 1,
    moves: [
      {
        actor: "沈青",
        target: "陆云",
        side: "left",
        move: "断念拳",
        damage: 6,
        effect: "受击",
        phase: "strike",
        stance: "feint",
        effects: {
          delivery: "attack",
          feedback: "虚晃试探 · 先探中门",
          collision: { impulse: 0.25, speed: 1.1, distance: 0.12, stopMs: 110, rebound: 0.08, result: "glance" },
        },
        text: "沈青虚晃一拳，点到陆云肩前试探。",
      },
    ],
    narration: "第一合 · 试探：沈青虚招探路，一记轻拳试出陆云架势。",
  },
  {
    index: 2,
    moves: [
      {
        actor: "陆云",
        target: "沈青",
        side: "right",
        move: "飞花剑谱",
        damage: 4,
        effect: "招架",
        phase: "strike",
        stance: "steady",
        effects: {
          delivery: "attack",
          guardArt: "金钟罩",
          absorbed: 8,
          feedback: "金钟罩卸去8点来力",
          collision: { impulse: 0.42, speed: 1.3, distance: 0.14, stopMs: 130, rebound: 0.22, result: "brace" },
        },
        text: "陆云挽剑来攻，沈青横臂运起金钟罩硬生生架住。",
      },
    ],
    narration: "第二合 · 格挡：陆云剑光落至，沈青身前偏斜溅出火星，护体金钟罩卸去八点来力。",
  },
  {
    index: 3,
    moves: [
      {
        actor: "沈青",
        target: "陆云",
        side: "left",
        move: "烈阳掌",
        damage: 22,
        effect: "受击 · 破防",
        phase: "break",
        stance: "heavy",
        effects: {
          delivery: "attack",
          feedback: "沉劲压下 · 架势被破",
          collision: { impulse: 0.86, speed: 1.8, distance: 0.45, stopMs: 185, rebound: 0.12, result: "stagger" },
        },
        text: "沈青沉肩蓄势，烈阳掌重重拍开陆云剑架，震得对方脚下踉跄。",
      },
    ],
    narration: "第三合 · 破防：烈阳掌蓄势后砸下，陆云剑架先裂后散，被震退三步。",
  },
  {
    index: 4,
    moves: [
      {
        actor: "沈青",
        target: "陆云",
        side: "left",
        move: "穿云掌",
        damage: 34,
        effect: "招架",
        phase: "strike",
        stance: "heavy",
        ultimate: true,
        declaration: "这一掌，替旧账讨个公道。",
        signature: {
          title: "透岳穿云",
          line: "这一掌，替旧账讨个公道。",
          scene: "沈青沉腰拧胯，劲力凝成一线直贯掌心。",
          form: "透劲",
          tone: "sun",
          art: "穿云掌",
        },
        effects: {
          delivery: "attack",
          technique: { triggered: true, result: "穿过守势 12 点" },
          feedback: "透劲 · 穿过守势 12 点",
          collision: { impulse: 0.96, speed: 2.1, distance: 0.56, stopMs: 210, rebound: 0.14, result: "stagger" },
        },
        text: "沈青喝道：「这一掌，替旧账讨个公道！」透劲穿过陆云格挡，直透背后。",
      },
    ],
    narration: "第四合 · 绝技：沈青催动「透岳穿云」，细劲穿透护势，留下一道清晰余韵。",
  },
];

const extendedRounds: Record<Exclude<FxScene, "main">, BattleRound[]> = {
  ultimates: FOUR_ULTIMATES.map((u, i) => ({
    index: i + 1,
    moves: [
      {
        actor: u.actor,
        target: u.target,
        side: i % 2 === 0 ? ("left" as const) : ("right" as const),
        move: u.art,
        damage: 28 + i * 2,
        effect: u.reaction === "guard" ? "招架" : u.reaction === "break" ? "受击 · 破防" : "受击",
        phase: u.reaction === "break" ? ("break" as const) : ("strike" as const),
        stance: "heavy" as const,
        ultimate: true,
        declaration: u.declaration,
        signature: {
          title: u.title,
          line: u.declaration,
          scene: u.scene,
          form: u.form,
          tone: u.tone,
          art: u.art,
        },
        effects: {
          delivery: u.art === "一阳指" ? "ranged" : "attack",
          technique: { triggered: true, result: `${u.form}已成` },
          collision: { impulse: 0.92, speed: 2.0, distance: 0.5, stopMs: 200, rebound: 0.14, result: "stagger" },
        },
        text: `${u.actor}施展「${u.title}」：${u.declaration}`,
      },
    ],
    narration: `第 ${i + 1} 式 · ${u.actor}「${u.title}」（${u.art} · ${u.form}）`,
  })),
  swap: [
    {
      index: 1,
      moves: [
        {
          actor: "陆云",
          target: "沈青",
          side: "left",
          move: "回浪剑",
          damage: 14,
          effect: "受击",
          phase: "strike",
          stance: "steady",
          effects: { delivery: "attack" },
          text: "陆云从左侧直取沈青。",
        },
      ],
      narration: "左右互换：陆云居左、沈青居右，锚点重新测量。",
    },
  ],
  protect: [
    {
      index: 1,
      moves: [
        {
          actor: "陆云",
          target: "顾舟",
          ally: "沈青",
          side: "right",
          move: "一阳指",
          damage: 9,
          effect: "挡刀",
          phase: "protect",
          stance: "heavy",
          effects: { delivery: "ranged", guardArt: "铁布衫", absorbed: 6 },
          text: "顾舟横步切入来路，替沈青硬接了一记隔空指劲。",
        },
      ],
      narration: "三人代挡：援护者顾舟切入受力线替沈青接招。",
    },
  ],
  counter: [
    {
      index: 1,
      moves: [
        {
          actor: "陆云",
          target: "沈青",
          side: "right",
          move: "断念拳",
          damage: 10,
          effect: "受击",
          phase: "strike",
          text: "陆云先手一拳。",
        },
        {
          actor: "沈青",
          target: "陆云",
          side: "left",
          move: "回浪剑",
          damage: 16,
          effect: "反击",
          phase: "counter",
          text: "沈青反手一剑调转攻守。",
        },
        {
          actor: "沈青",
          target: "陆云",
          side: "left",
          move: "穿云掌",
          damage: 11,
          effect: "追击",
          phase: "combo",
          text: "沈青乘势追击一掌。",
        },
      ],
      narration: "反击接追击：攻守方向调转，追击紧接上一拍。",
    },
  ],
  hidden: [
    {
      index: 1,
      moves: [
        {
          actor: "陆云",
          target: "沈青",
          side: "right",
          move: "飞镖",
          damage: 0,
          effect: "闪避",
          phase: "strike",
          effects: { delivery: "hidden", byFootwork: true },
          text: "三枚飞镖破空而至，沈青踏风侧身避开。",
        },
        {
          actor: "陆云",
          target: "沈青",
          side: "right",
          move: "雨隙指",
          damage: 5,
          effect: "擦中",
          phase: "strike",
          effects: { delivery: "ranged" },
          text: "指劲擦着肩头掠过，留下一道窄痕。",
        },
      ],
      narration: "暗器落空与擦中：细快飞镖从空处掠过，指劲仅擦出一道窄痕。",
    },
  ],
  forms: [
    {
      index: 1,
      moves: [
        {
          actor: "沈青", target: "陆云", side: "left", move: "穿云掌", damage: 24, effect: "招架", ultimate: true,
          declaration: "破开守势。",
          signature: { title: "一线透岳", line: "破开守势。", scene: "凝劲成针。", form: "透劲", tone: "sun", art: "穿云掌" },
          effects: { delivery: "attack", technique: { triggered: true, result: "穿过守势 9 点" } },
          text: "透劲成功穿过格挡。",
        },
        {
          actor: "陆云", target: "沈青", side: "right", move: "穿云掌", damage: 8, effect: "招架", ultimate: true,
          declaration: "看我一击。",
          signature: { title: "暗透掌", line: "看我一击。", scene: "掌势斜落。", form: "透劲", tone: "frost", art: "穿云掌" },
          effects: { delivery: "attack", technique: { triggered: false, result: "劲力被卸尽" } },
          text: "透劲未触发，劲力被卸尽。",
        },
      ],
      narration: "绝技对照：透劲成功与失败。",
    },
    {
      index: 2,
      moves: [
        {
          actor: "沈青", target: "陆云", side: "left", move: "飞花剑谱", damage: 18, effect: "擦中", ultimate: true,
          declaration: "无处可避。",
          signature: { title: "追影斜花", line: "无处可避。", scene: "踏步折返。", form: "追影", tone: "petal", art: "飞花剑谱" },
          effects: { delivery: "attack", technique: { triggered: true, result: "封住退路，擦中" } },
          text: "追影沿闪避方向折返。",
        },
        {
          actor: "陆云", target: "沈青", side: "right", move: "飞花剑谱", damage: 0, effect: "闪避", ultimate: true,
          declaration: "留步。",
          signature: { title: "落影剑", line: "留步。", scene: "剑随风起。", form: "追影", tone: "wind", art: "飞花剑谱" },
          effects: { delivery: "attack", technique: { triggered: false, result: "压缩退路，仍被避开" } },
          text: "追影落空。",
        },
      ],
      narration: "绝技对照：追影成功与失败。",
    },
    {
      index: 3,
      moves: [
        {
          actor: "沈青", target: "陆云", side: "left", move: "回浪剑", damage: 26, effect: "受击", ultimate: true,
          declaration: "潮回。",
          signature: { title: "回澜叠浪", line: "潮回。", scene: "收腕引潮。", form: "回澜", tone: "tide", art: "回浪剑" },
          effects: { delivery: "attack", technique: { triggered: true, result: "回气 12" } },
          text: "回澜气流收回出招者。",
        },
        {
          actor: "陆云", target: "沈青", side: "right", move: "断念拳", damage: 20, effect: "破防", phase: "break", ultimate: true,
          declaration: "断。",
          signature: { title: "摧锋裂阵", line: "断。", scene: "沉拳压锋。", form: "摧锋", tone: "ember", art: "断念拳" },
          effects: { delivery: "attack", technique: { triggered: true, result: "震散架势，露出破绽" } },
          text: "摧锋打断受力姿态。",
        },
      ],
      narration: "绝技对照：回澜与摧锋。",
    },
  ],
  realm: [
    {
      index: 1,
      moves: [
        {
          actor: "陆云", target: "沈青", side: "right", move: "穿云掌", damage: 2, effect: "招架",
          effects: {
            delivery: "attack", guardArt: "金钟罩", absorbed: 12,
            collision: { impulse: 0.12, speed: 0.8, distance: 0.04, stopMs: 90, rebound: 0.35, result: "brace" },
          },
          text: "招式在护体前散开。",
        },
        {
          actor: "沈青", target: "陆云", side: "left", move: "烈阳掌", damage: 32, effect: "受击 · 破防", phase: "break", stance: "heavy",
          effects: {
            delivery: "attack",
            collision: { impulse: 1.0, speed: 2.2, distance: 0.65, stopMs: 220, rebound: 0.1, result: "stagger" },
          },
          text: "强方起手克制、落点沉重，压退对方并激起余波。",
        },
      ],
      narration: "境界差（冲量降级表达）：弱方劲散 vs 强方沉压。",
    },
  ],
  spar: [
    {
      index: 1,
      moves: [
        {
          actor: "沈青", target: "陆云", side: "left", move: "缺页掌", damage: 40, effect: "受击", phase: "strike", stance: "steady",
          effects: { delivery: "attack" },
          text: "沈青收势停掌，点到为止。",
        },
      ],
      narration: "切磋收势：血量归零仅演收手，不演死亡。",
    },
  ],
  masked: [
    {
      index: 1,
      moves: [
        {
          actor: "黑衣人", target: "沈青", side: "right", move: "暗器", damage: 9, effect: "受击",
          effects: { delivery: "hidden" },
          text: "蒙面人自暗处甩出一枚暗器。",
        },
      ],
      narration: "蒙面敌：隐藏境界、敌方战势与未亮底牌。",
    },
  ],
  heal: [
    {
      index: 1,
      moves: [
        {
          actor: "沈青", target: "沈青", side: "left", move: "归元吐纳法", damage: 0, effect: "回气",
          effects: { delivery: "light", feedback: "调息回血" },
          text: "沈青沉息调元，气血渐复。",
        },
      ],
      narration: "濒血恢复：血条从缺口回填。",
    },
  ],
  outfit: [
    {
      index: 1,
      moves: [
        {
          actor: "沈青", target: "沈青", side: "left", move: "换装", damage: 0, effect: "静",
          effects: { delivery: "light" },
          text: "沈青整理衣冠。",
        },
      ],
      narration: "时装切换：仅淡入新装，不触发永久升级反馈。",
    },
  ],
};

export function makeFxField(scene: FxScene = "main", revision = 10): FieldView {
  const isSwap = scene === "swap";
  const isProtect = scene === "protect";
  const isUltimates = scene === "ultimates";
  const isSpar = scene === "spar";
  const isMasked = scene === "masked";
  const isHeal = scene === "heal";
  const isOutfit = scene === "outfit";

  const fighters: FieldView["fighters"] = isUltimates
    ? [
        { id: "p0", name: "沈青", side: "left", hp: 96, max: 100, qi: 40, maxQi: 48, momentum: 2, masked: false, portrait: HERO },
        { id: "p1", name: "陆云", side: "right", hp: 88, max: 100, qi: 40, maxQi: 48, momentum: 2, masked: false, portrait: RIVAL },
        { id: "p2", name: "顾舟", side: "left", hp: 92, max: 100, qi: 40, maxQi: 48, momentum: 2, masked: false, portrait: GUZHOU },
        { id: "p3", name: "墨影", side: "right", hp: 90, max: 100, qi: 40, maxQi: 48, momentum: 2, masked: false, portrait: MOYING },
      ]
    : isProtect
    ? [
        { id: "p0", name: "沈青", side: "left", hp: 82, max: 100, qi: 36, maxQi: 48, momentum: 2, masked: false, portrait: HERO },
        { id: "p2", name: "顾舟", side: "left", hp: 70, max: 100, qi: 28, maxQi: 40, momentum: 0, masked: false, portrait: ALLY },
        { id: "p1", name: "陆云", side: "right", hp: 90, max: 100, qi: 30, maxQi: 40, momentum: 0, masked: false, portrait: RIVAL },
      ]
    : [
        {
          id: "p0",
          name: isSwap ? "陆云" : "沈青",
          side: "left",
          hp: isHeal ? 22 : isOutfit ? 88 : 96,
          max: 100,
          qi: 36,
          maxQi: 48,
          momentum: 3,
          masked: false,
          portrait: isSwap ? RIVAL : HERO,
        },
        {
          id: "p1",
          name: isSwap ? "沈青" : isMasked ? "黑衣人" : "陆云",
          side: "right",
          hp: isSpar ? 0 : 62,
          max: 100,
          qi: 40,
          maxQi: 40,
          momentum: 2,
          masked: isMasked,
          portrait: isSwap ? HERO : RIVAL,
        },
      ];

  const rounds = scene === "main" ? mainRounds : extendedRounds[scene];

  return {
    id: `fx-demo-${scene}`,
    sessionId: "fx-demo-session",
    revision,
    venue: isSpar ? "spar" : "street",
    place: isSpar ? "演武场" : "渡口",
    clock: "酉时",
    night: scene === "masked",
    fighters,
    queue: ["p0", "p1"],
    me: "p0",
    spent: {},
    skills: ["穿云掌", "断念拳", "烈阳掌", "飞花剑谱", "回浪剑", "凌波微步"],
    footwork: ["凌波微步"],
    guardArts: ["金钟罩"],
    aliases: {},
    bag: [],
    ground: [],
    rounds,
    ultimates: {
      [fighters[0].name]: {
        line: "这一掌，替旧账讨个公道。",
        art: "穿云掌",
        drafted: true,
        signature: {
          title: "透岳穿云",
          line: "这一掌，替旧账讨个公道。",
          scene: "沈青沉腰拧胯，劲力凝成一线直贯掌心。",
          form: "透劲",
          tone: "sun",
          art: "穿云掌",
        },
      },
    },
  };
}
