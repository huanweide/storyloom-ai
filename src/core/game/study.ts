import {conditionBody,setVitality,vitality} from "./combat-vitals";
import { extractManualItems, defaultArtNameFromManual } from "./seclusion-cultivation";
import { patchPower, word } from "./power-panel";
import { categoryOf, lessonsOf, originOf, practiceAdvice, publicWitnesses, sceneWitnesses, stageOf, studySeed, type Lesson, type Card } from "./study-catalog";
import { ownItem, take, type WorkOrder } from "./study-craft";
import { pathStep, specialIntent, type Step } from "./study-paths";
import type { GameItem } from "./types";
export { lessonsOf, type Lesson };

export type StudyItem = Pick<GameItem,"name"|"quantity"> & Partial<GameItem> & {
  studyPiece?:{ id:string; kind:string; grade:string; detail:string; dosed?:boolean };
};
export type StudyContext = {
  me:string;
  session:string;
  round:number;
  place:string;
  sheets:Record<string,Card>;
  items:StudyItem[];
  present?:string[];
  arts?:{name:string;source:string}[];
  ext?:Card;
};
type Intent = {
  name:string;
  text:string;
  action:"learn"|"teach"|"steal"|"insight"|"reverse"|"heal"|"flare"|"work"|"charm"|"tone"|"stop"|"use"|"clarify";
  teacher?:string;
  target?:string;
  book?:string;
  claim?:boolean;
  trade?:string;
  work?:WorkOrder;
};
export type Plan=Intent & { prompt:string; reason:string };
const staminaCost = 8;
const spiritCost = 5;

function clean(raw: unknown) {
  return word(typeof raw === "string" ? raw.replace(/[（(][^()（）]*[+＋-]\s*\d+[^()（）]*[）)]$/u, "") : "", 40)
    .replace(/^[《「【]|[》」】]$/gu, "").trim();
}
export function knownArts(card: Card) {
  const raw: unknown[] = Array.isArray(card?.abilities) ? card.abilities : [];
  return [...new Set(raw.map(clean).filter(Boolean))];
}

export const studyBooks = extractManualItems;

function parseIntent(c:StudyContext,text:string,target?:string):Intent|null {
  const action=text.trim().replace(/^(?:我要|我想|我|自己|请让我)?(?:继续|再|接着|反复|认真|试着)?/u,"");
  if (/不想练|不练|假装|如果|假如|明天|以后再|取消逆练|不逆练/.test(action)) return null;
  const claim=action.match(/^(?:自称|声称|宣布|宣称|说我)?(?:已经|已|一招|瞬间|直接)?(?:学会|习得|掌握|精通|领悟)(?:了)?(.{1,40})/u);
  if (claim) return {name:clean(claim[1]),claim:true,text,action:"learn"};
  const special=specialIntent(c,action,target);
  if (special) return special;
  if (/双修|房中术/.test(action)) return null;
  const phrase=action.split(/[，。；,]/).find(x=>/请教|教我|跟.+学|喂招|研读|参悟|练习|修习|偷师/.test(x)) || action;
  const trade=action.match(/拿「([^」]+)」换([^，。]{1,24}?)指点「([^」]+)」/);
  if (trade) return {action:"learn",text,trade:trade[1],teacher:trade[2],name:clean(trade[3])};
  const candidate=Object.keys(c.sheets).filter(n=>n!==c.me && phrase.includes(n)).sort((a,b)=>b.length-a.length)[0];
  if (/^(教|传授)/.test(phrase) && candidate)
    return {action:"teach",text,target:candidate,name:clean(phrase.split(candidate).at(-1)||"")};
  const teacher=phrase.match(/^(?:向|跟随|跟着?|随|找|拜)([^，。\s《「]{1,24}?)(?:请教|修习|学习|学|练习|练|为师[，,]?学)/u)
    || phrase.match(/^请([^，。\s《「]{1,24}?)(?:传授|教我|指点我|喂招)/u);
  const study=teacher || phrase.match(/^(?:请教|参悟|研读|翻阅|研习|修炼|修习|演练|练习|练功|学习|习练|苦练|温习|练|学|喂招)/u);
  if (!study) return null;
  const rest=phrase.slice(study[0].length).trim().replace(/^(?:一下|如何|这门|这招|一式)/,"");
  const quoted=rest.match(/^[《「【“]([^》」】”]{1,40})[》」】”]/u);
  const raw=quoted?.[1] ?? rest.split(/[。！？，、\s]|并跟练|一遍|一番|几个时辰|直到|然后/u)[0];
  const name=clean(raw);
  if (!name || /^(一门|个|新)?(本事|本领|技艺|武功)$/.test(name)) return {action:"clarify",name:"本事",text};
  if (teacher) return {name,teacher:teacher[1],action:"learn",text};
  const own=knownArts(c.sheets[c.me]).includes(name);
  const volume=studyBooks(c.items,c.me).find(b=>b.name===raw || clean(b.name)===name);
  if (volume && (!own || /参悟|研读|翻阅|《/.test(action)))
    return {name:clean(defaultArtNameFromManual(volume.name, volume)),book:volume.name,action:"learn",text};
  return {name,action:"learn",text};
}

function unable(card?: Card, contemplation=false) {
  return !card || card.dead || card.alive === false || card.relationState?.dead ||
    (!contemplation && (card.imprisoned || card.relationState?.imprisoned)) || card.trainingState?.fainted ||
    card.status?.hp === 0 || card.trainingState?.health === 0;
}
function resources(card: Card) {
  const stamina = vitality(card) ?? 100;
  const spirit = Number(card.status?.spirit ?? 50);
  return { stamina, spirit };
}
function requirement(card: Card) {
  const aptitude = [card.aptitude, card.talent, card.悟性, card.资质, card.background].join(" ");
  if (/资质愚钝|悟性(?:低|差)|根骨差|资质平庸|天资迟钝/.test(aptitude)) return 4;
  if (/悟性(?:极佳|高|过人)|天资聪颖|天赋异禀|根骨上佳|过目不忘|资质上乘/.test(aptitude)) return 2;
  return 3;
}


function people(c:StudyContext) {
  return sceneWitnesses(c.sheets,c.present||[],c.place,c.me);
}
function check(c:StudyContext,p:Intent) {
  const me=c.sheets[c.me];
  if (!me || me.dead || me.relationState?.dead || me.alive===false) return "此人已不在世。";
  if (p.claim) return "尚未见你实际演练。";
  if (p.action==="tone" || p.action==="stop" || p.action==="clarify") return "";
  if (p.action==="reverse" && !p.book) return "";
  if ((p.action==="teach" || p.action==="learn" || p.action==="steal") && categoryOf(p.name)==="sensual" &&
      /足技|勾引|侍奉|挑逗|媚/.test(p.name)) {
    const pair=[me,...(p.teacher||p.target?[c.sheets[p.teacher||p.target!]]:[])];
    if (pair.some(s=>!(Number(s?.ageYears||s?.age)>=18) || s?.consent===false)) return "对方未接下这堂课。";
  }
  if (unable(me,p.action==="insight") && p.action!=="heal") return "此刻无力练习。";
  if (p.action==="heal" || p.action==="flare" || (p.action==="work" && p.work?.action!=="make")) return "";
  const { stamina, spirit }=resources(me);
  if (!(stamina>=staminaCost && spirit>=spiritCost)) return "气力不济，先歇一歇。";
  if (p.action==="teach") {
    if (!p.target || !people(c).includes(p.target) || unable(c.sheets[p.target])) return "学生不在跟前。";
    if (!knownArts(me).includes(p.name)) return "这一式自己还未练成。";
    if (c.sheets[p.target].refuseLearning) return "对方婉拒了。";
    return "";
  }
  if (p.action!=="learn" && p.action!=="steal") return "";
  if (p.teacher || p.action==="steal") {
    const teacher=p.teacher;
    if (!teacher || !people(c).includes(teacher) || unable(c.sheets[teacher])) return (teacher||"师傅")+"不在跟前。";
    const mentor=c.sheets[teacher];
    if (!knownArts(mentor).includes(p.name)) return teacher+"未曾掌握「"+p.name+"」。";
    if (lessonsOf(mentor).some(l=>l.selfCreated && l.name===p.name)) return "独门心法，旁人只看得见招形。";
    if (p.action==="steal") return "";
    if (mentor.refuseTeaching || mentor.study?.waryOf===c.me || mentor.relationState?.hostile) return teacher+"不肯指点。";
    if (mentor.teaching?.hidden) return teacher+"藏了收势，不肯把底子尽传。";
    const ask=mentor.teaching?.ask;
    if (ask && p.trade!==ask) return teacher+"把手一伸：“拿「"+ask+"」来换。”";
    if (p.trade && !c.items.some(i=>ownItem(i,c.me)&&!i.craft&&i.name===p.trade)) return "拿来交换的东西不在手边。";
  } else if (p.book) {
    if (!studyBooks(c.items,c.me).some(b=>b.name===p.book)) return "手边找不到这卷书。";
  } else if (!knownArts(me).includes(p.name) && !c.arts?.some(a=>clean(a.name)===p.name) &&
      !lessonsOf(me).some(l=>l.name===p.name && ["self","steal"].includes(l.source))) {
    return "「"+p.name+"」还缺师承或书卷。";
  }
  return "";
}

export function planStudy(ctx:StudyContext,text:string,target?:string):Plan|null {
  const intent=parseIntent(ctx,text,target);
  if (!intent || !ctx.me || !Object.hasOwn(ctx.sheets,ctx.me)) return null;
  const reason=check(ctx,intent);
  const direction=intent.teacher ? "由"+intent.teacher+"决定是否传授。肯教须写老师姓名及实际示范，拒绝则讲明。" :
    intent.book ? "所据书卷为《"+intent.book+"》。" : "写眼下所见、动作和回应。";
  const tone=ctx.sheets[ctx.me]?.study?.tone==="open"?"笔触可写眼波、衣料和舞步。":"风月笔触从简。";
  const prompt="\n【修习事实】"+tone+(reason || direction)+"如有实练，写明你演练「"+intent.name+"」的过程，给出 RESULT|得手 或 RESULT|有代价；未成据实写受阻。"+
    "不替玩家宣布学会、突破或无敌，不得凭空增减钱物。"+(intent.action==="work"?"作品可用题名「名字」、式样「描述」提议。":"");
  return {...intent,reason,prompt};
}

export function stockStudy(c:StudyContext,plan:Plan) {
  if (plan.reason) return "你停下了手里的动作。";
  if (plan.action==="teach") return "你示范"+plan.name+"，"+plan.target+"跟着练了一遍。";
  if (plan.action==="learn") {
    if (plan.teacher) return plan.teacher+"示范"+plan.name+"，你跟着练了一遍。";
    return "你"+(plan.book?"照着《"+plan.book+"》":"反复")+"演练"+plan.name+"。";
  }
  if (plan.action==="reverse") return "你把书翻到末页，指尖压住逆行的朱线。";
  if (plan.action==="work") return plan.work?.action==="make"?"你挽起袖子，清出一块案面。":"你仔细核对手里的物件。";
  if (plan.action==="insight") return "周遭的声音渐远，你在原地停了很久。";
  return c.me+"在"+(c.place||"原地")+"稍作停顿。";
}

function practiced(ctx: StudyContext, plan: Plan, prose: string) {
  if (/拒绝|不肯|不愿|婉拒|谢绝|未答应|改日|来日|明日再|下次再?教|推辞|不在场|未在场|不教|未教|没教|不传/.test(prose)) return false;
  const clauses = prose.split(/[。！？；，,\n]/u).filter((line) =>
    !/未能|并未|没有|没能|未曾|无法|未练|没练|不曾|假装|打算|准备|若是|看着|旁观|只看|将要|明天|下次|以后/.test(line));
  if (!clauses.some((line) => line.includes(plan.name))) return false;
  const teacher = plan.teacher;
  if (teacher && !clauses.some((line) => {
    const index = line.indexOf(teacher);
    if (index < 0) return false;
    const after = line.slice(index + teacher.length);
    return /^.{0,12}(?:示范|指点|传授|手把手|传你|教你|教了|纠正|演示)/.test(after);
  })) return false;
  return clauses.some((line) => {
    const action = line.trim().replace(/^(?:随后|接着|这回|又|便)/, "");
    const subject = [ctx.me, "你", "我"].find((who) => action.startsWith(who));
    if (!subject) return false;
    const motion = action.slice(subject.length);
    const named = motion.match(/(?:练习|修习|演练|习练|苦练|操练)[「《“]?([\p{Script=Han}]{2,})/u);
    if (named && !motion.includes(plan.name) && !/^(一遍|一番|几遍|几次|起来|数遍|了几|这招|此招)/.test(named[1])) return false;
    if (!motion.includes(plan.name) && !(teacher && /跟|照|模仿|依样/.test(motion))) return false;
    return !/^(?:问|听|说|望|向别人|看|请|想|让|希望|要求|打听|自称|要他|要她)/.test(motion) &&
      /跟(?:着)?(?:他|她)?练|练习|修习|演练|习练|练了|照着.{0,12}练|挥剑|出拳|运功|临摹|试了|操练|实练|练至|反复练/.test(motion);
  });
}


function learn(c:StudyContext,p:Plan,prose:string,outcome:string):Step {
  const pupil=p.action==="teach"?p.target!:c.me;
  const card=c.sheets[pupil];
  const teacher=p.action==="teach"?c.me:p.teacher;
  const shadow=p.action==="steal";
  if (shadow) {
    const draw=studySeed(c.session,c.round,p.name)%3;
    if (draw===0) return {outcome:"miss",line:"衣袖遮住了落手处，你连起势也没看清。",hint:"换个角度再看收势。"};
    if (draw===1) {
      const mentor=c.sheets[teacher!];
      mentor.study={...mentor.study,waryOf:c.me};
      return {outcome:"caught",line:teacher+"忽然收手，朝你藏身处看了一眼。"};
    }
  } else if (!["gained","costly"].includes(outcome) ||
      (p.action==="teach" ? !prose.includes(pupil) || !/跟练|跟着练|试了|演练/.test(prose) || /拒绝|不愿/.test(prose) : !practiced(c,p,prose))) {
    return {outcome:"refused",line:"「"+p.name+"」这一回未有进境。"};
  }
  if (p.trade && teacher) {
    const payment=c.items.find(i=>i.name===p.trade && !i.craft && ownItem(i,c.me))!;
    take(c,payment);
    c.items.push({...payment,quantity:1,owner:teacher,from:c.me,to:teacher});
  }
  const old=lessonsOf(card).find(l=>l.name===p.name);
  const need=old?.need??requirement(card);
  const known=knownArts(card).includes(p.name);
  const xp=Math.min(need+5,Math.max(old?.xp??0,known?need:0)+1);
  const category=old?.category||categoryOf(p.name);
  const stage=old?.reverse?old.stage:stageOf(xp,need);
  const source=old?.source || (shadow?"steal":teacher?"teach":p.book || !known?"manual":"teach");
  const comment=practiceAdvice[category][xp>=need?2:xp>1?1:0];
  const bookObj=p.book?studyBooks(c.items,c.me).find(b=>b.name===p.book):undefined;
  const lesson:Lesson={...old,name:p.name,category,xp,need,stage,source,teacher:old?.teacher||teacher,
    book:old?.book||p.book||c.arts?.find(a=>clean(a.name)===p.name)?.source,comment,
    ...(bookObj?.artLimit && !old?.defect ? {defect:bookObj.artLimit} : {})};
  if (bookObj?.artLimit && xp>=need) {
    card.abilityLimits={...(card.abilityLimits||{}),[p.name]:bookObj.artLimit};
  }
  if (shadow && !known) lesson.defect="只得形未得劲";
  return {lesson,outcome:shadow?"glimpse":xp>=need?"learned":"practiced",spend:true,
    line:(shadow?"你记下了"+teacher+"的一点手势。":teacher?teacher+"指点"+pupil+"。":"")+
      pupil+"修习「"+p.name+"」 · "+stage+"。"+comment};
}
function recordLesson(card:Card,lesson:Lesson) {
  const {name,xp,need,stage}=lesson;
  card.study={...card.study,lessons:[lesson,...lessonsOf(card).filter(l=>l.name!==name)]};
  if (xp<need) return;
  const abilities:unknown[]=Array.isArray(card.abilities)?card.abilities:[];
  const original=abilities.find(a=>clean(a)===name);
  card.abilities=[original||name,...abilities.filter(a=>clean(a)!==name)];
  const panel=card.powerPanel||patchPower(card,{}, {event:"修习「"+name+"」"});
  const arts:Card[]=Array.isArray(panel.arts)?panel.arts:[];
  const prior=arts.find(a=>a?.name===name);
  const learned={grade:"",desc:lesson.style||"",...prior,name,mastery:stage,source:originOf(lesson),
    teacher:lesson.teacher,category:lesson.category,selfCreated:lesson.selfCreated,reverse:lesson.reverse,defect:lesson.defect};
  card.powerPanel={...panel,arts:[learned,...arts.filter(a=>a?.name!==name)]};
}
function syncCondition(card:Card) {
  const state=card.study?.reverseState;
  const panel=card.powerPanel||patchPower(card,{}, {event:"修习"});
  const defects=lessonsOf(card).map(l=>l.defect).filter(Boolean);
  if (state && !defects.includes(state.phase)) defects.push(state.phase);
  card.powerPanel={...panel,madness:state?.phase,defects,
    traits:[...(panel.traits||[]).filter((t:Card)=>t.source!=="reverse"),
      ...(state?[{name:state.phase,level:state.permanent?"长留":"待解",desc:"心火逆行",source:"reverse"}]:[])]};
}
export function settleStudy(c:StudyContext,p:Plan,prose:string,outcome:string) {
  let card=c.sheets[c.me];
  if (!card || !c.session || c.round<=0) return null;
  if (card.study?.last?.session===c.session && card.study.last.round>=c.round) return null;
  const reason=p.reason||check(c,p);
  const witnesses=people(c);
  const source:"study"|"craft"|"sensual"|"reverse"=p.action==="work"?"craft":p.action==="charm"||p.action==="tone"?"sensual":p.action==="reverse"||p.action==="flare"||p.action==="heal"?"reverse":"study";
  const target=p.teacher||p.target||p.name;
  const who=[c.me,...witnesses.filter(n=>n===target)];
  let result:Step;
  if (reason) result={line:reason,outcome:reason.includes("拿「")?"offer":reason.includes("藏了")?"hidden":"refused"};
  else if (["blocked","fatal"].includes(outcome) && !["stop","clarify"].includes(p.action)) result={line:"这一回没能继续。",outcome:"blocked"};
  else if (["learn","teach","steal"].includes(p.action)) result=learn(c,p,prose,outcome);
  else result=pathStep(c,p,witnesses,prose);
  card=c.sheets[c.me];
  const pupil=p.action==="teach"?c.sheets[p.target!]:card;
  if (result.lesson) recordLesson(pupil,result.lesson);
  if (result.spend && result.outcome!=="missing") {
    const {stamina,spirit}=resources(card);
    card.trainingState={...card.trainingState,stamina:stamina-staminaCost};
    card.status={...card.status,spirit:spirit-spiritCost};
    setVitality(card,stamina-staminaCost);
    if(result.lesson && pupil===card && ["martial","shadow"].includes(result.lesson.category))conditionBody(card);
  }
  if (result.outcome==="interest" && p.target) {
    const other=c.sheets[p.target];
    if (other?.study?.invitation?.by===c.me) other.study.invitation.place=c.place;
  }
  if (!["refused","missing","hidden","offer","blocked","clarify"].includes(result.outcome)) {
    const loops=Array.isArray(card.study?.openLoops)?card.study.openLoops:[];
    card.study={...card.study,last:{session:c.session,round:c.round},lastLine:result.line,
      openLoops:result.hint?[...new Set([...loops,result.hint])].slice(-4):loops};
    if (result.lesson?.defect || p.action==="heal" || p.action==="reverse") syncCondition(card);
  }
  const publicAct=["supreme","partial","made","flawed","shown","sold","flare","learned"].includes(result.outcome);
  const knownBy=publicAct?publicWitnesses(who,witnesses,c.ext,c.sheets):who;
  return {source,action:p.work?.action||p.action,target,outcome:result.outcome,who,knownBy,line:result.line,
    effects:{stateNote:result.line,nextHint:result.hint,semantics:[source,p.name]} };
}

