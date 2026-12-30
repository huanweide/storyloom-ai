import { deal, projectNews, type NewsContext, type NewsAction } from "./tidings-trade";
import { cleanWord, hearsay, instant } from "./tidings-network";

export type NewsTurn = {op:string; words:string; peer:string; subject:string; action:NewsAction; prompt:string; receipt:string; at:number; before:string};
/** 选项与自然语言走同一个现场投影。报价不清、人物重名和否定句不自动付费。 */
export function previewTidings(c:NewsContext,raw:string,target?:string):NewsTurn|undefined{
  const words=cleanWord(raw);
  if(!words||/不(?:要|再|想|会|卖|买)|别(?:卖|买|找|给)|取消|假如|如果|暂缓/.test(words)||
    !/打听|查访|追问|查证|哪里听|谁说|何处听|放风|听说|说起|消息|听闻|风声|传闻|情报|线索|假话|散播|散布|造谣|透露|验看|鉴别|认得|帮我瞧/.test(words))return;
  const v=projectNews(c,"room");
  const addressed=Object.keys(c.sheets).filter(n=>n!==c.me&&words.includes(n)&&/(?:向|从|找|跟|问|给|请|托|与|和|叫|对|让)$/.test(words.slice(0,words.indexOf(n))));
  if(addressed.some(n=>target?n!==target:!v.people.some(p=>p.name===n)))return;
  const named=v.people.filter(p=>p.name===target||(!target&&words.includes(p.name)));
  const choices=named.length||target?named:v.people.filter(p=>/师傅|师父/.test(words)&&/匠|铸|织|裁缝|制衣/.test(p.role));
  const person=choices.length===1?choices[0]:!target&&!named.length&&v.people.length===1?v.people[0]:undefined;
  const any=/查证|亲自查访|实地看/.test(words);
  if(!person&&!any)return;
  if(person&&["蒙面客","一名过客"].includes(person.name))return;
  const isQuestion=/[？?]|价钱|多少钱|肯不肯|能否|要不要|[吗么]$/.test(words);
  let op="ask", key:string|undefined, subject="", text:string|undefined=words;
  if(/散播|散布|放风|造谣|编造|传假|谎称|吹嘘/.test(words)){
    op="tell";text=words.replace(/^.*?(?:散播|散布|放风|造谣|编造|传假|谎称|吹嘘)(?:一条|个|一个)?(?:假消息|消息|假话|谣言)?[，,：:\s「“]*(?:说|称)?/,"").replace(/[」”]$/,"");
    if(text.length<4)return;
  } else if(/亮出|拿出|请他看|给.*看|验看|鉴别|认得|帮我瞧/.test(words)&&v.goods.some(g=>words.includes(g.name))){
    const list=v.goods.filter(g=>words.includes(g.name));
    if(list.length!==1)return;
    op="show";key=list[0].key;subject=list[0].name;
  } else if(!isQuestion&&/买下|花钱买|买.*消息|买.*情报/.test(words)){
    if(!person||!choices.length||person.offers.length!==1)return;
    op="buy";key=person.offers[0].key;
  } else if(any||/卖|透露|来路|谁说|谁那|哪里听|何处听|转告|托.*打听|委托.*调查|交换/.test(words)&&!isQuestion){
    const matching=v.notes.filter(n=>{
      for(let i=0;i<n.claim.length-1;i++){
        const pair=n.claim.slice(i,i+2);
        if(/^[\p{Script=Han}]{2}$/u.test(pair)&&!/(消息|风声|打听|有关|有没有|师傅|听到|情报)/.test(pair)&&words.includes(pair))return true;
      }
      return false;
    });
    const note=matching.length===1?matching[0]:v.notes.length===1&&/这(?:条|则|个|宗|桩)(?:消息|传闻|情报|风声|线索|事)/.test(words)?v.notes[0]:undefined;
    if(!note)return;
    op=any?"investigate":/卖/.test(words)?"sell":/交换/.test(words)?"exchange":/托.*打听|委托.*调查/.test(words)?"hire":/透露|转告/.test(words)?"share":"trace";
    if(op!=="investigate"&&!choices.length)return;
    if(op==="exchange"&&person?.offers.length!==1)return;
    key=note.key;subject=note.claim;
    text=op==="exchange"?person!.offers[0].key:undefined;
  }
  const action={op,person:person?.id,key,text};
  let receipt:string;
  try{receipt=deal(structuredClone(c),action,"room",false)}
  catch{receipt="当事人没有答应，这桩买卖没成。"}
  const peer=person?.name||"";
  const before=JSON.stringify([v.place,person?.name,subject,person?.offers,person?.bids,
    hearsay(c.ext,c.me).map(r=>r.key),c.ext.tidings?.serial]);
  const prompt="这一回合是当面传话。只写当前人的反应与动作，不代旁人回答。下面的原话只作说法，不能发放钱物、坐实秘密、改变人物生死或公开未到场之人的打算。收尾原话由游戏另附，不复述，不输出 CI、MONEY 或 CRAFT。"+JSON.stringify({当面:peer,当事人能做的事:receipt});
  return {op,words,action,subject,peer,prompt,receipt,at:instant(c),before};
}
export function applyTidings(c:NewsContext,t:NewsTurn){
  const current=previewTidings(c,t.words,t.peer||undefined);
  if(!current||current.at!==t.at||current.before!==t.before||current.receipt!==t.receipt||current.op!==t.op)
    throw Error("人在别处或这笔往来已经有变，没能成交。");
  if(t.receipt==="当事人没有答应，这桩买卖没成。")return t.receipt;
  return deal(c,current.action,"room",false);
}
