import { z } from "zod";
import type { Pact, PactTerms } from "./pact-ledger";
import type { Reward } from "./commission-book";

const news = z.object({
  evidence:z.record(z.string(),z.string().max(200)).default({}),
  turns: z.record(z.string(),z.string().max(160)),
  messages: z.array(z.object({id:z.string(), who:z.string(), text:z.string(), day:z.number(), kind:z.string()})),
  roads: z.record(z.string(),z.object({target:z.string(), left:z.number(), from:z.string()})),
});
export type PactNews = z.infer<typeof news>;
export function readPactNews(raw?:unknown): PactNews {
  const parsed=news.safeParse(raw);
  if(!parsed.success)return {turns:{},messages:[],roads:{},evidence:{}};
  return {...parsed.data,messages:parsed.data.messages.slice(-80)};
}
export const modes = {advance:"先给再做",escrow:"任务栏抵押",credit:"信用担保"};
export const stages = {draft:"商议中",open:"等人揭榜",active:"履约中",proved:"待交差",due:"待给付",done:"已履约",broken:"已毁约",expired:"已过期",withdrawn:"已撤回"};
export const goals = {delivery:"送交",visit:"到访",collect:"收集",deed:"行动"};
export function payText(r:Reward,currency:string) {
  if(r.kind==="money")return r.amount+" "+currency;
  if(r.kind==="item")return r.item+" × 1";
  return r.kind==="guest"?"永久客卿":"一诺 · "+r.text;
}
export function other(j:Pact,me:string){ return j.terms.issuer===me?j.terms.holder:j.terms.issuer; }
// 编辑行动后，旧名字只是另一个名字的一部分时不沿用原指认。
export function namesOriginal(text:string,name:string,known:string[]){
  return !!name&&text.includes(name)&&!known.some(n=>n!==name&&n.includes(name)&&text.includes(n));
}
export function targetText(t:PactTerms){
  if(t.freeform)return "自由约定";
  return [t.parent,t.name].filter(Boolean).join(" › ")+(t.recipient?" · "+t.recipient:"");
}
export function currentStep(j:Pact) {
  return j.stage==="broken"&&j.payment==="held"&&j.breacher===j.terms.issuer ? j.proof?"proved":"active" : j.stage;
}
export function pactPin(j:Pact,me:string) {
  if(j.terms.freeform||!j.terms.name)return null;
  const team=j.terms.issuer===me&&j.trail?.joined;
  if ((!team&&j.terms.holder!==me) || !["active","proved"].includes(currentStep(j))) return null;
  const back=currentStep(j)==="proved", pickup=j.terms.kind==="delivery"&&!j.picked;
  const atOrigin=back||pickup;
  const target=j.trail?.lead||j.terms.name;
  return {id:j.id,title:(back?"交差 · ":pickup?"取件 · ":j.trail?"循迹 · ":"")+j.terms.title,name:atOrigin&&j.origin?j.origin:target,
    parent:atOrigin||target!==j.terms.name?"":j.terms.parent,until:j.terms.until};
}

// 只记已经过游戏判定的当轮成果；玩家输入、经过目的地、叙事里提到人名均不算完成。
export function recordPactDeeds(jobs:Pact[],raw:PactNews|undefined,me:string,place:string,text:string,action:string,outcome:string){
  const next=readPactNews(raw);
  if(!["gained","costly"].includes(outcome))return next;
  for(const j of jobs) {
    const t=j.terms;
    if(t.freeform||t.hunt||t.holder!==me||currentStep(j)!=="active"||t.kind!=="deed"||place!==t.name||!action.includes(t.subject))continue;
    const line=text.split(/[。！？\n]/).find(s=>s.includes(t.subject)&&!/没有|并未|未能|没能|尚未|没死|险些|打算|想要|似乎|据说|传闻|若是|听说/.test(s));
    const verb=t.text.match(/救出|击败|击退|夺回|护送|修好|修复|捉住|捕获|找到|带回|拦下|摧毁|击杀|暗杀|刺杀|杀死/)?.[0];
    if(!line||!verb||!action.includes(verb))continue;
    if(/杀/.test(verb)?!/(?:身亡|毙命|已死|死去|断气|击杀|杀死)/.test(line):!line.includes(verb))continue;
    next.evidence[j.id]=line.slice(Math.max(0,line.indexOf(t.subject)-45)).slice(0,160);
  }
  return next;
}
