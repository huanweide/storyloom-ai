import type { StudyContext, Plan } from "./study";
import { categoryOf, hasArt, lessonsOf, reverseRisk, reverseWords, studySeed, type Card, type Lesson } from "./study-catalog";
import { ownItem, take, workOrder, workStep } from "./study-craft";
import { extractManualItems } from "./seclusion-cultivation";
import { word } from "./power-panel";

export type Step = {
  line:string;
  outcome:string;
  lesson?:Lesson;
  hint?:string;
  spend?:boolean;
};
const motifs = [
  {test:/花魁|转身|眼波|舞步|那一步/, name:"回眸舞步", style:"脚尖将落未落，衣摆先转了半圈", defect:"收不住目光"},
  {test:/铁匠|打铁|炉火/, name:"听火锻法", style:"循着锤音辨火候", defect:"出锤太急，伤腕"},
  {test:/菜|旧味|灶火/, name:"旧香烹饪", style:"先收火，再留一缕焦香", defect:"盐下得重"},
  {test:/残篇|残卷|断篇/, name:"缺页掌", style:"把断在纸边的掌意接成半弧", defect:"只得形未得劲"},
  {test:/濒死|绝境|受辱|囚|痛|被弃|醉/, name:"断念拳", style:"呼气将尽才出拳", defect:"猛但气短"},
  {test:/雨|水|月|观潮/, name:"雨隙指", style:"水痕晕到月影边，你的手指恰好停住", defect:"快但伤腕"},
  {test:/.*/, name:"听息诀", style:"闭眼听见气息在肋间一折", defect:"心神难宁"},
];
export function reverseBooks(c:StudyContext) {
  return extractManualItems(c.items,c.me).filter((b)=>categoryOf(b.name)==="martial" && /经|功|诀|秘籍|残|掌|拳|剑谱|刀谱|法|卷/.test(b.name));
}
export function specialIntent(c:StudyContext, text:string, target?:string): Omit<Plan,"reason"|"prompt"> | null {
  const me=c.sheets[c.me];
  const witness=Object.keys(c.sheets).filter(n=>n!==c.me && text.includes(n)).sort((a,b)=>b.length-a.length)[0];
  const other=witness || (target!==c.me?target:undefined);
  if (/^风月(?:收敛|放开)$/.test(text)) return {action:"tone",name:"风月",text};
  if (/^(?:我)?(?:先)?(?:停手|先走|收功|换一式|不练了)/.test(text)) return {action:"stop",name:"收势",text};
  if (!/练习|参悟|请教|研读|修习|学习/.test(text) && (me?.study?.reverseState || me?.powerPanel?.defects?.length || /逆练|走火|焚身|疯癫|疗伤|伤腕|气短|心魔|妄执|运功|镇息|安抚|冰心诀|跳入?寒潭|跳入?冰潭/.test(text)) &&
      /压制|安抚|疗伤|冰心诀|跳入?寒潭|跳入?冰潭|服药|调息|医治|求医/.test(text)) {
    return {action:"heal",name:"调息",target:other,text};
  }
  if (reverseWords.test(text) || /^确认(?:继续)?逆练/.test(text)) {
    const volumes=reverseBooks(c);
    const pending=me?.study?.risk;
    const found=volumes.find(v=>text.includes(v.name)||text.includes(v.name.replace(/(?:真经|心法|神功|秘籍|残卷|残篇)$/,"")) && v.name.length>2);
    const chosen=found || (pending && /确认逆练$/.test(text) ? volumes.find(v=>v.name===pending.book) : undefined) ||
      (volumes.length===1 && /^(?:我)?(?:逆练|倒行经脉|强行催动|强行运功)$|压回百会|按残卷反图|冰潭边强行/.test(text) ? volumes[0]:undefined);
    return {action:"reverse",name:chosen?.name || "逆练",book:chosen?.name,text,target:other};
  }
  if (/旁观.{0,18}偷学|偷师|偷学/.test(text)) {
    const arts=other && c.sheets[other]?.abilities;
    const name=text.match(/[「《]([^」》]+)/)?.[1] || (Array.isArray(arts) && arts.find(a=>text.includes(a))) || "";
    return {action:"steal",name,teacher:other,text};
  }
  if (/自悟|雨里不躲|水洼里的月|雨夜独坐|回想.{0,12}(?:那一步|转身)|看.{0,8}(?:花魁转身|铁匠打铁)|残卷倒着看|吃.{0,8}菜.{0,10}旧事|绝境中|濒死之际|情动之际|被囚之中|被辱后|被弃后|醉中悟|痛极|观潮/.test(text)) {
    const motif=motifs.find(m=>m.test.test(text))!;
    return {action:"insight",name:motif.name,text};
  }
  if (/勾引|色诱|使出.*眼波|施展.*魅术/.test(text) && !/请教|学习|练习/.test(text))
    return {action:"charm",name:"眼波",target:other || me?.rainCareer?.seat?.name,text};
  if (me?.powerPanel?.madness && /狂笑|疯魔|闯顶层|认错|撕衣|焚身|仇人|压不住/.test(text))
    return {action:"flare",name:"焚身",target:other,text};
  const work=workOrder(c,text);
  if (work) return {action:"work",name:work.name,work,target:work.target,text};
  const art=lessonsOf(me).find(l=>l.xp>=l.need && text.includes(l.name));
  if (art && /施展|使出|用.*套话|亮出|催动|以.*出手|动用/.test(text))
    return {action:"use",name:art.name,text,target:other};
  return null;
}
function insight(c:StudyContext,plan:Plan):Step {
  const me=c.sheets[c.me];
  if (/残卷|残篇|断篇/.test(plan.text) && !c.items.some(i=>ownItem(i,c.me)&&/残卷|残篇|断篇/.test(i.name)))
    return {outcome:"missing",line:"案上不见那页残卷。要先找回它，还是静坐片刻？"};
  const motif=motifs.find(m=>m.name===plan.name)!;
  const old=lessonsOf(me).find(l=>l.name===plan.name);
  const draw=studySeed(c.session,c.round,plan.name)%5;
  const style=motif.style+"。";
  if (draw===0) return {outcome:"miss",line:style+"可再试一回，那点意思就散了。",hint:"那一瞬，究竟先动的是手还是心？",spend:true};
  const skew=draw===1;
  const trace=Number(me.study?.insights?.[plan.name]||0)+1;
  me.study={...me.study,insights:{...me.study?.insights,[plan.name]:trace}};
  const own=trace>=3 || old?.selfCreated===true;
  const name=plan.name;
  const lesson:Lesson={name,source:"self",category:categoryOf(name),style:motif.style,
    need:3,xp:Math.max(old?.xp||0,own?3:1),stage:own?"登堂":skew?"偏锋":"自悟·初成",
    selfCreated:own,defect:skew?motif.defect:old?.defect,comment:own?"不依旧谱，自成一路。":"还缺收势。"};
  return {lesson,outcome:skew?"deviation":"insight",line:style+
    (own?"旧谱里寻不见这一式，你唤它「"+name+"」。":"你把这点手感记作「"+name+"」，还只有半式。")+
    (skew?motif.defect+"。":""),spend:true};
}
function reverse(c:StudyContext,plan:Plan,people:string[]):Step {
  const me=c.sheets[c.me];
  const book=plan.book;
  if (!book || !reverseBooks(c).some(b=>b.name===book)) return {outcome:"missing",line:"手边没有对应的经卷。要重读哪一卷？"};
  const title="逆练"+book.replace(/真经$|神功$/,"");
  const risk=me.study?.risk;
  const confirmed=(/^确认逆练/.test(plan.text) && risk?.session===c.session && risk?.book===book && risk?.round===c.round-1) ||
    plan.text.startsWith("已知逆经之险，仍要逆练《"+book+"》");
  if (!confirmed) {
    me.study={...me.study,risk:{book,round:c.round,session:c.session}};
    return {outcome:"risk",line:"《"+book+"》翻到了末页。"+reverseRisk,hint:"确认逆练"+book};
  }
  me.study={...me.study};
  delete me.study.risk;
  if (lessonsOf(me).some(l=>l.name===title&&l.stage==="圆满")) return {outcome:"known",line:"这一路已通，再催便要焚身。"};
  const spirit=Number(me.status?.spirit??50);
  const calm=/冰潭|寒潭|冰窖|静室|浴房/.test(c.place);
  const guard=people.find(n=>c.sheets[n].guarding===c.me && !c.sheets[n].relationState?.hostile);
  const medicine=c.items.find(i=>ownItem(i,c.me)&&/冰心丹|清心丹/.test(i.name)&&plan.text.includes(i.name));
  const talent=/悟性极佳|天资聪颖|天赋异禀|根骨上佳/.test([me.aptitude,me.background].join(" "));
  const score=Number(calm)+Number(!!guard)+Number(talent)+Number(!!medicine)-Number(/残|断/.test(book))-
    Number(/暴怒|惊恐|狂躁/.test(me.status?.mood||""));
  if (medicine) take(c,medicine);
  if (spirit<20 || score<0) {
    me.status={...me.status,injury:"逆气伤脉",mood:"心火乱窜"};
    me.study.reverseState={name:title,phase:"伤脉",since:c.round};
    return {outcome:"injury",line:"一口热气岔入左肋。你扶墙坐下，经脉乱了，旧招也难运转。",hint:"静室调息，或找大夫用药。",spend:true};
  }
  const complete=score>=2;
  me.study.reverseState={name:title,phase:complete?"疯癫":"焚身",since:c.round,permanent:complete};
  const lesson:Lesson={name:title,category:"martial",source:"reverse",book,reverse:true,xp:complete?3:1,need:3,
    stage:complete?"圆满":"半式",defect:complete?"疯癫 · 焚身 · 妄执":"焚身",style:"逆经催劲",comment:"气回百会，收势最险。"};
  return {outcome:complete?"supreme":"partial",lesson,spend:true,line:complete?
    "你一拳打裂石墙，碎灰落满衣襟。铜镜里的你笑得直不起腰，掌心烫得冒烟。「"+title+"」已至圆满。":
    "劲道冲到肩头便断了。你只留住半式，胸口烧得发疼。",hint:"寒潭、冰心诀或清心丹能暂压热气。"};
}
function heal(c:StudyContext,plan:Plan,people:string[]):Step {
  const me=c.sheets[c.me];
  const drug=c.items.find(i=>ownItem(i,c.me)&&/清心丹|药草|冰心丹/.test(i.name)&&/服|药|丹/.test(plan.text));
  const helper=plan.target && people.includes(plan.target) && c.sheets[plan.target];
  const aided=helper && helper.consent===true && /安抚|双修|求医/.test(plan.text) &&
    (!/双修/.test(plan.text) || (Number(helper.ageYears||helper.age)>=18 && Number(me.ageYears||me.age)>=18));
  const calm=/寒潭|冰潭|冰窖|静室|浴房/.test(c.place) || me.abilities?.includes("冰心诀") || aided || drug;
  if (!calm) return {outcome:"missing",line:"热气又翻了上来。身边还有清心药吗？"};
  const state=me.study?.reverseState;
  if (!state && !lessonsOf(me).some(l=>l.defect)) return {outcome:"quiet",line:"呼吸绵长，脉象已稳。"};
  if (drug) take(c,drug);
  if (me.status?.injury==="逆气伤脉") delete me.status.injury;
  if (state?.permanent) state.quietUntil=c.round+4;
  else if (me.study) delete me.study.reverseState;
  me.study.lessons=lessonsOf(me).map(l=>l.reverse&&state?.permanent?l:{...l,defect:undefined});
  me.status={...me.status,mood:"心火渐息",spirit:Math.min(100,(me.status?.spirit??50)+12)};
  return {outcome:"calmed",line:state?.permanent?"滚烫的手心暂时凉了，镜里那个人还在笑。":"呼吸终于接上，手腕也能运力了。"};
}
export function madnessEcho(card:Card,round:number,people:string[]) {
  const state=card?.study?.reverseState;
  if (!state || state.quietUntil>=round || state.phase==="伤脉") return "";
  const incident=["你认错了人，指着来客喊仇家的名字。","你忽然笑起来，怎么也停不住。","满屋热得像火炉，你把袖口浸进冷茶。"][round%3];
  return incident+(people[0]?people[0]+["退开几步。","转身去请大夫。","悄悄叫人传话。"][round%3]:"");
}
export function pathStep(c:StudyContext, plan:Plan, people:string[], prose:string):Step {
  const me=c.sheets[c.me];
  const target=plan.target;
  switch(plan.action) {
    case "work": return {...workStep(c,plan.work!,prose,people),spend:plan.work?.action==="make"};
    case "insight": return insight(c,plan);
    case "reverse": return reverse(c,plan,people);
    case "heal": return heal(c,plan,people);
    case "flare": {
      const line=madnessEcho(me,c.round,people);
      if (line && people[0]) {
        const witness=c.sheets[people[0]];
        witness.study={...witness.study,alarm:{about:c.me,round:c.round,reaction:["避让","寻医","传话"][c.round%3]}};
      }
      if (line && /疯魔/.test(plan.text) && me.study.reverseState.permanent) me.study.ending="独步疯魔";
      return {outcome:"flare",line:line||"此刻心火未起。"};
    }
    case "tone": {
      const open=plan.text==="风月放开";
      me.study={...me.study,tone:open?"open":"quiet"};
      return {outcome:"tone",line:open?"席间不再拘着身段。":"今夜点到即止。"};
    }
    case "charm": {
      const other=target && people.includes(target) && c.sheets[target];
      if (!/花阁|听雨楼|浴房|私席|教习院|雅间|花厅|暗巷/.test(c.place) || !other ||
        [me,other].some(s=>!(Number(s.ageYears||s.age||0)>=18) || s.consent===false || s.relationState?.consent===false ||
          s.trainingState?.fainted || s.unconscious || s.imprisoned || s.away || s.relationState?.hostile))
        return {outcome:"refused",line:"对方没有接下这番邀约。"};
      if (!hasArt(me,"sensual")) return {outcome:"miss",line:"话说得太满，对方转开了眼。"};
      const rank=Math.min(3,(me.study?.flower?.rank||0)+1);
      me.study={...me.study,flower:{rank,title:["生涩","得趣","勾魂","祸水"][rank],guest:target}};
      other.study={...other.study,invitation:{by:c.me,interest:"愿意听下去",round:c.round}};
      if (/套话|暗线|打听/.test(plan.text)) me.study.lead={name:target,place:c.place,round:c.round};
      return {outcome:"interest",line:c.me+(me.study.tone==="open"?"借转身收紧腰线，袖口掠过灯影。":"收低了声线。")+target+"把茶盏挪近，问起下一席的价钱。",spend:true};
    }
    case "use": {
      const art=lessonsOf(me).find(l=>l.name===plan.name && l.xp>=l.need);
      if (!art) return {outcome:"missing",line:"那一式还接不上。"};
      const who=people[0];
      return {outcome:"shown",line:c.me+"亮出「"+art.name+"」。"+(who?who+"认出了"+(art.teacher?art.teacher+"的":"这门")+"路数。":"")};
    }
    case "stop": {
      const alternate=lessonsOf(me)[1]?.name || me.abilities?.[1];
      return {outcome:"stopped",line:plan.text.includes("换一式") && alternate
        ?"你收势换步，试试「"+alternate+"」？":"你收了势，指尖还留着上一式的余劲。"};
    }
    default: return {outcome:"clarify",line:"想练哪一门？"+(me.abilities?.slice(0,3).join("、")||"随身可有书卷？")};
  }
}
