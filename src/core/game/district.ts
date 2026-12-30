/**
 * 城镇 · 建筑群名录（v3.84.0 → v3.88.0 升级为「城镇」沙盒大壳）
 *
 * 坊市与暗牢合并为唯一入口「城镇」；每栋建筑配有真实开源实拍背景图（见 public/game/ward/CREDITS.md）。
 * 以后要加新建筑：在 DISTRICT_BUILDINGS 里添一条、把 status 设为 "open"，
 * 建筑群与右竖 Travel 栏会自动把它摆出来。
 */

export type DistrictBuildingId =
  | "market"
  | "merchant-street"
  | "blackmarket"
  | "erotic-shop"
  | "arena"
  | "courtyard"
  | "brothel"
  | "dungeon"
  | "workshop"
  | "inn" | "manor" | "homes" | "justice" | "palace";

export type DistrictBuildingStatus = "open" | "sealed";
export type DistrictTone = "amber" | "gold" | "crimson" | "steel" | "iron" | "mist" | "stone";

export interface DistrictBuilding {
  /** 门牌：界面与动作接线只认它 */
  id: DistrictBuildingId;
  /** 匾额上的名字 */
  name: string;
  /** 门脸与右竖 Travel 栏上的一个字 */
  glyph: string;
  /** 檐下小字：这栋屋在街的哪一段 */
  eyebrow: string;
  /** 推门之前就能读懂的一句话 */
  blurb: string;
  /** open = 今夜亮灯可进；sealed = 留白待添 */
  status: DistrictBuildingStatus;
  /** 灯火色调：不同屋宇各有各的灯 */
  tone: DistrictTone;
  /** 亮灯时脚下的动作词 */
  actionLabel: string;
  /** 真实开源背景图（public/game/ward/） */
  bgUrl: string;
}

/** 机器正本：顺序就是街区里与右竖 Travel 栏的摆法 */
export const DISTRICT_BUILDINGS: ReadonlyArray<DistrictBuilding> = Object.freeze([
  {
    id: "market",
    name: "集市",
    glyph: "集",
    eyebrow: "街口 · 摊棚",
    blurb: "今日摊价、招工短笺与街口闲话，都摆在露天地里。",
    status: "open",
    tone: "amber",
    actionLabel: "去赶集",
    bgUrl: "/game/ward/town-street.jpg",
  },
  {
    id: "merchant-street",
    name: "商业街",
    glyph: "商",
    eyebrow: "长街 · 灯火",
    blurb: "真人掌柜各守一间铺子——看货、买卖双向、讲价，下回待遇就不一样。",
    status: "open",
    tone: "gold",
    actionLabel: "推门进街",
    bgUrl: "/game/ward/shop-apothecary.jpg",
  },
  {
    id: "blackmarket",
    name: "黑市",
    glyph: "黑",
    eyebrow: "黑门 · 禁忌",
    blurb: "禁制符、毒散与活人奴隶买卖；买入进暗牢，卖出须烙印。",
    status: "open",
    tone: "crimson",
    actionLabel: "掀开黑门",
    bgUrl: "/game/ward/blackmarket-alley.jpg",
  },
  {
    id: "erotic-shop",
    name: "幽阁",
    glyph: "幽",
    eyebrow: "红灯 · 情趣",
    blurb: "柳姨当家的情趣铺——口球、分腿器、玉塞、薄纱与暗室试戴；可自由讲价、威胁或立约。",
    status: "open",
    tone: "crimson",
    actionLabel: "掀帘进铺",
    bgUrl: "/game/ward/blackmarket-alley.jpg",
  },
  {
    id: "arena",
    name: "竞技场",
    glyph: "斗",
    eyebrow: "地下 · 擂台",
    blurb: "全员真卡 NPC 皆可上场——押注、亲身一战或场边喊话干预。",
    status: "open",
    tone: "steel",
    actionLabel: "进场看斗",
    bgUrl: "/game/ward/arena-night.jpg",
  },
  {
    id: "courtyard",
    name: "庭院",
    glyph: "院",
    eyebrow: "暗牢之上 · 掩身所",
    blurb: "暗牢上头的一处小院：推门先遇受托交钥匙的人，接过房契便是你的小家园——可带人同住、歇脚，也藏着随轮次长出的支线。",
    status: "open",
    tone: "amber",
    actionLabel: "推门入院",
    bgUrl: "/game/ward/town-street.jpg",
  },
  {
    id: "brothel",
    name: "听雨楼",
    glyph: "楼",
    eyebrow: "街尾 · 红灯",
    blurb: "九娘当家的青楼：花厅听曲、雅间留盏，九区可走、可进可出；往后入楼、评估、挂牌与赎身都从这扇门起。",
    status: "open",
    tone: "crimson",
    actionLabel: "推开楼门",
    bgUrl: "/game/ward/town-street.jpg",
  },
  {
    id: "dungeon",
    name: "暗牢",
    glyph: "牢",
    eyebrow: "巷尾 · 不挂牌",
    blurb: "3D 受缚素体、规则条款、惩罚阈值与自由输入调教（本人免门槛）。",
    status: "open",
    tone: "iron",
    actionLabel: "推开窄门",
    bgUrl: "/game/ward/dungeon-passage.jpg",
  },
  {
    id: "workshop",
    name: "工坊",
    glyph: "工",
    eyebrow: "坊市 · 营业",
    blurb: "木工台可修补庭院，料房核对用料。",
    status: "open",
    tone: "mist",
    actionLabel: "进入",
    bgUrl: "/game/ward/town-street.jpg",
  },
  {id:"inn",name:"栖云酒楼",glyph:"酒",eyebrow:"酒楼 · 留宿",blurb:"白日请客听故事，入夜凭约访客。楼上有三间客房。",status:"open",tone:"amber",actionLabel:"入店",bgUrl:"/weaver/ward/night/inn.webp"},
  {id:"manor",name:"裴宅",glyph:"宅",eyebrow:"长宁巷 · 宅邸",blurb:"门前有人来取戏票。门里各有各的难处。",status:"open",tone:"crimson",actionLabel:"到门前",bgUrl:"/weaver/ward/night/manor.webp"},
  {id:"homes",name:"民居巷",glyph:"巷",eyebrow:"民居 · 寻访",blurb:"找一户人家敲门，或站在巷口听动静。",status:"open",tone:"mist",actionLabel:"寻访",bgUrl:"/weaver/ward/night/house1.webp"},
  {id:"palace",name:"皇城",glyph:"宫",eyebrow:"御街尽头 · 承明门",blurb:"金吾卫正在核对门籍。可署名递话、揭榜巡禁，或观察换防，另寻进宫之计。",status:"open",tone:"crimson",actionLabel:"到宫门",bgUrl:"/weaver/palace/day.svg"},
  {id:"justice",name:"巡守卫所",glyph:"卫",eyebrow:"街尾 · 值房监牢公堂",blurb:"悬赏墙贴着缉拿告示，值房可报案与交罚金；里有监牢与公堂，罪证与辩词都在这里了结。",status:"open",tone:"steel",actionLabel:"进卫所",bgUrl:"/weaver/justice/hall-day.webp"},
]);

/** 给界面的一份干净副本：外部怎么改都动不到机器正本 */
export function listDistrictBuildings(): DistrictBuilding[] {
  return DISTRICT_BUILDINGS.map((b) => ({ ...b }));
}

export function findDistrictBuilding(id: string): DistrictBuilding | undefined {
  return DISTRICT_BUILDINGS.find((b) => b.id === id);
}

/** 牌匾计数：亮灯几处、留白几处、总共几处 */
export function countDistrictBuildings(): { open: number; sealed: number; total: number } {
  const open = DISTRICT_BUILDINGS.filter((b) => b.status === "open").length;
  return { open, sealed: DISTRICT_BUILDINGS.length - open, total: DISTRICT_BUILDINGS.length };
}
