"use client";
/**
 * /action-studio —— 听雨楼侍奉面板（含只卖艺区分 & 高潮/射精值）× 地牢调教面板 UI × 22 动作轨道 × 趣味歇息
 */
import { useMemo, useState } from "react";
import { ActionStage3D } from "@/components/game/saga/ActionStage3D";
import {
  ACTION_SLOTS,
  ACTION_TIER_META,
  groupActionSlotsByTier,
  resolveActionForButton,
  type ActionPhase,
  type ActionSlotKey,
  type ActionTier,
} from "@/core/game/action-model-registry";
import {
  REST_ACTIVITIES,
  executeRestActivity,
  type RestActivityId,
  type RestExecutionResult,
} from "@/core/game/rest-activities";
import type { RoomSkinPresetId } from "@/core/game/room-skin-kit";
import "./action-studio.css";

type StudioTab = "brothel" | "dungeon" | "actions" | "rest";
type ZoneId = "hall" | "chamber" | "loft" | "yard" | "bath" | "room" | "ledger" | "alley" | "quiet";
type GuestId = "liumian" | "xie" | "shen" | "baiheng";

const ZONES: Array<{ id: ZoneId; glyph: string; name: string; sub: string; skin: RoomSkinPresetId; slot: ActionSlotKey }> = [
  { id: "chamber", glyph: "雅", name: "雅间", sub: "私谈 · 行令 · 合欢", skin: "palace_crimson", slot: "titjob" },
  { id: "hall", glyph: "厅", name: "花厅", sub: "前厅 · 迎客 · 听闻", skin: "palace_vermilion", slot: "brothel_tea" },
  { id: "loft", glyph: "阁", name: "花阁", sub: "白蘅 · 抚琴 · 论价", skin: "palace_jade", slot: "brothel_qin" },
  { id: "yard", glyph: "院", name: "教习院", sub: "七艺研习 · 升阶", skin: "wealthy_garden", slot: "brothel_dance" },
  { id: "bath", glyph: "浴", name: "梳妆浴房", sub: "温汤洗尘 · 去痕", skin: "wealthy_garden", slot: "bath_care" },
  { id: "room", glyph: "厢", name: "厢房", sub: "枕边话 · 偷掖被", skin: "common_cottage", slot: "sleep_tease_wake" },
  { id: "ledger", glyph: "账", name: "账房", sub: "分成 · 私账 · 赎身", skin: "common_shop", slot: "brothel_games" },
  { id: "alley", glyph: "暗", name: "后门暗巷", sub: "来客 · 劫财 · 劫色", skin: "wealthy_manor", slot: "wall_press" },
  { id: "quiet", glyph: "静", name: "静室", sub: "规矩 · 受缚 · 疗伤", skin: "common_shop", slot: "bound_struggle" },
];

const GUESTS: Record<GuestId, {
  id: GuestId;
  name: string;
  role: string;
  gender: "female" | "male";
  policy: "private" | "art_only" | "gated";
  badge: string;
  work: string;
  defaultSlot: ActionSlotKey;
  defaultSkin: RoomSkinPresetId;
}> = {
  liumian: { id: "liumian", name: "柳眠", role: "红倌 · 可议私邀", gender: "female", policy: "private", badge: "可私邀 · 含高潮/射精值", work: "雨过西窗", defaultSlot: "titjob", defaultSkin: "palace_crimson" },
  xie: { id: "xie", name: "谢折枝", role: "男侍 · 可议私邀", gender: "male", policy: "private", badge: "男体向 · 含射精值/寸止", work: "松火分茶", defaultSlot: "cowgirl", defaultSkin: "wealthy_manor" },
  shen: { id: "shen", name: "沈听澜", role: "客座花魁 · 清倌", gender: "female", policy: "art_only", badge: "只卖艺不卖身", work: "旧渡春潮", defaultSlot: "brothel_qin", defaultSkin: "palace_jade" },
  baiheng: { id: "baiheng", name: "白蘅", role: "三层花魁 · 隔帘琴席", gender: "female", policy: "gated", badge: "门槛未满 · 可解锁", work: "隔帘听雨", defaultSlot: "brothel_qin", defaultSkin: "palace_jade" },
};

const PRIVATE_GROUPS: Array<{ title: string; items: Array<{ id: string; label: string; cost: number; delta: number; wish?: boolean; reply: string }> }> = [
  {
    title: "抚慰挑逗",
    items: [
      { id: "titjob", label: "雪拥双峰 · 乳交", cost: 4, delta: 22, wish: true, reply: "她垂眼拢住胸前起伏贴合，指尖抵着你肩口轻喘：「这样……可合你意？」" },
      { id: "handjob", label: "纤纤玉手 · 手交", cost: 3, delta: 14, reply: "指腹沿脉络轻拢慢捻，呼吸跟着你的节奏微微发颤。" },
      { id: "footjob", label: "三寸金莲 · 足交", cost: 3, delta: 16, reply: "褪去罗袜的足弓软软抵上，脚趾羞怯地轻轻蜷起。" },
      { id: "nipple_play", label: "点绛 · 乳首", cost: 2, delta: 10, reply: "微凉指尖碾过胸口，喉间漏出压抑的轻哼。" },
    ],
  },
  {
    title: "口唇缠绵",
    items: [
      { id: "oral", label: "含英 · 口交", cost: 4, delta: 20, reply: "烛影压低，唇舌温热包裹上来，眼尾泛起一层薄红。" },
      { id: "deepthroat", label: "探骊珠 · 深喉", cost: 5, delta: 28, reply: "她轻咬唇角努力迎深，退开半寸时眼里带着湿漉漉的水光。" },
      { id: "cunnilingus", label: "采莲 · 舔阴", cost: 4, delta: 18, reply: "她抓紧身下的锦缎，腰肢忍不住微微拱起。" },
    ],
  },
  {
    title: "交合正戏",
    items: [
      { id: "cowgirl", label: "飞燕乘风 · 骑乘", cost: 5, delta: 26, reply: "腰胯起伏间烛影摇曳，呼吸渐渐急促失控。" },
      { id: "vaginal", label: "云雨 · 后入", cost: 5, delta: 24, reply: "塌腰伏在软枕间，声音软得几乎听不见。" },
      { id: "voluntary_sex", label: "鸳鸯交颈 · 传教士", cost: 5, delta: 22, reply: "十指相扣贴近呼吸，帘外雨声好像一下子远了。" },
      { id: "intercrural", label: "并蒂莲 · 素股", cost: 3, delta: 15, reply: "双腿并拢前后轻磨，既克制又勾人得紧。" },
    ],
  },
  {
    title: "进阶与留春",
    items: [
      { id: "wall_press", label: "菱花照影 · 壁咚", cost: 4, delta: 22, reply: "背贴微凉铜镜，热气洒在耳后，耳尖瞬间泛红。" },
      { id: "shy_undress", label: "罗衫半解 · 宽衣", cost: 2, delta: 10, reply: "手指搭上腰带迟疑半瞬，还是低着头轻轻解开了系结。" },
      { id: "edge_stroke", label: "轻拢慢捻 · 寸止", cost: 3, delta: 18, reply: "刚要推到顶峰便陡然放缓，惹得人呼吸全乱。" },
      { id: "edge_hold", label: "留春 · 急停", cost: 2, delta: -6, reply: "指尖按停在临界前一寸：「再等等……还不是时候。」" },
    ],
  },
];

const DUNGEON_GROUPS: Array<{ title: string; items: Array<{ id: string; label: string; hint: string; tDelta: number; aDelta: number; danger?: boolean; reply: string }> }> = [
  {
    title: "抚慰与口唇",
    items: [
      { id: "titjob", label: "抚慰链 · 乳交", hint: "协同手交/口交", tDelta: 18, aDelta: 22, reply: "柔软的触感一寸寸包裹上来，呼吸跟着乱了拍。" },
      { id: "oral", label: "口交链 · 口交", hint: "无孕风险", tDelta: 16, aDelta: 20, reply: "温热唇舌反复试探，眉梢泛红。" },
      { id: "footjob", label: "抚慰链 · 足交", hint: "低门槛非插入", tDelta: 12, aDelta: 15, reply: "足弓轻贴缓缓摩挲，脚趾微蜷。" },
      { id: "nipple_play", label: "乳首责 · 揉捏", hint: "男体敏感↑", tDelta: 14, aDelta: 6, reply: "指腹轻碾胸前，腰背瞬间绷直。" },
    ],
  },
  {
    title: "核心交合与专项",
    items: [
      { id: "cowgirl", label: "骑乘位 · 女上", hint: "双人同步升值", tDelta: 24, aDelta: 20, reply: "起伏节奏逐渐加快，烛火随床帷轻颤。" },
      { id: "vaginal", label: "插入链 · 性交", hint: "基础插入", tDelta: 20, aDelta: 24, reply: "温度攀升，喘息在暗牢里回荡。" },
      { id: "bead_push", label: "拉珠 · 推进一节", hint: "痛感随开发减缓", tDelta: 16, aDelta: 8, reply: "又推进一节，胀痛渐被滚烫热意化开。" },
      { id: "edge_stroke", label: "寸止挑战 · 撸动", hint: "到线 70 喊停", tDelta: 21, aDelta: 6, reply: "一下下推近红线，他手指死死抠紧衣料。" },
    ],
  },
  {
    title: "训诫与照护",
    items: [
      { id: "flog", label: "鞭刑", hint: "必有效 · 留痕", tDelta: 6, aDelta: 4, danger: true, reply: "鞭梢破空落下，肩背猛地一缩。" },
      { id: "soothe", label: "抚慰 · 降温", hint: "双人降值稳心", tDelta: -25, aDelta: -20, reply: "放慢动作轻声安抚，双方高潮/射精值回落。" },
      { id: "aftercare", label: "事后安抚 · 清理", hint: "清不应期回生命", tDelta: -30, aDelta: -25, reply: "擦汗喂水轻抱片刻，不应期清零。" },
      { id: "edge_hold", label: "寸止挑战 · 喊停", hint: "≥70 守住晋阶", tDelta: -14, aDelta: -8, reply: "卡在红线前猛地收手，全身发颤却成功守住。" },
    ],
  },
];

const INITIAL_SKILLS = [
  { key: "qin", label: "琴艺", lv: 2, xp: 14, next: 32, bonus: "献艺满意 +3" },
  { key: "qi", label: "棋艺", lv: 1, xp: 8, next: 20, bonus: "献艺满意 +0" },
  { key: "shu", label: "书法", lv: 1, xp: 12, next: 20, bonus: "献艺满意 +0" },
  { key: "hua", label: "绘画", lv: 2, xp: 6, next: 32, bonus: "献艺满意 +3" },
  { key: "service", label: "侍奉", lv: 3, xp: 20, next: 51, bonus: "实收 +6 文" },
  { key: "poem", label: "花魁诗词", lv: 2, xp: 18, next: 32, bonus: "讨喜度 +2" },
  { key: "song", label: "歌赋", lv: 1, xp: 10, next: 20, bonus: "打赏 +4 文" },
];

const DEMO_PARTNERS = [
  { name: "白蘅", role: "三层花魁", bg: "曾是书香门第千金，暗中在等一封旧信" },
  { name: "柳眠", role: "听雨红倌", bg: "悄悄攒着赎身私账，熟悉账房夜半动静" },
  { name: "谢折枝", role: "浴房男侍", bg: "原是逃荒来投，听过许多后门暗巷来客闲话" },
  { name: "", role: "独处", bg: "" },
];

function DualClimaxMeter({
  leftName,
  leftLabel,
  leftVal,
  leftEdge,
  rightName,
  rightLabel,
  rightVal,
  rightNote,
}: {
  leftName: string;
  leftLabel: string;
  leftVal: number;
  leftEdge?: number | null;
  rightName: string;
  rightLabel: string;
  rightVal: number;
  rightNote?: string;
}) {
  const toneOf = (n: number) => (n >= 90 ? "peak" : n >= 70 ? "hot" : "calm");
  return (
    <div className="ui-climax-dual" data-testid="studio-climax-dual">
      <div className={`ui-climax-card is-${toneOf(leftVal)}`}>
        <div className="ui-climax-head">
          <b>{leftName} · {leftLabel}</b>
          <span>{leftVal}/100{leftEdge ? ` · 寸止线 ${leftEdge}` : ""}</span>
        </div>
        <div className="ui-climax-track">
          <i style={{ width: `${leftVal}%` }} />
          {leftEdge ? <em className="ui-edge-tick" style={{ left: `${leftEdge}%` }} /> : null}
        </div>
      </div>
      <div className={`ui-climax-card is-${toneOf(rightVal)}`}>
        <div className="ui-climax-head">
          <b>{rightName} · {rightLabel}</b>
          <span>{rightVal}/100{rightNote ? ` · ${rightNote}` : ""}</span>
        </div>
        <div className="ui-climax-track">
          <i style={{ width: `${rightVal}%` }} />
        </div>
      </div>
    </div>
  );
}

export default function ActionStudioPage() {
  const [tab, setTab] = useState<StudioTab>("brothel");
  // 独立体验台使用虚构成年示例，正式面板只使用存档中的年龄和参与状态。
  const [previewMove,setPreviewMove] = useState("");
  const [zoneId, setZoneId] = useState<ZoneId>("chamber");
  const [guestId, setGuestId] = useState<GuestId>("liumian");
  const [baihengUnlocked, setBaihengUnlocked] = useState(false);
  const [seatMode, setSeatMode] = useState<"private" | "parlor">("private");
  const [slot, setSlot] = useState<ActionSlotKey>("titjob");
  const [phase, setPhase] = useState<ActionPhase>("fast");
  const [skinId, setSkinId] = useState<RoomSkinPresetId>("palace_crimson");

  // 青楼双人数值
  const [otherGauge, setOtherGauge] = useState(74);
  const [selfGauge, setSelfGauge] = useState(56);
  const [stamina, setStamina] = useState(66);
  const [health, setHealth] = useState(82);
  const [hygiene, setHygiene] = useState(55);
  const [marks, setMarks] = useState(2);
  const [balance, setBalance] = useState(1280);
  const [echoLog, setEchoLog] = useState<Array<{ title: string; reply: string; delta: string }>>([
    { title: "雪拥双峰 · 乳交", reply: "她垂眼拢住胸前起伏贴合，指尖抵着你肩口轻喘：「这样……可合你意？」", delta: "高潮值 +22 · 射精值 +18" },
  ]);

  // 地牢调教面板模拟状态
  const [dgGender, setDgGender] = useState<"female" | "male">("male");
  const [dgTargetGauge, setDgTargetGauge] = useState(76);
  const [dgActorGauge, setDgActorGauge] = useState(52);
  const [dgCount, setDgCount] = useState(1);
  const [dgEdgeStage, setDgEdgeStage] = useState(2);
  const [dgEcho, setDgEcho] = useState("点击上方调教按钮：右侧演出视窗与双人高潮值/射精值实时同步。");
  const dgEdgeLine = [70, 80, 88, 93][dgEdgeStage - 1] || 70;

  // 教习院 & 暗巷
  const [skills, setSkills] = useState(INITIAL_SKILLS);
  const [alleyEcho, setAlleyEcho] = useState("巷口黑灯瞎火，铁牛抱着臂靠在门框边。点下方按钮打探来客。");

  // 趣味歇息
  const [partnerIdx, setPartnerIdx] = useState(0);
  const [restChoices, setRestChoices] = useState<Record<string, string>>({});
  const [clues, setClues] = useState<string[]>([]);
  const [lastRest, setLastRest] = useState<RestExecutionResult | null>(null);

  const byTier = useMemo(() => groupActionSlotsByTier(), []);
  const activeZone = ZONES.find((z) => z.id === zoneId) || ZONES[0];
  const activeGuest = GUESTS[guestId];
  const guestAllowsPrivate = activeGuest.policy === "private" || (activeGuest.policy === "gated" && baihengUnlocked);
  const privateSeat = zoneId === "chamber" && guestAllowsPrivate && seatMode === "private";
  // 四个标签共用动作状态。清席只接受本席的才艺动作，跨标签也要重新判定。
  const publicAction = slot === "brothel_qin" || slot === "brothel_dance" || slot === "brothel_games" || slot === "brothel_tea";
  const seatSlot = !guestAllowsPrivate || seatMode === "parlor" ? (publicAction ? slot : "brothel_qin") : slot;
  const switchSeat = (mode: "parlor" | "private") => {
    setSeatMode(mode);
    setPreviewMove("");
    setSlot(mode === "parlor" ? "brothel_qin" : activeGuest.defaultSlot);
    setPhase(mode === "parlor" ? "slow" : "fast");
    setEchoLog([]);
  };
  const activePartner = DEMO_PARTNERS[partnerIdx] || DEMO_PARTNERS[0];

  const selectGuest = (id: GuestId) => {
    setGuestId(id);
    setPreviewMove("");
    const g = GUESTS[id];
    setSlot(g.defaultSlot);
    setSkinId(g.defaultSkin);
    const canPriv = g.policy === "private" || (g.policy === "gated" && baihengUnlocked);
    if (!canPriv) {
      setSeatMode("parlor");
      setPhase("slow");
      setEchoLog([
        {
          title: `${g.name} · 《${g.work}》`,
          reply: g.policy === "art_only" ? "她抱琵琶盈盈一礼：「今夜只奉清曲，请君慢品。」" : "隔帘轻响，她只问了句：「先生可是来听琴的？」",
          delta: g.policy === "art_only" ? "只卖艺 · 无私密数值" : "需达门槛方可掀帘",
        },
      ]);
    } else {
      setSeatMode("private");
      setPhase("fast");
      setOtherGauge(g.gender === "male" ? 78 : 68);
      setSelfGauge(g.gender === "male" ? 54 : 62);
      setEchoLog([
        {
          title: g.gender === "male" ? "飞燕乘风 · 骑乘" : "雪拥双峰 · 乳交",
          reply: g.gender === "male" ? "烛影低垂，他呼吸骤紧，腰背随之微绷。" : "她垂眼拢住胸前起伏贴合：「这样……可合你意？」",
          delta: g.gender === "male" ? "射精值 +20 · 高潮值 +15" : "高潮值 +22 · 射精值 +18",
        },
      ]);
    }
  };

  const selectZone = (z: typeof ZONES[number]) => {
    setZoneId(z.id);
    setPreviewMove("");
    setSlot(z.id === "chamber" ? (guestAllowsPrivate && seatMode === "private" ? activeGuest.defaultSlot : "brothel_qin") : z.slot);
    if (z.id !== zoneId) setEchoLog([]);
    setSkinId(z.skin);
    setPhase(z.id === "chamber" && guestAllowsPrivate && seatMode === "private" ? "fast" : "slow");
  };

  const triggerPrivateMove = (item: { id: string; label: string; cost: number; delta: number; reply: string }) => {
    if (!privateSeat) return;
    setPreviewMove(item.id);
    const mapped = resolveActionForButton(item.id);
    if (mapped) setSlot(mapped.slot);
    const nextOther = Math.max(0, Math.min(100, otherGauge + item.delta));
    const nextSelf = Math.max(0, Math.min(100, selfGauge + Math.round(item.delta * 0.78)));
    setOtherGauge(nextOther);
    setSelfGauge(nextSelf);
    setPhase(nextOther >= 92 ? "climax" : item.delta >= 20 ? "fast" : "slow");
    setStamina((v) => Math.max(0, v - item.cost));
    const oName = activeGuest.gender === "male" ? "射精值" : "高潮值";
    const sName = activeGuest.gender === "male" ? "高潮值" : "射精值";
    setEchoLog((prev) => [
      { title: item.label, reply: item.reply, delta: `${oName} ${item.delta >= 0 ? "+" : ""}${item.delta} · ${sName} ${item.delta >= 0 ? "+" : ""}${Math.round(item.delta * 0.78)}` },
      ...prev,
    ].slice(0, 4));
  };

  const runDungeonMove = (item: typeof DUNGEON_GROUPS[number]["items"][number]) => {
    setPreviewMove(item.id);
    const mapped = resolveActionForButton(item.id);
    if (mapped) setSlot(mapped.slot);
    const nextT = Math.max(0, Math.min(100, dgTargetGauge + item.tDelta));
    const nextA = Math.max(0, Math.min(100, dgActorGauge + item.aDelta));
    if (nextT >= 100) {
      setDgCount((c) => c + 1);
      setDgTargetGauge(18);
      setPhase("climax");
      setDgEcho(`${item.label}：已推至临界触发${dgGender === "male" ? "射精" : "高潮"}！累计次数 +1，数值回落。`);
    } else {
      setDgTargetGauge(nextT);
      setPhase(nextT >= 85 ? "climax" : item.tDelta >= 15 ? "fast" : "slow");
      setDgEcho(`${item.label}：${item.reply}`);
    }
    setDgActorGauge(nextA);
    if (item.id === "edge_hold" && dgTargetGauge >= dgEdgeLine) {
      setDgEdgeStage((st) => Math.min(4, st + 1));
    }
  };

  const practiceSkill = (key: string) => {
    setStamina((v) => Math.max(0, v - 6));
    setSkills((prev) =>
      prev.map((sk) => {
        if (sk.key !== key) return sk;
        let xp = sk.xp + 12;
        let lv = sk.lv;
        let next = sk.next;
        while (xp >= next) {
          xp -= next;
          lv += 1;
          next = Math.round(next * 1.55);
        }
        setEchoLog((log) => [
          { title: `教习院 · 练习${sk.label}`, reply: lv > sk.lv ? `云姑点头微笑：「有长进了，已升至 Lv.${lv}。」` : `反复研习后手感渐熟，经验 +12。`, delta: `体力 −6 · ${sk.label} Lv.${lv}` },
          ...log,
        ].slice(0, 4));
        return { ...sk, lv, xp, next };
      }),
    );
  };

  const runRest = (actId: RestActivityId) => {
    const act = REST_ACTIVITIES.find((a) => a.id === actId)!;
    const choiceId = restChoices[actId] || act.choices[0].id;
    const res = executeRestActivity({
      activityId: actId,
      choiceId,
      actorName: "你",
      partnerName: activePartner.name,
      stamina,
      health,
      day: 3,
      round: 5 + clues.length,
      seed: 13 + clues.length * 7,
      partnerRole: activePartner.role,
      partnerBackground: activePartner.bg,
    });
    setLastRest(res);
    if (!res.ok) return;
    setSlot(res.actionSlot);
    setSkinId(res.skinId);
    setPhase(choiceId === "tease" || choiceId === "kiss_quiet" ? "fast" : "slow");
    setStamina((v) => Math.min(100, v + res.staminaDelta));
    setHealth((v) => Math.min(100, v + res.healthDelta));
    if (res.hygieneFull) setHygiene(100);
    if (res.clearMarks) setMarks(0);
    if (res.intelClue) setClues((prev) => [res.intelClue!.claim, ...prev].slice(0, 5));
  };

  return (
    <main className="ui-page">
      <header className="ui-topbar">
        <div className="ui-brand">
          <span className="ui-plaque" aria-hidden="true">听</span>
          <div>
            <h1>听雨楼 × 地牢调教 · 演出联动预览</h1>
            <p>
              只卖艺绝无私密与高潮/射精条 · 体力 <b>{stamina}</b>/100 · 钱囊 <b>{balance.toLocaleString("zh-CN")}</b> 文
            </p>
          </div>
        </div>
        <div className="ui-top-actions">
          <div className="ui-tab-group" role="tablist" aria-label="工坊视图">
            <button type="button" role="tab" aria-pressed={tab === "brothel"} data-tab-btn="brothel" onClick={() => { if (tab !== "brothel") selectZone(activeZone); setTab("brothel"); }}>
              听雨楼 · 侍奉面板
            </button>
            <button type="button" role="tab" aria-pressed={tab === "dungeon"} data-tab-btn="dungeon" onClick={() => { setTab("dungeon"); setPreviewMove(""); setSlot("hand_foot_edge"); }}>
              地牢调教面板
            </button>
            <button type="button" role="tab" aria-pressed={tab === "actions"} data-tab-btn="actions" onClick={() => setTab("actions")}>
              22 动作一览
            </button>
            <button type="button" role="tab" aria-pressed={tab === "rest"} data-tab-btn="rest" onClick={() => setTab("rest")}>
              趣味歇息
            </button>
          </div>
        </div>
      </header>

      {tab === "brothel" && (
        <section className="ui-brothel-grid" data-testid="studio-brothel-ui">
          <nav className="ui-rail" aria-label="听雨楼九区导航">
            <div className="ui-rail-head">
              <b>楼内九区</b>
              <small>一区一活</small>
            </div>
            {ZONES.map((z) => (
              <button
                key={z.id}
                type="button"
                className={`ui-zone-btn${zoneId === z.id ? " active" : ""}`}
                data-studio-zone={z.id}
                onClick={() => selectZone(z)}
              >
                <span className="ui-zone-glyph">{z.glyph}</span>
                <span className="ui-zone-meta">
                  <b>{z.name}</b>
                  <small>{z.sub}</small>
                </span>
              </button>
            ))}
          </nav>

          <div className="ui-center-col">
            {/* 席上人物切换条：一键对比「可私邀有仪表」vs「只卖艺全隐藏」 */}
            <div className="ui-guest-strip" role="group" aria-label="切换席上人物">
              {(Object.keys(GUESTS) as GuestId[]).map((gid) => {
                const g = GUESTS[gid];
                const isArt = g.policy === "art_only";
                return (
                  <button
                    key={gid}
                    type="button"
                    aria-pressed={guestId === gid}
                    data-guest-btn={gid}
                    className={`ui-guest-pill${isArt ? " is-art" : g.policy === "gated" ? " is-gated" : ""}`}
                    onClick={() => selectGuest(gid)}
                  >
                    <b>{g.name}</b>
                    <small>{g.policy === "gated" && baihengUnlocked ? "已达标 · 可私邀" : g.badge}</small>
                  </button>
                );
              })}
            </div>

            <ActionStage3D
              actionSlot={seatSlot}
              phase={phase}
              skinId={skinId}
              stageHeight={320}
              actorNames={`你 · ${activeGuest.name}`}
              duetPair={privateSeat ? {
                agreed:true, action:previewMove,
                first:{name:"你",age:26,gender:activeGuest.gender==="male"?"female":"male"},
                second:{name:activeGuest.name,age:24,gender:activeGuest.gender},
              } : undefined}
              mirrorPair={privateSeat ? {
                first:{name:"你",gender:activeGuest.gender==="male"?"female":"male"},
                second:{name:activeGuest.name,gender:activeGuest.gender},
              } : undefined}
              showSkinPicker
              onPhaseChange={setPhase}
              onSkinChange={setSkinId}
            />

            {/* 严守规则：只卖艺/门槛未满绝不显示任何情动、高潮值或射精值 */}
            {privateSeat ? (
              <DualClimaxMeter
                leftName={activeGuest.name}
                leftLabel={activeGuest.gender === "male" ? "射精值" : "高潮值"}
                leftVal={otherGauge}
                leftEdge={activeGuest.gender === "male" ? 70 : null}
                rightName="你"
                rightLabel={activeGuest.gender === "male" ? "高潮值" : "射精值"}
                rightVal={selfGauge}
                rightNote={`余力 ${stamina}`}
              />
            ) : guestAllowsPrivate ? (
              <div className="ui-art-only-banner"><b>清席 · 赏艺与交谈</b><span>{activeGuest.name} · 《{activeGuest.work}》</span></div>
            ) : (
              <div className="ui-art-only-banner" data-testid="studio-art-only-banner">
                <b>{activeGuest.policy === "art_only" ? "清倌 · 只卖艺不卖身" : "隔帘琴席 · 私邀门槛未满"}</b>
                <span>
                  {activeGuest.policy === "art_only"
                    ? `${activeGuest.name}仅开放清谈、曲艺、行令，不展示任何合欢按钮、情动条或高潮/射精值。`
                    : "谈资 5/8 · 信任 22/35 · 好感 40/55。未达门槛前不展示私密合欢与高潮/射精值。"}
                </span>
                {activeGuest.policy === "gated" && (
                  <button type="button" className="ui-btn-gold" onClick={() => { setBaihengUnlocked(true); setSeatMode("private"); setPhase("fast"); }}>
                    好感达标 · 掀帘
                  </button>
                )}
              </div>
            )}

            <div className="ui-echo-feed" aria-label="实时回声">
              {echoLog.map((e, i) => (
                <article key={`${e.title}-${i}`} className="ui-echo-item">
                  <div className="ui-echo-top">
                    <b>{e.title}</b>
                    <span>{e.delta}</span>
                  </div>
                  <p>{e.reply}</p>
                </article>
              ))}
            </div>
          </div>

          <aside className="ui-func-col">
            <div className="ui-func-head">
              <div>
                <h2>{activeZone.name} · {activeGuest.name}</h2>
                <small>{activeGuest.role} · 《{activeGuest.work}》</small>
              </div>
              {zoneId === "chamber" && guestAllowsPrivate && (
                <div className="ui-mini-seg">
                  <button type="button" aria-pressed={seatMode === "private"} onClick={() => switchSeat("private")}>
                    侍奉面板
                  </button>
                  <button type="button" aria-pressed={seatMode === "parlor"} onClick={() => switchSeat("parlor")}>
                    席间行令
                  </button>
                </div>
              )}
            </div>

            {privateSeat && (
              <div className="ui-move-groups" data-testid="studio-private-moves">
                {PRIVATE_GROUPS.map((grp) => (
                  <section key={grp.title} className="ui-move-box">
                    <h3>{grp.title}</h3>
                    <div className="ui-move-grid">
                      {grp.items.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className={`ui-move-btn${item.wish ? " wish" : ""}`}
                          data-demo-move={item.id}
                          onClick={() => triggerPrivateMove(item)}
                        >
                          <span>{item.wish ? "★ " : ""}{item.label}</span>
                          <em>−{item.cost}</em>
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}

            {zoneId === "chamber" && (!guestAllowsPrivate || seatMode === "parlor") && (
              <div className="ui-parlor-grid" data-testid="studio-parlor-grid">
                {[
                  { id: "show", label: `请赏《${activeGuest.work}》`, slot: "brothel_qin" as ActionSlotKey, reply: "琴声落下，隔桌的人停住了筷子。" },
                  { id: "tea", label: "煮茶相叙", slot: "brothel_tea" as ActionSlotKey, reply: "茶温正好，她端盏浅笑望你。" },
                  { id: "story", label: "问一段往事", slot: "brothel_tea" as ActionSlotKey, reply: "「往日的事，下回再讲吧。」" },
                  { id: "pot", label: "投壶 · 远投三筹", slot: "brothel_games" as ActionSlotKey, reply: "箭矢清脆落壶，满席轻声喝彩！" },
                  { id: "hook", label: "藏钩 · 猜左手", slot: "brothel_games" as ActionSlotKey, reply: "她摊开左手，一枚银钩躺在掌心。" },
                  { id: "tip", label: "打赏 10 文", slot: "brothel_tea" as ActionSlotKey, reply: "「这份赏，我记下了。」" },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="ui-parlor-btn"
                    onClick={() => {
                      setSlot(p.slot);
                      setPhase("slow");
                      setEchoLog((prev) => [{ title: p.label, reply: p.reply, delta: "满意 +6 · 纯才艺席" }, ...prev].slice(0, 4));
                    }}
                  >
                    <b>{p.label}</b>
                    <small>清谈赏艺 · 不触私密</small>
                  </button>
                ))}
              </div>
            )}

            {zoneId === "yard" && (
              <div className="ui-skill-grid" data-testid="studio-yard-skills">
                {skills.map((sk) => (
                  <button key={sk.key} type="button" className="ui-skill-card" data-practice-skill={sk.key} onClick={() => practiceSkill(sk.key)}>
                    <div className="ui-skill-head">
                      <b>{sk.label}</b>
                      <em>Lv.{sk.lv}</em>
                    </div>
                    <div className="ui-skill-bar">
                      <i style={{ width: `${Math.min(100, Math.round((sk.xp / sk.next) * 100))}%` }} />
                    </div>
                    <small>{sk.bonus} · 经验 {sk.xp}/{sk.next} · 体力−6</small>
                  </button>
                ))}
              </div>
            )}

            {zoneId === "alley" && (
              <div className="ui-alley-panel">
                <p className="ui-alley-note">{alleyEcho}</p>
                <div className="ui-alley-btns">
                  <button type="button" className="ui-btn-jade" onClick={() => setAlleyEcho("巷口来人：灰衣客（卖消息）、刀疤（江湖盗）、铁牛（护院）。")}>
                    打探巷口来客
                  </button>
                  <button type="button" className="ui-btn-crimson" onClick={() => { setBalance((b) => b + 48); setAlleyEcho("趁夜色摸走灰衣客钱袋，实得 48 文！"); }}>
                    暗巷劫财
                  </button>
                  <button type="button" disabled={!guestAllowsPrivate || seatMode === "parlor"} className="ui-btn-crimson" onClick={() => { setSlot("wall_press"); setPhase("fast"); setAlleyEcho("压向墙根逼问试探，演出视窗已切至「菱花照影」。"); }}>
                    强行亲近 · 壁咚
                  </button>
                </div>
              </div>
            )}

            {(zoneId === "bath" || zoneId === "room" || zoneId === "loft" || zoneId === "quiet" || zoneId === "hall" || zoneId === "ledger") && (
              <div className="ui-zone-rest">
                <p className="ui-zone-tip">
                  {zoneId === "ledger"
                    ? "账房旧例：楼七她三；私账可抵赎身。"
                    : `本区已直连「榻畔温存 · 趣味歇息」，点选即可体验。`}
                </p>
                <div className="ui-rest-list">
                  {REST_ACTIVITIES.filter((a) =>
                    zoneId === "bath"
                      ? a.id === "warm_bath"
                      : zoneId === "room"
                        ? a.id === "pillow_talk" || a.id === "tuck_in"
                        : zoneId === "loft"
                          ? a.id === "tea_nap"
                          : zoneId === "quiet"
                            ? a.id === "aftercare_hug"
                            : a.id === "window_doze",
                  ).map((act) => {
                    const chosen = restChoices[act.id] || act.choices[0].id;
                    return (
                      <article key={act.id} className="ui-rest-card">
                        <div className="ui-rest-title">
                          <i>{act.glyph}</i>
                          <b>{act.label}</b>
                        </div>
                        <p>{act.tagline}</p>
                        <div className="ui-choice-row">
                          {act.choices.map((ch) => (
                            <button
                              key={ch.id}
                              type="button"
                              aria-pressed={chosen === ch.id}
                              onClick={() => setRestChoices((prev) => ({ ...prev, [act.id]: ch.id }))}
                            >
                              {ch.label}
                            </button>
                          ))}
                        </div>
                        <button type="button" className="ui-btn-gold ui-full-btn" onClick={() => runRest(act.id)}>
                          就这样做 · {act.choices.find((c) => c.id === chosen)?.label}
                        </button>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </aside>
        </section>
      )}

      {tab === "dungeon" && (
        <section className="ui-split-grid" data-testid="studio-dungeon-ui">
          <div className="ui-center-col">
            <div className="ui-guest-strip">
              <button type="button" aria-pressed={dgGender === "male"} onClick={() => { setDgGender("male"); setPreviewMove(""); setDgTargetGauge(76); setSlot("hand_foot_edge"); }}>
                <b>男体目标（陆沉舟）</b>
                <small>射精值 · 寸止红线 {dgEdgeLine}</small>
              </button>
              <button type="button" aria-pressed={dgGender === "female"} onClick={() => { setDgGender("female"); setPreviewMove(""); setDgTargetGauge(68); setSlot("titjob"); }}>
                <b>女体目标（苏晚晴）</b>
                <small>高潮值 · 敏感反馈</small>
              </button>
            </div>

            <DualClimaxMeter
              leftName={dgGender === "male" ? "陆沉舟" : "苏晚晴"}
              leftLabel={dgGender === "male" ? "射精值" : "高潮值"}
              leftVal={dgTargetGauge}
              leftEdge={dgGender === "male" ? dgEdgeLine : null}
              rightName="你"
              rightLabel={dgGender === "male" ? "高潮值" : "射精值"}
              rightVal={dgActorGauge}
              rightNote={`累计 ${dgCount} 次`}
            />

            <div className="ui-move-groups">
              {DUNGEON_GROUPS.map((grp) => (
                <section key={grp.title} className="ui-move-box">
                  <h3>{grp.title}</h3>
                  <div className="ui-move-grid">
                    {grp.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`ui-move-btn${item.danger ? " is-danger" : ""}`}
                        onClick={() => runDungeonMove(item)}
                      >
                        <span>
                          <b>{item.label}</b>
                          <small className="ui-btn-sub">{item.hint}</small>
                        </span>
                        <em>{item.tDelta >= 0 ? `+${item.tDelta}` : item.tDelta}</em>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>

            <div className="ui-echo-item">
              <div className="ui-echo-top">
                <b>暗牢即时回声</b>
                <span>{dgGender === "male" ? `寸止第 ${dgEdgeStage}/4 阶` : "同步联动演出视窗"}</span>
              </div>
              <p>{dgEcho}</p>
            </div>
          </div>

          <ActionStage3D
            actionSlot={slot}
            phase={phase}
            skinId={skinId}
            stageHeight={430}
            actorNames={dgGender === "male" ? "你 · 陆沉舟" : "你 · 苏晚晴"}
            duetPair={{
              agreed:true,action:previewMove,
              first:{name:"你",age:26,gender:dgGender==="male"?"female":"male"},
              second:{name:dgGender==="male"?"陆沉舟":"苏晚晴",age:25,gender:dgGender},
            }}
            mirrorPair={{
              first:{name:"你",gender:dgGender==="male"?"female":"male"},
              second:{name:dgGender==="male"?"陆沉舟":"苏晚晴",gender:dgGender},
            }}
            showSkinPicker
            onPhaseChange={setPhase}
            onSkinChange={setSkinId}
          />
        </section>
      )}

      {tab === "actions" && (
        <section className="ui-split-grid">
          <ActionStage3D
            actionSlot={slot}
            phase={phase}
            skinId={skinId}
            stageHeight={430}
            showSkinPicker
            onPhaseChange={setPhase}
            onSkinChange={setSkinId}
          />
          <aside className="ui-side-scroll">
            {(["P0", "P1", "P2", "EXT"] as ActionTier[]).map((tier) => (
              <div key={tier} className="ui-tier-block">
                <header>
                  <b style={{ color: ACTION_TIER_META[tier].accent }}>
                    {ACTION_TIER_META[tier].label}（{byTier[tier].length}）
                  </b>
                  <small>{ACTION_TIER_META[tier].desc}</small>
                </header>
                <div className="ui-slot-grid">
                  {byTier[tier].map((item) => (
                    <button
                      key={item.slot}
                      type="button"
                      className={`ui-slot-card${slot === item.slot ? " active" : ""}`}
                      data-slot-card={item.slot}
                      onClick={() => {
                        setSlot(item.slot);
                        setSkinId(item.defaultSkinId);
                      }}
                    >
                      <div className="ui-slot-top">
                        <b>{item.brothelName}</b>
                        <span>{item.participants === 2 ? "双人" : "单人"}</span>
                      </div>
                      <small>{item.label} · {item.participants === 2 ? "双人" : "单人"}</small>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </aside>
        </section>
      )}

      {tab === "rest" && (
        <section className="ui-split-grid" data-testid="studio-rest-panel">
          <ActionStage3D
            actionSlot={slot}
            phase={phase}
            skinId={skinId}
            stageHeight={430}
            actorNames={activePartner.name ? `你 · ${activePartner.name}` : "你"}
            showSkinPicker
            onPhaseChange={setPhase}
            onSkinChange={setSkinId}
          />
          <aside className="ui-side-scroll">
            <div className="ui-vitals-strip">
              <span>体力 <b>{stamina}</b></span>
              <span>生命 <b>{health}</b></span>
              <span>卫生 <b>{hygiene}</b></span>
              <span>红痕 <b>{marks}</b></span>
              <select value={partnerIdx} onChange={(e) => setPartnerIdx(Number(e.target.value))} aria-label="共憩伴侣">
                {DEMO_PARTNERS.map((p, i) => (
                  <option key={p.role} value={i}>
                    {p.name ? `${p.name}（${p.role}）` : "独处"}
                  </option>
                ))}
              </select>
            </div>
            <div className="ui-rest-grid">
              {REST_ACTIVITIES.map((act) => {
                const chosen = restChoices[act.id] || act.choices[0].id;
                const needErr = act.needsPartner && !activePartner.name;
                return (
                  <article key={act.id} className="ui-rest-card">
                    <div className="ui-rest-title">
                      <i>{act.glyph}</i>
                      <b>{act.label}</b>
                    </div>
                    <p>{act.tagline}</p>
                    <div className="ui-tag-row">
                      {act.rewardTags.map((t) => <span key={t}>{t}</span>)}
                    </div>
                    <div className="ui-choice-row">
                      {act.choices.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          aria-pressed={chosen === ch.id}
                          data-demo-choice={`${act.id}:${ch.id}`}
                          onClick={() => setRestChoices((prev) => ({ ...prev, [act.id]: ch.id }))}
                        >
                          {ch.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="ui-btn-gold ui-full-btn"
                      disabled={needErr}
                      data-demo-run={act.id}
                      onClick={() => runRest(act.id)}
                    >
                      {needErr ? "先选共憩伴侣" : `体验 · ${act.choices.find((c) => c.id === chosen)?.label}`}
                    </button>
                  </article>
                );
              })}
            </div>
            {lastRest?.ok && (
              <article className="ui-rest-echo" data-testid="studio-rest-echo">
                <h4>{lastRest.activity.label} · {lastRest.choiceLabel}</h4>
                <p>{lastRest.narrative}</p>
                <blockquote>{lastRest.partnerReply}</blockquote>
                <div className="ui-tag-row">
                  {lastRest.effectBadges.map((b) => <span key={b}>{b}</span>)}
                </div>
              </article>
            )}
            {clues.length > 0 && (
              <div className="ui-clue-box">
                <b>情报簿新增风声（{clues.length}）</b>
                <ul>{clues.map((c, i) => <li key={i}>{c}</li>)}</ul>
              </div>
            )}
          </aside>
        </section>
      )}
    </main>
  );
}
