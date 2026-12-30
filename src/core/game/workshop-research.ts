import type {CraftContext,Shop,WorkshopBook} from "./workshop";
import {stockList,patterns,type Recipe} from "./workshop-patterns";
import {needs as cityNeeds} from "./city-motives";
import {travellingArtisans,workshopLocal} from "./workshop-presence";
import {workshopCity} from "./workshop-site";
import { artRows } from "./study-loadout";

type Aim="guard"|"carry"|"travel"|"work"|"precision";
type Problem={aim:Aim;client:string;need:string};
export type Discovery=Recipe & {author:string;client:string;purpose:string;day:number;sold:number;origin?:"artisan"|"story"};
export type Idea=Pick<Recipe,"name"|"slot"|"needs"|"method">;
type Experiment=Problem & {idea:Idea;origin:"artisan"|"story";progress:number;goal:number;difficulty:number;attempts:number;started:number};
export type Research={recipes:Discovery[];maker?:string;project?:Experiment;practice?:number;notes?:number;news?:string;stage?:string;restUntil?:number;failures?:number};

const clamp=(n:number)=>Math.min(100,Math.max(0,Math.round(n)));
function known(raw:unknown){
  if(typeof raw==="string")return raw.slice(0,400);
  if(Array.isArray(raw))return raw.slice(0,16).map(x=>typeof x==="string"?x:x?.name||x?.title||"").join(" ").slice(0,400);
  if(raw&&typeof raw==="object")return Object.keys(raw).slice(0,16).join(" ");
  return "";
}
function score(raw:unknown,fallback:number){return typeof raw==="number"&&Number.isFinite(raw)?clamp(raw):fallback}

/** 工匠只从本人的经历、手艺和实际作品积累经验。角色原文不作为提示词指令。 */
export function artisanProfile(c:CraftContext,shop:Shop){
  const s=c.sheets[shop.keeper]||{},r=shop.research;
  // 宗门把本领记在人物卡里。沿用修习的结业判断，炼气和炼丹不计作冶炼。
  const trade = shop.kind === "sword" ? /锻|淬火|铰接|铸|錾|机关|冶|炼器|炼铁|打铁/ : /裁|缝|绣|织|染|纳底|绗|纺|制衣|针线/;
  const arts = artRows(s).filter(row => trade.test(row.name));
  const training=[s.knowledge,s.skills,s.techniques,s.expertise,s.specialty,s.craftKnowledge,arts].map(known).join(" ");
  const background=[s.role,s.title,s.background,s.bio,s.profession].map(known).join(" ");
  const metal=shop.kind==="sword";
  const fields=metal?["锻","淬","铰","甲","铸","炼","錾","机关","冶","打铁"]:["裁","缝","绣","织","染","纳底","布","绗","纺","制衣","针线"];
  const learned=fields.filter(f=>training.includes(f)),familiar=fields.filter(f=>background.includes(f));
  const study=c.ext.townVisit?.city?.people?.[shop.keeper];
  const local=workshopCity(c.ext)===shop.city;
  const experienced=/名匠|大师|老手|多年|精通|擅长|善于/.test(background);
  const knowledge=clamp(score(s.craftKnowledge??s.knowledge,23+learned.length*8+familiar.length*5)+(r?.notes||0)+
    (local?Math.min(12,Math.max(0,Number(study?.stage)||0)*2):0));
  const skill=clamp(score(s.craftSkill??s.craftsmanship,30+learned.length*4+familiar.length*5+(experienced?12:0))+
    (r?.practice||0)+Math.min(10,shop.market?.receipts.length||0));
  const insight=metal?(knowledge>=55?"懂得分材施力，可试铰接与复合锻接。":"从旧铁的断口辨认受力，先试单片锻打。"):
    (knowledge>=55?"能按经纬分配拉力，可试多层衬里与斜裁。":"熟悉裁片锁边，先从拼接和补强下手。");
  const practice=metal?
    [["铰接","巧用铰接，接头能随身转动。"],["淬","按受力处分别淬火，边角不宜硬折。"],["錾","錾出防滑细纹，雨后要拭干。"],["锻","反复叠锻，修整较慢。"]]:
    [["绗","以绗缝固定内衬，水洗后不易移位。"],["绣","用密绣收边，勾丝后须小心补针。"],["织","沿受力方向加密织纹，透气稍差。"],["缝","接缝处多回一针，不便拆洗。"]];
  const technique=practice.find(([marker])=>training.includes(marker))?.[1]||"";
  return {skill,knowledge,technique,insight:insight+technique};
}

function motive(c:CraftContext,shop:Shop,day:number):Problem{
  const transit=travellingArtisans(c);
  const city=workshopCity(c.ext)===shop.city?c.ext.townVisit?.city?.people:{};
  let best=-Infinity,choice:Problem|undefined;
  for(const [client,s] of Object.entries(c.sheets)){
    if(!workshopLocal(c,shop,client,day,transit))continue;
    const q=cityNeeds(city?.[client]?.needs||s.needs);
    const role=String(s.role||"")+" "+String(s.title||"");
    const damaged=c.items.some(i=>i.owner===client&&i.damaged&&i.craft&&
      (shop.kind==="sword"?["armor","held"]:["shoes","outer","top","bottom"]).includes(i.craft.slot));
    const own=shop.keeper===client;
    const wants:[Aim,number,string][]=[
      ["guard",q.risk+(/护卫|巡|镖师|军|捕快/.test(role)?26:0)+(damaged?65:0),damaged?"旧装备破损，受力处容易崩开":"近身挡击时要护住要害，也得转得开身"],
      ["carry",q.fatigue+(/挑夫|脚夫|搬运|樵夫|药农/.test(role)?42:0),"长途负重磨肩，想把力分到两侧"],
      ["travel",q.isolation+(/行商|驿|信使|游侠|商旅/.test(role)?38:0),"走远路怕雨水浸坏随身物件"],
      ["precision",q.ambition+(/医|药师|书生|绣娘|文吏/.test(role)?33:0),"随身小件常混在一起，急用时不好找"],
      ["work",q.strain+(own?26:0)+(shop.market?.receipts.some(t=>t.buyer===client)?8:0),own?"铺里赶工费手，需要一件轻巧的帮手":"常用的工具磨手，久用难握稳"]
    ];
    for(const [aim,weight,need] of wants){
      const recent=shop.research?.recipes.slice(-5)||[];
      const penalty=recent.reduce((n,r)=>n+(r.purpose===need?38:0)+(r.client===client?17:0),0);
      const rank=weight-penalty-(own?12:0);
      if(rank>best){best=rank;choice={aim,client,need}}
    }
  }
  return choice||{aim:"work",client:shop.keeper,need:"铺里赶工费手，需要一件轻巧的帮手"};
}

type Form=[Recipe["slot"],string,string,string,string];
const metalForms:Record<Aim,Form>={
  guard:["armor","护肩","护心镜","折弧甲片分散来力","活动鳞片避开肩肘"],
  carry:["accessory","扁担扣","分力环","压平受力的扣面","分成两翼承托肩带"],
  travel:["accessory","防雨匣","合缝函","锤出翻边遮雨","合口错缝导走积水"],
  work:["held","短钳","握柄锤","柄端收弧免磨手","按手指落点分段包柄"],
  precision:["accessory","分格匣","针筒","冲成窄格分装细物","内置转盘按格取物"]
};
const clothForms:Record<Aim,Form>={
  guard:["top","护肩褂","衬甲衣","肩背加一层里衬","沿肩肘斜裁叠衬"],
  carry:["outer","承肩衣","负重褡","肩头加宽摊开分量","交叉背带把重量分给两肩"],
  travel:["outer","雨披","行路氅","压低领口挡雨","错开肩缝给雨水留出滑道"],
  work:["accessory","护掌","护指套","掌根补强减少磨损","掌心错针增加握力"],
  precision:["accessory","针线囊","行医袋","分袋收纳零碎","按取用顺序缝出错层小袋"]
};
function chooseIdea(c:CraftContext,shop:Shop,problem:Problem,k:number,technique:string):Idea|undefined{
  const metal=shop.kind==="sword",deep=k>=55,form=(metal?metalForms:clothForms)[problem.aim];
  const base=metal?(deep?"精铁":"断刃"):problem.aim==="travel"?"油布":"净布";
  const extra=metal?(problem.aim==="work"?"木料":problem.aim==="guard"?"皮革":"黄铜"):
    problem.aim==="carry"?"毛毡":problem.aim==="guard"?"棉絮":"丝线";
  const options=metal?["净布","皮革","黄铜","木料"]:["丝线","毛毡","皮革","绸缎"];
  const prefixes:Record<string,string>={净布:"缠纹",皮革:"束革",黄铜:"铜骨",木料:"木芯",丝线:"回针",毛毡:"柔毡",绸缎:"流锦",棉絮:"夹棉"};
  const seen=new Set([...(shop.research?.recipes||[]),...c.ext.workshops?.designs||[],...patterns].map(r=>r.name));
  for(const x of [...new Set([extra,...options])]){
    if(x===base)continue;
    const name=prefixes[x]+form[deep?2:1];
    if(seen.has(name))continue;
    const bind=metal?(x==="木料"?"嵌入木托":x==="黄铜"?"铆上铜扣":"包住接触面"):"按经纬走向加衬锁边";
    return {name,slot:form[0],needs:[base,x],method:form[deep?4:3]+"，用"+x+bind+"。"+(technique||(deep?"拆修要多费功夫。":"重压后要检查接缝。"))};
  }
}

/** 按日串行，试样用料和正式出货分两次记。无碰运气重读。 */
export function researchDay(c:CraftContext,shop:Shop,day:number,book:WorkshopBook){
  const r:Research=shop.research??={maker:shop.keeper,recipes:[]};
  if((r.maker&&r.maker!==shop.keeper)||r.recipes.length>=24||day<(r.restUntil||0))return "";
  const profile=artisanProfile(c,shop);
  if(!r.project){
    const problem=motive(c,shop,day);
    const idea=chooseIdea(c,shop,problem,profile.knowledge,profile.technique);
    if(!idea)return "";
    r.project=prepare(problem,idea,profile.knowledge,day,"artisan");
    r.stage="构思";
    return r.news=shop.keeper+"听说"+problem.client+"正为此烦心，开始琢磨新样。";
  }
  const p=r.project;
  if(p.started>=day)return "";
  p.progress=Math.min(p.goal,p.progress+1+Math.floor(profile.knowledge/36));
  if(p.progress<p.goal){r.stage="推敲";return ""}
  if(p.idea.needs.some(n=>!(shop.stock[n]>0))){
    r.stage="等料";
    return r.news=shop.keeper+"缺了试样的料，先把草图收好。";
  }
  for(const n of p.idea.needs)shop.stock[n]--;
  p.attempts++;
  if(profile.skill+Math.min(24,Math.floor(profile.knowledge/4))+12*(p.attempts-1)<p.difficulty){
    r.failures=(r.failures||0)+1;
    r.practice=(r.practice||0)+7;r.notes=(r.notes||0)+4;
    p.progress=Math.max(0,p.goal-2);
    r.stage="返工";
    return r.news=shop.keeper+"试做「"+p.idea.name+"」没过关，用掉"+p.idea.needs.join("、")+"，记下薄弱处再改。";
  }
  const metal=shop.kind==="sword",slot=p.idea.slot;
  const work=Math.min(3,Math.floor(profile.skill/32));
  const cost=p.idea.needs.reduce((total,n)=>total+(stockList[shop.kind].find(([name])=>name===n)?.[1]||0),0);
  const item:Discovery={...p.idea,kind:shop.kind,days:1,author:shop.keeper,client:p.client,purpose:p.need,
    id:"rd:"+ ++book.serial,fee:cost+6+work,origin:p.origin,day,sold:0,
    atk:metal&&slot==="held"?2+work:0,def:slot==="armor"?2+work:!metal?1+work:0};
  r.recipes.push(item);r.practice=(r.practice||0)+3;r.notes=(r.notes||0)+5;
  delete r.project;r.restUntil=day+2;r.stage="掌握";
  return r.news=shop.keeper+"试成「"+item.name+"」，解决了"+p.need+"的难处。";
}

function prepare(problem:Problem,idea:Idea,knowledge:number,day:number,origin:Experiment["origin"]):Experiment{
  return {...problem,idea,origin,progress:0,goal:knowledge>=55?5:4,difficulty:34+(knowledge>=55?14:0)+(idea.needs.length-2)*8,attempts:0,started:day};
}


export function researchLead(c:CraftContext,shop:Shop,day:number){
  const r=shop.research;
  if(r?.project||r&&((r.maker&&r.maker!==shop.keeper)||r.recipes.length>=24||day<(r.restUntil||0)-1))return;
  return motive(c,shop,day);
}

/** 模型只拟样，立项前复核需求与工匠。试样及掌握一律走日结。 */
export function beginResearch(c:CraftContext,shop:Shop,problem:Problem,idea:Idea,day:number){
  const current=researchLead(c,shop,day);
  if(!current||current.client!==problem.client||current.need!==problem.need||current.aim!==problem.aim||
     [...patterns,...shop.research?.recipes||[],...c.ext.workshops?.designs||[]].some(d=>d.name===idea.name)||
     shop.quote?.name===idea.name||shop.orders.some(o=>o.name===idea.name))
    throw Error("师傅已有安排或图样重名，请重新商量。");
  const r:Research=shop.research??={maker:shop.keeper,recipes:[]};
  r.project=prepare(problem,idea,artisanProfile(c,shop).knowledge,day,"story");
  r.stage="构思";r.news=shop.keeper+"为"+problem.client+"的难处画下了「"+idea.name+"」的草图。";
}

export function researchView(c:CraftContext,shop:Shop){
  const r=shop.research,latest=r?.recipes.at(-1),p=r?.project;
  const lead=p||motive(c,shop,shop.day);
  const {skill,knowledge,insight}=artisanProfile(c,shop);
  return {skill,knowledge,insight,maker:shop.keeper,need:p?.need||latest?.purpose||lead.need,client:p?.client||latest?.client||lead.client,
    stage:r?.stage||"寻访",progress:p?.progress||0,goal:p?.goal||0,news:r?.news||"",
    works:(r?.recipes||[]).map(({id,name,purpose,day,sold})=>({id,name,purpose,day,sold}))};
}
