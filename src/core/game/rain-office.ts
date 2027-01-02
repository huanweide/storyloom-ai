import {marketMaskOf} from "./mask-catalog";
import { type RainState, relationFor, remember } from "./rain-house";
import { emptyBook, rankOf, requireRank, officer, source, link } from "./rain-command";
import { floorCast } from "./rain-presence";
import { faceName } from "./tidings-network";
import { studySeed } from "./study-catalog";
import { dateOf, exchange, now, post, treasury } from "./rain-books";
import { courtKey, courtView, present, seatCourt, speak, TOWER_OWNER } from "./rain-inner";
import { normalizeEconomy } from "./economy";
import { spend } from "./rain-service";
import { advanceClock, normalizeClock } from "./world-clock";
import { applyRelationDelta } from "./relation-state";
import { resent } from "./world-hatred";
import { purse, setPurse } from "./trade-wallet";
import type { Cabinet } from "./rain-intel";

type Status = "挂牌" | "在手" | "已转" | "办结" | "摘假" | "待核" | "追缴" | "逾期" | "销案";
type Order = {
  id:string; title:string; target:string; room:string; weakness:string; guard:string;
  fake:boolean; pay:number; end:number; status:Status; checked?:boolean; raised?:boolean;
  evidence?:string; agent?:string; handover?:number; pressed?:string;
  suspect?:boolean; appraised?:boolean; raided?:boolean;
};
type Inquiry = { reason:string; due:number; amount:number; by:string; order?:string; refused?:string };
export type Office = {
  orders: Order[];
  inquiries: Inquiry[];
  debt: number;
  reserve?: number;
  tip?: number;
  cover?: boolean;
  standIn?: boolean;
  proceeds?: number;
  warrant?: string;
  news?: string;
  mentor?: boolean;
};
type RecordState = Cabinet;
const jobs = [
  {title:"失印的花笺",target:"柳眠",room:"西窗雅间",weakness:"只认一枝折梅作记",guard:"门外有护院看守",pay:72},
  {title:"金簪换帖",target:"白蘅",room:"听琴阁",weakness:"散场必亲手收谱",guard:"两名琴童守帘",pay:96},
  {title:"错送的药包",target:"谢折枝",room:"竹帘小间",weakness:"见故乡药铺的封纸便停步",guard:"随侍留在后门",pay:84},
];

function empty(): Office {
  return {orders:[],inquiries:[],debt:0};
}
export function visibleGuests(s: RainState) {
  return floorCast(s.ext,s.me,s.sheets).guests.filter(name=>{
    const p=s.sheets[name];
    return !marketMaskOf(p)?.worn && !p.disguised && !p.status?.dead && !p.status?.away &&
      !p.missing && !p.absent && !p.travelling && faceName(s,name)===name;
  });
}
function offers(s: RainState, office: Office) {
  const tick = now(s);
  const batch = Math.floor(tick/12);
  const seed = Array.from(s.session).reduce((n,c)=>n+c.charCodeAt(0),batch);
  const rows = office.orders.filter(o=>o.end >= tick || o.status === "已转");
  for (const [index,job] of jobs.entries()) {
    const id = "slip-" + batch + "-" + index;
    if (rows.some(o=>o.id === id) || !present(s,job.target)) continue;
    const slip: Order = {...job,id,status:"挂牌",end:batch*12+11,fake:seed%jobs.length === index};
    rows.push(slip);
  }
  const known=visibleGuests(s);
  for(const target of known.slice(0,2)) {
    if(rows.some(r=>r.target===target)) continue;
    const identity=studySeed(s.session,batch,target);
    const role=String(s.sheets[target].role||"");
    const guard=/官差|捕快|捕头/.test(role)?"衙役轮班守门":"随从轮班查席";
    const weakness=/帮|客商|掌柜/.test(role)?"见账房来人便离席":"只接熟客递来的酒盏";
    rows.push({id:"guest-"+batch+"-"+identity,title:target+"的席签",target,room:"青楼花厅",
      weakness,guard,pay:96+identity%32,end:batch*12+11,status:"挂牌",fake:identity%5===0});
  }
  return rows.filter(o=>!o.id.startsWith("guest-") || o.status!=="挂牌" || known.includes(o.target));
}
function agents(s: RainState) {
  const tower=s.sheets[s.me]?.rainCareer?.tower;
  const court=!tower?.audience || rankOf(tower)<2 ? [] : courtView(s).filter(p=>p.art==="lin" || p.art==="yan").map(p=>p.name);
  return ["铁牛","云姑",...court].filter(name=>present(s,name) && (s.sheets[name].enmity?.level || 0) < 35);
}
function mark(s: RainState, name: string, loss: number, reason: string) {
  if (!s.sheets[name]) return;
  const card = resent(s.sheets[name],loss,reason,s.round);
  card.relationState = applyRelationDelta(relationFor(s,name),{trust:-loss},reason).next;
  s.sheets[name] = card;
}
function payAgent(s:RainState, name:string, amount:number) {
  const context = {...s,items:s.items || []};
  const cash = purse(context,name);
  if (cash === null || treasury(s).cash < amount) throw Error("交割的钱袋对不上。");
  setPurse(context,name,cash+amount,"听雨楼转单");
  s.items=context.items;
  post(s,"暗","转单分成",-amount,name);
}
function dispatch(s:RainState, o:Order) {
  const agent=o.agent!;
  if (!agents(s).includes(agent) || !(o.id.startsWith("guest-") ? visibleGuests(s).includes(o.target) : present(s,o.target)) || treasury(s).cash < o.pay ||
      purse({...s,items:s.items || []},agent) === null) {
    o.status="在手";
    delete o.agent;
    delete o.handover;
    delete o.pressed;
    return agent + "未能交卷，退回「" + o.title + "」。";
  }
  if (o.fake) {
    o.checked=true;
    o.status="在手";
    delete o.agent;
    delete o.handover;
    mark(s,agent,3,"接到一张伪单");
    return agent + "把假印拍在桌上，退回了委托。";
  }
  const fee=Math.floor(o.pay*(o.pressed === agent ? 0.4 : 0.25));
  payAgent(s,agent,o.pay-fee);
  exchange(s,"暗","转单佣金",fee,o.title);
  o.status="办结";
  return agent + "交来「" + o.title + "」的凭证，你分得 " + fee + "。";
}
export function investigateLater(s:RainState, state:RecordState, item:Omit<Inquiry,"due">) {
  const office = state.office ??= empty();
  office.inquiries.push({...item,due:now(s)+2});
}

// 只在动作结算中推进。读面板不发钱；跳过多个时段按截止点先后处理。
export function settleOffice(s:RainState) {
  const state:RecordState | undefined=s.sheets[s.me]?.rainCareer?.tower;
  const office=state?.office;
  if (!state || !office) return;
  const tick=now(s);
  const messages:string[]=[];
  for (const o of office.orders) {
    if (o.status==="已转" && o.handover! <= tick && o.handover! <= o.end) {
      const line=dispatch(s,o);
      messages.push(line);
      remember(s,o.agent || s.me,line);
      if ((o.status as Status) === "办结") office.warrant=o.id;
    }
    if (tick > o.end && ["挂牌","在手","已转"].includes(o.status)) {
      if (o.status!=="挂牌") messages.push("「"+o.title+"」逾期，悬赏撤下。");
      o.status="逾期";
    }
  }
  for (const q of office.inquiries.filter(q=>q.due<=tick)) {
    const o=office.orders.find(o=>o.id===q.order);
    const witness=present(s,q.by) ? q.by : courtKey(s,TOWER_OWNER);
    let line = (present(s,witness) ? witness : "账房") + "查回「" + q.reason + "」。";
    if (office.standIn) {
      office.standIn=false;
      if (o) o.status="销案";
      line += "替身交走旧帖，这桩账结了。";
    } else {
      const covered=!!office.cover;
      office.cover=false;
      const debt=covered ? Math.ceil(q.amount/2) : q.amount;
      office.debt+=debt;
      if (o) o.status="追缴";
      if (q.refused) state.refused=[...new Set([...(state.refused || []),q.refused])];
      state.suspicion=Math.min(9,(state.suspicion || 0)+(covered ? 1 : 3));
      mark(s,q.by,covered ? 3 : 12,q.reason);
      line += (covered ? "护送人挡下一半。" : "") + "追缴 " + debt + "。";
    }
    post(s,"暗","追查",0,line);
    remember(s,present(s,witness) ? witness : s.me,line);
    messages.push(line);
  }
  office.inquiries=office.inquiries.filter(q=>q.due>tick);
  if (!office.inquiries.some(q=>q.order)) office.proceeds=0;
  if (messages.length) office.news=messages.join(" ");
}

export function daybook(s:RainState, state:RecordState) {
  const till=treasury(s,"明");
  const office=state.office;
  return {
    rows:till.rows.filter(e=>e.side==="明").slice(0,12),
    gross:till.gross,net:till.net,
    waiting:!!office && (office.inquiries.length>0 || office.orders.some(o=>o.status==="已转")),
    reserved:office?.reserve===now(s), tipped:office?.tip===now(s), covered:!!office?.cover,
    trails:(office?.orders || []).filter(o=>o.status==="在手" && !o.evidence && o.end>=now(s))
      .map(o=>({id:o.id,title:o.title})),
  };
}
export function officeView(s:RainState,state:RecordState) {
  const office=state.office || empty();
  const till=treasury(s);
  const orders=offers(s,office).map(o=>({
    id:o.id,title:o.title,room:o.room,target:o.target,pay:o.pay,end:dateOf(o.end),status:o.status,
    seal:o.checked ? (o.fake !== !!o.suspect ? "假" : "真") : undefined,weakness:o.checked ? o.weakness : undefined,
    guard:o.checked ? o.guard : undefined, raised:o.raised,evidence:o.evidence,agent:o.agent,
    transferable:o.end>=now(s)+2, due:o.handover && dateOf(o.handover), pressed:o.pressed,
  }));
  return {
    orders,agents:agents(s),court:state.audience && rankOf(state)>=2 ? courtView(s) : [], backdrop:"/weaver/ward/52.webp",
    warrant:office.warrant,debt:office.debt,news:office.news,proceeds:office.proceeds || 0,
    standIn:!!office.standIn,cover:!!office.cover,mentor:!!office.mentor,
    inquiries:office.inquiries.map(q=>({reason:q.reason,due:dateOf(q.due)})),
    currency:normalizeEconomy(s.ext.economy).wallet.currency,
    vault:till.cash, dark:till.rows.filter(e=>e.side==="暗" && e.actor===s.me).slice(0,20),
    daybook:daybook(s,state),
  };
}

function lower(s:RainState,office:Office,op:string,id:string) {
  const tick=now(s);
  if (op==="reserve" && office.reserve!==tick) {
    exchange(s,"明","包场",-60,"西窗雅座");
    office.reserve=tick;
    return "屏风合拢，西窗雅座留给你，跟查可少走一趟。";
  }
  if (op==="tip" && office.tip!==tick && present(s,"小满")) {
    exchange(s,"明","打点",-8,"小满");
    office.tip=tick;
    return "小满递来灯下的印样，应下替你对一回印。";
  }
  if (op==="protect_fee" && !office.cover && present(s,"铁牛")) {
    exchange(s,"明","保护费",-20,"铁牛");
    office.cover=true;
    return "铁牛收下护费，答应替你挡一回追索。";
  }
  const order=office.orders.find(o=>o.id===id && o.status==="在手" && o.end>=tick);
  if (op==="trail" && order && !order.evidence && (order.id.startsWith("guest-")?visibleGuests(s).includes(order.target):present(s,order.target))) {
    spend(s.sheets[s.me],office.reserve===tick ? 1 : 4);
    order.checked=true;
    order.suspect=false;
    order.evidence=order.fake ? "花笺的押印与底册不合。" : order.target + "在" + order.room + "留下的半枚对牌。";
    return order.evidence;
  }
  throw Error("人已离席，或这笔事先前就办过。");
}
export function appraise(s:RainState,state:Cabinet,order:Order) {
  requireRank(state);
  const inspector=officer(s,"裴砚");
  if(order.appraised) throw Error("裴砚已经验过这张帖。");
  exchange(s,"暗","验印",-6,order.title);
  const h=state.hq??=emptyBook();
  const failed=relationFor(s,inspector).axes.trust<0 && !h.buildings.includes("暗拍阁");
  order.appraised=true;
  order.checked=true;
  order.suspect=failed;
  if(failed) link(h,"裴砚把印样抄给了旁人");
  const clue=order.title+"的印角"+(failed!==order.fake?"有刀刻痕":"与旧印吻合")+"，"+order.guard+"。";
  source(s,h,"验印",clue,order.target,failed);
  return {line:clue,seen:[inspector]};
}
function specialInRoom(s:RainState, state:Cabinet, office:Office, key:string) {
  const name=courtView(s).find(x=>x.name===key)?.label;
  if (key===courtKey(s,TOWER_OWNER)) office.mentor=true;
  if (name==="林照雪") office.cover=true;
  if (name==="裴砚" || name==="燕拾") {
    office.orders=offers(s,office);
    const target=office.orders.find(o=>name==="裴砚" ? !o.checked : o.status==="在手" && !o.evidence);
    if (!target) throw Error("眼下没有待办的卷宗。");
    if(name==="裴砚") return appraise(s,state,target).line;
    target.checked=true;
    target.evidence=target.fake ? "假印" : target.room + "的对牌";
    return "「"+target.title+"」"+(target.fake ? "是伪造的印。" : "印信吻合。");
  }
  return "";
}
export function officeAction(s:RainState,state:RecordState,op:string,id:string,text:string,inside:boolean) {
  const office=state.office ??= empty();
  if (op==="wait") {
    if (!office.inquiries.length && !state.hq?.spies.length && !state.hq?.project && !office.orders.some(o=>o.status==="已转"))
      throw Error("这一更没有人在外办差。");
    const time=normalizeClock(s.ext.clock);
    const next=advanceClock(time,1);
    if (state.tune === [s.session,time.day,time.period].join("/"))
      state.tune=[s.session,next.day,next.period].join("/");
    s.ext.clock=next;
    return "更鼓响过，门外换了班。";
  }
  if (!inside) return lower(s,office,op,id);
  if (op==="repay" && office.debt>0) {
    exchange(s,"暗","偿付",-office.debt);
    office.debt=0;
    for (const o of office.orders) if (o.status==="追缴") o.status="销案";
    office.news="欠账勾销。";
    return office.news;
  }
  if (op==="speak" || op==="skill") {
    requireRank(state);
    seatCourt(s);
    const line=speak(s,id,text,op==="skill");
    return (op==="skill" && specialInRoom(s,state,office,id)) || line;
  }
  if (op==="standin" && !office.standIn && office.inquiries.length) {
    exchange(s,"暗","替死",-48,"替身接帖");
    office.standIn=true;
    return "替身收走旧帖，约好顶下一次盘查。";
  }
  if (op==="launder" && office.proceeds) {
    const cost=Math.ceil(office.proceeds/5);
    exchange(s,"暗","洗银",-cost,"过手 "+office.proceeds);
    for (const q of office.inquiries) if (q.order) q.amount=Math.ceil(q.amount*0.7);
    office.proceeds=0;
    return "银号收走 "+cost+"，追回的账目少了一截。";
  }
  if (op==="life" && office.debt>0) {
    const cost=Math.ceil(office.debt*0.75);
    exchange(s,"暗","买命",-cost,"和解");
    office.debt=0;
    for (const o of office.orders) if (o.status==="追缴") o.status="销案";
    office.news="楼里撤回追帖，旧怨仍在。";
    mark(s,courtKey(s,TOWER_OWNER),4,"以钱销案");
    return office.news;
  }
  office.orders=offers(s,office);
  const order=office.orders.find(o=>o.id===id);
  if (!order || order.end<now(s)) throw Error("悬赏已撤。");
  if (op==="inspect" && !order.checked) {
    if (office.tip===now(s)) delete office.tip;
    else spend(s.sheets[s.me],2);
    order.checked=true;
    order.suspect=!!(s.sheets[s.me].powerPanel?.madness || /仓促|匆忙/.test(text) && studySeed(s.session,now(s),id)%2===0) && !office.mentor;
    return order.fake !== order.suspect ? "纸背渗朱，印是假的。" : "两张印样分毫不差。";
  }
  if (op==="fund" && order.status==="在手" && !order.evidence) {
    exchange(s,"暗","暗桩经费",-14,order.title);
    order.checked=true;
    order.suspect=false;
    order.evidence=order.fake ? "印泥下藏了另一道押记。" : "暗桩取回"+order.room+"的对牌。";
    return order.evidence;
  }
  if (op==="expose" && order.checked && order.fake && ["挂牌","在手"].includes(order.status)) {
    exchange(s,"暗","揭假",12,order.title);
    order.status="摘假";
    office.warrant=id;
    const h=state.hq??=emptyBook();
    h.resolved=true;
    if (!state.audience) h.rank=1;
    return "假帖已摘，领了十二。凭印样可进内室。";
  }
  if (office.debt>0) throw Error("先清暗账，柜上才肯交割。");
  if (op==="bargain" && order.status==="挂牌" && !order.raised) {
    spend(s.sheets[s.me],1);
    order.raised=true;
    order.pay+=office.mentor ? 24 : 12;
    return "掌柜改了朱批，赏额抬到 "+order.pay+"。";
  }
  if (op==="take" && order.status==="挂牌") {
    order.status="在手";
    return "取走「"+order.title+"」的半张凭单。";
  }
  const canTransfer=order.status==="在手" && agents(s).includes(text) && order.end>=now(s)+2;
  if (op==="press" && canTransfer && !order.pressed) {
    order.pressed=text;
    mark(s,text,3,"转单压价");
    return text+"沉着脸收回原价。“交卷后，你分 "+Math.floor(order.pay*0.4)+"。”";
  }
  if (op==="assign" && canTransfer && (!order.pressed || order.pressed===text)) {
    order.status="已转";
    order.agent=text;
    order.handover=now(s)+2;
    post(s,"暗","转单",0,text+"接过"+order.title);
    return text+"应下了，约在"+dateOf(order.handover)+"交卷。";
  }
  if (op==="claim" && order.status==="在手" && order.evidence && !order.fake) {
    exchange(s,"暗","悬赏",order.pay,order.title);
    order.status="办结";
    office.warrant=id;
    const h=state.hq??=emptyBook();
    h.clean=true;
    if (!state.audience) h.rank=1;
    return "合上两半对牌，领赏 "+order.pay+"。楼主请你入内。";
  }
  const betray=op==="betray" && order.status==="已转" && !!order.agent;
  if (betray || op==="fraud" && order.status==="在手") {
    const by=betray ? order.agent! : "钱算子";
    const reason=betray ? "黑吃黑" : "诈赏";
    const amount=order.fake ? 0 : (betray ? order.pay : Math.floor(order.pay*0.6));
    if (amount) exchange(s,"暗",reason,amount,order.title);
    else post(s,"暗","假单设伏",0,order.title);
    office.proceeds=(office.proceeds || 0)+amount;
    order.status="待核";
    investigateLater(s,state,{order:id,reason:reason+" · "+order.title,by,amount:amount+24});
    return amount ? "取走 "+amount+"，掌柜留了副帖。" : "封袋里只有一张空纸。有人在帘后记下了你的名字。";
  }
  throw Error("单据、接手人或时辰已变。");
}
