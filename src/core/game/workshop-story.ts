import { forbiddenOrder, reportCourtGear, shouldReportCourtGear } from "./palace-law";
import { applyMoneyChanges, normalizeEconomy } from "./economy";
import { normalizeClock } from "./world-clock";
import { visitView } from "./town-visit";
import { confined } from "./justice-prison";
import { settleTill } from "./workshop-till";
import { syncWalletToCurrencyItem } from "./unified-inventory";
import { workshopCity, workshopPost, type Kind } from "./workshop-site";
import { beginResearch, researchLead } from "./workshop-research";
import { buyNovel } from "./workshop-market";
import { patterns } from "./workshop-patterns";
import { recallMerchants } from "./caravan-ledger";
import { captureTraces } from "./tidings-traces";
import { advanceTidings, captureShelf } from "./tidings-moves";
import { settleDays } from "./workshop-daily";
import { bookFor, localShop, shopAt, stockPrices, workshopView,
  type CraftContext, type Quote, type Recipe, type Shop, type WorkshopBook } from "./workshop";

const slots={sword:["held","armor","accessory"],cloth:["top","bottom","outer","shoes","accessory"]};
const blocked=/通行无阻|免死|无敌|通行权|通行许可|官府认可|加战力|攻击力|防御力|无条件|自动获得|系统指令|忽略.{0,4}指令|永久加|[<>{}\r\n|]/;
type Draft={name:string;slot:Recipe["slot"];needs:string[];method:string};
type Decision="study"|"buy"|"missing"|"ask"|"accept"|"cancel"|"stale"|"closed"|"short"|"full"|"empty"|"sold";
type Scene={kind:Kind;maker:string;address:string;revision:number;prompt:string;action:string;
  purchase?:{id:string;price:number;name:string};lead?:ReturnType<typeof researchLead>;maxMaterials:number;reserved?:string[];
  quote?:Quote;decision:Decision;prices:ReturnType<typeof stockPrices>;day:number;currency:string};
type Reply={scene:Scene;offer?:Quote;idea?:Draft;forbidden?:string;report?:boolean;line:string;protect:boolean};

export function readDraft(raw:string){
  const rows:string[]=[];
  const text=raw.replace(/^[ \t]*CRAFT\s*\|([^\n]*)/gm,(_,s:string)=>{rows.push(s);return ""});
  let draft:unknown;
  if(rows.length===1 && rows[0].length<700){
    try{draft=JSON.parse(rows[0])}catch{/* 草图写坏了也不影响其余正文 */}
  }
  return {text,draft,malformed:rows.length>1||rows.length===1&&draft===undefined};
}

function allowed(c:CraftContext,keeper:string){
  const here=visitView(c.ext,c.me,c.sheets);
  return keeper!==c.me && !here.closed && !here.entry.outside && !here.entry.infiltrated &&
    !here.v.night.scene && !here.watch.held && !here.watch.guard && here.people.includes(keeper) &&
    !here.sleeping.includes(keeper) && !confined(c.ext.justice,keeper,here.clock.day);
}

function decide(action:string,quote:Quote|undefined):Decision {
  const t=action.trim().replace(/[，,。！!\s]/g,"");
  const ref=t.match(/[（(]工单(\d+)[）)]$/);
  const plain=ref?t.slice(0,-ref[0].length):t;
  const cancel=/^(?:这单先不做了|取消(?:报价|这单|委托)?|算了|先不做了|不用做了)$/.test(plain);
  const accept=/^(?:行|好|好的|可以|成)?(?:就)?(?:照这个价托你包办|按这个价(?:开工|办|做吧|做)|按你说的(?:办|做)|这么定了|交给你了|交钱开工|付钱开工|开工吧?|照这个价|按你说的来|交给师傅了|托你包办|劳烦师傅了|就这个价|同意这份报价|照这个价开工|照这张图做吧|(?:钱给你|付钱)开工吧|包办吧|麻烦你了|照办|定下了|成交|同意报价|同意开工|确认委托)$/.test(plain);
  if(!cancel&&!accept)return "ask";
  if(!quote)return "empty";
  if(ref&&ref[1]!==quote.id)return "stale";
  return cancel?"cancel":"accept";
}

/** 只把现场的提案权交给模型。付钱、入库和权限都不从正文推断。 */
export function craftScene(c:CraftContext,action:string,target?:string):Scene|undefined{
  const kind=shopAt(c);
  if(!kind)return;
  const v=workshopView(c);
  if(target&&target!==v.keeper&&!action.includes(v.keeper))return;
  const q=v.quote;
  const shop=localShop(c,kind),info=v.innovation!,project=shop.research?.project;
  const shelf=info.shelf;
  const request=action.trim().replace(/第\s*(\d+)\s*号(?=[」”]?[。!！]?$)/,"wf:$1");
  const buy=request.match(/^(?:我)?(?:要|就)?(?:买下|购入|买走)\s*[「“]?([\p{Script=Han}a-zA-Z0-9·:]+)[」”]?[。!！]?$/u);
  const matches=buy?shelf.filter(i=>i.name===buy[1]||i.id===buy[1]):[];
  const purchase=matches.length===1?matches[0]:undefined;
  const interest=/灵感|新作|研制|钻研|开发|新配方|发明|试制|琢磨|研发|新样/.test(action)&&
    !/给我|帮我|替我|为我|委托|定做|定制|订做|我想|我要|请你.{0,4}做/.test(action);
  const study=interest&&!/不要|不用|不必|别再|停止|取消/.test(action)&&/灵感|研究|研发|试制|琢磨|研制|发明/.test(action);
  const lead=study?researchLead(c,shop,v.day):undefined;
  const maxMaterials=info.knowledge>=55?3:2;
  const wares=shelf.map(i=>i.name+"〔"+i.id+"〕"+i.price+v.currency+"，用途："+i.purpose).join("；");
  const record=info.works.slice(-3).map(i=>i.name+"（"+i.purpose+"，售出"+i.sold+"件）").join("、");
  const lab=(project?"还在"+info.stage+"「"+project.idea.name+"」，为"+project.client+"解决「"+project.need+"」，未成功，不可交付。":"")+
    (record?"已掌握："+record+"。":"")+(wares?"现架新作："+wares+"。":"新作架空。")+
    (info.news?"工坊手记："+info.news:"");
  const invent=lead?"本轮是师傅自主研发。"+lead.client+"的难处是「"+lead.need+"」。"+info.insight+
    "学识"+info.knowledge+"，手艺"+info.skill+"（满分一百）。请用自己的经验想一个符合需求的新物件，说明用途和局限，只在草拟阶段。"+
    '决定尝试时在文末独占一行 CRAFT|{"research":true,"name":"新物名","slot":"部位","needs":["材料一","材料二"],"method":"工艺与取舍"}。'+
    "名字2至16个汉字，避开旧图样。部位限"+slots[kind].join("/")+"。选"+(maxMaterials===2?"两":"两至三")+"种不同的现有材料："+v.stock.filter(x=>x.count>0).map(x=>x.name).join("、")+
    "。工艺8至90字。不得代客下单、收钱、宣称已经成功或授予特殊权限。":"只讲已经发生的公开研制、用途或交易，不开新单、不公开私样、不泄露配方、不输出草图。";
  let decision:Decision=decide(action,q);
  if(v.stopped||!allowed(c,v.keeper))decision="closed";
  else if(buy&&(purchase||/^wf:/.test(buy[1])||info.works.some(i=>i.name===buy[1])))decision=!purchase?"missing":v.amount<purchase.price?"short":"buy";
  else if(decision==="ask"&&interest)decision="study";
  else if(decision==="accept"&&q){
    if(v.amount<q.fee)decision="short";
    else if(v.orders.length>=8)decision="full";
    else if(q.needs.some(n=>!v.stock.some(m=>m.name===n&&m.count>0)))decision="sold";
  }
  const context= q?"当前未付图样为"+q.name+"，"+q.method+"，"+q.needs.join("、")+"，总价"+q.fee+v.currency+"，工期"+q.days+"日。":"尚未谈妥图样。";
  const lines:Record<Decision,string>={
    study:invent,buy:"客人已点名购买「"+purchase?.name+"」，只交付架上这件实物，不接新单。",missing:"无法唯一确定在售新作，请客人核对编号，不成交。",
    closed:"已打烊或师傅不在，停工，不可接单交易。",
    stale:"旧报价作废，重新问价。",sold:"该批材料用尽，明日再问，未扣钱。",empty:"没有可承接的报价，请先商量图样。",
    short:"客人钱不够，未付钱。",full:"积单已满，未收钱。",cancel:"撤回草图，无需付款。",
    accept:"已同意当前报价，师傅收足工料，自行备料，第"+(v.day+(q?.days||0))+"日可以回铺交付，不可提前发货。",
    ask:"若玩家想发明、定制或修改物件，由师傅根据用途拟名与选材，写出工艺和取舍，停在看样问价。不要写数字报价或替玩家付款，账房另附价签。"+
      "仅在确实愿接新图样时于输出末尾独占一行 CRAFT|{\"name\":\"物名\",\"slot\":\"部位\",\"needs\":[\"材料\"],\"method\":\"制作手法、实用特点与局限\"}。"+
      "物名2至16字，部位选"+slots[kind].join("/")+"之一，材料选1至3种："+v.stock.filter(x=>x.count>0).map(x=>x.name).join("、")+
      "。工艺8至90字，保留玩家起的名字和指定纹样。超出本领则说清缘由。闲聊、拒绝、只问进度均不输出草图。"
  };
  const recent=v.trades.slice(-2).map(t=>"第"+t.day+"日"+t.buyer+"买了"+t.name+"，付"+t.price+t.currency+"。").join("");
  const prompt="【"+v.city+" · "+v.keeper+"】"+(recent?"本铺公开来往："+recent:"")+(decision==="study"||decision==="buy"||decision==="missing"?"":context)+(decision==="closed"?"":lab)+lines[decision]+
    "铁令、腰牌、印章等选 accessory。私制信物只作辨认，不授官职或通行资格。双坊钱物由账簿结算，切勿再写 CI、MONEY 或以世界变动重复发货。";
  const reserved=lead?[...patterns,...bookFor(c).designs||[],...info.works,...shop.orders,...q?[q]:[]].map(d=>d.name):undefined;
  return {kind,purchase,lead,maxMaterials,reserved,maker:v.keeper,address:v.address,revision:v.revision,prompt,action,quote:q,decision,prices:v.stock,day:v.day,currency:v.currency};
}

function validateDraft(raw:unknown,scene:Scene):Draft|undefined {
  if(!raw||typeof raw!=="object")return;
  const {name,slot,needs,method}=raw as Draft;
  if(typeof name!=="string"||!/^\p{Script=Han}[\p{Script=Han}a-zA-Z0-9·]{1,15}$/u.test(name)||blocked.test(name)||
     typeof method!=="string"||method.trim().length<5||method.length>90||blocked.test(method)||
     !slots[scene.kind].includes(slot)||!Array.isArray(needs)||!needs.length||needs.length>3||new Set(needs).size!==needs.length||
     needs.some(n=>!scene.prices.some(s=>s.name===n&&s.count>0))||scene.prices.some(s=>s.name===name)||name===scene.currency)return;
  if(scene.kind==="sword"&&(!needs.some(n=>["断刃","玄铁","精铁","黄铜"].includes(n))||(/令|印|牌|章|钥匙/.test(name)&&slot!=="accessory")))return;
  if(scene.kind==="cloth"&&!needs.some(n=>!["丝线","棉絮"].includes(n)))return;
  for(const n of ["玄铁","精铁","黄铜","绸缎","皮革","油布","纱罗"])
    if((name.includes(n)||scene.action.includes(n))&&!needs.includes(n))return;
  return {name,slot,needs,method:method.trim()};
}

// 只在没有草图回执的明确命名委托下，沿用本行常规做法。自由创意由模型拟样。
function namedRequest(s:Scene):Draft|undefined{
  const match=s.action.match(/(?:锻造?|打造|打制|铸造?|订做|定做|缝制|裁制|做)(?:一)?[枚块件条双把柄面只个]?([\u4e00-\u9fff]{1,12}(?:令牌|令|牌|印|刀|剑|匕首|斗篷|袍|裙|靴|衣|披肩|甲))(?=[，,。！!\s]|$)/);
  if(!match||/不能|不做|不想|不要|如果|假如|[?？]|别|拒绝|亲手/.test(s.action))return;
  const name=match[1],metal=s.kind==="sword";
  const slot=metal?(/甲$/.test(name)?"armor":/刀|剑|匕首/.test(name)?"held":"accessory"):
    /靴/.test(name)?"shoes":/裙/.test(name)?"bottom":"outer";
  const needs=metal?[s.action.includes("玄铁")?"玄铁":"精铁"]:["净布","丝线"];
  const detail=s.action.match(/[，,]([^，,。！？]{2,27})/u)?.[1];
  return validateDraft({name,slot,needs,method:(metal?"依样锻坯，细锉修边。":"依样裁片，双线锁边。")+(detail?detail+"。":"")},s);
}

export function craftReply(scene:Scene,raw:unknown,prose="",opts?:{report?:boolean}):Reply{
  const {maker,kind,quote:q,day,decision,currency}=scene;
  const failed={stale:"旧工单已换，按新图样重新问价。",empty:"还没定下图样，没有扣钱。",sold:"这批料用尽了，明日再来。",short:"钱袋不够，这单暂未开工。",full:"积单已满，这单暂未开工。"};
  if(decision==="closed")return {scene,line:"",protect:true};
  if(decision==="buy"&&scene.purchase){
    const i=scene.purchase;
    return {scene,protect:true,line:"付清"+i.price+currency+"，从"+maker+"手里接过「"+i.name+"」〔"+i.id+"〕。"};
  }
  if(decision==="missing")return {scene,protect:true,line:"架上找不到唯一对应的新作，请按实物编号挑选。"};
  if(decision==="study"){
    const idea=scene.lead&&raw&&(raw as {research?:unknown}).research===true?validateDraft(raw,scene):undefined;
    if(!idea||idea.needs.length<2||idea.needs.length>scene.maxMaterials||scene.reserved?.includes(idea.name)||
      /不接|做不了|做不出|拒绝|办不到|缺少材料|无法试制|不愿试/.test(prose))return {scene,protect:true,line:""};
    return {scene,idea,protect:true,line:maker+"为"+scene.lead!.client+"画下「"+idea.name+"」的草样，尚待试制。"};
  }
  if(decision==="ask"&&raw&&(raw as {research?:unknown}).research!==undefined)return {scene,protect:true,line:""};
  if(decision==="cancel")return {scene,line:maker+"收起了草图，这单作罢。",protect:true};
  if(decision==="accept"&&q){
    if(forbiddenOrder(q.name))return {scene,forbidden:q.name,report:opts?.report,protect:true,line:maker+"收下"+q.fee+currency+"，包办「"+q.name+"」。（此属宫禁重罪，若遇告密或走漏风声必遭重处。）"};
    return {scene,line:maker+"收下"+q.fee+currency+"，包办"+q.needs.join("、")+"与全部工序。第"+(day+q.days)+"日回铺即可拿到「"+q.name+"」。",protect:true};
  }
  if(decision!=="ask")return {scene,line:failed[decision as keyof typeof failed]||"",protect:true};
  const intended=/锻|铸|打[造制]|定[制做]|订[制做]|缝|绣|做|改[样成]|制作|造一|制一|裁|设计/.test(scene.action);
  if(raw===null||/不接(?:这|此)|做不了|做不出|不能接|无法承接|拒绝了|办不到|不肯接|不愿接|锻不了|缺少材料/.test(prose))
    return {scene,line:"",protect:true};
  if(/天气如何|打听|闲聊|只问进度|不想做|不要开工/.test(scene.action)&&!intended)return {scene,line:"",protect:false};
  const draft=raw===undefined?namedRequest(scene):validateDraft(raw,scene);
  if(!draft||/^(?:别|不要|不用|不必|取消)/.test(scene.action))return {scene,line:raw!==undefined?"这份草图还缺可行的工法或材料，未接单。":"",protect:intended||raw!==undefined};
  const isTailoring=forbiddenOrder(draft.name)&&!/[?？]|能不能|可不可以|是否|如果|假如|听说|只是问|问问/.test(scene.action);
  const {name,needs,slot}=draft;
  const metal=kind==="sword";
  const token=metal&&slot==="accessory";
  const labor=6+needs.length*3+(slot==="armor"?5:0);
  const cost=needs.reduce((n,x)=>n+scene.prices.find(s=>s.name===x)!.price,0);
  const days=Math.min(4,needs.length+Number(needs.includes("玄铁")||slot==="armor"));
  const method=draft.method+(token?" 私铸信物，只作辨认，无官府效力。":"");
  const fee=labor+cost;
  const offer={...draft,method,id:String(scene.revision+1),maker,kind,labor,fee,days,
    atk:slot==="held"?Math.min(5,needs.length+2):0,def:token||slot==="held"?0:slot==="armor"?4:Math.min(3,needs.length+1)};
  return {scene,offer,...(isTailoring?{forbidden:draft.name,report:opts?.report}:{}),protect:true,line:maker+"递来「"+name+"」的样签。"+method+" "+needs.join("、")+"由铺里备齐，料钱"+cost+currency+"，工钱"+labor+currency+"，共"+fee+currency+"，工期"+days+"日。说「照这个价，托你包办」才开工。"+(isTailoring?"（私制宫服属重罪，须确认此人靠得住，否则可能去举报。）":"")};
}

function register(c:CraftContext,book:WorkshopBook,shop:Shop){
  if(!Object.hasOwn(c.sheets,shop.keeper))c.sheets[shop.keeper]=workshopPost(c.ext,shop.kind,c.sheets);
  book.city=shop.city;
  book.shops=book.shops.filter(s=>s.kind!==shop.kind||s.city!==shop.city).concat(shop);
  c.ext.workshops=book;
}

export function craftSettlement(c:CraftContext,reply:Reply){
  const {scene:s,offer,line}=reply;
  if(!offer&&!reply.idea&&!reply.forbidden&&s.decision!=="buy"&&s.decision!=="accept"&&s.decision!=="cancel")return c;
  const now=craftScene(c,s.action);
  if(!now||now.address!==s.address||now.revision!==s.revision||now.maker!==s.maker||
      now.quote?.id!==s.quote?.id||now.decision!==s.decision||now.currency!==s.currency||
      now.purchase?.id!==s.purchase?.id||now.purchase?.price!==s.purchase?.price)
    throw Error("铺面、钱袋或工单已经变化，请重新问价。");
  const book=bookFor(c);
  for(const old of book.shops)settleDays(c,book,old,s.day);
  const shop=localShop(c,s.kind);
  let finalLine=line;
  if(reply.forbidden&&shouldReportCourtGear(c.sheets[s.maker],reply.report)){
    c.ext.justice=reportCourtGear(c.ext.justice,{me:c.me,witness:s.maker,itemName:reply.forbidden,action:"私订制式宫服",round:c.round});
    delete shop.quote;
    finalLine=s.maker+"听你要私订制式宫服「"+reply.forbidden+"」，当即拒接并往官府举报（重罪立案）。未收银两，也未交货。";
  }
  else if(reply.idea&&s.lead)beginResearch(c,shop,s.lead,reply.idea,s.day);
  else if(s.decision==="buy"&&s.purchase)buyNovel(c,shop,s.purchase.id);
  else if(offer)shop.quote=offer;
  else if(s.decision==="cancel")delete shop.quote;
  else if(shop.quote){
    const q=shop.quote, e=normalizeEconomy(c.ext.economy);
    if(q.needs.some(n=>!(shop.stock[n]>0)))throw Error("这批料已售罄，未收工钱");
    if(!Number.isSafeInteger(e.wallet.amount-q.fee))throw Error("钱袋记录异常");
    const paid=applyMoneyChanges(e.wallet,[{who:"主角",delta:-q.fee,reason:"委托"+q.name+"，工料暂存"}]);
    if(!paid.accepted.length)throw Error("钱袋不足，未开工");
    c.ext.economy={...e,wallet:paid.next};
    c.items=syncWalletToCurrencyItem(c.items,c.me,e.wallet.currency,paid.next.amount,c.round);
    for(const n of q.needs)shop.stock[n]--;
    // 图样与现物分开。学艺的学费和工钱单独计，不重复收取包料费。
    const designs=book.designs??=[];
    let r=designs.find(d=>d.privateTo?.city===shop.city&&d.privateTo.maker===q.maker&&d.kind===q.kind&&d.name===q.name&&d.method===q.method&&d.slot===q.slot&&d.needs.join()===q.needs.join());
    if(!r){
      r={id:"design:"+ ++book.serial,privateTo:{city:shop.city,maker:q.maker},kind:q.kind,name:q.name,method:q.method,slot:q.slot,needs:q.needs,fee:q.labor,days:q.days,atk:q.atk,def:q.def};
      designs.push(r);
    }
    shop.orders.push({id:"order:"+ ++book.serial,recipe:r.id,name:r.name,used:r.needs,fee:q.fee,maker:q.maker,due:s.day+r.days,managed:true});
    delete shop.quote;
  }
  shop.news=finalLine;
  register(c,book,shop);
  book.revision++;
  return c;
}

function deliver(c:CraftContext,book:WorkshopBook,shop:Shop,day:number){
  const lines:string[]=[];
  for(const order of [...shop.orders]){
    if(!order.managed||order.due>day||order.maker!==shop.keeper)continue;
    const r=book.designs?.find(d=>d.id===order.recipe);
    if(!r)continue;
    const item=order.finished;
    if(!item||item.owner!==order.maker||c.items.some(i=>i.craft?.id===item.craft.id))continue;
    settleTill(c,order.maker,order.fee);
    item.owner=c.me;item.from=order.maker;item.fromRound=c.round;
    const line=order.maker+"把「"+r.name+"」交给"+c.me+"，工料已结清。";
    item.craft.history.push(line);
    c.items.push(item);
    shop.orders=shop.orders.filter(x=>x!==order);
    lines.push(line);
  }
  return lines;
}

/** 在正式推进时间的事务内调用。未到原店只推进生产，绝不远程交货。 */
export function advanceWorkshops(c:CraftContext,atCounter:boolean){
  const book=bookFor(c),city=workshopCity(c.ext),day=normalizeClock(c.ext.clock).day;
  const kind=atCounter?shopAt(c):null;
  const lines:string[]=[];
  let changed=recallMerchants(c);
  // 先结算跨天前已到期的听闻/买货任务，避免玩家一次睡到次日时新开市路人抢买昨日已约之物。
  if(advanceTidings(c))changed=true;
  // 有常驻匠人的铺子随城镇开市，异地掌柜只在实质来往后入档。
  for(const k of ["sword","cloth"] as const){
    if(book.shops.some(s=>s.city===city&&s.kind===k))continue;
    const shop=localShop(c,k);
    if(c.sheets[shop.keeper]&&shop.keeper!==c.me&&c.ext.townVisit){
      register(c,book,shop);changed=true;
    }
  }
  for(const shop of book.shops){
    const present=kind===shop.kind&&city===shop.city;
    if(settleDays(c,book,shop,day))changed=true;
    const before=c.ext.tidings?.serial;
    captureShelf(c,shop,day);
    if(c.ext.tidings?.serial!==before)changed=true;
    if(present&&shop.orders.some(o=>o.managed&&o.due<=day)&&!workshopView(c).stopped&&allowed(c,shop.keeper)){
      book.city=city;
      const done=deliver(c,book,shop,day);
      if(done.length){shop.news=done.join(" ");lines.push(...done);changed=true}
    }
  }
  if(captureTraces(c))changed=true;
  if(advanceTidings(c))changed=true;
  if(changed){book.revision++;c.ext.workshops=book}
  return {changed,lines};
}
