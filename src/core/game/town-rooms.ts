import {MASK_OFFER_LABEL,MASK_PRICE} from "./mask-catalog";
import { readSheetVitals, restoreSheetByCourtyard } from "./courtyard";

// 门牌和行动同源。客户端只传行动代号，费用、物品、风险在服务端重新计算。
type Deal = {
  label: string;
  take?: string;
  give?: string;
  cash?: number;
  heat?: number;
  risk?: number;
  miss?: string;
  note?: string;
  cost?: number;
};
type Room = { scene: string; ask: string; deals: Deal[] };
function room(scene: string, ask: string, ...deals: Deal[]): Room {
  return { scene, ask, deals };
}
function make(label: string, give: string, cash = 0): Deal {
  return { label, give, cash };
}
function sell(label: string, take: string, cash: number, heat = 0): Deal {
  return { label, take, cash, heat };
}
function turn(label: string, take: string, give: string): Deal {
  return { label, take, give };
}

export const roomBook: Record<string, Room> = {
  "arena/clinic": room(
    "挡风的白布棚下，铜盆里泡着一圈渗血的绑带，矮榻旁煨着药酒。",
    "我翻看换下来的绑带，问医师哪种伤根本不像拳头打的。",
    sell("替伤员敷药", "止血膏", 18, -1),
    make("讨一卷净布", "净布", -3),
    { label: "接手清洗伤布", cash: 4, note: "医师指了指回春堂，棚里缺止血膏。" },
  ),
  "arena/wall": room(
    "红笺半掩木榜，悬赏的铜牌只剩最后一枚。",
    "我揭开新榜一角，找找从榜上消失的拳手。",
    make("揭下守擂花红", "守擂帖"),
    sell("贴出假拳证词", "改注底单", 15, -1),
  ),
  "arena/backstage": room(
    "候场长凳堆着皮甲，木桩上两道拳痕一深一浅。",
    "我请教头扮成下一场对手，试出他换脚的空隙。",
    turn("缠紧双腕，练一遍卸力", "净布", "护腕"),
    make("跟教头借一副护腕", "护腕", -6),
  ),
  "arena/stand": room(
    "木看台居高临下，栏杆上散着瓜子壳，擂台尽收眼底。",
    "我顺着倒彩最响的方向望去，谁在提前打手势？",
    make("盯住下盘，记惯用脚", "步法笔记"),
    { label: "帮看客抢留前排", cash: 7, heat: 1 },
  ),
  "arena/ring": room(
    "铁栅近在咫尺，圆形青石擂台铺了新沙，边缘仍露出旧足印。",
    "我用一次虚招试探对手，观察他先护住哪一侧。",
    {
      label: "应花红，撑过一轮快攻",
      take: "守擂帖",
      give: "守擂印",
      risk: 0.5,
      miss: "被逼出界，花红作废。去看台记步法，或到后台缠腕再战。",
    },
    { label: "替裁判描清界线", cash: 4 },
  ),
  "arena/box": room(
    "铜算盘横在窄窗下，竹筹分成两堆，废票从木匣里溢出来。",
    "我把废票按押注的先后排开，找那笔赛后补上的赌注。",
    sell("交印领花红", "守擂印", 24),
    sell("把对手破绽卖给庄家", "步法笔记", 8, 1),
    make("从废票里拼出改注底单", "改注底单"),
  ),
  "market/board": room(
    "老槐下的告示架挂满木签，压在角落的急件盖了半枚红印。",
    "我看看哪张悬赏被人反复撕过又贴回来。",
    make("接一单遗失路引", "寻引告示"),
    sell("替失主领回路引", "旧路引", 14, -1),
  ),
  "market/watch": room(
    "巡街值棚挂着梆子和腰牌，案边摞着失物匣。",
    "我问值守的人，上次捡到路引时，谁来冒领过？",
    turn("凭告示开失物匣", "寻引告示", "旧路引"),
    sell("递上伪契，请巡捕查案", "重押的契纸", 21, -2),
    sell("报出走私暗号", "接头暗号", 6, -1),
    { label: "跟巡捕走一趟街巷", cash: 3, heat: -1 },
    sell("报上茶客口信，请巡捕核查", "茶客口信", 12, -1),
    turn("比对巡更簿上的时辰", "供状抄件", "巡更校记"),
  ),
  "tea/stall": room(
    "沿街茶棚支着长凳，粗瓷茶碗旁放着一只提梁壶。",
    "我替隔桌续茶，听听他们为何绕开黑市。",
    sell("卖一壶给过路的商队", "新茶", 8),
    make("灌一筒凉茶", "新茶", -3),
    turn("拿告示向茶客打听去向", "缉拿告示", "茶客口信"),
  ),
  "tea/stove": room(
    "泥炉上水汽正旺，半开的竹篓里盛着新焙的茶叶。",
    "我把最先沸的那壶水提起来，问掌炉人平日给谁留茶。",
    make("扇火煎一壶新茶", "新茶"),
    { label: "替摊主劈柴", cash: 4 },
  ),
  "tea/corner": room(
    "竹帘遮住棚角的矮桌，两只空茶盏挨着半副残棋。",
    "我接着摆残局，等人来纠正落子。",
    turn("敬茶套出巷口暗号", "新茶", "接头暗号"),
    { label: "下盘彩棋", cash: 10, risk: 0.45, miss: "对方一手弃子封死了棋眼，没拿到彩钱。" },
  ),
  "shop/counter": room(
    "药铺长柜上，一杆戥秤挑起两包黄纸药材。",
    "我拿起一包散药，问掌柜为什么方子上少写了一味。",
    make("按散方抓一包药", "配好的药", -4),
    sell("替药铺交付成膏", "止血膏", 12),
  ),
  "shop/cabinet": room(
    "高及屋梁的百子柜拉出几格抽斗，木梯旁搁着研钵。",
    "我循着一股混进药香的异味查找放错的药格。",
    turn("按药性配伍", "晒干的草药", "配好的药"),
    { label: "给抽斗换防虫香", cash: 4 },
  ),
  "shop/yard": room(
    "晴光落在石铺的药院里，几排竹匾摊开青叶和根须。",
    "我翻开最底下那层药叶，看看谁在好药里掺了杂草。",
    make("翻晒挑出可用药材", "晒干的草药"),
    { label: "帮忙收匾躲雨", cash: 4 },
  ),
  "shop/still": room(
    "灶房里黑陶药罐冒着白汽，灶边排着封膏用的小瓷盒。",
    "我请师傅看火候，试试能不能熬出更耐放的膏。",
    turn("收汁封盒", "配好的药", "止血膏"),
    make("借现成药汤熬一盒", "止血膏", -8),
  ),
  "sword/counter": room(
    "剑架斜插几柄素鞘长剑，案上留着摔成两截的残刃。",
    "我问这把断剑的主人后来领走了哪一把剑。",
    make("收一截断刃", "断刃", -3),
    sell("交还修好的短刀", "磨好的短刀", 13),
  ),
  "sword/forge": room(
    "炽红炭炉映亮铁砧，湿磨轮下积着一汪铁屑。",
    "我用水泼过刃口，请师傅辨一辨淬火的纹路。",
    turn("截断口，磨成短刀", "断刃", "磨好的短刀"),
    { label: "替匠人拉风箱", cash: 5 },
  ),
  "sword/rack": room(
    "内室里一排蒙尘的旧剑垂着褪色剑穗，木架下藏着拓纸。",
    "我把剑穗翻到背面，看看那道旧结是谁的手法。",
    make("拓下旧剑的暗纹", "剑纹拓片"),
    sell("把修刀换成藏锋赏银", "磨好的短刀", 16),
  ),
  "merchant/stall": room(
    "货摊上针线、铜壶和麻绳围着一只货样箱。",
    "我拿最不起眼的货问价，试探摊主急着脱手的是哪箱。",
    make("从搭头里挑一卷净布", "净布", -2),
    sell("把便携木匣卖给行商", "榫木匣", 15),
  ),
  "merchant/wagon": room(
    "篷车卸下成排封蜡木箱，车辕还沾着南方的红泥。",
    "我比一比车轮的泥和货单上的来路。",
    make("捡回脱落的封条", "货箱封条"),
    { label: "替商队卸车", cash: 5 },
  ),
  "merchant/ledger": room(
    "棚后矮案摊着货簿，账页间夹着几条破开的封蜡。",
    "我把货单上的旧印对着光看，查一查有没有重盖。",
    turn("查出短货，开追款凭据", "货箱封条", "短货凭据"),
    { label: "誊一份副本", cash: 4 },
  ),
  "cloth/hall": room(
    "彩绫与粗麻沿墙铺开，几卷素布散在挑色的长案上。",
    "我摸摸布边，问哪匹料子耐得住刀口磨。",
    make("从余料里挑净布", "净布", -2),
    sell("交一套合身样衣", "合身样衣", 18),
  ),
  "cloth/pattern": room(
    "竹尺压着半张纸样，裁案上铺着素布、粉线与一把剪刀。",
    "我请裁缝指出纸样上特意留宽的一寸。",
    turn("照样裁一件短褂", "净布", "样衣"),
    { label: "替人锁边", cash: 4 },
  ),
  "cloth/fitting": room(
    "圆铜镜旁斜放着衣桁，帘下漏进一线天光。",
    "我对镜抬手，试试袖口是否妨碍出招。",
    turn("试穿并收紧袖口", "样衣", "合身样衣"),
    { label: "替铺子试新裁法", cash: 5 },
  ),
  "erotic-shop/shopfront": room(
    "幽阁雕花柜台摆着一盘铜饰与绸带，珠帘遮住里间。",
    "我轻敲柜面，问帘后有哪些东西得凭熟客的信物才能看。",
    make("挑一条无名绸带", "素绸带", -3),
    sell("交付一对暗扣", "配对暗扣", 14),
  ),
  "erotic-shop/backroom": room(
    "暗红帷幕后只有一盏低灯，试戴台上摆着软尺与扣环。",
    "我把扣环转到灯下，找一找暗藏的开合处。",
    turn("试出合腕的长度", "素绸带", "腕围纸样"),
    { label: "为展架调松皮扣", cash: 4 },
  ),
  "erotic-shop/tailor": room(
    "缝阁的细绳穿过黄铜搭扣，针线匣里按色排着薄纱。",
    "我请师傅演示单手解开绸结的诀窍。",
    turn("按腕围缝一对暗扣", "腕围纸样", "配对暗扣"),
    { label: "替师傅穿绳", cash: 5 },
  ),
  "blackmarket/lane": room(
    "暗巷尽头一道半开的窄门旁，红灯笼垂着三截短绳。",
    "我照门上的划痕敲门，听里面回几声。",
    make("藏在货垛后偷听", "接头暗号"),
    sell("把巡夜消息卖给掮客", "夜路图", 14, 1),
    make("买一套撬锁工具", "撬锁工具", -10),
    make(MASK_OFFER_LABEL, "面具", -MASK_PRICE),
    make("讨一份巡夜夜路图", "夜路图", -8),
  ),
  "black/counter": room(
    "罩子灯把暗柜照出一圈金光，柜面露出半枚残印。",
    "我把铜钱推到灯外，等掌柜报第二个价。",
    turn("对暗号换取提货牌", "接头暗号", "黑木牌"),
    sell("私售剑斋拓片", "剑纹拓片", 12, 1),
    make("花钱请人引路", "黑木牌", -9),
  ),
  "black/vault": room(
    "地下货窖的铁箍箱叠到石拱顶，黄封蜡在灯下泛暗。",
    "我贴近箱盖听动静，先找那只被换过封条的箱子。",
    turn("凭木牌提走密匣", "黑木牌", "未开密匣"),
    { label: "挪箱腾库位", cash: 5 },
  ),
  "black/door": room(
    "后门的木栓刚拔下，窄缝外露出一截巡夜的风灯。",
    "我站在门缝暗处，等巡夜人第二次转过巷口。",
    make("记下换岗路线", "夜路图"),
    sell("把密匣交给接货人", "未开密匣", 22, 1),
  ),
  "slave/floor": room(
    "木牌架下堆着被摘下的旧牌，牌价旁留着新刮的刀痕。",
    "我把被刮花的那一块翻过来，找原主留下的印记。",
    make("拓下被改过的牌号", "涂改牌号"),
    { label: "给遗失的木牌排序", cash: 4 },
  ),
  "slave/pen": room(
    "木栏边有只旧水桶，草席底下露出几角押契。",
    "我递进一碗水，低声问谁亲眼见过换契。",
    { ...turn("递茶换一份证词", "新茶", "换契证词"), heat: -1 },
    { ...turn("凭牌号找目击者", "涂改牌号", "换契证词"), cash: 5 },
    { ...make("挑水进栏，听目击者说", "换契证词"), cost: 2 },
  ),
  "slave/book": room(
    "牙行厚重的契簿压着两枚相同的朱印，案角摆着镇纸。",
    "我将同一个人的两纸契书对起来，看日期能否对得上。",
    turn("照证词找出重押的契纸", "换契证词", "重押的契纸"),
    { label: "帮账房装订散页", cash: 4 },
  ),
  "workshop/stores": room(
    "料房中梁木分层架起，刨花底下埋着一堆短料。",
    "我问库管这些短料能否拼成一只押货匣。",
    make("挑出还能用的短料", "榫木短料"),
    { label: "替工坊搬运梁木", cash: 5 },
  ),
  "workshop/bench": room(
    "榫卯台上木槌紧挨着凿刀，一只半成品木匣夹在台钳里。",
    "我比着旧匣的接口，试做一道藏在底板下的暗格。",
    turn("凿榫拼一只货匣", "榫木短料", "榫木匣"),
    { label: "磨利一排刨刀", cash: 4 },
  ),
  "justice/duty": room(
    "巡守卫所值房：北墙悬赏墙贴着缉拿告示，案头摊着报案簿与罚金册，周捕头按着刀坐在条凳上。",
    "我凑近悬赏墙，看清告示上写的是谁、赏格多少。",
    make("揭一张通缉告示细看", "缉拿告示"),
    sell("交回拾获的赃物", "未开密匣", 12, -1),
    sell("交回校记，领勘误钱", "巡更校记", 14, -1),
    sell("悄悄递给书吏，请他留意", "茶客口信", 6, -2),
  ),
  "justice/cell": room(
    "监牢甬道阴冷，铁栅后点点灯火；看守拎着钥匙串来回巡视，牢门上钉着刑期木牌。",
    "我隔着铁栅看清刑期木牌，问看守能不能交罚金赎人。",
    make("抄一份刑期木牌", "刑期抄件"),
    sell("给监牢送换洗净布，领跑腿钱", "净布", 6, -1),
  ),
  "justice/court": room(
    "公堂上悬着明镜高悬匾，案桌、惊堂木与签筒齐备，两侧站班肃立；堂下留着被告站位。",
    "我立在堂下，把带来自证清白的物件呈上案桌。",
    sell("替书吏核对刑期，领抄录钱", "刑期抄件", 10, -2),
    make("领一份堂审供状", "供状抄件"),
  ),
  // 原钱庄两间并进栖云酒楼一楼柜房：一屏内办存取，旧「柜台/保管柜」的杂活留作顺带小事
  "inn/coffer": room(
    "栖云酒楼一楼东角隔出柜房：高柜嵌着铜钱槽，整叠票根摊在小秤旁，墙边黄铜锁柜排到齐肩，柜台后一扇铁门关着金库。",
    "我请柜上把存票和票根对一遍，看两张纸的骑缝印能否合上。",
    sell("凭短货单追款", "短货凭据", 17),
    make("领一摞待复核的票根", "散票根"),
    sell("核销散票根", "散票根", 9),
    sell("交出密匣，领失物赏", "未开密匣", 16, -2),
    sell("替柜房配押运匣", "榫木匣", 12, -1),
    { label: "替掌柜逐柜查封", cash: 4 },
  ),
};

export function roomCode(v: { venue: string; room: string; zone: string }) {
  return v.zone ? v.room + "/" + v.zone : v.venue + "/" + v.room;
}
type Sheets = Record<string, any>;
export function bindWound(sheet: any, round: number) {
  if (
    !sheet ||
    sheet.dead ||
    sheet.alive === false ||
    sheet.relationState?.dead ||
    sheet.relationState?.imprisoned
  )
    return;
  const vitals = readSheetVitals(sheet);
  if ((vitals.hp ?? 100) >= 100 && (vitals.health ?? 100) >= 100) return;
  // 包扎只改伤势，保留角色原有心情、昏迷状态和休息轮次。
  const healed = restoreSheetByCourtyard(sheet, { hp: 25, spirit: 0, stamina: 0 }, round).sheet!;
  return {
    ...sheet,
    status: { ...sheet.status, hp: healed.status.hp },
    ...(sheet.trainingState
      ? { trainingState: { ...sheet.trainingState, health: healed.trainingState.health } }
      : {}),
  };
}

type ItemBag = Record<string, number>;
function blockedBySeal(item: string | undefined, bag: ItemBag) {
  return item === "守擂帖" && bag["守擂印"] > 0;
}
export function roomOffers(code: string, bag: ItemBag, me: string, party: string[], sheets: Sheets) {
  const page = roomBook[code];
  if (!page) return [];
  const has = (name: string) => bag[name] > 0;
  const deals = page.deals.flatMap((deal, i) => {
    if ((deal.take && !has(deal.take)) || (deal.give && has(deal.give))) return [];
    if (blockedBySeal(deal.give, bag)) return [];
    const boost = deal.give === "守擂印" ? ["护腕", "步法笔记"].filter(has) : [];
    const risk = deal.risk ? Math.max(0, deal.risk - boost.length * 0.25) : 0;
    const hint = [
      deal.note,
      deal.take && "用掉" + deal.take,
      ...boost.map((x) => "用掉" + x),
      risk ? "落败风险 " + Math.round(risk * 100) + "%" : boost.length ? "准备周全，稳胜" : "",
      deal.give && "取得" + deal.give,
      deal.cash && (deal.cash > 0 ? "赚 " : "支付 ") + Math.abs(deal.cash),
      deal.heat && "警觉" + (deal.heat > 0 ? "+" : "") + deal.heat,
    ]
      .filter(Boolean)
      .join(" · ");
    return [
      { id: "local-" + i, label: deal.label, hint, cost: deal.cost || 1, deal, boost, risk, target: "" },
    ];
  });
  if (code === "arena/clinic") {
    for (const target of new Set([me, ...party])) {
      if (!bindWound(sheets[target], 0)) continue;
      const take = has("止血膏") ? "止血膏" : has("净布") ? "净布" : "";
      const cash = take === "止血膏" ? 0 : take ? -3 : -6;
      const label = target === me ? "请医师为我包扎" : "为" + target + "上药";
      deals.unshift({
        id: "dress",
        target,
        label,
        cost: 1,
        hint: [take && "用掉" + take, cash && "支付 " + -cash, "恢复气血"].filter(Boolean).join(" · "),
        deal: { label, take, cash },
        boost: [],
        risk: 0,
      });
    }
  }
  return deals;
}

// 同一张清单反查去处，不另存一套任务状态。只返回本房间涉及的物品。
export function roomLinks(code: string, bag: ItemBag) {
  const page = roomBook[code];
  if (!page) return [];
  const related = new Set(page.deals.flatMap((d) => [d.give, d.take]));
  if (code === "arena/ring") {
    related.add("步法笔记");
    related.add("护腕");
  }
  if (code === "arena/clinic") related.add("净布");
  const links: { code: string; item: string; held: boolean; label: string; need?: string }[] = [];
  for (const held of [true, false]) {
    for (const item of related) {
      if (!item || bag[item] > 0 !== held || (!held && blockedBySeal(item, bag))) continue;
      if (
        !held &&
        !page.deals.some((d) => d.take === item) &&
        !(code === "arena/ring" && ["护腕", "步法笔记"].includes(item))
      )
        continue;
      for (const [other, r] of Object.entries(roomBook)) {
        if (other === code) continue;
        const options = r.deals.filter((d) =>
          held ? d.take === item && !(d.give && bag[d.give] > 0) : d.give === item,
        );
        const deal = options.find((d) => !d.take || bag[d.take] > 0) || options[0];
        const use = held && !(bag["守擂印"] > 0) && other === "arena/ring" && ["步法笔记", "护腕"].includes(item);
        if (!deal && !use) continue;
        const need = use ? "守擂帖" : deal?.take;
        links.push({
          code: other,
          item,
          held,
          label: deal?.label || "带上它去守擂",
          need: need && !(bag[need] > 0) ? need : undefined,
        });
      }
    }
  }
  return links.sort((a, b) => Number(!!a.need) - Number(!!b.need)).slice(0, 5);
}

export function settleRoom(
  offer: ReturnType<typeof roomOffers>[number],
  roll: number,
  v: { hot: number },
  pay: (n: number, label: string) => void,
  item: (name: string, n: number) => void,
) {
  const { deal, boost, risk } = offer;
  if (deal.take) item(deal.take, -1);
  for (const name of boost) item(name, -1);
  if (roll < risk)
    return [deal.miss!, boost.length ? "已用掉" + boost.join("、") : ""].filter(Boolean).join(" · ");
  if (deal.give) item(deal.give, 1);
  if (deal.cash) pay(deal.cash, deal.label);
  const hot = v.hot;
  v.hot = Math.max(0, hot + (deal.heat || 0));
  return [
    deal.label,
    deal.give && "收到" + deal.give,
    deal.cash && (deal.cash > 0 ? "收入 " : "支出 ") + Math.abs(deal.cash),
    hot !== v.hot && "警觉" + (v.hot > hot ? "升高" : "降低"),
    deal.note,
  ]
    .filter(Boolean)
    .join(" · ");
}

// 每人一笔人情，不按地点刷新。能卖钱的物件也可送给眼前的人。
export const neighborGifts:Record<string,{at:string;give:string;reward:string;line:string}>={
  周伯:{at:"tea/stall",give:"新茶",reward:"接头暗号",line:"给赶夜路的脚夫留一壶"},
  沈老三:{at:"shop/counter",give:"净布",reward:"配好的药",line:"给医棚包一批新药"},
  陆青砚:{at:"sword/rack",give:"剑纹拓片",reward:"磨好的短刀",line:"替旧日同袍认回兵器"},
  老赵:{at:"merchant/wagon",give:"榫木匣",reward:"货箱封条",line:"替走远路的商队装账册"},
  锦娘:{at:"cloth/fitting",give:"合身样衣",reward:"护腕",line:"留一份衣样给新学徒"},
  柳姨:{at:"erotic-shop/shopfront",give:"配对暗扣",reward:"腕围纸样",line:"替客人修好旧袖口"},
  陆九爷:{at:"black/counter",give:"未开密匣",reward:"夜路图",line:"把未启封的东西交还原主"},
  老瘸:{at:"arena/backstage",give:"止血膏",reward:"步法笔记",line:"给练拳伤了脚的徒弟敷药"},
  厉行云:{at:"arena/ring",give:"护腕",reward:"守擂帖",line:"替他护住左手旧伤"},
}
export function neighborLedger(raw:unknown){
  const saved=(raw&&typeof raw==="object"?raw:{}) as Record<string,{day?:number;paid?:boolean}>
  const result:Record<string,{day:number;paid:boolean}>={}
  for(const name of Object.keys(neighborGifts)){
    const row=saved[name]
    if(typeof row?.day==="number" && Number.isSafeInteger(row.day) && row.day>0)
      result[name]={day:row.day,paid:row.paid===true}
  }
  return result
}
