import { parseAge } from "@/core/game/family-life";
import type { JusticeState } from "./justice";
import { advanceReports, computeDisputeOutcome, closeTrialWithVerdict, type TrialCase } from "./justice-trial";
import { isDeepNight } from "./world-clock";

type Clock = { day:number; period:number };
type Sheets = Record<string,any>;
type Cell = {
  id:string; name:string; charge:string; until:number; visits:string[];
  fed?:number; heard?:number; heldForReview?:boolean;
};
export type Prison = {
  cells:Cell[]; day:number; studied:number; attempted:number; aid:number;
  log:string[]; roll?:string;
};
export function readPrison(raw?:Partial<Prison>):Prison {
  const count=(x:unknown)=>Math.max(0,Math.floor(Number(x)||0));
  const lines=(l:unknown)=>Array.isArray(l)?l.filter(x=>typeof x==="string").slice(-8).map(x=>x.slice(0,260)):[];
  return {
    cells:Array.isArray(raw?.cells)?raw.cells.filter(c=>c?.name&&c.id).slice(-48).map(c=>({
      ...c,until:count(c.until),visits:lines(c.visits)
    })):[],
    day:count(raw?.day),studied:count(raw?.studied),attempted:count(raw?.attempted),
    aid:count(raw?.aid),log:lines(raw?.log),roll:typeof raw?.roll==="string"?raw.roll.slice(0,180):""
  };
}
const ledger=(j:JusticeState)=>j.prison??=readPrison();
export const aliveHere=(s:any)=>!!s&&!s.dead&&s.alive!==false&&!s.relationState?.dead&&!s.relationState?.imprisoned;
export function patrolFor(seats:Record<string,string>={}, sheets:Sheets,clock:Clock){
  const order=["patrol_runner","patrol_captain","commander"];
  const offset=(clock.day+clock.period)%3;
  return [...order.slice(offset),...order.slice(0,offset)].map(k=>seats[k]).filter(n=>aliveHere(sheets[n])).slice(0,isDeepNight(clock.period)?2:1);
}
export function confined(j:JusticeState|undefined,name:string,day:number){
  return !!j?.prison?.cells?.some(c=>c.name===name&&c.until>day);
}
export function commitSentence(j:JusticeState,t:TrialCase,day:number){
  if(t.defendant.isPlayer||t.status!=="closed")return;
  const p=ledger(j),old=p.cells.find(c=>c.id===t.id);
  if(!["guilty","reduced"].includes(t.verdict||"")||t.crime==="contract"){
    p.cells=p.cells.filter(c=>c.id!==t.id);return;
  }
  if(old&&!old.heldForReview)return;
  const time: Record<string, number> = { theft: 3, burglary: 7, assault: 5, homicide: 30, defiance: 3, stalking: 5, missing: 0, rumor_panic: 2 };
  const baseTime = time[t.crime] ?? 3;
  if (baseTime <= 0) return;
  const days = t.verdict === "reduced" ? Math.ceil(baseTime / 2) : baseTime;
  if(old){old.heldForReview=false;old.until=Math.min(old.until,day+days);return}
  p.cells.push({id:t.id,name:t.defendant.name,charge:t.title,until:day+days,visits:[]});
  p.log=[...p.log,`第${day}日 · ${t.defendant.name}因「${t.title}」入监，判${days}日。`].slice(-8);
}
export function tickPrison(j:JusticeState,day:number){
  const p=ledger(j);
  for(const c of p.cells.filter(x=>x.until<=day)){
    p.log=[...p.log,`第${c.until}日 · ${c.name}刑满，领回随身物件离监。`].slice(-8)
  }
  p.cells=p.cells.filter(x=>x.until>day);
  p.day=Math.max(p.day,day);
}
// 同一牢簿只记一份在押记录，命案定罪后分押，复审期间不提前放人。
export function inImperialPrison(j:JusticeState,c:Cell){
  const trial=j.litigation?.trials.find(t=>t.id===c.id);
  return !!trial&&trial.defendant.name===c.name&&!trial.defendant.isPlayer&&trial.crime==="homicide"&&
    (!!c.heldForReview||trial.status==="closed"&&["guilty","reduced"].includes(trial.verdict||""));
}
export function prisonView(j:JusticeState,sheets:Sheets,clock:Clock,avatar:(n:string)=>string=()=>"",site:"local"|"palace"="local"){
  const p=ledger(j),day=clock.day;
  const watchers=patrolFor(j.career?.seats,sheets,clock);
  const present=p.cells.filter(c=>c.until>day&&aliveHere(sheets[c.name]));
  const imperial=present.filter(c=>inImperialPrison(j,c));
  const cells=(site==="palace"?imperial:present.filter(c=>!imperial.includes(c))).map(c=>({
    ...c,age:parseAge(sheets[c.name]?.age),avatar:avatar(c.name),role:String(sheets[c.name].title||sheets[c.name].occupation||"在押").slice(0,25),
    clue:j.litigation?.trials.find(t=>t.id===c.id)?.evidence.find(e=>e.side==="defendant")?.text||"",
  }));
  return {...p,...clock,cells,imperialCount:imperial.length,watchers:watchers.map(n=>({name:n,age:parseAge(sheets[n]?.age),avatar:avatar(n)}))};
}
export function visitPrisoner(j:JusticeState,sheets:Sheets,clock:Clock,id:string,op:string,line:string,site:"local"|"palace"="local"){
  const p=ledger(j),c=p.cells.find(x=>x.id===id&&x.until>clock.day&&aliveHere(sheets[x.name]));
  if(!c)throw Error("此人已经不在监中。");
  if(inImperialPrison(j,c)!==(site==="palace"))throw Error("此人的羁押地不符，请核对卫所与诏狱的分押记录。");
  const t=j.litigation?.trials.find(t=>t.id===id);
  const defense=t?.evidence.find(e=>e.side==="defendant");
  const witness=t?.witnesses.find(w=>aliveHere(sheets[w.name]));
  const held=j.cases.some(c=>["trial","custody"].includes(c.status));
  let reply="";
  if(op==="food"){
    if(held||c.fed===clock.day)throw Error("今日不能再送饭。");
    c.fed=clock.day;
    reply="接过热饭，压低了声音。「你肯来这一趟，我记下了。」";
  }else if(op==="talk"){
    if(!line.trim())throw Error("想问什么？");
    if(c.heard===clock.day)throw Error("狱卒收了探视牌，明日再来。");
    c.heard=clock.day;
    const secret=defense?"请替我查查这条记录："+defense.text:"我手头没凭据，你去查当日的值簿。";
    reply=/证人|何人|谁/.test(line)&&witness?"那天在场的有"+witness.name+"，可请来对质。":
      /冤|证|案|查|帮/.test(line)||c.fed===clock.day?secret:
      "我还得在这里熬"+(c.until-clock.day)+"日。"+(sheets[c.name]?.relationState?.hatred>20?"咱们的旧账，出去再说。":"劳你替我给家里报个平安。");
    if(held) p.aid=clock.day;
  }else throw Error("没有这项探视。");
  const note=`第${clock.day}日 · ${op==="talk"?"你问「"+line.slice(0,90)+"」":"送饭 · "}${c.name}：${reply}`;
  c.visits=[...c.visits,note].slice(-6);
  return note;
}
export function planEscape(j:JusticeState,id:string,clock:Clock,mode:string,skill:number,guards:number,die:number){
  const c=j.cases.find(x=>x.id===id&&["trial","custody"].includes(x.status));
  if(!c)throw Error("已不在押。");
  const p=ledger(j),day=clock.day;
  if(p.attempted===day)throw Error("今夜已被盯上，换班后再找机会。");
  if(mode==="watch"){
    if(p.studied===day)throw Error("已摸清今日轮值。");
    p.studied=day;return {note:"记下交班空当。今日脱身 +3。",escaped:false};
  }
  if(mode!=="escape")throw Error("请选择脱身方式。");
  p.attempted=day;
  const bonus=skill+(p.studied===day?3:0)+(p.aid===day?2:0);
  const dc=12+guards*2+c.severity+(isDeepNight(clock.period)?-2:1);
  const escaped=die!==1&&die+bonus>=dc;
  p.roll=`骰点 ${die} ＋ 身法与准备 ${bonus} / 难度 ${dc} · ${escaped?"脱身，官府加赏追缉":"惊动守卫，加刑三日"}`;
  return {note:p.roll,escaped};
}
// 普通门有险胜机会；重锁先看技巧，气运不能代替开锁本事。
export function checkDoor(skill:number,tries:number,dc:number,die:number,bonus=0){
  if(tries>=2)throw Error("这一处已惊动守夜人，明日再来。");
  if(dc>=18 && skill<2)throw Error("重锁无从下手，先练身法或备好撬锁工具。");
  return die!==1&&die+skill+bonus>=dc;
}
export function stealthSkill(pc:any){
  const arts=[pc?.skills,pc?.kungfu,pc?.abilities,pc?.techniques,pc?.功法,pc?.status?.skills];
  return (/身法|轻功|潜行|敛息|隐匿|步法|飞檐/.test(JSON.stringify(arts))?3:0)+(/神偷|无影|摘星|踏雪无痕|妙手|开锁/.test(JSON.stringify(arts))?3:0);
}

// 旁听过、介入过或与玩家有关的案件都留在堂上。推进异地协查报述，并结算隔日无人介入的民间案及超期离场的玩家报案。
export function settlePending(j:JusticeState,day:number,round:number,sheets:Sheets){
  if(!j.litigation)return;
  j.litigation = advanceReports(j.litigation, day).litigation;
  for(const t of j.litigation.trials){
    if(t.status!=="scheduled")continue;
    const isNpcDaily = t.origin==="npc_daily" && t.playerRole==="none" && t.courtDay<day && !t.plaintiff.isPlayer && !t.defendant.isPlayer && !t.cryCount && !j.litigation.chatLog.some(l=>l.trialId===t.id);
    const isAbandonedReport = t.origin==="player_report" && day>=t.courtDay+2;
    if(!isNpcDaily && !isAbandonedReport)continue;
    if(!aliveHere(sheets[t.plaintiff.name])||!aliveHere(sheets[t.defendant.name]))continue;
    const result=computeDisputeOutcome(t);
    const prefix = isAbandonedReport ? "原告久未返堂，官府依现存卷证先行裁断：" : "";
    j.litigation=closeTrialWithVerdict(j.litigation,t.id,{
      round,verdict:result.verdict,verdictLabel:result.label,verdictNote:prefix+result.summaryNote,compensation:result.compensation
    });
    commitSentence(j,j.litigation.trials.find(x=>x.id===t.id)!,t.courtDay+1);
  }
  tickPrison(j,day);
}
