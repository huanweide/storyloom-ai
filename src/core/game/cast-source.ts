import type { AdoptedItem } from "../explore/types";

const clean=(text:string)=>text.replace(/[*_]/g,"").trim();
const value=(text:string,key:string)=>clean(text).match(new RegExp("(?:^|[\\s；;。])(?:"+key+")[：:]\\s*([^\\n；。|｜（]{1,120})"))?.[1]?.trim();
const section=(text:string,pattern:RegExp)=>text.split(/^##\s+/m).slice(1).find(p=>pattern.test(p.split("\n")[0]))?.split("\n").slice(1).join("\n").trim() || "";
const profileHead=(text:string)=>text.match(/^#\s+([^\n]+)/m)?.[1]?.trim()||"";
const titles=(text:string)=>profileHead(text).split(/[（(]/)[0].split(/\s*·\s*/);

export function importRoleCard(text:string):AdoptedItem {
  if (text.length>80000) throw Error("单张角色卡过长");
  const [first,second]=titles(text);
  const spirit=/系统|器灵|戒灵|随身导师/.test(second||"");
  const tagged=text.match(/^title:\s*["']?角色卡-([^（(”"'\n]+)/m)?.[1];
  const direct=!!second && tagged===first;
  const name=value(text,"姓名|本名") || (spirit || direct ? first : second||first);
  if (!name || !/^[\p{L}\d· -]{1,24}$/u.test(name) || name in Object.prototype) throw Error("未找到角色姓名");
  const role=spirit?"随身灵识":direct?second:second?first:value(text,"身份")||"人物";
  return {id:crypto.randomUUID(),timestamp:Date.now(),name,role,kind:"character",step:spirit?"golden_finger":"protagonist",title:role+" · "+name,content:text};
}

export function readProfile(text:string,role=""){
  const head=profileHead(text);
  const identity=value(text,"身份|职务") || role;
  const affiliations=value(text,"活动地\\s*/\\s*势力|势力|所属势力|门派|组织|隶属|效力于|阵营")||"";
  // 复合栏常把地名放在前半句，组织和职务放在后半句。
  const group=affiliations.split("·").map(s=>s.trim()).map(s=>s.match(/^([\p{L}]{1,12}?(?:门|庄|帮|宗|阁|派|教|堂|盟|院|宫|楼|府|会|局|谷|岛))(?:第[一二三四五六七八九十\d]+代|开山)?(?:帮主|之主|掌门|教主|祖师|宗主|门主|堂主)$/u)?.[1]).find(Boolean)
    || affiliations.split("·")[0].trim().replace(/^(?:东海|南海|北海|西海|西域|中原)(?=.{2,}(?:岛|山庄|帮|宗|派)$)/,"");
  const dynasty=value(text,"王朝|国号|皇朝") || group?.match(/^[\p{L}]{1,12}(?:王朝|皇朝)$/u)?.[0] ||
    identity.match(/^([\p{L}]{1,12}(?:王朝|皇朝))(?:皇帝|女帝|天子)/u)?.[1];
  const sovereign=!/前任|退位|太上皇|故帝|前朝|前帝|已禅位/.test(identity) &&
    (/^(?:在位|当今)?(?:皇帝|女帝|天子)$/.test(identity)||/^(?:[\p{L}]{1,12})(?:王朝|皇朝)(?:皇帝|女帝|天子)$/u.test(identity)||
      (!!dynasty && /一国之君|在位皇帝/.test(text.split(/^##\s+/m)[0])));
  const owner=/^(?:听雨楼)?楼主$/.test(identity);
  const arts:string[]=[];
  const bag:{name:string;description:string;fromSystem:boolean}[]=[];
  for(const row of section(text,/功法与神通|所学本领|武学与技艺/).split("\n")){
    const art=row.match(/^- \*\*[^*]+? · ([^*（]+)(?:（[^*]*）)?\*\*/)?.[1];
    if(art) arts.push(...art.split(/\s*[+&/、]\s*/).filter(Boolean));
  }
  for(const row of section(text,/随身物品|随身装备/).split("\n")){
    const match=row.match(/^- \*\*([^*]+)\*\*[：:](.+)/);
    if(!match) continue;
    const pocket=/袋|清单/.test(match[1]);
    const list=pocket?clean(match[2]).replace(/（[^）]*）/g,"").replace(/等。?$/,"").split("、"):match[1].split("（")[0].split(/\s+[&/]\s+/);
    for(const raw of list){
      const name=raw.replace(/^.*赠的/,"").trim();
      if(!name || name.length>30) continue;
      const detail=pocket?clean(match[2]).split(name+"（")[1]?.split("）")[0]||name:clean(match[2]);
      bag.push({name,description:detail.slice(0,180),fromSystem:pocket && match[1].includes("系统")});
    }
  }
  const realm=value(text,"修仙境界|境界")?.split(/[ /→]/)[0] ||
    text.match(/锁定\s*\**([\p{L}]{2,12}(?:初期|中期|后期|巅峰|大圆满))/u)?.[1];
  const appearance=value(text,"外貌|容貌")||clean(section(text,/面貌与体态|外貌/)).slice(0,580);
  const personality=value(text,"性格|人设")||clean(section(text,/性格/)).slice(0,540);
  const terms=section(text,/核心机制/).split("\n").filter(s=>/阶|发奖|奖励/.test(s)).map(clean).join("\n").slice(0,820);
  const alias=head.includes("·") && !/系统/.test(head) ? (titles(text)[1]===role ? role : titles(text)[0]) : value(text,"别名|称号");
  const fame=value(text,"名望|名声|知名度|声望")||"";
  const fameBasis=fame || text.slice(0,450);
  const famous=!/籍籍无名|鲜为人知|无人知晓|默默无闻/.test(fameBasis) &&
    (/名满天下|天下闻名|天下皆知|举世闻名|名震天下|威震四海|家喻户晓|闻名遐迩|声名远播/.test(fameBasis)
      || /^tags:.*(?:天下|武林|江湖)[一二三四五六七八九十\d]+[\p{L}]+/mu.test(fameBasis));
  return {head,identity,group,dynasty,sovereign,owner,arts,bag,realm,appearance,personality,terms,alias,famous};
}
