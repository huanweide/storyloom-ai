import type { GameItem } from "./types";
import { materializeFieldItem } from "./world-substance";
import type { Grant } from "./boon-receipt";
import { canStandHere } from "./boon-presence";
type Sheets=Record<string,any>;
const match=(i:GameItem,hero:string)=>!i.owner||[hero,"主角","你","玩家"].includes(i.owner);
function useKind(name:string,description:string) {
  const words=name+" "+description;
  if (/迷魂香|昏睡|扰乱.*防备|安眠烟/.test(words)) return "daze";
  if (/匿形|隐身|隐匿行踪/.test(words)) return "hide";
  if (/留影|记录画面/.test(words)) return "record";
  if (/隔音|阻隔声音/.test(words)) return "quiet";
  return "";
}
export function createGrantItem(grant:Grant,hero:string,round:number) {
  const {name,source,amount}=grant;
  const desc=grant.description||name;
  const effect=grant.effect;
  const physical=effect==="hide" || effect==="record" || effect==="quiet" || effect==="daze";
  const kind=grant.kind==="manual"?"manual":physical?undefined:effect;
  const item=materializeFieldItem({name,kind,owner:hero,
    round,source,quantity:amount,equipped:false,desc});
  item.description=desc;
  const use=grant.kind==="item" ? (physical?effect:useKind(name,desc)):"";
  const fake=/(?:实为|实际是|真相[：:]?|本就是|^)(?:赝品|假货|仿品|伪造品|假冒品)/.test(desc);
  item.provenance={source,truth:desc,fake,use};
  if(use || fake){
    delete item.slot;
    delete item.effect;
    delete item.usable;
    delete item.durability;
    delete item.maxDurability;
    item.category=use==="record"?"other":"consumable";
  }
  return item;
}

export function planRelic(items:GameItem[],hero:string,words:string,target:string,present:string[],sheets:Sheets,place=""){
  if (!words || /若是|假如|如果|不(?:想|打算|敢)?(?:用|使用|放出)|取消|收起|没有|别用|想知道|查看|询问|可否|能否|[?？]/.test(words)) return;
  const item=items.filter(i=>i.provenance && i.quantity>0 && match(i,hero) && words.includes(i.name))
    .sort((a,b)=>b.name.length-a.name.length)[0];
  if(!item?.provenance) return;
  const before=words.slice(0,words.indexOf(item.name));
  if(!/(?:使用|用|点燃|释放|放出|动用|取出并|催动|激活|打出|捏碎|燃起|施放|祭出|启动|服下|吃下|拿出)[「《\s]*$/.test(before)) return;
  const {fake,truth,use}=item.provenance;
  const names=present.filter(n=>n!==hero && canStandHere(sheets[n],place));
  const victim=target || names.find(n=>words.includes(n)) || (names.length===1?names[0]:"");
  const other=names.includes(victim)?victim:"";
  const realm=String(sheets[other]?.realm||sheets[other]?.powerPanel?.realm||"");
  const resisted=/金丹|元婴|化神|炼虚|合体|大乘|渡劫/.test(realm) || !!sheets[other]?.immune;
  const effect=fake?"未奏效":use==="daze" ? !other?"香气散去，未确认有人中招":resisted?"短暂分神":"困倦迟钝":
    use==="hide"?"身形隐去":use==="quiet"?"声息隔绝":use==="record"?"留下眼前影像":truth;
  const prompt="\n【实物凭据】"+item.name+"，来源"+item.provenance.source+"，"+(fake?"实为赝品":"真品")+"。原始说明："+truth+
    "。此物已在手。旁观者未必识货，认知不会改变真伪。"+(other?other+"境界"+(realm||"未详")+"。":"")+
    (use?"若动作成功，本轮效果为"+effect+"。":"")+"效果取决于对手和场合，不可擅自宣告物品不存在或是假货。\n";
  return {name:item.name,source:item.provenance.source,use,other,effect,prompt,fake};
}

export function applyRelic(plan:ReturnType<typeof planRelic>,items:GameItem[],sheets:Sheets,hero:string,blocked:boolean,round:number,text=""){
  if(!plan?.use || blocked) return;
  const index=items.findIndex(i=>match(i,hero) && i.name===plan.name && i.provenance?.source===plan.source && i.quantity>0);
  if(index<0) return;
  const reusable=plan.use==="record";
  if(!reusable && --items[index].quantity===0) items.splice(index,1);
  const who=plan.use==="daze"?plan.other:hero;
  if(who && !plan.fake){
    const card=sheets[who] ||= {name:who};
    if(reusable) {
      card.recordings=[...(card.recordings||[]),{round,source:plan.name,text:text.slice(0,240)}].slice(-16);
    } else {
      card.relicState={source:plan.name,effect:plan.effect,remaining:2};
    }
  }
  return {consumed:!reusable,line:plan.name+" · "+(who?who+" ":"")+plan.effect};
}

export function advanceRelics(sheets:Sheets){
  for(const card of Object.values(sheets)){
    if(card?.relicState && --card.relicState.remaining<=0) delete card.relicState;
  }
}

// 识货与否是角色判断。只有叙述者直接改写已验证的物品真伪才改成客观描述。
export function reconcileRelic(text:string,plan:NonNullable<ReturnType<typeof planRelic>>){
  return text.replace(/[^。！？\n]+/g,line=>{
    if (!line.includes(plan.name) || /[“”「」]|怀疑|以为|猜测|不信|自称|看不出/.test(line)) return line;
    const falseClaim=/(?:原来|果然|竟然|其实|实为|是|不过|只是|乃|竟)[^，。]{0,5}(?:假货|赝品|仿品|假的|伪造品)|根本不存在/.test(line);
    if(!plan.fake && falseClaim) return plan.name+"确有其物，旁人一时难辨来历";
    if(plan.fake && /确为真品|货真价实|绝非赝品/.test(line)) return plan.name+"的真伪并非表面所见";
    return line;
  });
}
