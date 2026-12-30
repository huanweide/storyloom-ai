import {forbiddenOrder,reportCourtGear,shouldReportCourtGear} from "./palace-law";
import {onPalaceWardrobe} from "./palace";
import { buyNovel, novelShelf } from "./workshop-market";
import { researchView, type Research } from "./workshop-research";
import { workshopLocal } from "./workshop-presence";
import { settleTill } from "./workshop-till";
import { settleDays } from "./workshop-daily";
import type { GameItem } from "./types";
import {patterns,produce,stockList,type Recipe,type Produced} from "./workshop-patterns";
export {patterns,produce,stockList,type Recipe} from "./workshop-patterns";
import { normalizeClock, advanceClock, isDeepNight } from "./world-clock";
import { normalizeEconomy, applyMoneyChanges } from "./economy";
import { isSelfOwner } from "./trade-bag";
import { workshopCity, workshopKeeper, workshopPost, type Kind } from "./workshop-site";
import { releaseCraft, setCraftWorn, syncCraftEquipment } from "./workshop-gear";

export type Quote = Recipe & {maker:string; labor:number};
type Order = { finished?:Produced; managed?:boolean; id:string; recipe:string; maker:string; due:number; name:string; fee:number; used:string[] };
export type Shop = { research?:Research; market?:import("./workshop-market").Market; quote?:Quote;city:string; kind:Kind; keeper:string; day:number; stock:Record<string,number>; orders:Order[]; ready:number; news:string};
export type WorkshopBook = {designs?:Recipe[];revision:number; city:string; shops:Shop[]; skill:Record<string,number>; serial:number};
export type CraftContext = {ext:Record<string,any>; me:string; sheets:Record<string,any>; round:number; items:GameItem[]};
type Command = {op:string; address?:string; revision:number; id?:string; name?:string; target?:string; recipe?:string; text?:string; report?:boolean};
export type WorkshopView = ReturnType<typeof workshopView>;
const owned = (c:CraftContext,i:GameItem) => isSelfOwner(i.owner,[c.me]);
const present = (s:any) => !!s && !s.dead && s.alive!==false && !s.relationState?.dead && !s.relationState?.imprisoned && !s.missing;
const isGear=(i:GameItem):i is Produced => !!i.craft?.id?.startsWith("wf:") && i.quantity===1;
export function bookFor(c:CraftContext): WorkshopBook {
  return c.ext.workshops ?? {revision:0,city:workshopCity(c.ext),shops:[],skill:{},serial:0};
}
export function shopAt(c:CraftContext) {
  const v=c.ext.townVisit;
  return v?.venue==="merchant-street" && (v.room==="sword" || v.room==="cloth") ? v.room as Kind : null;
}

/** 展示只预览材料补库。实物生产、转手集中在时间推进处写账。 */
export function localShop(c:CraftContext,kind:Kind):Shop {
  const day=normalizeClock(c.ext.clock).day;
  const city=workshopCity(c.ext);
  const keeper=workshopKeeper(c.ext,kind,c.sheets);
  const old=bookFor(c).shops.find(s=>s.kind===kind && s.city===city);
  const stock=Object.fromEntries(stockList[kind].map(([n])=>[n,3]));
  if(!old)return {city,kind,keeper,day,stock,orders:[],ready:1,news:""};
  const s=structuredClone(old);
  for(const n of Object.keys(stock)) s.stock[n]??=stock[n];
  const days=day-s.day;
  if(days>0){
    if(present(c.sheets[keeper])){
      for(const n of Object.keys(stock))s.stock[n]=Math.min(3,(s.stock[n]||0)+days);
      s.ready=Math.min(3,s.ready+days);
    }else s.news="师傅不在，暂时停工。";
    s.day=day;
  }
  return s;
}
function source(c:CraftContext,name:string) {
  // 同名材料优先用城镇批次，不把两本账叠算成可用数量。
  if(Number.isSafeInteger(c.ext.townBag?.[name]) && c.ext.townBag[name]>0)return "城镇行囊";
  return c.items.find(i=>owned(c,i)&&!i.craft&&!i.hidden&&!i.bound&&!i.equipped&&i.quantity>0&&i.name===name) || null;
}
function consume(c:CraftContext,name:string) {
  const item=source(c,name);
  if(!item)throw Error("还缺"+name);
  if(item==="城镇行囊"){
    if(--c.ext.townBag[name]===0)delete c.ext.townBag[name];
  } else if(--item.quantity===0)c.items=c.items.filter(i=>i!==item);
}
export function stockPrices(shop:Shop) {
  return stockList[shop.kind].map(([name,price])=>({name,price:price+(shop.city==="帝都"?1:0),count:shop.stock[name]}));
}
function companions(c:CraftContext):string[]{
  return (c.ext.partyMembers||[]).filter((n:string)=>n!==c.me && Object.hasOwn(c.sheets,n) && present(c.sheets[n]));
}
function stopped(c:CraftContext,shop:Shop) {
  const s=c.sheets[shop.keeper];
  if(s)return !workshopLocal(c,shop,shop.keeper,normalizeClock(c.ext.clock).day);
  return !!c.ext.workshops?.shops.some((x:Shop)=>x.city===shop.city&&x.kind===shop.kind);
}
export function workshopView(c:CraftContext){
  const book=bookFor(c),kind=shopAt(c),city=workshopCity(c.ext);
  const shop=kind?localShop(c,kind):null;
  const {day,period}=normalizeClock(c.ext.clock);
  const {wallet}=normalizeEconomy(c.ext.economy);
  const gear=syncCraftEquipment(c.items,c.sheets,c.me).filter(isGear).filter(i=>owned(c,i))
    .map(i=>({...i,forShop:book.shops.some(s=>s.kind===kind&&s.research?.recipes.some(r=>r.id===i.craft.recipe)),worn:c.sheets[c.me]?.attire?.worn?.[i.craft.slot]?.itemId===i.craft.id}));
  const recipes=[...patterns,...book.designs||[]].filter(r=>r.kind===kind&&(!r.privateTo||
    r.privateTo.city===city&&r.privateTo.maker===shop?.keeper)).map(r=>({...r,skill:book.skill[r.id]||0,
    materials:r.needs.map(name=>{const item=source(c,name);return {name,source:item==="城镇行囊"?item:item?"随身行囊":"",count:item==="城镇行囊"?Number(c.ext.townBag[name]):item?.quantity||0}})}));
  const keeper=shop?.keeper||"";
  const returns=c.items.filter(isGear).filter(i=>!i.hidden && shop && i.owner===keeper && i.craft.resale===city+"/"+kind);
  const extras=shop?stockPrices(shop).filter(x=>kind==="sword"?x.name!=="断刃":["丝线","皮革"].includes(x.name))
    .map(x=>({...x,held:!!source(c,x.name)})):[];
  return {me:c.me,revision:book.revision,city,kind,day,period,keeper,gear,recipes,amount:wallet.amount,currency:wallet.currency,
    innovation:shop?{...researchView(c,shop),shelf:novelShelf(c,shop)}:undefined,
    trades:(shop?.market?.receipts||[]).map(({day,name,price,currency,buyer,id})=>({day,name,price,currency,buyer,id})), quote:shop?.quote, address:shop?JSON.stringify([city,kind,c.ext.townVisit.zone||"",c.ext.townVisit.revision||0,day,period]):"",
    stopped:!!shop&&stopped(c,shop),orders:shop?.orders||[],news:shop?.news||"",ready:shop?.ready||0,
    stock:shop?stockPrices(shop):[],companions:companions(c),returns,extras,age:c.sheets[keeper]?.age|| (kind==="cloth"?36:43)};
}

function improve(item:Produced,amount:number,r:Recipe) {
  item.craft.work+=amount;
  item.effect={atk:r.atk?r.atk+item.craft.work:0,def:r.def?r.def+item.craft.work:0};
  if(item.craft.cut==="temper"){
    if(r.kind==="sword")item.effect.atk=(item.effect.atk||0)+2;
    else item.effect.def=(item.effect.def||0)+2;
  }
  item.price=r.fee+item.craft.work*2;
}
export function transact(before:CraftContext,cmd:Command){
  const c=structuredClone(before),{ext,me,sheets}=c;
  const book=bookFor(c);
  if(cmd.revision!==book.revision)throw Error("账本已更新，请勿重复交付");
  for(const shop of book.shops)settleDays(c,book,shop,normalizeClock(c.ext.clock).day);
  const view=workshopView(c);
  if(cmd.op==="intent")cmd={...cmd,...parseWorkshopIntent(cmd.text||"",view)};
  const {op,id}=cmd;
  const item=view.gear.find(i=>i.craft.id===id);
  let message="",periods=0;
  const day=view.day;
  const pay=(delta:number,reason:string)=>{
    const e=normalizeEconomy(ext.economy);
    if(!Number.isSafeInteger(e.wallet.amount+delta))throw Error("钱袋数目异常，未结算");
    if(e.wallet.amount+delta<0)throw Error("钱袋不足，需 "+-delta+" "+e.wallet.currency);
    // 订制款先寄存在工单，领货才进掌柜的钱袋。退款从工单原路退出。
    if(op!=="order"&&op!=="refund")settleTill(c,view.keeper,-delta);
    ext.economy={...e,wallet:applyMoneyChanges(e.wallet,[{who:"主角",delta,reason}]).next};
  };
  if(op==="equip"||op==="unequip"){
    if(!item || item.equipped&&op==="equip")throw Error("这件物品的归属或穿着已变化");
    sheets[me]=setCraftWorn(sheets[me]||{name:me},item,op==="equip");
    message=(op==="equip"?"穿戴":"收起")+item.name;
  }else{
    if(!view.kind || !cmd.address || cmd.address!==view.address)throw Error("地点或时辰已变，请重新查看铺面");
    if(isDeepNight(view.period))throw Error("夜里已打烊，明早再来");
    const shop=localShop(c,view.kind);
    const {keeper,kind}=shop;
    if(op!=="refund"&&view.stopped)throw Error("匠师不在，暂时停工。可取回原料与工钱。");
    if(keeper===me)throw Error("此处缺少接单的师傅");
    if(!Object.hasOwn(sheets,keeper)&&op!=="refund")sheets[keeper]=workshopPost(ext,kind,sheets);
    book.city=view.city;
    book.shops=book.shops.filter(s=>s.kind!==kind||s.city!==shop.city).concat(shop);
    const bag:Record<string,number>=ext.townBag??={};
    if(op==="buyNovel"){
      message=buyNovel(c,shop,id||"");
    }else if(op==="buy"){
      const stock=view.stock.find(s=>s.name===cmd.name);
      if(!stock||stock.count<1)throw Error("该材料已售罄，明日再来");
      pay(-stock.price,"购入"+stock.name);shop.stock[stock.name]--;
      bag[stock.name]=(bag[stock.name]||0)+1;
      message=stock.name+"已放入城镇行囊";
    }else if(op==="claim"||op==="refund"){
      const order=shop.orders.find(o=>o.id===id);
      if(!order)throw Error("本铺无此委托或已经领取");
      if(op==="refund"){
        if(!view.stopped)throw Error("正在制作中");
        if(!order.managed)for(const n of order.used)bag[n]=(bag[n]||0)+1;
        pay(order.fee,"停工退还工钱");
        message=(order.managed?"工料费已退回":"已退工钱和原料")+" · "+order.name;
      }else{
        if(order.managed)throw Error("包办工单由师傅在到期回铺时交货");
        if(day<order.due)throw Error("第 "+order.due+" 日方可领取");
        const r=view.recipes.find(p=>p.id===order.recipe);
        if(!r)throw Error("找不到原图样，保留订单");
        if(order.maker!==keeper)throw Error("这份工单需要原师傅交付");
        settleTill(c,order.maker,order.fee);
        c.items.push(produce(c,book,r,order.maker,1,order.due));
        message=order.maker+"交付了"+order.name;
      }
      shop.orders=shop.orders.filter(o=>o!==order);
    }else if(["study","make","order","ready"].includes(op)){
      const r=view.recipes.find(r=>r.id===cmd.recipe);
      if(!r)throw Error("本铺不做此物");
      const tailoring=op!=="study"&&forbiddenOrder(r.name);
      if(tailoring&&shouldReportCourtGear(sheets[keeper],cmd.report)){
        ext.justice=reportCourtGear(ext.justice,{me,witness:keeper,itemName:r.name,action:"私订制式宫服",round:c.round});
        message=keeper+"拒接私制宫服「"+r.name+"」，已向官府举报（重罪立案）。未收银两，也未交货。";
      }else if(op==="ready"){
        if(!shop.ready||r.id!==view.recipes[0].id)throw Error("架上没有这件现货");
        pay(-2*r.fee,"买下"+r.name);shop.ready--;
        c.items.push(produce(c,book,r,keeper,1,day));
        message="买下"+r.name;
      }else if(op==="study"){
        if(r.skill)throw Error("已学会，亲手制作可增进手艺");
        pay(-6,"研讨"+r.name);periods=1;
        book.skill[r.id]=1;message=keeper+"指点了诀窍。"+r.method;
      }else{
        if(op==="make"&&!r.skill)throw Error("先与师傅研讨这张图样");
        for(const n of r.needs)consume(c,n);
        if(op==="order"){
          if(shop.orders.length>=8)throw Error("铺中积单已满，先领取完工的物件");
          pay(-r.fee,"委托"+r.name);
          shop.orders.push({id:"order:"+ ++book.serial,name:r.name,recipe:r.id,used:r.needs,fee:r.fee,due:day+r.days,maker:keeper});
          message=keeper+"收料，第 "+(day+r.days)+" 日可领"+r.name;
        }else{
          periods=r.days>1?2:1;
          c.items.push(produce(c,book,r,me,Math.min(2,r.skill-1),day));
          book.skill[r.id]=Math.min(3,r.skill+1);
          message="亲手制成"+r.name+" · "+r.method;
        }
      }
    }else if(op==="redeem"){
      const original=view.returns.find(g=>g.craft.id===id);
      if(!original)throw Error("原物已不在铺中");
      pay((original.price||0)*-1-5,"赎回"+original.name);
      sheets[keeper]=releaseCraft(sheets[keeper],original);
      original.from=keeper;original.fromRound=c.round;original.owner=me;
      delete original.craft.resale;
      message=me+"从"+keeper+"手中赎回"+original.name;
      original.craft.history.push(message);
    }else if(item){
      const real=c.items.find(i=>i.craft?.id===id)! as Produced;
      const isCourtGear=real.craft.id.startsWith("wf:court:")||forbiddenOrder(real.name);
      const r=view.recipes.find(r=>r.id===real.craft.recipe)||book.designs?.find(d=>d.id===real.craft.recipe&&d.kind===kind)||
        book.shops.flatMap(s=>s.research?.recipes||[]).find(d=>d.id===real.craft.recipe&&d.kind===kind);
      if((!r||r.kind!==kind)&&!(isCourtGear&&(op==="give"||op==="sell")))throw Error("请去原行当办理");
      if((op==="temper"||op==="refit")&&r&&!r.atk&&!r.def)throw Error("信物不能改成兵刃，保留原样");
      if(op==="give"||op==="sell"){
        const target=op==="sell"?keeper:cmd.target;
        if(!target||target===me||!present(sheets[target])||(op==="give"&&!companions(c).includes(target)))throw Error("收件人不在同行队伍中");
        if(real.bound||real.hidden||real.damaged)throw Error("这件暂不能转手");
        if(op==="sell")pay(real.price||0,"转卖"+real.name);
        sheets[me]=releaseCraft(sheets[me]||{name:me},real);
        if(op==="sell")real.craft.resale=view.city+"/"+kind;
        real.from=me;real.fromRound=c.round;real.owner=target;
        real.craft.history.push(view.city+" · "+me+(op==="sell"?"售予":"赠予")+target);
        // 受赠者空槽才戴上，不替对方换下已有的同类装备。
        if(!sheets[target].attire?.worn?.[real.craft.slot])sheets[target]=setCraftWorn(sheets[target],real,true);
        message=real.name+"归"+target+"所有";
        if(isCourtGear&&shouldReportCourtGear(sheets[target],cmd.report)){
          ext.justice=reportCourtGear(ext.justice,{me,witness:target,itemName:real.name,itemId:real.craft.id,action:op==="sell"?"私售宫服":"私赠宫服",round:c.round});
          message+="；"+target+"收下后转头向官府举报了你（宫禁重罪立案）。";
        }else if(isCourtGear){
          message+="（对方收下替你保密；涉宫禁重罪，仍须留神。）";
        }
      }else if(op==="temper"||op==="reinforce"){
        if(!r||!book.skill[r.id])throw Error("先研讨原图样，再尝试改样");
        if(real.craft.cut===op)throw Error("这件已经按此法改过");
        if(real.damaged)throw Error("先修整，再改样");
        const mat=kind==="sword"?(op==="temper"?"泉水":"净布"):(op==="temper"?"丝线":"皮革");
        consume(c,mat);
        real.craft.cut=op;
        improve(real,0,r);
        periods=1;
        message=me+"用"+mat+"为"+real.name+(op==="temper"?(kind==="sword"?"再淬":"密绗"):"加固");
        real.craft.history.push(message);
      }else if(op==="refit"){
        if(!r||real.craft.work>=2)throw Error("此件已无改进余地");
        consume(c,kind==="sword"?"断刃":"净布");
        pay(-7,"改制"+real.name);improve(real,1,r);periods=1;
        message=keeper+"改制了"+real.name;real.craft.history.push(message);
      }else if(op==="repair"){
        if(!real.damaged&&real.craft.durability>=100)throw Error("物件完好");
        pay(-4,"修整"+real.name);real.damaged=false;real.craft.durability=100;
        message=keeper+"修好了"+real.name;real.craft.history.push(message);
      }else if(op==="salvage"){
        if(!r||real.bound)throw Error("绑定物不可拆解");
        sheets[me]=releaseCraft(sheets[me]||{name:me},real);
        c.items=c.items.filter(i=>i!==real);
        bag[r.needs[0]]=(bag[r.needs[0]]||0)+1;
        message="拆开"+real.name+"，取回"+r.needs[0];
      }else throw Error("这项工序无法办理");
    }else throw Error("没有可交割的实物");
  }
  book.revision++;
  ext.workshops=book;
  if(periods)ext.clock=advanceClock(normalizeClock(ext.clock),periods);
  c.items=syncCraftEquipment(c.items,sheets,me);
  if((op==="equip"||op==="unequip")&&ext.townVisit?.venue==="palace")
    ext.townVisit=onPalaceWardrobe(ext,me,sheets,c.items);
  return {...c,message};
}

export function parseWorkshopIntent(input:string,v:WorkshopView):Partial<Command>{
  const t=input.trim();
  if(!t||t.length>100||/不想|不要|不买|别|如果|能否|吗|[?？]|然后|再把|顺便/.test(t))throw Error("一次只办一件事，请说清要做的物品。");
  const matches=v.recipes.filter(r=>t.includes(r.name));
  if(matches.length>1)throw Error("请一次选一张图样");
  const r=matches[0]||v.recipes.find(r=>r.needs.length>1&&r.needs.every(n=>t.includes(n)));
  if(/领取|取回|取剑|取衣|交货/.test(t)){
    const list=v.orders.filter(o=>!r||o.recipe===r.id);
    if(list.length!==1)throw Error("请在委托簿中按编号选一单");
    return {op:"claim",id:list[0].id};
  }
  if(/改制|重铸|修理|修补|穿上|装备|脱下|卸下|再淬|密绗|加固/.test(t)){
    const items=v.gear.filter(g=>t.includes(g.name));
    if(items.length!==1)throw Error("请按编号选一件实物");
    return {op:/加固/.test(t)?"reinforce":/再淬|密绗/.test(t)?"temper":/修理|修补/.test(t)?"repair":/穿上|装备/.test(t)?"equip":/脱下|卸下/.test(t)?"unequip":"refit",id:items[0].craft.id};
  }
  if(/买|购入/.test(t)){
    if(r)return {op:"ready",recipe:r.id};
    const stocks=v.stock.filter(s=>t.includes(s.name));
    if(stocks.length===1)return {op:"buy",name:stocks[0].name};
  }else if(r){
    if(/研讨|讨教|请教|学习|教我/.test(t))return {op:"study",recipe:r.id};
    if(/亲手|自己|自行/.test(t))return {op:"make",recipe:r.id};
    if(/师傅|师父|委托|定做|订做|请人|帮我/.test(t))return {op:"order",recipe:r.id};
  }
  throw Error("这句话还无法结算。试试「请师傅做"+(v.recipes[0]?.name||"一件衣裳")+"」，或回到现场自由推演。");
}

export function workshopPrompt(items:GameItem[],book?:WorkshopBook,viewer?:{me:string;city:string;present:string[]}){
  const visible=items.filter(isGear).filter(i=>!i.hidden&&(!viewer||isSelfOwner(i.owner,[viewer.me])||
    viewer.present.includes(i.owner||"")&&i.equipped));
  const mine=viewer?visible.filter(i=>isSelfOwner(i.owner,[viewer.me])):visible;
  const purpose=new Map(book?.shops.flatMap(s=>s.research?.recipes.map(d=>[d.id,d.purpose] as const)||[]));
  const goods=[...visible.filter(i=>!mine.includes(i)).slice(-5),...mine.slice(-12)].map(i=>i.name+"〔"+i.craft.id+"〕"+i.craft.city+i.craft.maker+"制，现归"+i.owner+(i.craft.recipe.startsWith("design:")?"，"+(i.description||"").slice(0,100):purpose.has(i.craft.recipe)?"，用途："+purpose.get(i.craft.recipe):"")+(i.craft.cut==="temper"?"，改样强攻防、易损":i.craft.cut==="reinforce"?"，已加固":"")+(i.equipped?"，已装备":"，收存"));
  const orders=book?.shops.filter(s=>!viewer||s.city===viewer.city).flatMap(s=>s.orders.map(o=>s.city+o.maker+"接单"+o.name+(o.finished?"，已完工寄存原铺":"，第"+o.due+"日可取")+(o.managed?"，工料已付，不再收钱":""))).slice(-8)||[];
  const known=[...patterns,...book?.designs||[]].filter(r=>book?.skill[r.id]).map(r=>r.name);
  return goods.length||orders.length||known.length ? "双坊实录（只据实叙述，勿另发货、扣料或更改物主）："+[...goods,...orders,...known.length?["主角已习得："+known.join("、")]:[]].join("；") : "";
}
