import type { Book } from "./field-district";
import { finishSale,tickAway,witness,type Context } from "./field-story";
import { advanceLives } from "./field-life";
import type { CraftContext } from "./workshop";
import { workshopCity } from "./workshop-site";
import { advanceWorkshops } from "./workshop-story";
import { normalizeEconomy } from "./economy";
import { visitTime,visitView } from "./town-visit";
import { instant } from "./tidings-network";
import { availableSpeakers } from "./tidings-trade";
import { atCounter,dealersAt,launchMerchants } from "./caravan-road";
import { citizen,exchange,forSale,money,quote,tag,transferable,wants,type Dealer,type Goods,type Stall } from "./caravan-exchange";

type Spot="town"|"field";
type Command={op:string;person:string;key?:string;text?:string};
type Lot={key:string;name:string;price:number;item:Goods};
// 同名访客离席不能把选择顺位交给旁人。这里只作选项定位，写入仍核对整份报价版本。
function optionId(s:string){
  let n=2166136261;
  for(let i=0;i<s.length;i++)n=Math.imul(n^s.charCodeAt(i),16777619);
  return (n>>>0).toString(36);
}
const emptyBook=():Book=>({rev:0,areas:[]});
// 散货没有锻造编号，报价必须区分来源、入手经过和货品状态，不能只锚定名字和位置。
const proof=(i:Goods)=>i.craft||i.sceneKey?[tag(i),i.quantity,i.name,i.price]:[
  tag(i),i.quantity,i.name,i.price,i.source,i.from,i.fromRound,i.category,i.description,i.effect,i.custom
];
const invalid=():never=>{throw Error("眼下没谈妥这笔交易。")};
const sanitize=(s:string)=>s.replace(/[\u0000-\u001f<>|]/g,"").trim().slice(0,32);
function face(b:Book,c:CraftContext,spot:Spot):Stall&{rows:Dealer[]}{
  const city=workshopCity(c.ext);
  const none={city,place:city,rows:[]};
  if(c.ext.journey||c.sheets[c.me]?.dead||c.sheets[c.me]?.trainingState?.fainted||c.sheets[c.me]?.imprisoned)return none;
  if(spot==="field"){
    const a=b.areas.find(q=>q.key===city),field=a?.fields[a.active];
    if(!field||!/^p[012]$/.test(field.site))return none;
    const at=Number(field.site[1]);
    if(at===2&&!field.discovered)return none;
    return {city,field,at,place:field.w.places[at].name,rows:dealersAt(b,c,field,at)};
  }
  if(!c.ext.townVisit||c.ext.townVisit.venue==="brothel")return none;
  const v=visitView(c.ext,c.me,c.sheets);
  if(v.closed||v.entry.outside||v.entry.infiltrated||v.v.night.scene||v.watch.held||v.watch.guard||v.palace?.hidden)return none;
  const here=availableSpeakers({...c,session:""},"room");
  const rows=here.names.map(n=>citizen(c,n));
  if(v.v.venue==="merchant-street"&&["sword","cloth"].includes(v.v.room))
    rows.push(...atCounter(b,c,city,v.v.room));
  return {city,place:here.place,rows};
}
function offers(b:Book,c:CraftContext,spot:Spot){
  const stall=face(b,c,spot);
  const hero=citizen(c,c.me);
  const {wallet}=normalizeEconomy(c.ext.economy);
  const mine=c.items.filter(i=>transferable(b,c,hero,i));
  const people=stall.rows.filter((p,_,all)=>p.id!==c.me&&all.filter(x=>x.id===p.id).length===1&&
    p.name&&p.name===sanitize(p.name)&&!/(?:wf|field|order):/i.test(p.name)&&money(c,p)!==null).map(d=>{
    const key="p"+optionId(JSON.stringify([d.id,spot,stall.city,stall.place,stall.field?.id,d.life?.visits,d.life?.haltAt]));
    const lot=(item:Goods,i:number,side:"b"|"s"|"g"):Lot=>({item,name:item.name,key:key+side+i+"-"+optionId(JSON.stringify([proof(item),side==="g"?0:quote(b,item,side==="b"),c.ext.caravan?.serial,wallet.currency])),price:side==="g"?0:quote(b,item,side==="b")});
    const sells=c.items.filter(i=>forSale(b,c,d,i)).map((i,k)=>lot(i,k,"s")).filter(x=>x.price>0);
    const buys=mine.filter(i=>wants(c,d,i)).map((i,k)=>lot(i,k,"b")).filter(x=>x.price>0&&x.price<=money(c,d)!);
    const gifts=mine.map((i,k)=>lot(i,k,"g"));
    return {d,key,name:d.name,role:d.name==="蒙面客"?"过客":sanitize(d.role),sells,buys,gifts};
  });
  return {stall,hero,wallet,people};
}
export function barterView(b:Book,c:CraftContext,spot:Spot){
  const {stall,wallet,people}=offers(b,c,spot);
  const fmt=({key,name,price}:Lot)=>({key,name,price});
  return {place:stall.place,balance:wallet.amount,currency:wallet.currency,
    people:people.map(p=>({key:p.key,name:p.name,role:p.role,sells:p.sells.map(fmt),buys:p.buys.map(fmt),gifts:p.gifts.map(({key,name})=>({key,name}))}))};
}
type Person=ReturnType<typeof offers>["people"][number];
const stock=(p:Person,op:string)=>op==="buy"?p.sells:op==="sell"?p.buys:op==="give"?p.gifts:[];
export function barterIntent(raw:string){
  const s=raw.trim();
  if(!s||s.length>160||/[？?<>|]|拒绝|不买|不卖|不送|不要|不想|并未|不肯|暂不|先别|不打算|取消|假如|如果|能否|可否|是否|买得起|问价|多少钱|价钱|出价|还价|换取|听说|消息|情报|线索|传闻|工单|定制|买下第|叮嘱|帮我买|替我买|让.+去买|(?:吗|么|呢)[。！]?$/.test(s))return;
  if(/[零一二两三四五六七八九十百千万\d]+\s*(?:两|文|灵石|银|钱)/.test(s))return;
  if(/送给你|赠给|赠予|转赠|送给|送你/.test(s))return "give";
  if(/卖给|卖掉|出手给|我卖/.test(s)&&!/卖给我|请你卖|你卖|卖给咱/.test(s))return "sell";
  if(/买下|购入|^(?:我|在下)?(?:要|决定|就|愿意|这就|直接)?买|我向.+买|我从.+买|卖给我|我要了/.test(s))return "buy";
}
function spoken(p:Person,words:string){
  const op=barterIntent(words);
  if(!op)return;
  // 明确提到的货必须唯一。相同名称、复合品名或多件货由玩家在实物报价里选。
  const found=stock(p,op).filter(row=>words.includes(row.name));
  if(found.length!==1)return;
  const line=words.trim().replace(/[「」『』“”'”"\s，,。！!]/gu,"").replace(found[0].name,"#").replaceAll(p.name,"你").replaceAll("您","你");
  // 只执行完整的单笔陈述。转述、条件、讨价还价和指向第三人的话不作成交授权。
  const clear=op==="buy"
    ? /^(?:(?:我|在下)?(?:向你|跟你|从你(?:手里|手中|那里|这儿|这里)?|找你)?(?:要|决定|就|愿意|这就|直接)?(?:买下|买|购入)(?:你(?:手里|手中)?的)?(?:这|那)?(?:把|柄|件|个|枚|副|一把|一件|一枚)?#(?:了)?|(?:请你)?把#卖给我)$/.test(line)
    : op==="sell"
      ? /^(?:我|在下)?(?:就|决定|这就|直接)?(?:把|将)?(?:这|那)?(?:把|柄|件|个|枚|副)?#(?:卖给你|出手给你|卖掉)(?:了)?$/.test(line)
      : /^(?:我|在下)?(?:就|这就|决定)?(?:把|将)?(?:这|那)?(?:把|柄|件|个|枚|副)?#(?:送给你|送你|赠给你|赠予你|转赠给你)(?:了)?$/.test(line);
  return clear?{op,row:found[0]}:undefined;
}
function apply(b:Book,c:CraftContext,spot:Spot,command:Command){
  const model=offers(b,c,spot),p=model.people.find(x=>x.key===command.person);
  if(!p)return invalid();
  const choice=command.op==="say"?spoken(p,command.text||""):
    {op:command.op,row:stock(p,command.op).find(row=>row.key===command.key)};
  if(!choice?.row)return invalid();
  const {op,row}=choice;
  const who=op==="buy"?p.d:model.hero,to=op==="buy"?model.hero:p.d;
  const line=exchange(b,c,model.stall,who,to,row.item,row.price);
  return line;
}
export function barterDeal(b:Book,c:Context,spot:Spot,command:Command){
  const line=apply(b,c,spot,command);
  const a=b.areas.find(a=>a.key===workshopCity(c.ext));
  const here=spot==="field"?a?.fields[a.active]:undefined;
  // 独立交易板自己走一步。正文和对话由各自的回合入口走时，不能再走一次。
  if(here)finishSale(here,c);
  Object.assign(c.ext,visitTime(c.ext,1));
  advanceWorkshops(c,false);
  for(const group of b.areas)for(const field of group.fields)if(field!==here)tickAway(field,c);
  advanceLives(b,c);
  launchMerchants(b,c);
  if(here)witness(here,c);
  return line;
}
export function tradeAt(b:Book,c:Context,spot:Spot,id:string,words:string){
  const p=offers(b,c,spot).people.find(x=>x.d.id===id);
  if(!p||!barterIntent(words))return;
  if(!spoken(p,words))throw Error("对方没有同意这笔交易，请核对物件和出价。");
  return apply(b,c,spot,{op:"say",person:p.key,text:words});
}
export function previewBarter(c:CraftContext,words:string,target?:string,b:Book=emptyBook(),strict=false){
  const verb=barterIntent(words);
  if(!verb)return;
  const model=offers(b,c,"town");
  const chosen=model.people.filter(p=>p.name!=="蒙面客"&&(target?p.d.id===target:words.includes(p.name)));
  if(strict&&chosen.some(p=>spoken(p,words))&&chosen.some(p=>p.d.id===p.name||!target)&&
    chosen.some(p=>model.people.filter(x=>x.name===p.name).length>1))throw Error("眼前有人同名，缺少明确的交易对象。请在当面交易里选定对方。");
  if(chosen.length!==1)return;
  const p=chosen[0];
  const action=spoken(p,words);
  if(!action)return;
  const {row,op}=action;
  const command={person:p.key,op,key:row.key};
  let line:string;
  try{line=apply(structuredClone(b),structuredClone(c),"town",command)}catch{return}
  const identity=JSON.stringify([b.rev,p.key,command.key,model.stall.city,model.stall.place,instant(c),c.ext.townVisit?.revision,p.d.id,op,row.price,row.item.owner,proof(row.item),
    row.item.quantity,row.item.craft?.history.length,model.wallet,money(c,p.d),c.ext.caravan?.serial]);
  return {accepted:true,words,peer:p.d.id,subject:row.name,op,line,identity,command,fieldWrite:!!p.d.life||!!row.item.sceneKey,
    prompt:"这是双方已经核对过的当面交易。只写交割动作和反应，不再输出钱物、地位、生死或工单标记。由游戏另附收据，不重复写。"+JSON.stringify({现场:model.stall.place,这笔交易:line})};
}
export function settleBarter(c:CraftContext,turn:NonNullable<ReturnType<typeof previewBarter>>,b:Book=emptyBook()){
  const live=previewBarter(c,turn.words,turn.peer,b,true);
  if(!live||live.identity!==turn.identity||live.line!==turn.line)throw Error("物件或买卖双方已有变化，原报价已过期。");
  return apply(b,c,"town",live.command);
}
