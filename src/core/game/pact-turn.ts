import { parseMoneyReceipt } from "./currency";
import { publicBountyContext, type PactBook } from "./pact-ledger";
import { currentStep, modes, payText } from "./pact-news";

// 回合推演能写路遇、买卖和战利品。原约的专属物与报酬只经约定簿交割。
export function pactTurn(book:PactBook|undefined, me:string, destination:string, round:number) {
  const jobs=(book?.jobs||[]).filter(j =>
    (j.terms.holder===me||j.terms.issuer===me) &&
    (["active","proved","due"].includes(currentStep(j)) || j.settledRound===round));
  const strictJobs=jobs.filter(j=>!j.terms.freeform);
  const locked=new Set<string>();
  const notes:string[]=[];
  for (const j of jobs) {
    const t=j.terms;
    if(t.freeform){
      notes.push(t.title+"（自由约定："+t.text.slice(0,80)+"）");
      continue;
    }
    if(t.kind==="delivery" || (t.kind==="collect"&&j.cargo))locked.add(t.subject);
    if(t.reward.kind==="item")locked.add(t.reward.item);
    if(j.proof || t.returnProof){
      if(j.proof)locked.add(j.proof);
      locked.add(t.kind==="delivery"?"盖印收条":"履约回执");
    }
    const where=j.stage==="proved"?"收件已办妥，回执已在"+t.holder+"手中，等返回"+j.origin+"验收"
      :j.stage==="due"?"已验收，等付款人答复":j.stage==="done"?"已结清，禁止重复支付"
      :j.picked?"托付物已领取，尚未签收":"等待履约";
    notes.push(t.title+" 第"+j.version+"版，"+modes[t.mode]+" "+payText(t.reward,j.currency)+"，"+where);
  }
  const pubNote=publicBountyContext(book);
  const privNote=notes.length?"\n【约定簿 · 以此为准】"+notes.slice(-8).join("。")+
    (strictJobs.length?"。本轮不能代办签收、交差或给付，不可编造已结账的对话。不要在 IC、MONEY 中写这些移交、凭证、赏钱。":"。")+
    (destination&&strictJobs.length?"这一步只写旅程与抵达，停在交涉之前。":""):"";
  const note=privNote+(pubNote?"\n"+pubNote:"");
  function allows(c:{name:string;operation:string}) {
    return !locked.has(c.name.trim())||c.operation==="unequip";
  }
  function money(raw:string|null|undefined){
    if(!raw||!strictJobs.length)return raw;
    const changes=parseMoneyReceipt(raw.trim().startsWith("{")?"MONEY|"+raw.trim().replace(/[\r\n]/g," "):raw);
    if(!changes)return null;
    const keep=changes.filter(c=>!strictJobs.some(j=>{
      const t=j.terms;
      if(t.reward.kind!=="money" || (t.holder===me?c.delta<=0:c.delta>=0))return false;
      const reason=c.reason||"";
      if(reason.includes(t.title)||/交差|报酬|酬劳|赏金|赏钱|押赏|悬赏|佣金|委托|托付|还约|回执|收条|尾款|镖银|履约|酬金/.test(reason))return true;
      const near=!!destination&&(j.origin===destination||t.name===destination);
      const named=reason.includes(t.holder===me?t.issuer:t.holder);
      return (near||named||!reason)&&(Math.abs(c.delta)===t.reward.amount||
        j.history?.some(h=>h.reward.kind==="money"&&h.reward.amount===Math.abs(c.delta))||
        (near&&!reason&&currentStep(j)==="proved"));
    }));
    return keep.length===changes.length?raw:JSON.stringify({changes:keep});
  }
  return {note,allows,money};
}
