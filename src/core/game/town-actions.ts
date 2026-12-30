/**
 * town-actions.ts —— 城镇按钮总表（v3.104.0）
 *
 * 为什么单拆出来：以前动作表和分流都埋在 TownSandbox 组件里，switchVenue 还写死一份场地白名单；
 * 按钮点了没反应/新场地接不上都出在这一层。现在：
 *   - 一处定义 VENUE_ACTIONS，新增按钮 = 加一条；
 *   - resolveTownAction 是纯函数，单测直接跑完每个按钮都有去处；
 *   - 场地名单以 district 名录为唯一正本（见 district.ts）。
 */
import { listDistrictBuildings, type DistrictBuildingId } from "./district";

export type TownVenueId =
  | "market"
  | "merchant-street"
  | "blackmarket"
  | "erotic-shop"
  | "arena"
  | "courtyard"
  | "brothel"
  | "workshop" | "inn" | "manor" | "homes" | "dungeon" | "justice" | "palace";

export type MarketTab = "shop" | "tea" | "sword" | "merchant" | "cloth" | "erotic" | "black" | "slave";
export type TownPanelId = "tasks" | "arena" | "dungeon" | "courtyard" | "brothel" | "caps" | "shops" | "arena-life";
export type TownActionTarget = MarketTab | TownPanelId;

export interface TownAction {
  ico: string;
  label: string;
  sub: string;
  /** 直接填进推演话框 */
  fill?: string;
  /** 打开铺面面板 / 全屏面板 */
  open?: TownActionTarget;
  /** 切换场地（必须是 district 里亮灯的建筑） */
  go?: TownVenueId;
}

export const API_VENUE_MAP: Record<TownVenueId, string> = {
  market: "market",
  "merchant-street": "shop",
  blackmarket: "blackmarket",
  "erotic-shop": "erotic",
  arena: "arena",
  courtyard: "courtyard",
  brothel: "brothel",
  inn:"inn",manor:"manor",homes:"homes",workshop:"workshop", dungeon: "dungeon", justice: "justice", palace:"palace",
};

export const MARKET_TABS: ReadonlyArray<MarketTab> = ["shop", "tea", "sword", "merchant", "cloth", "erotic", "black", "slave"];
export const TOWN_PANELS: ReadonlyArray<TownPanelId> = ["tasks", "arena", "dungeon", "courtyard", "brothel", "caps", "shops", "arena-life"];

/** 场地动作总表：新增按钮只往这里加，runAction 自动认识。 */
export const VENUE_ACTIONS: Record<TownVenueId, TownAction[]> = {
  inn:[{ico:"巷",label:"去民居巷",sub:"沿街前往",go:"homes"}],
  manor:[{ico:"酒",label:"去栖云酒馆",sub:"沿街前往",go:"inn"}],
  homes:[{ico:"宅",label:"去裴宅",sub:"沿街前往",go:"manor"}],
  workshop:[{ico:"行",label:"去商业街备料",sub:"行商百货",go:"merchant-street"},{ico:"院",label:"回庭院",sub:"验收",go:"courtyard"}],
  market: [
    { ico: "榜", label: "任务告示栏", sub: "短工与悬赏", open: "tasks" },
    { ico: "行", label: "行商街", sub: "药铺、布庄、茶寮与兵刃", open: "merchant" },
    { ico: "商", label: "回春堂", sub: "买卖、讲价与盘铺", open: "shop" },
    { ico: "业", label: "百业铺面", sub: "打工、委托与掌柜们", open: "shops" },
    { ico: "幽", label: "幽阁", sub: "器具与试戴", open: "erotic" },
    { ico: "院", label: "庭院", sub: "暗牢上方的掩身小院", open: "courtyard" },
    { ico: "问", label: "打听街口闲话", sub: "听听近日风声", fill: "我靠在街口檐下，向人打听今日坊市的新鲜事。" },
    { ico: "暗", label: "拐入巷尾暗处", sub: "黑市与地下去处", go: "blackmarket" },
    { ico: "卫", label: "去巡守卫所", sub: "悬赏墙、监牢与公堂", go: "justice" },
  ],
  "merchant-street": [
    { ico: "铺", label: "回春堂货架", sub: "买卖与盘铺经营", open: "shop" },
    { ico: "业", label: "百业铺面", sub: "打工、委托与掌柜们", open: "shops" },
    { ico: "行", label: "逛整条行商街", sub: "各色掌柜铺子", open: "merchant" },
    { ico: "议", label: "讲价讨搭头", sub: "凭交情谈条件", fill: "我压低声音，问多买两件能不能便宜些。" },
    { ico: "聊", label: "同掌柜叙旧", sub: "熟客往来", fill: "我与掌柜搭话寒暄，顺便打听近期谁在收货。" },
    { ico: "街", label: "回集市主街", sub: "灯火集市", go: "market" },
  ],
  blackmarket: [
    { ico: "幽", label: "幽阁", sub: "器具与试戴", open: "erotic" },
    { ico: "业", label: "百业铺面", sub: "打工、委托与掌柜们", open: "shops" },
    { ico: "奴", label: "奴隶市场", sub: "买入或烙印转卖", open: "slave" },
    { ico: "禁", label: "黑门暗铺", sub: "禁制与毒散", open: "black" },
    { ico: "验", label: "验看眼前人", sub: "询身世与底价", fill: "我走近仔细验看此人，问底价多少。" },
    { ico: "院", label: "上庭院", sub: "暗牢上方的掩身小院", go: "courtyard" },
    { ico: "街", label: "返回主街", sub: "灯火集市", go: "market" },
  ],
  "erotic-shop": [
    { ico: "幽", label: "幽阁货架", sub: "柳姨坐堂", open: "erotic" },
    { ico: "议", label: "议价立约", sub: "谈价或换条件", fill: "我与柳姨谈条件：若肯便宜些，我答应你一件事。" },
    { ico: "出", label: "带状走街", sub: "照此刻状态出门", fill: "我照此刻真实的衣着与束缚状态，掀帘走出外街。" },
    { ico: "黑", label: "回黑门暗巷", sub: "禁忌与奴隶", go: "blackmarket" },
  ],
  arena: [
    { ico: "斗", label: "进铁栅擂台", sub: "押注、选招或上台", open: "arena" },
    { ico: "台", label: "看台 · 赛程与盘口", sub: "打工、赛程与场主", open: "arena-life" },
    { ico: "喊", label: "场边喊话", sub: "插手战局", fill: "我站在铁栅外沉声喝令，提醒场上之人留神侧面。" },
    { ico: "记", label: "近期战事", sub: "既往目击", open: "caps" },
    { ico: "院", label: "上庭院", sub: "暗牢上方的掩身小院", go: "courtyard" },
    { ico: "街", label: "返回主街", sub: "灯火集市", go: "market" },
  ],
  courtyard: [
    { ico: "院", label: "推开院门", sub: "交接、同住与支线", open: "courtyard" },
    { ico: "歇", label: "在院里歇一轮", sub: "回气血稳心境", fill: "我关了院门，在院里的石阶上坐下来，歇上一歇。" },
    { ico: "人", label: "院里的人", sub: "同住与旧主旧事", fill: "我在院里转了一圈，看看同住的人和旧主留下的痕迹。" },
    { ico: "牢", label: "下暗牢", sub: "地下的石室", go: "dungeon" },
    { ico: "街", label: "返回主街", sub: "灯火集市", go: "market" },
  ],
  brothel: [
    { ico: "楼", label: "推开听雨楼的门", sub: "九娘坐堂，花厅迎客", open: "brothel" },
    { ico: "厅", label: "在花厅坐一坐", sub: "听曲、看今夜来客", fill: "我在听雨楼花厅靠窗坐下，听一曲琵琶，看今夜都有哪些客人来。" },
    { ico: "问", label: "向小婢打听楼里规矩", sub: "先问清楚，再往里走", fill: "我叫住听雨楼的小婢小满，问她楼里的规矩、分成与赎身要多少银。" },
    { ico: "街", label: "返回集市主街", sub: "灯火集市", go: "market" },
  ],
  palace: [{ico:"卫",label:"去巡守卫所",sub:"报案与复审",go:"justice"}],
  justice: [
    { ico: "卫", label: "进巡守卫所", sub: "悬赏墙 · 监牢 · 公堂", fill: "我走进巡守卫所，先看悬赏墙上有没有与自己有关的告示。" },
    { ico: "榜", label: "看悬赏墙", sub: "缉拿告示与赏格", open: "tasks" },
    { ico: "街", label: "返回集市主街", sub: "灯火集市", go: "market" },
    { ico: "酒", label: "去栖云酒馆", sub: "沿街前往", go: "inn" },
  ],
  dungeon: [
    { ico: "牢", label: "推开暗牢门", sub: "看守与静室", open: "dungeon" },
    { ico: "院", label: "上庭院", sub: "暗牢上方的掩身小院", go: "courtyard" },
    { ico: "律", label: "立下规矩", sub: "持续约束", fill: "我立下一条规矩：未得准许，不得自行违背我的界限。" },
    { ico: "安", label: "安抚近身", sub: "松开半分", fill: "我凑近石壁松开半分束缚，低声安抚。" },
    { ico: "街", label: "返回主街", sub: "灯火集市", go: "market" },
  ],
};

export type TownActionResolution =
  | { kind: "go"; venue: TownVenueId }
  | { kind: "open"; panel: TownActionTarget }
  | { kind: "fill"; text: string };

/** 动作按钮按纯函数分流：保证每个按钮都有明确去处。 */
export function resolveTownAction(a: TownAction): TownActionResolution {
  if (a.go) return { kind: "go", venue: a.go };
  if (a.open) return { kind: "open", panel: a.open };
  return { kind: "fill", text: a.fill || "" };
}

/** 城镇亮灯场地名单：以 district 名录为唯一正本，缺动作表的场地不会上线。 */
export function openTownVenueIds(): TownVenueId[] {
  return listDistrictBuildings()
    .filter((b) => b.status === "open")
    .map((b) => b.id as DistrictBuildingId)
    .filter((id): id is TownVenueId => Object.prototype.hasOwnProperty.call(VENUE_ACTIONS, id));
}

/** 自检：每个亮灯场地都配了动作，每个动作都落在合法场地/面板/话框上。 */
export function auditTownActions(): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  const open = listDistrictBuildings().filter((b) => b.status === "open").map((b) => b.id);
  for (const id of open) {
    if (!Object.prototype.hasOwnProperty.call(VENUE_ACTIONS, id)) problems.push(`场地缺动作表：${id}`);
  }
  for (const [venue, list] of Object.entries(VENUE_ACTIONS)) {
    if (!list.length) problems.push(`动作表为空：${venue}`);
    for (const a of list) {
      const r = resolveTownAction(a);
      if (r.kind === "go" && !open.includes(r.venue)) problems.push(`${venue} · ${a.label} → 去了未亮灯场地 ${r.venue}`);
      if (r.kind === "open" && !MARKET_TABS.includes(r.panel as MarketTab) && !TOWN_PANELS.includes(r.panel as TownPanelId)) {
        problems.push(`${venue} · ${a.label} → 打开未知面板 ${String(r.panel)}`);
      }
      if (r.kind === "fill" && r.text.trim().length < 2) problems.push(`${venue} · ${a.label} → 话框内容为空`);
    }
  }
  return { ok: problems.length === 0, problems };
}

/** 城镇顶栏快捷槽（每个槽位都是真按钮）。 */
export const TOWN_STRIP_ACTIONS: ReadonlyArray<{ key: string; glyph: string; label: string; action: TownAction }> = [
  { key: "tasks", glyph: "榜", label: "告示", action: { ico: "榜", label: "任务告示栏", sub: "短工与悬赏", open: "tasks" } },
  { key: "shop", glyph: "商", label: "铺子", action: { ico: "商", label: "回春堂", sub: "买卖、讲价与盘铺", open: "shop" } },
  { key: "merchant", glyph: "行", label: "行商", action: { ico: "行", label: "行商百货", sub: "各色掌柜", open: "merchant" } },
  { key: "caps", glyph: "记", label: "往事", action: { ico: "记", label: "往事记录", sub: "近期见闻", open: "caps" } },
  { key: "courtyard", glyph: "院", label: "庭院", action: { ico: "院", label: "庭院", sub: "暗牢上方的掩身小院", open: "courtyard" } },
  { key: "black", glyph: "黑", label: "黑市", action: { ico: "黑", label: "黑市", sub: "黑门暗铺", open: "black" } },
  { key: "erotic", glyph: "幽", label: "幽阁", action: { ico: "幽", label: "幽阁", sub: "器具与试戴", open: "erotic" } },
  { key: "arena", glyph: "斗", label: "擂台", action: { ico: "斗", label: "进铁栅擂台", sub: "押注、选招或上台", open: "arena" } },
  { key: "dungeon", glyph: "牢", label: "暗牢", action: { ico: "牢", label: "推开暗牢门", sub: "看守与静室", open: "dungeon" } },
];
